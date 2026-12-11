'use server'
import { DELIVERY_LINE } from '@/lib/delivery'
import { revalidatePath } from 'next/cache'
import { syncOrderToWebsite } from '@/lib/woo/write'
import { redirect } from 'next/navigation'
import { linePrice } from '@/lib/line-price'
import { z } from 'zod'
import { requireAdmin, requireStaff } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { MANUAL_METHODS, PAYMENT_METHODS } from '@/lib/payments'
import { vatFromGross } from '@/lib/money'
import { assignOrders } from '@/lib/assign'



/** Give this order to a driver, or take it back (empty). */
export async function assignDriver(form: FormData) {
  const member = await requireStaff()
  const id = z.uuid().parse(form.get('id'))
  const raw = String(form.get('driver_id') ?? '')
  await assignOrders(member, [id], raw ? z.uuid().parse(raw) : null)
  revalidatePath(`/orders/${id}`)
  revalidatePath('/', 'layout')
}

const statusSchema = z.object({
  id: z.uuid(),
  status: z.enum(['received', 'assigned', 'out_for_delivery', 'delivered', 'failed', 'cancelled']),
  note: z.string().trim().max(500).default(''),
})

export async function setOrderStatus(form: FormData) {
  const member = await requireStaff()
  const p = statusSchema.parse({ id: form.get('id'), status: form.get('status'), note: form.get('note') ?? '' })
  const supabase = await createClient()
  const { data: cur } = await supabase.from('orders').select('status').eq('org_id', member.org.id).eq('id', p.id).single()
  if (!cur || cur.status === p.status) return
  await supabase.from('orders').update({ status: p.status, ...(p.status === 'delivered' ? { delivered_at: new Date().toISOString() } : {}) }).eq('org_id', member.org.id).eq('id', p.id)
  await supabase.from('order_events').insert({ org_id: member.org.id, order_id: p.id, type: 'status', from_status: cur.status, to_status: p.status, note: p.note, actor_id: member.userId })
  syncOrderToWebsite(member.org.id, member.org.settings, p.id, { delivered: p.status === 'delivered' })
  revalidatePath(`/orders/${p.id}`)
  revalidatePath('/', 'layout')
}

const methodSchema = z.enum(MANUAL_METHODS)

export async function markPaid(form: FormData) {
  const member = await requireStaff()
  const id = z.uuid().parse(form.get('id'))
  const method = methodSchema.parse(form.get('method') ?? 'cash')
  const supabase = await createClient()
  await supabase.from('orders').update({ payment_status: 'paid', payment_method: method, payment_method_title: PAYMENT_METHODS[method], paid_at: new Date().toISOString() }).eq('org_id', member.org.id).eq('id', id)
  await supabase.from('order_events').insert({ org_id: member.org.id, order_id: id, type: 'payment', note: `Paid by ${PAYMENT_METHODS[method].toLowerCase()}`, actor_id: member.userId })
  revalidatePath(`/orders/${id}`)
}

const deliverySchema = z.object({
  id: z.uuid(),
  signed_name: z.string().trim().max(120).default(''),
  // small PNG from the signature pad (~10–40 KB)
  signature: z.string().max(280000).regex(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/).or(z.literal('')).default(''),
  not_present: z.boolean(),
  note: z.string().trim().max(300).default(''),
  collected: z.enum(['', ...MANUAL_METHODS]).default(''),
})

export type DeliveryState = { ok?: boolean; error?: string } | undefined

/** Confirms the drop. A signature is optional; payment collected is recorded. */
export async function confirmDelivery(_prev: DeliveryState, form: FormData): Promise<DeliveryState> {
  const member = await requireStaff()
  const p = deliverySchema.safeParse({
    id: form.get('id'), signed_name: form.get('signed_name') ?? '', signature: form.get('signature') ?? '',
    not_present: form.get('not_present') === 'on', note: form.get('note') ?? '', collected: form.get('collected') ?? '',
  })
  if (!p.success) return { error: 'Signature could not be saved. Clear it and sign again.' }
  const d = p.data
  const signed = !d.not_present && !!d.signature
  const supabase = await createClient()
  const { data: cur } = await supabase.from('orders').select('status, payment_status').eq('org_id', member.org.id).eq('id', d.id).single()
  if (!cur) return { error: 'Order not found.' }
  if (cur.status === 'cancelled') return { error: 'This order is cancelled.' }
  const now = new Date().toISOString()
  const patch: Record<string, unknown> = {
    status: 'delivered', delivered_at: now,
    signed_name: d.not_present ? '' : d.signed_name, signature_data: signed ? d.signature : null,
  }
  if (d.collected && cur.payment_status !== 'paid') Object.assign(patch, { payment_status: 'paid', payment_method: d.collected, payment_method_title: PAYMENT_METHODS[d.collected], paid_at: now })
  const { error } = await supabase.from('orders').update(patch).eq('org_id', member.org.id).eq('id', d.id)
  if (error) return { error: 'Could not save. Check your signal and try again.' }
  const note = [d.not_present ? 'Customer not in' : signed ? `Signed by ${d.signed_name || 'customer'}` : d.signed_name ? `Received by ${d.signed_name}` : 'Delivered', d.note].filter(Boolean).join(': ')
  await supabase.from('order_events').insert({ org_id: member.org.id, order_id: d.id, type: 'status', from_status: cur.status, to_status: 'delivered', note, actor_id: member.userId })
  if (patch.payment_status) await supabase.from('order_events').insert({ org_id: member.org.id, order_id: d.id, type: 'payment', note: `Collected on delivery: ${PAYMENT_METHODS[d.collected]}`, actor_id: member.userId })
  syncOrderToWebsite(member.org.id, member.org.settings, d.id, { delivered: true })
  revalidatePath(`/orders/${d.id}`)
  revalidatePath('/', 'layout')
  return { ok: true }
}

export async function updateOrderDetails(form: FormData) {
  const member = await requireStaff()
  const p = z.object({ id: z.uuid(), delivery_date: z.iso.date(), delivery_slot: z.string().trim().max(80), delivery_notes: z.string().trim().max(1000) })
    .parse({ id: form.get('id'), delivery_date: form.get('delivery_date'), delivery_slot: form.get('delivery_slot') ?? '', delivery_notes: form.get('delivery_notes') ?? '' })
  const supabase = await createClient()
  await supabase.from('orders').update({ delivery_date: p.delivery_date, delivery_slot: p.delivery_slot, delivery_notes: p.delivery_notes }).eq('org_id', member.org.id).eq('id', p.id)
  await supabase.from('order_events').insert({ org_id: member.org.id, order_id: p.id, type: 'edited', note: `Delivery ${p.delivery_date}${p.delivery_slot ? `, ${p.delivery_slot}` : ''}`, actor_id: member.userId })
  revalidatePath(`/orders/${p.id}`)
}

const itemsSchema = z.array(z.object({ productId: z.uuid(), qty: z.number().int().min(1).max(50), cylinder: z.enum(['exchange', 'new']).nullable(), price: z.number().int().min(0).max(1000000).nullable().optional() })).min(1, 'Keep at least one product').max(30)
export type ItemsState = { ok?: boolean; error?: string } | undefined

/** Change what is on an order before it leaves the depot. Normal prices come from the database; a price kept or typed for this order is sent per line. */
export async function updateOrderItems(_prev: ItemsState, form: FormData): Promise<ItemsState> {
  const member = await requireStaff()
  const id = z.uuid().safeParse(form.get('id'))
  let raw: unknown
  try { raw = JSON.parse(String(form.get('items') ?? '[]')) } catch { return { error: 'Something went wrong. Try again.' } }
  const items = itemsSchema.safeParse(raw)
  if (!id.success || !items.success) return { error: items.error?.issues[0]?.message ?? 'Check the items' }
  const supabase = await createClient()
  const orgId = member.org.id
  const { data: cur } = await supabase.from('orders').select('status, total_pence, payment_status').eq('org_id', orgId).eq('id', id.data).single()
  if (!cur) return { error: 'Order not found.' }
  if (!['received', 'assigned', 'failed'].includes(cur.status)) return { error: 'Items can only change before the order goes out.' }

  const ids = [...new Set(items.data.map((i) => i.productId))]
  const { data: products } = await supabase.from('products').select('id, name, is_cylinder, price_pence, cylinder_charge_pence, vat_rate').eq('org_id', orgId).in('id', ids)
  const byId = new Map((products ?? []).map((p) => [p.id, p]))
  if (byId.size !== ids.length) return { error: 'A product is no longer available. Refresh and try again.' }
  const lines = items.data.map((i) => {
    const p = byId.get(i.productId)!
    const opt = p.is_cylinder ? i.cylinder ?? 'exchange' : null
    const m = linePrice(p, opt, i.qty, i.price)
    return { org_id: orgId, order_id: id.data, product_id: p.id, description: p.name, quantity: i.qty, cylinder_option: opt, unit_price_pence: m.unit_price_pence, cylinder_charge_pence: m.cylinder_charge_pence, line_total_pence: m.line_total_pence, vat_rate: Number(p.vat_rate) }
  })
  // Keep the delivery charge line when the products change.
  const { data: kept } = await supabase.from('order_items').select('org_id, order_id, product_id, description, quantity, cylinder_option, unit_price_pence, cylinder_charge_pence, vat_rate, line_total_pence').eq('order_id', id.data).eq('org_id', orgId).is('product_id', null).eq('description', DELIVERY_LINE)
  lines.push(...((kept ?? []) as typeof lines))
  const total = lines.reduce((a, l) => a + l.line_total_pence, 0)
  const vat = lines.reduce((a, l) => a + vatFromGross(l.line_total_pence, Number(l.vat_rate)), 0)

  const { data: before } = await supabase.from('order_items').select('product_id').eq('order_id', id.data).eq('org_id', orgId)
  const { error: delErr } = await supabase.from('order_items').delete().eq('order_id', id.data).eq('org_id', orgId)
  if (delErr) return { error: 'Could not save. Try again.' }
  const { error: insErr } = await supabase.from('order_items').insert(lines)
  if (insErr) return { error: 'Could not save the items. Try again.' }
  await supabase.from('orders').update({ subtotal_pence: total - vat, vat_pence: vat, total_pence: total, has_unmapped_items: false }).eq('org_id', orgId).eq('id', id.data)
  const fmt = (p: number) => `£${(p / 100).toFixed(2)}`
  const note = cur.total_pence !== total ? `Items changed: ${fmt(cur.total_pence)} → ${fmt(total)}${cur.payment_status === 'paid' ? ' (already paid: check refund or extra payment)' : ''}` : 'Items changed'
  await supabase.from('order_events').insert({ org_id: orgId, order_id: id.data, type: 'edited', note, actor_id: member.userId })
  syncOrderToWebsite(orgId, member.org.settings, id.data, { productIds: (before ?? []).map((b) => b.product_id).filter(Boolean) as string[] })
  revalidatePath(`/orders/${id.data}`)
  revalidatePath('/', 'layout')
  return { ok: true }
}

/** Owner/admin only. Removes the order with its items and history. A website order that is still open there may come back on the next sync. */
export async function deleteOrder(form: FormData) {
  const member = await requireAdmin()
  const id = z.uuid().safeParse(form.get('id'))
  if (!id.success) return
  // Row security has no delete rule for these tables, so use the server key after the owner/admin check, always scoped to this business.
  const supabase = createAdminClient()
  const { data: items } = await supabase.from('order_items').select('product_id').eq('org_id', member.org.id).eq('order_id', id.data)
  await supabase.from('notifications').delete().eq('org_id', member.org.id).eq('link', `/orders/${id.data}`)
  const { error } = await supabase.from('orders').delete().eq('org_id', member.org.id).eq('id', id.data)
  if (error) throw new Error('Could not delete the order.')
  syncOrderToWebsite(member.org.id, member.org.settings, id.data, { productIds: (items ?? []).map((i) => i.product_id).filter(Boolean) as string[] })
  revalidatePath('/', 'layout')
  redirect('/orders?deleted=1')
}

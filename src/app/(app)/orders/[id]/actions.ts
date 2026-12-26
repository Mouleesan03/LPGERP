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
import { todayIn } from '@/lib/dates'
import { deliveryInput, failInput, recordDelivered, recordFailed, type DeliveryState } from '@/lib/delivery-complete'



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
  status: z.enum(['received', 'assigned', 'out_for_delivery', 'cancelled']),
  note: z.string().trim().max(500).default(''),
  date: z.iso.date().optional(),
})
// Allowed moves. Delivered and failed have their own forms (confirmDelivery, failDelivery), and a delivered order is never changed here.
const MOVES: Record<string, string[]> = {
  received: ['out_for_delivery', 'cancelled'], assigned: ['received', 'out_for_delivery', 'cancelled'],
  out_for_delivery: ['received', 'assigned', 'cancelled'], failed: ['received', 'cancelled'], cancelled: ['received'],
}

export async function setOrderStatus(form: FormData) {
  const member = await requireStaff()
  const p = statusSchema.parse({ id: form.get('id'), status: form.get('status'), note: form.get('note') ?? '', date: form.get('date') || undefined })
  const supabase = await createClient()
  const { data: cur } = await supabase.from('orders').select('status, driver_id, delivery_date').eq('org_id', member.org.id).eq('id', p.id).single()
  const refresh = () => { revalidatePath(`/orders/${p.id}`); revalidatePath('/', 'layout') }
  // An old screen (someone else already moved this order): just show the latest.
  if (!cur || !MOVES[cur.status]?.includes(p.status)) return refresh()
  const again = p.status === 'received' && (cur.status === 'failed' || cur.status === 'cancelled')
  const today = todayIn(member.org.settings.timezone)
  const patch: Record<string, unknown> = { status: p.status }
  if (again) {
    // Rebooked: goes back to the same driver, on the chosen day (never left on a day that has passed).
    if (cur.driver_id) patch.status = 'assigned'
    patch.delivery_date = p.date ?? (cur.delivery_date && cur.delivery_date > today ? cur.delivery_date : today)
    patch.failed_reason = ''
  } else if (p.status === 'received') patch.driver_id = null
  else if (p.status === 'assigned' && !cur.driver_id) patch.status = 'received'
  const { data: saved, error } = await supabase.from('orders').update(patch).eq('org_id', member.org.id).eq('id', p.id).eq('status', cur.status).select('id')
  if (error) throw new Error('Could not save the order')
  if (!saved?.length) return refresh()
  await supabase.from('order_events').insert({ org_id: member.org.id, order_id: p.id, type: 'status', from_status: cur.status, to_status: patch.status, note: p.note || (again ? `Rebooked for ${patch.delivery_date}` : ''), actor_id: member.userId })
  syncOrderToWebsite(member.org.id, member.org.settings, p.id)
  revalidatePath(`/orders/${p.id}`)
  revalidatePath('/', 'layout')
}

const methodSchema = z.enum(MANUAL_METHODS)

export async function markPaid(form: FormData): Promise<{ error?: string }> {
  const member = await requireStaff()
  const id = z.uuid().parse(form.get('id'))
  const method = methodSchema.parse(form.get('method') ?? 'cash')
  const supabase = await createClient()
  const { data: saved, error } = await supabase.from('orders').update({ payment_status: 'paid', payment_method: method, payment_method_title: PAYMENT_METHODS[method], paid_at: new Date().toISOString() }).eq('org_id', member.org.id).eq('id', id).neq('payment_status', 'paid').select('id')
  if (error) return { error: 'Could not save. Try again.' }
  if (!saved?.length) { revalidatePath(`/orders/${id}`); return { error: 'This order is already paid.' } }
  await supabase.from('order_events').insert({ org_id: member.org.id, order_id: id, type: 'payment', note: `Paid by ${PAYMENT_METHODS[method].toLowerCase()}`, actor_id: member.userId })
  revalidatePath(`/orders/${id}`)
  return {}
}

const RPC_ERRORS: Record<string, string> = {
  too_much: 'That is more than was paid on this order.',
  not_allowed: 'You do not have permission for this.',
  not_delivered: 'This order is no longer delivered. Close this to see the latest.',
  has_refund: 'This order has a refund, so the delivery cannot be undone.',
}
const rpcError = (e: { code?: string; message: string }) => (e.code === 'PGRST202' ? 'Run database update 009 in Supabase first.' : RPC_ERRORS[e.message] ?? 'Could not save. Try again.')

const refundSchema = z.object({
  id: z.uuid(),
  amount: z.string().trim().regex(/^£?\s*\d{1,6}(\.\d{1,2})?$/, 'Enter an amount like 20 or 20.50').transform((v) => Math.round(Number(v.replace(/[£\s]/g, '')) * 100)),
  method: z.enum(['cash', 'card', 'bank_transfer', 'online', 'cheque']),
  note: z.string().trim().max(200).default(''),
})

/** Owner/admin: record money given back. One database step, so the ledger and the order always agree. */
export async function refundOrder(form: FormData): Promise<{ error?: string }> {
  const member = await requireAdmin()
  const p = refundSchema.safeParse(Object.fromEntries(form))
  if (!p.success) return { error: p.error.issues[0]?.message ?? 'Check the amount' }
  const supabase = await createClient()
  const { data: mine } = await supabase.from('orders').select('id').eq('org_id', member.org.id).eq('id', p.data.id).maybeSingle()
  if (!mine) return { error: 'Order not found.' }
  const { error } = await supabase.rpc('refund_order', { p_order: p.data.id, p_amount: p.data.amount, p_method: p.data.method, p_note: p.data.note })
  if (error) return { error: rpcError(error) }
  revalidatePath('/', 'layout')
  return {}
}

/** Staff: a stop was marked Delivered by mistake. Puts it back on the road, and can take out the money recorded with it. */
export async function undoDelivered(form: FormData): Promise<{ error?: string }> {
  const member = await requireStaff()
  const p = z.object({ id: z.uuid(), date: z.iso.date() }).safeParse({ id: form.get('id'), date: form.get('date') })
  if (!p.success) return { error: 'Choose the new delivery date.' }
  if (p.data.date < todayIn(member.org.settings.timezone)) return { error: 'Choose today or a later date.' }
  const supabase = await createClient()
  const { data: mine } = await supabase.from('orders').select('id').eq('org_id', member.org.id).eq('id', p.data.id).maybeSingle()
  if (!mine) return { error: 'Order not found.' }
  const { error } = await supabase.rpc('reopen_delivery', { p_order: p.data.id, p_date: p.data.date, p_undo_payment: form.get('money') === 'remove' })
  if (error) return { error: rpcError(error) }
  revalidatePath('/', 'layout')
  return {}
}

export type { DeliveryState } from '@/lib/delivery-complete'

const actorOf = (m: Awaited<ReturnType<typeof requireStaff>>) => ({ orgId: m.org.id, settings: m.org.settings, userId: m.userId })

/** Confirms the drop. A signature is optional; payment collected and empties back are recorded. */
export async function confirmDelivery(_prev: DeliveryState, form: FormData): Promise<DeliveryState> {
  const member = await requireStaff()
  const p = deliveryInput(form)
  if (!p.success) return { error: 'Signature could not be saved. Clear it and sign again.' }
  const r = await recordDelivered(await createClient(), actorOf(member), p.data)
  revalidatePath(`/orders/${p.data.id}`)
  revalidatePath('/', 'layout')
  return r
}

/** Delivery failed, with the reason (office side). */
export async function failDelivery(_prev: DeliveryState, form: FormData): Promise<DeliveryState> {
  const member = await requireStaff()
  const p = failInput(form)
  if (!p.success) return { error: 'Choose a reason.' }
  const r = await recordFailed(await createClient(), actorOf(member), p.data)
  revalidatePath(`/orders/${p.data.id}`)
  revalidatePath('/', 'layout')
  return r
}

export async function updateOrderDetails(form: FormData) {
  const member = await requireStaff()
  const p = z.object({ id: z.uuid(), delivery_date: z.iso.date(), delivery_slot: z.string().trim().max(80), delivery_notes: z.string().trim().max(1000) })
    .parse({ id: form.get('id'), delivery_date: form.get('delivery_date'), delivery_slot: form.get('delivery_slot') ?? '', delivery_notes: form.get('delivery_notes') ?? '' })
  const supabase = await createClient()
  const { error } = await supabase.from('orders').update({ delivery_date: p.delivery_date, delivery_slot: p.delivery_slot, delivery_notes: p.delivery_notes }).eq('org_id', member.org.id).eq('id', p.id)
  if (error) throw new Error('Could not save the delivery details')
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
  const { data: cur } = await supabase.from('orders').select('status, total_pence, payment_status, payment_plan, paid_pence').eq('org_id', orgId).eq('id', id.data).single()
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

  // New lines go in first, then the old ones come out: an error part way never leaves an order with nothing on it.
  const { data: before } = await supabase.from('order_items').select('id, product_id').eq('order_id', id.data).eq('org_id', orgId)
  const { data: added, error: insErr } = await supabase.from('order_items').insert(lines).select('id')
  if (insErr) return { error: 'Could not save the items. Try again.' }
  const { error: delErr } = await supabase.from('order_items').delete().eq('org_id', orgId).in('id', (before ?? []).map((b) => b.id))
  if (delErr) {
    await supabase.from('order_items').delete().eq('org_id', orgId).in('id', (added ?? []).map((b) => b.id))
    return { error: 'Could not save. Try again.' }
  }
  // Money already in stays counted: a bigger total leaves the difference to collect, a smaller one leaves a refund.
  const paidIn = cur.paid_pence ?? 0
  const money = paidIn > 0 ? { payment_status: paidIn >= total ? 'paid' : 'part_paid', ...(paidIn < total && cur.payment_plan === 'prepaid' ? { payment_plan: 'driver_collects' } : {}) } : {}
  const { error: upErr } = await supabase.from('orders').update({ subtotal_pence: total - vat, vat_pence: vat, total_pence: total, has_unmapped_items: false, ...money }).eq('org_id', orgId).eq('id', id.data)
  if (upErr) return { error: 'The items were saved but the total was not. Save again.' }
  const fmt = (p: number) => `£${(p / 100).toFixed(2)}`
  const gap = paidIn > 0 && paidIn !== total ? (paidIn < total ? ` (${fmt(total - paidIn)} still to collect)` : ` (${fmt(paidIn - total)} to refund)`) : ''
  const note = cur.total_pence !== total ? `Items changed: ${fmt(cur.total_pence)} → ${fmt(total)}${gap}` : 'Items changed'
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
  // Money recorded against an order is never deleted: cancel the order instead.
  const { count: paid } = await supabase.from('payments').select('id', { count: 'exact', head: true }).eq('org_id', member.org.id).eq('order_id', id.data)
  if (paid) redirect(`/orders/${id.data}?error=has-payments`)
  const { data: items } = await supabase.from('order_items').select('product_id').eq('org_id', member.org.id).eq('order_id', id.data)
  await supabase.from('notifications').delete().eq('org_id', member.org.id).eq('link', `/orders/${id.data}`)
  const { error } = await supabase.from('orders').delete().eq('org_id', member.org.id).eq('id', id.data)
  if (error) throw new Error('Could not delete the order.')
  syncOrderToWebsite(member.org.id, member.org.settings, id.data, { productIds: (items ?? []).map((i) => i.product_id).filter(Boolean) as string[] })
  revalidatePath('/', 'layout')
  redirect('/orders?deleted=1')
}

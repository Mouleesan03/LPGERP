'use server'
import { formatPostcode as fmtPc, isUkPostcode as isPc } from '@/lib/postcode'
import { syncOrderToWebsite } from '@/lib/woo/write'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { linePrice } from '@/lib/line-price'
import { z } from 'zod'
import { requireStaff } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { vatFromGross } from '@/lib/money'
import { DELIVERY_LINE } from '@/lib/delivery'
import { addressSchema, customerSchema, fieldErrors, findDuplicate, insertAddress, insertCustomer } from '@/lib/customers'

export type FoundCustomer = {
  id: string; customer_no: string; first_name: string; last_name: string; company_name: string; phone: string
  delivery_instructions: string; is_trade_account: boolean
  customer_addresses: { id: string; label: string; line1: string; line2: string; town: string; postcode: string; access_notes: string; is_default: boolean; lat: number | null; lng: number | null }[]
}

const CUSTOMER_PICK = 'id, customer_no, first_name, last_name, company_name, phone, delivery_instructions, is_trade_account, customer_addresses ( id, label, line1, line2, town, postcode, access_notes, is_default, lat, lng )'

/** Typeahead for the order screen: name, phone, email, customer no or postcode. */
export async function searchCustomers(q: string): Promise<FoundCustomer[]> {
  const member = await requireStaff()
  const term = z.string().trim().min(2).max(60).safeParse(q)
  if (!term.success) return []
  const supabase = await createClient()
  const safe = term.data.replace(/[%_,()]/g, ' ').toLowerCase()
  const digits = safe.replace(/\D/g, '')
  const ors = [`search.ilike.%${safe}%`]
  if (digits.length >= 6) ors.push(`phone_normalized.ilike.%${digits.replace(/^0/, '')}%`)
  const { data: byAddr } = await supabase.from('customer_addresses').select('customer_id').eq('org_id', member.org.id).ilike('postcode', `${isPc(term.data) ? fmtPc(term.data) : safe.toUpperCase()}%`).limit(20)
  if (byAddr?.length) ors.push(`id.in.(${byAddr.map((a) => a.customer_id).join(',')})`)
  const { data } = await supabase.from('customers').select(CUSTOMER_PICK).eq('org_id', member.org.id).or(ors.join(',')).limit(8)
  return (data ?? []) as FoundCustomer[]
}

export async function getCustomerForOrder(id: string): Promise<FoundCustomer | null> {
  const member = await requireStaff()
  if (!z.uuid().safeParse(id).success) return null
  const supabase = await createClient()
  const { data } = await supabase.from('customers').select(CUSTOMER_PICK).eq('org_id', member.org.id).eq('id', id).maybeSingle()
  return data as FoundCustomer | null
}

const orderSchema = z.object({
  customerId: z.uuid().optional(),
  newCustomer: customerSchema.optional(),
  addressId: z.uuid().optional(),
  newAddress: addressSchema.optional(),
  items: z.array(z.object({ productId: z.uuid(), qty: z.number().int().min(1).max(50), cylinder: z.enum(['exchange', 'new']).nullable(), price: z.number().int().min(0).max(1000000).nullable().optional() })).min(1, 'Add at least one product').max(30),
  paymentPlan: z.enum(['driver_collects', 'prepaid', 'on_account']),
  paid: z.boolean().default(false),
  deliveryDate: z.iso.date(),
  notes: z.string().trim().max(1000).default(''),
  slot: z.string().trim().max(80).default(''),
  source: z.enum(['phone', 'manual', 'whatsapp']).default('phone'),
  deliveryPence: z.number().int().min(0).max(20000).default(0),
})

export type OrderState = { error?: string; fields?: Record<string, string>; duplicate?: { id: string; name: string } } | undefined

export async function createOrder(_prev: OrderState, form: FormData): Promise<OrderState> {
  const member = await requireStaff()
  let raw: unknown
  try { raw = JSON.parse(String(form.get('payload') ?? '{}')) } catch { return { error: 'Something went wrong. Please try again.' } }
  const parsed = orderSchema.safeParse(raw)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Check the form', fields: fieldErrors(parsed.error) }
  const o = parsed.data
  if (!o.customerId && !o.newCustomer) return { error: 'Choose or add a customer' }
  if (!o.addressId && !o.newAddress) return { error: 'Choose or add a delivery address' }

  const supabase = await createClient()
  const orgId = member.org.id

  // Normal prices come from the database; staff may type an agreed price for this order (recorded in the history).
  const ids = [...new Set(o.items.map((i) => i.productId))]
  const { data: products } = await supabase.from('products').select('id, name, is_cylinder, price_pence, cylinder_charge_pence, vat_rate, active').eq('org_id', orgId).in('id', ids)
  const byId = new Map((products ?? []).map((p) => [p.id, p]))
  if (byId.size !== ids.length) return { error: 'A product is no longer available. Refresh and try again.' }

  const customPrices: string[] = []
  const lines = o.items.map((i) => {
    const p = byId.get(i.productId)!
    const opt = p.is_cylinder ? i.cylinder ?? 'exchange' : null
    const { custom, ...money } = linePrice(p, opt, i.qty, i.price)
    if (custom) customPrices.push(p.name)
    return { org_id: orgId, product_id: p.id, description: p.name, quantity: i.qty, cylinder_option: opt, ...money, vat_rate: Number(p.vat_rate) }
  })
  // Delivery charge (free / £15 / £30 by distance, like the website) goes on as its own line, at the goods' VAT rate.
  if (o.deliveryPence > 0) {
    const rate = Math.max(...lines.map((l) => l.vat_rate))
    lines.push({ org_id: orgId, product_id: null as unknown as string, description: DELIVERY_LINE, quantity: 1, cylinder_option: null, unit_price_pence: o.deliveryPence, cylinder_charge_pence: 0, vat_rate: rate, line_total_pence: o.deliveryPence })
  }
  const total = lines.reduce((a, l) => a + l.line_total_pence, 0)
  const vat = lines.reduce((a, l) => a + vatFromGross(l.line_total_pence, l.vat_rate), 0)

  let customerId = o.customerId
  let orderId: string
  try {
    if (!customerId && o.newCustomer) {
      const dup = await findDuplicate(supabase, orgId, o.newCustomer)
      if (dup && form.get('allowDuplicate') !== '1') {
        return { error: 'This phone or email already belongs to a customer.', duplicate: { id: dup.id, name: `${dup.company_name || `${dup.first_name} ${dup.last_name}`.trim()} (${dup.customer_no})` } }
      }
      customerId = (await insertCustomer(supabase, orgId, o.newCustomer, o.source === 'manual' ? 'manual' : 'phone')).id
    }

    let address: Record<string, unknown>
    let addressId = o.addressId ?? null
    if (o.newAddress) {
      const { count } = await supabase.from('customer_addresses').select('id', { count: 'exact', head: true }).eq('customer_id', customerId!)
      const a = await insertAddress(supabase, orgId, customerId!, o.newAddress, !count)
      addressId = a.id; address = a
    } else {
      const { data: a } = await supabase.from('customer_addresses').select('id, label, line1, line2, town, county, postcode, access_notes').eq('id', addressId!).eq('customer_id', customerId!).maybeSingle()
      if (!a) return { error: 'That address does not belong to this customer.' }
      address = a
    }
    const { data: c } = await supabase.from('customers').select('first_name, last_name, company_name').eq('id', customerId!).single()

    const { data: order, error } = await supabase.from('orders').insert({
      org_id: orgId, customer_id: customerId, address_id: addressId,
      delivery_address: { name: `${c?.first_name ?? ''} ${c?.last_name ?? ''}`.trim(), company: c?.company_name ?? '', line1: address.line1, line2: address.line2, town: address.town, county: address.county, postcode: address.postcode, access_notes: address.access_notes },
      source: o.source, status: 'received', payment_plan: o.paymentPlan, payment_status: o.paid ? 'paid' : 'unpaid',
      delivery_date: o.deliveryDate, delivery_notes: o.notes, delivery_slot: o.slot,
      ...(o.paid ? { payment_method: 'card', payment_method_title: 'Card over the phone', paid_at: new Date().toISOString() } : {}),
      subtotal_pence: total - vat, vat_pence: vat, total_pence: total, created_by: member.userId,
    }).select('id').single()
    if (error) throw new Error(error.message)

    const { error: itemErr } = await supabase.from('order_items').insert(lines.map((l) => ({ ...l, order_id: order.id })))
    if (itemErr) {
      await supabase.from('orders').update({ status: 'cancelled', delivery_notes: 'Auto-cancelled: items failed to save' }).eq('id', order.id)
      throw new Error(itemErr.message)
    }
    await supabase.from('order_events').insert({ org_id: orgId, order_id: order.id, type: 'created', to_status: 'received', note: `Taken by ${member.fullName}${customPrices.length ? ` · own price: ${customPrices.join(', ')}` : ''}`, actor_id: member.userId })
    orderId = order.id
  } catch (e) {
    console.error('createOrder', e)
    return { error: 'Could not save the order. Please try again.' }
  }
  syncOrderToWebsite(member.org.id, member.org.settings, orderId!)
  revalidatePath('/', 'layout')
  redirect(`/orders/${orderId}?created=1`)
}

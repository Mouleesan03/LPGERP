import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createAdminClient } from '@/lib/supabase/admin'
import { normalizePhone } from '@/lib/phone'
import { formatPostcode, lookupPostcode } from '@/lib/postcode'
import { suggestedDeliveryDate } from '@/lib/dates'
import { toPence } from '@/lib/money'
import type { OrgSettings } from '@/lib/auth'
import { fetchCustomers, fetchOrderHistoryPage, fetchOrdersModifiedSince } from './client'
import type { WooAddress, WooCustomer, WooLineItem, WooOrder } from './types'

type Db = SupabaseClient
type Result = 'created' | 'updated' | 'unchanged' | 'skipped'

// Woo statuses that mean "a real order we should deliver"
const IMPORT_STATUSES = new Set(['processing', 'on-hold'])
const CANCEL_STATUSES = new Set(['cancelled', 'refunded', 'failed', 'trash'])
const UNPAID_METHODS = new Set(['cod', 'bacs', 'cheque'])

async function getOrg(db: Db, orgId: string) {
  const { data, error } = await db.from('organizations').select('id, settings, woo_last_synced_at').eq('id', orgId).single()
  if (error) throw error
  return data as { id: string; settings: OrgSettings; woo_last_synced_at: string | null }
}

export async function getOrgIdBySlug(slug: string) {
  const db = createAdminClient()
  const { data } = await db.from('organizations').select('id').eq('slug', slug).maybeSingle()
  return (data?.id as string | undefined) ?? null
}

// ───────────────────────── Customers ─────────────────────────

type CustomerInput = {
  wooCustomerId: number | null
  email: string
  firstName: string
  lastName: string
  company: string
  phone: string
  address: WooAddress | null
}

/** Find the same person by Woo id → email → phone, otherwise create them. Never duplicates. */
export async function upsertCustomer(db: Db, orgId: string, c: CustomerInput) {
  const email = c.email?.trim().toLowerCase() || null
  const phone = normalizePhone(c.phone)
  let existing: { id: string; woo_customer_id: number | null } | null = null

  if (c.wooCustomerId) {
    const { data } = await db.from('customers').select('id, woo_customer_id').eq('org_id', orgId).eq('woo_customer_id', c.wooCustomerId).maybeSingle()
    existing = data
  }
  if (!existing && email) {
    const { data } = await db.from('customers').select('id, woo_customer_id').eq('org_id', orgId).eq('email', email).limit(1).maybeSingle()
    existing = data
  }
  if (!existing && phone) {
    const { data } = await db.from('customers').select('id, woo_customer_id').eq('org_id', orgId).eq('phone_normalized', phone).limit(1).maybeSingle()
    existing = data
  }

  let customerId: string
  if (existing) {
    customerId = existing.id
    const patch: Record<string, unknown> = {}
    if (c.wooCustomerId && !existing.woo_customer_id) patch.woo_customer_id = c.wooCustomerId
    if (email) patch.email = email
    if (phone) { patch.phone = c.phone.trim(); patch.phone_normalized = phone }
    if (Object.keys(patch).length) await db.from('customers').update(patch).eq('id', customerId)
  } else {
    const { data, error } = await db.from('customers').insert({
      org_id: orgId,
      first_name: c.firstName?.trim() ?? '',
      last_name: c.lastName?.trim() ?? '',
      company_name: c.company?.trim() ?? '',
      type: c.company?.trim() ? 'trade' : 'domestic',
      email,
      phone: c.phone?.trim() ?? '',
      phone_normalized: phone,
      source: 'woocommerce',
      woo_customer_id: c.wooCustomerId || null,
    }).select('id').single()
    if (error) throw error
    customerId = data.id
  }

  const addressId = c.address ? await upsertAddress(db, orgId, customerId, c.address) : null
  return { customerId, addressId, created: !existing }
}

async function upsertAddress(db: Db, orgId: string, customerId: string, a: WooAddress) {
  if (!a.address_1?.trim() || !a.postcode?.trim()) return null
  const postcode = formatPostcode(a.postcode)
  const line1 = a.address_1.trim()
  const { data: found } = await db.from('customer_addresses').select('id').eq('customer_id', customerId).eq('postcode', postcode).ilike('line1', line1).limit(1).maybeSingle()
  if (found) return found.id as string
  const { count } = await db.from('customer_addresses').select('id', { count: 'exact', head: true }).eq('customer_id', customerId)
  const geo = await lookupPostcode(postcode)
  const { data, error } = await db.from('customer_addresses').insert({
    org_id: orgId, customer_id: customerId, label: count ? 'Website address' : 'Home',
    line1, line2: a.address_2?.trim() ?? '', town: a.city?.trim() || geo?.town || '', county: a.state?.trim() || geo?.county || '',
    postcode, lat: geo?.lat ?? null, lng: geo?.lng ?? null, is_default: !count,
  }).select('id').single()
  if (error) throw error
  return data.id as string
}

export async function processWooCustomer(db: Db, orgId: string, wc: WooCustomer): Promise<Result> {
  if (!wc?.id) return 'skipped'
  const addr = wc.shipping?.address_1 ? wc.shipping : wc.billing
  const r = await upsertCustomer(db, orgId, {
    wooCustomerId: wc.id, email: wc.email || wc.billing?.email || '', firstName: wc.first_name || wc.billing?.first_name || '',
    lastName: wc.last_name || wc.billing?.last_name || '', company: wc.billing?.company || '', phone: wc.billing?.phone || '', address: addr ?? null,
  })
  return r.created ? 'created' : 'updated'
}

// ───────────────────────── Orders ─────────────────────────

function cylinderOptionFromMeta(li: WooLineItem): 'exchange' | 'new' | null {
  const text = (li.meta_data ?? []).map((m) => `${m.display_key ?? m.key} ${String(m.display_value ?? m.value ?? '')}`).join(' ').toLowerCase()
  if (!text) return null
  if (/(do not have|don't have|need one|new cylinder|\+\s*£?50)/.test(text)) return 'new'
  if (/(exchange|have an empty)/.test(text)) return 'exchange'
  return null
}

function requestedDateFromMeta(order: WooOrder): string | null {
  const keys = ['delivery_date', '_delivery_date', 'jckwds_date', 'jckwds_timestamp', '_orddd_timestamp', 'ywcdd_order_delivery_date', 'pi_delivery_date']
  for (const m of order.meta_data ?? []) {
    if (!keys.includes(m.key)) continue
    const v = String(m.value ?? '').trim()
    if (/^\d{10}$/.test(v)) return new Date(Number(v) * 1000).toISOString().slice(0, 10)
    if (/^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10)
    const uk = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
    if (uk) return `${uk[3]}-${uk[2].padStart(2, '0')}-${uk[1].padStart(2, '0')}`
  }
  return null
}

/** Delivery time window from the common WooCommerce delivery-slot plugins, e.g. "Morning (8am–12pm)". */
export function deliverySlotFromMeta(order: WooOrder): string {
  const keys = ['delivery_time', '_delivery_time', 'delivery_slot', '_delivery_slot', 'jckwds_timeslot', '_orddd_time_slot', 'orddd_time_slot', 'pi_delivery_time', 'ywcdd_order_slot', 'time_slot', '_time_slot']
  for (const m of order.meta_data ?? []) {
    if (!keys.includes(m.key)) continue
    const v = m.value
    if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>
      const from = o.from ?? o.timefrom ?? o.start, to = o.to ?? o.timeto ?? o.end
      if (from && to) return `${from}–${to}`
      if (o.label) return String(o.label).slice(0, 80)
      continue
    }
    const t = String(v ?? '').trim()
    if (t) return t.slice(0, 80)
  }
  return ''
}

const PRODUCT_COLS = 'id, name, price_pence, cylinder_charge_pence, vat_rate, is_cylinder, woo_product_id, woo_variation_ids'
type ProductRow = { id: string; name: string; price_pence: number; cylinder_charge_pence: number; vat_rate: number; is_cylinder: boolean; woo_product_id: number | null; woo_variation_ids: number[] }

type ImportOpts = {
  /** One-off history import: completed website orders come in as delivered, without alerts. */
  history?: boolean
  products?: ProductRow[]
}

const gmt = (v: string | null | undefined) => (v ? new Date(v + 'Z') : null)

export async function processWooOrder(db: Db, orgId: string, wo: WooOrder, opts: ImportOpts = {}): Promise<Result> {
  if (!wo?.id) return 'skipped'
  const { data: existing } = await db.from('orders').select('id, status, payment_status').eq('org_id', orgId).eq('woo_order_id', wo.id).maybeSingle()
  const paidOnline = Boolean(wo.date_paid_gmt) && !UNPAID_METHODS.has(wo.payment_method)

  if (existing) {
    if (CANCEL_STATUSES.has(wo.status) && !['cancelled', 'delivered'].includes(existing.status)) {
      await db.from('orders').update({ status: 'cancelled' }).eq('id', existing.id)
      await db.from('order_events').insert({ org_id: orgId, order_id: existing.id, type: 'status', from_status: existing.status, to_status: 'cancelled', note: `Cancelled on website (${wo.status})` })
      return 'updated'
    }
    if (paidOnline && existing.payment_status !== 'paid') {
      await db.from('orders').update({ payment_status: 'paid', payment_plan: 'prepaid', payment_method: wo.payment_method, payment_method_title: wo.payment_method_title, paid_at: wo.date_paid_gmt ? new Date(wo.date_paid_gmt + 'Z').toISOString() : new Date().toISOString() }).eq('id', existing.id)
      await db.from('order_events').insert({ org_id: orgId, order_id: existing.id, type: 'payment', note: `Paid online (${wo.payment_method_title})` })
      return 'updated'
    }
    return 'unchanged'
  }

  // History: completed → delivered. Open orders only if recent; old "processing" ones were usually never closed on the website.
  const done = opts.history && wo.status === 'completed'
  if (!done && !IMPORT_STATUSES.has(wo.status)) return 'skipped'
  if (opts.history && !done && Date.now() - (gmt(wo.date_created_gmt)?.getTime() ?? 0) > 30 * 86400000) return 'skipped'

  const org = await getOrg(db, orgId)
  const ship = wo.shipping?.address_1 ? { ...wo.shipping, phone: wo.shipping.phone || wo.billing.phone } : wo.billing
  const { customerId, addressId } = await upsertCustomer(db, orgId, {
    wooCustomerId: wo.customer_id || null, email: wo.billing.email ?? '', firstName: wo.billing.first_name, lastName: wo.billing.last_name,
    company: wo.billing.company, phone: wo.billing.phone ?? '', address: ship,
  })

  // match Woo products to our catalogue
  const products = opts.products ?? (await db.from('products').select(PRODUCT_COLS).eq('org_id', orgId)).data
  const byWoo = (li: WooLineItem) =>
    (products as ProductRow[] | null)?.find((p) => (li.variation_id && p.woo_variation_ids?.includes(li.variation_id)) || p.woo_product_id === li.product_id) ?? null

  let unmapped = 0
  const items = wo.line_items.map((li) => {
    const p = byWoo(li)
    if (!p) unmapped++
    const lineGross = toPence(li.total) + toPence(li.total_tax)
    const qty = Math.max(1, li.quantity)
    const opt = p?.is_cylinder ? cylinderOptionFromMeta(li) ?? 'exchange' : null
    const charge = opt === 'new' ? p?.cylinder_charge_pence ?? 0 : 0
    return {
      org_id: orgId, product_id: p?.id ?? null, description: p?.name ?? li.name, quantity: qty, cylinder_option: opt,
      unit_price_pence: Math.round(lineGross / qty) - charge, cylinder_charge_pence: charge, vat_rate: p?.vat_rate ?? 5,
      line_total_pence: lineGross, woo_line_id: li.id,
    }
  })

  const shippingGross = toPence(wo.shipping_total)
  const total = toPence(wo.total)
  const vat = toPence(wo.total_tax)
  const s = org.settings
  const finished = done ? (gmt(wo.date_completed_gmt) ?? gmt(wo.date_paid_gmt) ?? gmt(wo.date_created_gmt)!) : null
  const deliveryDate = finished ? finished.toISOString().slice(0, 10) : requestedDateFromMeta(wo) ?? suggestedDeliveryDate({ now: new Date(wo.date_created_gmt + 'Z'), timezone: s.timezone, cutoff: s.cutoff, workingDays: s.working_days })
  const notes = [wo.customer_note?.trim(), shippingGross ? `Website delivery charge £${(shippingGross / 100).toFixed(2)}` : '', ]
    .filter(Boolean).join('\n')

  const { data: order, error } = await db.from('orders').insert({
    org_id: orgId, customer_id: customerId, address_id: addressId,
    delivery_address: { name: `${ship.first_name} ${ship.last_name}`.trim(), company: ship.company, line1: ship.address_1, line2: ship.address_2, town: ship.city, county: ship.state, postcode: formatPostcode(ship.postcode || '') },
    // History rows go in as 'manual' and are switched to 'woocommerce' below, so the new-order alert trigger stays quiet.
    source: opts.history ? 'manual' : 'woocommerce', woo_order_id: wo.id, woo_order_number: wo.number,
    payment_plan: paidOnline ? 'prepaid' : wo.payment_method === 'bacs' ? 'prepaid' : 'driver_collects',
    // A completed website order was delivered and settled before the ERP existed.
    payment_status: paidOnline || done ? 'paid' : 'unpaid',
    ...(done ? { status: 'delivered', delivered_at: finished!.toISOString() } : {}),
    delivery_date: deliveryDate, delivery_notes: notes, delivery_slot: deliverySlotFromMeta(wo),
    payment_method: wo.payment_method ?? '', payment_method_title: wo.payment_method_title ?? '',
    paid_at: paidOnline && wo.date_paid_gmt ? new Date(wo.date_paid_gmt + 'Z').toISOString() : done ? (gmt(wo.date_paid_gmt) ?? finished!).toISOString() : null,
    subtotal_pence: total - vat, vat_pence: vat, total_pence: total, has_unmapped_items: unmapped > 0,
  }).select('id, order_no').single()

  if (error) {
    // unique (org_id, woo_order_id): a parallel webhook already created it
    if (error.code === '23505') return 'unchanged'
    throw error
  }
  if (items.length) {
    const { error: itemErr } = await db.from('order_items').insert(items.map((i) => ({ ...i, order_id: order.id })))
    if (itemErr) throw itemErr
  }
  if (opts.history) await db.from('orders').update({ source: 'woocommerce' }).eq('id', order.id)
  await db.from('order_events').insert({ org_id: orgId, order_id: order.id, type: 'created', to_status: done ? 'delivered' : 'received', note: `Imported from website order #${wo.number}${done ? ' (history)' : ''}` })
  if (unmapped && !opts.history) {
    await db.from('notifications').insert({
      org_id: orgId, type: 'unmapped_product', title: `${order.order_no}: ${unmapped} product(s) not linked`,
      body: 'Link the website product in Products so prices and cylinder rules apply.', link: `/orders/${order.id}`,
    })
  }
  return 'created'
}

// ───────────────────────── Event pipeline ─────────────────────────

/** Process one stored webhook event. Safe to call repeatedly (idempotent). */
export async function processEvent(eventId: number) {
  const db = createAdminClient()
  const { data: ev } = await db.from('woo_sync_events').select('id, org_id, topic, payload, attempts').eq('id', eventId).single()
  if (!ev) return
  try {
    let result: Result = 'skipped'
    if (ev.topic.startsWith('order.')) {
      result = ev.topic === 'order.deleted'
        ? await processWooOrder(db, ev.org_id, { ...(ev.payload as WooOrder), status: 'trash' })
        : await processWooOrder(db, ev.org_id, ev.payload as WooOrder)
    } else if (ev.topic.startsWith('customer.') && ev.topic !== 'customer.deleted') {
      result = await processWooCustomer(db, ev.org_id, ev.payload as WooCustomer)
    }
    await db.from('woo_sync_events').update({ status: result === 'skipped' ? 'skipped' : 'processed', error: null, attempts: ev.attempts + 1, processed_at: new Date().toISOString() }).eq('id', ev.id)
  } catch (e) {
    const msg = (e as Error).message?.slice(0, 500) ?? 'Unknown error'
    await db.from('woo_sync_events').update({ status: 'failed', error: msg, attempts: ev.attempts + 1 }).eq('id', ev.id)
    if (ev.attempts + 1 >= 5) {
      await db.from('notifications').insert({ org_id: ev.org_id, type: 'sync_error', title: 'Website sync failed', body: msg, link: '/settings/woocommerce' })
    }
  }
}

/**
 * Safety net (daily cron + "Sync now"): retry failed events and pull any orders
 * changed on the website since the last sync, in case a webhook was missed.
 */
export async function reconcile(orgId: string) {
  const db = createAdminClient()
  const summary = { retried: 0, pulled: 0, created: 0, updated: 0, errors: [] as string[] }

  const { data: failed } = await db.from('woo_sync_events').select('id').eq('org_id', orgId).in('status', ['failed', 'pending']).lt('attempts', 5).order('received_at').limit(25)
  for (const f of failed ?? []) { await processEvent(f.id); summary.retried++ }

  const org = await getOrg(db, orgId)
  const since = org.woo_last_synced_at ? new Date(new Date(org.woo_last_synced_at).getTime() - 10 * 60 * 1000) : new Date(Date.now() - 2 * 86400000)
  const startedAt = new Date().toISOString()
  try {
    const orders = await fetchOrdersModifiedSince(since.toISOString())
    for (const o of orders) {
      summary.pulled++
      try {
        const r = await processWooOrder(db, orgId, o)
        if (r === 'created') summary.created++
        if (r === 'updated') summary.updated++
      } catch (e) {
        summary.errors.push(`#${o.number}: ${(e as Error).message}`)
      }
    }
    await db.from('organizations').update({ woo_last_synced_at: startedAt }).eq('id', orgId)
  } catch (e) {
    summary.errors.push((e as Error).message)
  }
  return summary
}

/** One-off: bring every website customer across (go-live). */
export async function importAllCustomers(orgId: string) {
  const db = createAdminClient()
  const customers = await fetchCustomers()
  let created = 0, updated = 0
  for (const c of customers) {
    const r = await processWooCustomer(db, orgId, c)
    if (r === 'created') created++; else if (r === 'updated') updated++
  }
  return { total: customers.length, created, updated }
}

/** One-off, page by page (the screen keeps calling until done): bring past website orders and their guest customers across. */
export async function importOrderHistoryPage(orgId: string, page: number) {
  const db = createAdminClient()
  const { orders, more } = await fetchOrderHistoryPage(page)
  const { data: products } = await db.from('products').select(PRODUCT_COLS).eq('org_id', orgId)
  let created = 0, skipped = 0
  const errors: string[] = []
  for (const o of orders) {
    try {
      const r = await processWooOrder(db, orgId, o, { history: true, products: (products ?? []) as ProductRow[] })
      if (r === 'created') created++; else skipped++
    } catch (e) {
      errors.push(`#${o.number}: ${(e as Error).message}`)
    }
  }
  return { fetched: orders.length, created, skipped, errors, more }
}

import 'server-only'
import { DELIVERY_LINE } from '@/lib/delivery'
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
const UNPAID_METHODS = new Set(['cod']) // a bank transfer or cheque has a paid date once the shop confirms it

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
    const { data, error } = await db.from('customers').select('id, woo_customer_id').eq('org_id', orgId).eq('woo_customer_id', c.wooCustomerId).maybeSingle()
    if (error) throw error // never mistake a failed lookup for a new customer
    existing = data
  }
  if (!existing && email) {
    const { data, error } = await db.from('customers').select('id, woo_customer_id').eq('org_id', orgId).eq('email', email).limit(1).maybeSingle()
    if (error) throw error
    existing = data
  }
  if (!existing && phone) {
    const { data, error } = await db.from('customers').select('id, woo_customer_id').eq('org_id', orgId).eq('phone_normalized', phone).limit(1).maybeSingle()
    if (error) throw error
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
const OPEN = ['received', 'assigned', 'out_for_delivery']
/** Website "processing" orders older than this were delivered long ago; the website just never marked them Completed. */
const HISTORY_OPEN_DAYS = 14

type Target = 'open' | 'delivered' | 'cancelled' | 'failed' | null
function historyTarget(wo: WooOrder): Target {
  if (wo.status === 'completed') return 'delivered'
  if (IMPORT_STATUSES.has(wo.status)) return Date.now() - (gmt(wo.date_created_gmt)?.getTime() ?? 0) > HISTORY_OPEN_DAYS * 86400000 ? 'delivered' : 'open'
  if (wo.status === 'failed') return 'failed'
  if (CANCEL_STATUSES.has(wo.status)) return 'cancelled'
  return null
}

/**
 * The website shows prices with VAT included and charges no separate tax line (total_tax is 0).
 * Then work the VAT out of each line at the product's rate, and the delivery charge at the main rate.
 */
function splitVat(wo: WooOrder, items: { line_total_pence: number; vat_rate: number }[]) {
  const total = toPence(wo.total)
  const wooVat = toPence(wo.total_tax)
  if (wooVat > 0) return { total, vat: wooVat }
  let vat = 0, lines = 0
  for (const i of items) { vat += Math.round((i.line_total_pence * i.vat_rate) / (100 + i.vat_rate)); lines += i.line_total_pence }
  const rest = total - lines
  const rate = items[0]?.vat_rate ?? 5
  if (rest > 0) vat += Math.round((rest * rate) / (100 + rate))
  return { total, vat }
}

/** Finished date of a website order that is being recorded as delivered. */
const finishedAt = (wo: WooOrder) => gmt(wo.date_completed_gmt) ?? gmt(wo.date_paid_gmt) ?? gmt(wo.date_created_gmt)!

/** The website order's lines, matched to our products, with the delivery charge as its own line. */
async function mapItems(db: Db, orgId: string, wo: WooOrder, opts: ImportOpts) {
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
      unit_price_pence: Math.round(lineGross / qty) - charge, cylinder_charge_pence: charge, vat_rate: Number(p?.vat_rate ?? 5),
      line_total_pence: lineGross, woo_line_id: li.id,
    }
  })

  const shippingGross = toPence(wo.shipping_total) + toPence((wo as { shipping_tax?: string }).shipping_tax ?? '0')
  // The website's delivery charge becomes its own line, so the items add up to the order total.
  if (shippingGross > 0) items.push({
    org_id: orgId, product_id: null, description: DELIVERY_LINE, quantity: 1, cylinder_option: null,
    unit_price_pence: shippingGross, cylinder_charge_pence: 0, vat_rate: items[0]?.vat_rate ?? 5, line_total_pence: shippingGross, woo_line_id: null as unknown as number,
  })
  return { items, unmapped }
}

export async function processWooOrder(db: Db, orgId: string, wo: WooOrder, opts: ImportOpts = {}): Promise<Result> {
  if (!wo?.id) return 'skipped'
  const { data: existing, error: findErr } = await db.from('orders').select('id, order_no, status, payment_status, vat_pence, created_at').eq('org_id', orgId).eq('woo_order_id', wo.id).maybeSingle()
  if (findErr) throw findErr
  const paidOnline = Boolean(wo.date_paid_gmt) && !UNPAID_METHODS.has(wo.payment_method)
  const target: Target = opts.history ? historyTarget(wo) : wo.status === 'completed' ? 'delivered' : IMPORT_STATUSES.has(wo.status) ? 'open' : null

  if (existing) {
    // Booked before, or undone here: the website still says paid or completed, and must not book it twice.
    const { count: booked } = await db.from('payments').select('id', { count: 'exact', head: true }).eq('order_id', existing.id).eq('method', 'online')
    const { count: undone } = await db.from('order_events').select('id', { count: 'exact', head: true }).eq('order_id', existing.id).ilike('note', 'Delivered undone%')
    const patch: Record<string, unknown> = {}
    let event: Record<string, unknown> | null = null
    if (CANCEL_STATUSES.has(wo.status) && !['cancelled', 'delivered'].includes(existing.status)) {
      patch.status = wo.status === 'failed' && opts.history ? 'failed' : 'cancelled'
      event = { type: 'status', from_status: existing.status, to_status: patch.status, note: `${wo.status === 'failed' ? 'Failed' : 'Cancelled'} on website (${wo.status})` }
    } else if (target === 'delivered' && !undone && OPEN.includes(existing.status) && (existing.status === 'received' || !opts.history)) {
      // Completed on the website (or its staff portal), or an old order the website never closed.
      const at = finishedAt(wo)
      Object.assign(patch, { status: 'delivered', delivered_at: at.toISOString(), payment_status: 'paid', paid_at: (gmt(wo.date_paid_gmt) ?? at).toISOString() })
      event = { type: 'status', from_status: existing.status, to_status: 'delivered', note: wo.status === 'completed' ? 'Completed on website' : 'Older website order, recorded as delivered' }
    } else if (paidOnline && existing.payment_status !== 'paid' && existing.status !== 'cancelled' && !booked) {
      Object.assign(patch, { payment_status: 'paid', payment_plan: 'prepaid', payment_method: wo.payment_method, payment_method_title: wo.payment_method_title, paid_at: gmt(wo.date_paid_gmt)!.toISOString() })
      event = { type: 'payment', note: `Paid online (${wo.payment_method_title})` }
    }
    if (opts.history) {
      // Repair rows from earlier imports: website order date, and VAT the website left at 0.
      const placed = gmt(wo.date_created_gmt)!.toISOString()
      if (new Date(existing.created_at).getTime() !== new Date(placed).getTime()) patch.created_at = placed
      if (!existing.vat_pence) {
        const { data: its } = await db.from('order_items').select('line_total_pence, vat_rate').eq('order_id', existing.id)
        const { total, vat } = splitVat(wo, (its ?? []).map((i) => ({ line_total_pence: i.line_total_pence, vat_rate: Number(i.vat_rate) })))
        if (vat) Object.assign(patch, { vat_pence: vat, subtotal_pence: total - vat })
      }
    }
    // Refunded after it was delivered: sales figures stay, but the office must know.
    if (wo.status === 'refunded' && existing.status === 'delivered' && !opts.history) {
      const { data: told } = await db.from('order_events').select('id').eq('order_id', existing.id).ilike('note', 'Refunded on website%').limit(1)
      if (!told?.length) {
        await db.from('order_events').insert({ org_id: orgId, order_id: existing.id, type: 'note', note: 'Refunded on website after delivery' })
        await db.from('notifications').insert({ org_id: orgId, type: 'refund', title: `${existing.order_no}: refunded on the website`, body: 'It was already delivered here, so it still counts as a sale. Record the refund on the order to correct profit and VAT.', link: `/orders/${existing.id}` })
        return 'updated'
      }
    }
    // An earlier try saved the order but not its items: put them in now.
    const { count: lineCount } = await db.from('order_items').select('id', { count: 'exact', head: true }).eq('order_id', existing.id)
    const refilled = lineCount === 0 && wo.line_items?.length > 0
    if (refilled) {
      const { items } = await mapItems(db, orgId, wo, opts)
      const { error: itemErr } = await db.from('order_items').insert(items.map((i) => ({ ...i, order_id: existing.id })))
      if (itemErr) throw itemErr
    }
    if (!Object.keys(patch).length) return refilled ? 'updated' : 'unchanged'
    const { error: upErr } = await db.from('orders').update(patch).eq('id', existing.id)
    if (upErr) throw upErr
    if (event) await db.from('order_events').insert({ org_id: orgId, order_id: existing.id, ...event })
    return 'updated'
  }

  if (!target) return 'skipped'

  const org = await getOrg(db, orgId)
  const ship = wo.shipping?.address_1 ? { ...wo.shipping, phone: wo.shipping.phone || wo.billing.phone } : wo.billing
  const { customerId, addressId } = await upsertCustomer(db, orgId, {
    wooCustomerId: wo.customer_id || null, email: wo.billing.email ?? '', firstName: wo.billing.first_name, lastName: wo.billing.last_name,
    company: wo.billing.company, phone: wo.billing.phone ?? '', address: ship,
  })

  const { items, unmapped } = await mapItems(db, orgId, wo, opts)
  const { total, vat } = splitVat(wo, items.filter((i) => i.description !== DELIVERY_LINE))
  const s = org.settings
  const placed = gmt(wo.date_created_gmt)!
  const status = target === 'open' ? 'received' : target
  const finished = target === 'delivered' ? finishedAt(wo) : null
  const deliveryDate = finished ? finished.toISOString().slice(0, 10)
    : target !== 'open' ? placed.toISOString().slice(0, 10)
    : requestedDateFromMeta(wo) ?? suggestedDeliveryDate({ now: placed, timezone: s.timezone, cutoff: s.cutoff, workingDays: s.working_days })
  const notes = wo.customer_note?.trim() ?? ''
  // A delivered website order from before the ERP was settled at the time.
  const paid = target === 'delivered' || (target === 'open' && paidOnline)
  const quiet = opts.history || target !== 'open' // no "new order" alert for history or already-finished orders

  const { data: order, error } = await db.from('orders').insert({
    org_id: orgId, customer_id: customerId, address_id: addressId, created_at: placed.toISOString(),
    delivery_address: { name: `${ship.first_name} ${ship.last_name}`.trim(), company: ship.company, line1: ship.address_1, line2: ship.address_2, town: ship.city, county: ship.state, postcode: formatPostcode(ship.postcode || '') },
    // Quiet rows go in as 'manual' and are switched to 'woocommerce' below, so the new-order alert trigger stays silent.
    source: quiet ? 'manual' : 'woocommerce', woo_order_id: wo.id, woo_order_number: wo.number,
    payment_plan: paidOnline ? 'prepaid' : wo.payment_method === 'bacs' ? 'prepaid' : 'driver_collects',
    payment_status: paid ? 'paid' : 'unpaid', status,
    ...(finished ? { delivered_at: finished.toISOString() } : {}),
    delivery_date: deliveryDate, delivery_notes: notes, delivery_slot: deliverySlotFromMeta(wo),
    payment_method: wo.payment_method ?? '', payment_method_title: wo.payment_method_title ?? '',
    paid_at: paid ? (gmt(wo.date_paid_gmt) ?? finished ?? placed).toISOString() : null,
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
  if (quiet) await db.from('orders').update({ source: 'woocommerce' }).eq('id', order.id)
  await db.from('order_events').insert({ org_id: orgId, order_id: order.id, type: 'created', to_status: status, note: `Imported from website order #${wo.number}${opts.history ? ' (history)' : ''}` })
  if (unmapped && !quiet) {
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
    let resume = startedAt
    for (const o of orders) {
      summary.pulled++
      try {
        const r = await processWooOrder(db, orgId, o)
        if (r === 'created') summary.created++
        if (r === 'updated') summary.updated++
      } catch (e) {
        summary.errors.push(`#${o.number}: ${(e as Error).message}`)
        // Start again from the first order that failed, so it is not skipped for good (for up to a week).
        const at = gmt(o.date_modified_gmt)
        if (at && at.toISOString() < resume && Date.now() - at.getTime() < 7 * 86400000) resume = at.toISOString()
      }
    }
    // A very long backlog comes in 500 at a time: carry on from the last one next time.
    const lastSeen = orders.length >= 500 ? gmt(orders[orders.length - 1].date_modified_gmt) : null
    if (lastSeen && lastSeen.toISOString() < resume) resume = lastSeen.toISOString()
    await db.from('organizations').update({ woo_last_synced_at: resume }).eq('id', orgId)
  } catch (e) {
    summary.errors.push((e as Error).message)
  }
  if (summary.errors.length) await db.from('notifications').insert({ org_id: orgId, type: 'sync_error', title: 'Website sync had problems', body: summary.errors.slice(0, 2).join('; ').slice(0, 300), link: '/settings/woocommerce' })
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
  let created = 0, updated = 0, skipped = 0
  const errors: string[] = []
  for (const o of orders) {
    try {
      const r = await processWooOrder(db, orgId, o, { history: true, products: (products ?? []) as ProductRow[] })
      if (r === 'created') created++; else if (r === 'updated') updated++; else skipped++
    } catch (e) {
      errors.push(`#${o.number}: ${(e as Error).message}`)
    }
  }
  return { fetched: orders.length, created, updated, skipped, errors, more }
}

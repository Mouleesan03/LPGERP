import 'server-only'
import { after } from 'next/server'
import { env } from '@/lib/env'
import { createAdminClient } from '@/lib/supabase/admin'
import type { OrgSettings } from '@/lib/auth'

/**
 * Two-way link with the website: this app is the control centre.
 * Prices and stock set here are sent to WooCommerce; delivered orders are marked Completed there.
 * Needs a Read/Write REST key and the "Update the website from here" switch (or WOO_WRITE_BACK=1).
 */
export const writeBackOn = (s: OrgSettings | null | undefined) => env.wooConfigured() && ((s as { woo_write_back?: boolean } | null)?.woo_write_back === true || process.env.WOO_WRITE_BACK === '1')

const UA = 'HertsGas-ERP/1.0 (+https://hertsgas-erp.vercel.app)'

async function woo<T>(method: 'GET' | 'PUT' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<T> {
  const auth = Buffer.from(`${env.wooConsumerKey()}:${env.wooConsumerSecret()}`).toString('base64')
  const res = await fetch(`${env.wooStoreUrl()}/wp-json/wc/v3/${path}`, {
    method,
    headers: { Authorization: `Basic ${auth}`, Accept: 'application/json', 'User-Agent': UA, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
    signal: AbortSignal.timeout(20000),
  })
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) throw new Error('The website REST key needs Read/Write permission.')
    throw new Error(`Website answered ${res.status} on ${path.split('?')[0]}`)
  }
  return res.json() as Promise<T>
}

type WooProduct = { id: number; type: string; regular_price: string; manage_stock: boolean | 'parent'; stock_quantity: number | null }
type WooVariation = WooProduct & { attributes: { option: string }[] }
type Row = { id: string; name: string; price_pence: number; cylinder_charge_pence: number; stock_qty: number | null; woo_product_id: number | null }

/** The "I need a new cylinder (+£50)" variation, as opposed to the exchange one. */
const isNewCylinder = (v: WooVariation) => /(do not have|don't have|need one|new cylinder|\+\s*£?\d)/i.test(v.attributes.map((a) => a.option).join(' '))
const price = (p: number) => (p / 100).toFixed(2)
const pence = (s: string) => Math.round(Number(s || 0) * 100)

async function pushOne(p: Row) {
  const pid = p.woo_product_id!
  const stock = p.stock_qty == null ? {} : { manage_stock: true, stock_quantity: Math.max(0, p.stock_qty) }
  const prod = await woo<WooProduct>('GET', `products/${pid}`)
  if (prod.type === 'variable') {
    const vars = await woo<WooVariation[]>('GET', `products/${pid}/variations?per_page=50`)
    const update = vars.map((v) => ({ id: v.id, regular_price: price(isNewCylinder(v) ? p.price_pence + p.cylinder_charge_pence : p.price_pence), ...stock }))
    if (update.length) await woo('POST', `products/${pid}/variations/batch`, { update })
    if (p.stock_qty != null) await woo('PUT', `products/${pid}`, stock)
  } else {
    await woo('PUT', `products/${pid}`, { regular_price: price(p.price_pence), ...stock })
  }
}

/** Send price and stock of these products (or all linked ones) to the website. Never throws. */
export async function pushProducts(orgId: string, productIds?: string[]) {
  const db = createAdminClient()
  let q = db.from('products').select('id, name, price_pence, cylinder_charge_pence, stock_qty, woo_product_id').eq('org_id', orgId).not('woo_product_id', 'is', null)
  if (productIds) {
    if (!productIds.length) return { sent: 0, errors: [] as string[] }
    q = q.in('id', productIds)
  }
  const { data } = await q
  let sent = 0
  const errors: string[] = []
  for (const p of (data ?? []) as Row[]) {
    try { await pushOne(p); sent++ } catch (e) { errors.push(`${p.name}: ${(e as Error).message}`) }
  }
  if (errors.length) await db.from('notifications').insert({ org_id: orgId, type: 'sync_error', title: 'Could not update the website', body: errors.slice(0, 3).join('\n').slice(0, 500), link: '/products' })
  return { sent, errors }
}

/** Copy prices and stock from the website into this app (one-off, or after editing on the website). */
export async function pullProducts(orgId: string) {
  const db = createAdminClient()
  const { data } = await db.from('products').select('id, name, price_pence, cylinder_charge_pence, stock_qty, woo_product_id').eq('org_id', orgId).not('woo_product_id', 'is', null)
  let updated = 0
  const errors: string[] = []
  for (const p of (data ?? []) as Row[]) {
    try {
      const prod = await woo<WooProduct>('GET', `products/${p.woo_product_id}`)
      const patch: Record<string, number | null> = {}
      if (prod.type === 'variable') {
        const vars = await woo<WooVariation[]>('GET', `products/${p.woo_product_id}/variations?per_page=50`)
        const ex = vars.find((v) => !isNewCylinder(v)) ?? vars[0]
        const nw = vars.find(isNewCylinder)
        if (ex?.regular_price) patch.price_pence = pence(ex.regular_price)
        if (ex?.regular_price && nw?.regular_price) patch.cylinder_charge_pence = Math.max(0, pence(nw.regular_price) - pence(ex.regular_price))
        // Stock: the exchange variation's own count, else the product's.
        const s = ex?.manage_stock === true && ex.stock_quantity != null ? ex.stock_quantity : prod.manage_stock === true ? prod.stock_quantity : null
        if (s != null) patch.stock_qty = s
      } else {
        if (prod.regular_price) patch.price_pence = pence(prod.regular_price)
        if (prod.manage_stock === true && prod.stock_quantity != null) patch.stock_qty = prod.stock_quantity
      }
      const changed = Object.entries(patch).some(([k, v]) => (p as unknown as Record<string, unknown>)[k] !== v)
      if (changed) { await db.from('products').update(patch).eq('id', p.id); updated++ }
    } catch (e) {
      errors.push(`${p.name}: ${(e as Error).message}`)
    }
  }
  return { checked: data?.length ?? 0, updated, errors }
}

/** Move website orders to the WooCommerce bin (e.g. test orders). Needs the Read/Write key. Never throws. */
export async function trashWooOrders(wooOrderIds: number[]): Promise<{ trashed: number; errors: string[] }> {
  let trashed = 0
  const errors: string[] = []
  if (!env.wooConfigured()) return { trashed, errors: ['Website not connected'] }
  for (const id of wooOrderIds) {
    try { await woo('DELETE', `orders/${id}`); trashed++ } catch (e) { errors.push(`#${id}: ${(e as Error).message}`) }
  }
  return { trashed, errors }
}

/** Mark a website order Completed (WooCommerce then emails the customer). Never throws. */
export async function completeWooOrder(wooOrderId: number): Promise<{ ok: boolean; message: string }> {
  try {
    await woo('PUT', `orders/${wooOrderId}`, { status: 'completed' })
    return { ok: true, message: 'Completed on website' }
  } catch (e) {
    return { ok: false, message: (e as Error).message }
  }
}

/**
 * Call from a server action after an order changes. Runs after the response, so the screen never waits:
 * sends the new stock of the order's products, and marks the website order Completed when delivered here.
 * Pass productIds for products that were on the order before an edit or delete.
 */
export function syncOrderToWebsite(orgId: string, settings: OrgSettings, orderId: string, opts: { delivered?: boolean; productIds?: string[] } = {}) {
  if (!writeBackOn(settings)) return
  after(async () => {
    const db = createAdminClient()
    const { data: o } = await db.from('orders').select('woo_order_id, order_items ( product_id )').eq('org_id', orgId).eq('id', orderId).maybeSingle()
    const ids = new Set<string>(opts.productIds ?? [])
    for (const i of (o?.order_items ?? []) as { product_id: string | null }[]) if (i.product_id) ids.add(i.product_id)
    if (ids.size) await pushProducts(orgId, [...ids])
    if (opts.delivered && o?.woo_order_id) {
      const r = await completeWooOrder(o.woo_order_id)
      await db.from('order_events').insert({ org_id: orgId, order_id: orderId, type: 'note', note: r.ok ? 'Marked Completed on the website' : `Could not mark Completed on the website: ${r.message}` })
    }
  })
}

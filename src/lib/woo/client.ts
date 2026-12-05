import 'server-only'
import { env } from '@/lib/env'
import type { WooCustomer, WooOrder } from './types'

/** Minimal read-only WooCommerce REST v3 client (keys need only "Read" permission). */
async function wooGet<T>(path: string, params: Record<string, string | number> = {}): Promise<T> {
  const url = new URL(`${env.wooStoreUrl()}/wp-json/wc/v3/${path}`)
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, String(v)))
  const auth = Buffer.from(`${env.wooConsumerKey()}:${env.wooConsumerSecret()}`).toString('base64')
  const res = await fetch(url, {
    headers: { Authorization: `Basic ${auth}`, Accept: 'application/json', 'User-Agent': 'HertsGas-ERP/1.0 (+https://hertsgas-erp.vercel.app)' },
    cache: 'no-store',
    signal: AbortSignal.timeout(20000),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    if (/<html/i.test(text)) {
      const firewall = /just a moment|cloudflare|cf-chl|attention required/i.test(text)
      throw new Error(firewall
        ? `The website firewall (Cloudflare) blocked the server (${res.status}). Add a Cloudflare rule that skips security checks for /wp-json/wc/.`
        : `The website answered ${res.status} with a web page instead of data. Check the REST API keys and that the site is online.`)
    }
    if (res.status === 401) throw new Error('The website refused the REST API keys (401). Check WOO_CONSUMER_KEY and WOO_CONSUMER_SECRET in Vercel.')
    throw new Error(`WooCommerce ${res.status} on ${path}: ${text.replace(/\s+/g, ' ').slice(0, 160)}`)
  }
  return res.json() as Promise<T>
}

export async function fetchOrdersModifiedSince(sinceIso: string, maxPages = 10): Promise<WooOrder[]> {
  const out: WooOrder[] = []
  for (let page = 1; page <= maxPages; page++) {
    const batch = await wooGet<WooOrder[]>('orders', { modified_after: sinceIso, per_page: 50, page, orderby: 'modified', order: 'asc', dates_are_gmt: 'true' })
    out.push(...batch)
    if (batch.length < 50) break
  }
  return out
}

/** One page of past orders, oldest first, for the one-off history import. */
export async function fetchOrderHistoryPage(page: number, perPage = 40): Promise<{ orders: WooOrder[]; more: boolean }> {
  const orders = await wooGet<WooOrder[]>('orders', { status: 'completed,processing,on-hold,cancelled,refunded,failed', per_page: perPage, page, orderby: 'date', order: 'asc', dates_are_gmt: 'true' })
  return { orders, more: orders.length === perPage }
}

export async function fetchCustomers(maxPages = 20): Promise<WooCustomer[]> {
  const out: WooCustomer[] = []
  for (let page = 1; page <= maxPages; page++) {
    const batch = await wooGet<WooCustomer[]>('customers', { per_page: 100, page, orderby: 'registered_date', order: 'desc', role: 'all' })
    out.push(...batch)
    if (batch.length < 100) break
  }
  return out
}

export async function fetchOrder(id: number) {
  return wooGet<WooOrder>(`orders/${id}`)
}

export async function pingStore(): Promise<{ ok: boolean; message: string }> {
  try {
    await wooGet<unknown>('orders', { per_page: 1 })
    return { ok: true, message: 'Connected' }
  } catch (e) {
    return { ok: false, message: (e as Error).message }
  }
}

/**
 * Mark a website order Completed after it is delivered here (WooCommerce then emails the customer).
 * Only when WOO_WRITE_BACK=1 and the REST key has Read/Write permission. Never throws.
 */
export async function completeWooOrder(wooOrderId: number): Promise<{ ok: boolean; message: string }> {
  if (process.env.WOO_WRITE_BACK !== '1' || !env.wooConfigured()) return { ok: false, message: 'Write-back is off' }
  try {
    const auth = Buffer.from(`${env.wooConsumerKey()}:${env.wooConsumerSecret()}`).toString('base64')
    const res = await fetch(`${env.wooStoreUrl()}/wp-json/wc/v3/orders/${wooOrderId}`, {
      method: 'PUT',
      headers: { Authorization: `Basic ${auth}`, Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': 'HertsGas-ERP/1.0 (+https://hertsgas-erp.vercel.app)' },
      body: JSON.stringify({ status: 'completed' }),
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    })
    if (res.ok) return { ok: true, message: 'Completed on website' }
    return { ok: false, message: res.status === 401 || res.status === 403 ? 'The REST key needs Read/Write permission to complete website orders.' : `Website answered ${res.status}` }
  } catch (e) {
    return { ok: false, message: (e as Error).message }
  }
}

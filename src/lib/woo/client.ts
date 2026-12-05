import 'server-only'
import { env } from '@/lib/env'
import type { WooCustomer, WooOrder } from './types'

/** Minimal read-only WooCommerce REST v3 client (keys need only "Read" permission). */
async function wooGet<T>(path: string, params: Record<string, string | number> = {}): Promise<T> {
  const url = new URL(`${env.wooStoreUrl()}/wp-json/wc/v3/${path}`)
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, String(v)))
  const auth = Buffer.from(`${env.wooConsumerKey()}:${env.wooConsumerSecret()}`).toString('base64')
  const res = await fetch(url, {
    headers: { Authorization: `Basic ${auth}`, Accept: 'application/json' },
    cache: 'no-store',
    signal: AbortSignal.timeout(20000),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`WooCommerce ${res.status} on ${path}: ${text.slice(0, 200)}`)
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

import 'server-only'
import { after } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { roadMiles } from '@/lib/delivery'

type Located = { address_id?: string | null; delivery_address: { postcode?: string } | null; customer_addresses?: { lat: number | null; lng: number | null } | null }

/**
 * Road-mile estimate from the shop for each order. Addresses saved without a location
 * (older website orders) are looked up in one postcodes.io call and saved, so it only happens once.
 */
export async function milesFor<T extends Located>(orders: T[], depot: { lat: number; lng: number }): Promise<Map<T, { miles: number | null; point: { lat: number; lng: number } | null }>> {
  const missing = [...new Set(orders.filter((o) => o.customer_addresses?.lat == null && o.delivery_address?.postcode).map((o) => o.delivery_address!.postcode!.toUpperCase()))].slice(0, 100)
  const found = new Map<string, { lat: number; lng: number }>()
  if (missing.length) {
    try {
      const res = await fetch('https://api.postcodes.io/postcodes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ postcodes: missing }), signal: AbortSignal.timeout(2500) })
      const j = res.ok ? await res.json() : null
      for (const r of (j?.result ?? []) as { query: string; result: { latitude: number; longitude: number } | null }[]) if (r.result) found.set(r.query.toUpperCase(), { lat: r.result.latitude, lng: r.result.longitude })
    } catch { /* distance is a nice-to-have */ }
    const save = orders.filter((o) => o.address_id && o.customer_addresses && o.customer_addresses.lat == null && found.has(o.delivery_address?.postcode?.toUpperCase() ?? ''))
    if (save.length) after(async () => {
      const db = createAdminClient()
      for (const o of save) await db.from('customer_addresses').update(found.get(o.delivery_address!.postcode!.toUpperCase())!).eq('id', o.address_id!).is('lat', null)
    })
  }
  return new Map(orders.map((o) => {
    const a = o.customer_addresses
    const p = a?.lat != null && a.lng != null ? { lat: a.lat, lng: a.lng } : found.get(o.delivery_address?.postcode?.toUpperCase() ?? '') ?? null
    return [o, { miles: roadMiles(depot, p), point: p }]
  }))
}

/** Visit order: from the shop, always drive to the nearest remaining stop. */
export function nearestRoute<T>(stops: T[], point: (s: T) => { lat: number; lng: number } | null, start: { lat: number; lng: number }): T[] {
  const left = [...stops]
  const out: T[] = []
  let here = start
  const d = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => (a.lat - b.lat) ** 2 + ((a.lng - b.lng) * Math.cos((a.lat * Math.PI) / 180)) ** 2
  while (left.length) {
    let best = 0, bestD = Infinity
    left.forEach((s, i) => { const p = point(s); const v = p ? d(here, p) : Infinity; if (v < bestD) { bestD = v; best = i } })
    const [s] = left.splice(best, 1)
    out.push(s)
    here = point(s) ?? here
  }
  return out
}

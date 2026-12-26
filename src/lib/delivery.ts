/**
 * Delivery charge by distance from the shop, the same tiers as the website's
 * "HertsGas Delivery (road distance)" plugin: free up to 20 miles, £15 up to 25, £30 up to 35,
 * further than that the website asks the customer to call.
 * The website measures road miles; here we use straight-line miles × 1.4 (the plugin's own fallback),
 * so the charge is a suggestion the person taking the order can change.
 */
export type DeliveryRules = { free_miles: number; tier1_miles: number; tier1_pence: number; tier2_miles: number; tier2_pence: number }
export const DEFAULT_RULES: DeliveryRules = { free_miles: 20, tier1_miles: 25, tier1_pence: 1500, tier2_miles: 35, tier2_pence: 3000 }
export const ROAD_FACTOR = 1.4

type Pt = { lat: number | null | undefined; lng: number | null | undefined }
const ok = (p: Pt | null | undefined): p is { lat: number; lng: number } => p != null && typeof p.lat === 'number' && typeof p.lng === 'number'

/** Straight-line miles between two points (haversine). */
export function straightMiles(a: Pt, b: Pt): number | null {
  if (!ok(a) || !ok(b)) return null
  const r = (d: number) => (d * Math.PI) / 180
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2
  return 3958.8 * 2 * Math.asin(Math.sqrt(h))
}

/** Estimated road miles from the shop. */
export const roadMiles = (depot: Pt, to: Pt | null | undefined) => {
  const m = to ? straightMiles(depot, to) : null
  return m == null ? null : m * ROAD_FACTOR
}

export type Charge = { miles: number; pence: number; band: 'free' | 'tier1' | 'tier2' | 'too_far' }

export function deliveryCharge(miles: number | null, rules: DeliveryRules = DEFAULT_RULES): Charge | null {
  if (miles == null) return null
  if (miles <= rules.free_miles) return { miles, pence: 0, band: 'free' }
  if (miles <= rules.tier1_miles) return { miles, pence: rules.tier1_pence, band: 'tier1' }
  if (miles <= rules.tier2_miles) return { miles, pence: rules.tier2_pence, band: 'tier2' }
  return { miles, pence: rules.tier2_pence, band: 'too_far' }
}

export const rulesFrom = (settings: unknown): DeliveryRules => ({ ...DEFAULT_RULES, ...((settings as { delivery?: Partial<DeliveryRules> } | null)?.delivery ?? {}) })
export const depotFrom = (s: { depot_lat?: number; depot_lng?: number } | null | undefined) => ({ lat: s?.depot_lat ?? 51.8031, lng: s?.depot_lng ?? -0.5225 })

export const fmtMiles = (m: number | null | undefined) => (m == null ? '' : m < 10 ? `${m.toFixed(1)} mi` : `${Math.round(m)} mi`)
export const DELIVERY_LINE = 'Delivery charge'
export const isDeliveryLine = (i: { product_id?: string | null; description: string }) => !i.product_id && i.description === DELIVERY_LINE

/** Order of the day's time slots: morning, afternoon, evening, then any time ("Evening (after 5pm)" is evening, not afternoon). */
export const slotRank = (s?: string | null) => (/evening/i.test(s ?? '') ? 2 : /morning|am\b|before/i.test(s ?? '') ? 0 : /afternoon|pm\b/i.test(s ?? '') ? 1 : 3)

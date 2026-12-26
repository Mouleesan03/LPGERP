/** Normalise UK phone numbers to E.164 (+447700900123) so the same customer always matches. */
export function normalizePhone(raw: string | null | undefined): string {
  if (!raw) return ''
  let d = raw.replace(/[^\d+]/g, '')
  if (d.startsWith('00')) d = '+' + d.slice(2)
  d = d.replace(/^\+?440/, '+44') // "+44 (0)7700…"
  if (d.startsWith('+')) return d
  if (d.startsWith('44')) return '+' + d
  if (d.startsWith('0')) return '+44' + d.slice(1)
  return d ? '+44' + d : ''
}

/** Digits for a wa.me link: UK numbers become 44…, others are left as typed. */
export function waNumber(phone: string) {
  const d = phone.replace(/\D/g, '').replace(/^(00)?440?/, '44')
  if (d.startsWith('44')) return d
  if (d.startsWith('0')) return `44${d.slice(1)}`
  return d
}

/** WhatsApp chat with an optional ready-made message. */
export const waLink = (phone: string, text = '') => `https://wa.me/${waNumber(phone)}${text ? `?text=${encodeURIComponent(text)}` : ''}`

type Addr = { line1?: string; line2?: string; town?: string; postcode?: string }
const addrText = (a: Addr) => [a.line1, a.line2, a.town, a.postcode].filter(Boolean).join(', ')

/** Google Maps directions to one address (opens the Maps app on phones). */
export const mapsLink = (a: Addr) => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(addrText(a))}&travelmode=driving`

/** Waze directions: exact pin when we know it, otherwise the address (Waze finds UK postcodes). */
export const wazeLink = (a: Addr, p?: { lat: number; lng: number } | null) =>
  p ? `https://waze.com/ul?ll=${p.lat},${p.lng}&navigate=yes` : `https://waze.com/ul?q=${encodeURIComponent(addrText(a))}&navigate=yes`

export type MapApp = 'google' | 'waze'
/** Cookie that remembers the driver's sat nav app on their phone. */
export const MAP_COOKIE = 'hg_map'
/** Sat nav link in the app the driver picked. */
export const navLink = (app: MapApp, a: Addr, p?: { lat: number; lng: number } | null) => (app === 'waze' ? wazeLink(a, p) : mapsLink(a))

/**
 * One Google Maps route through several stops, from the depot and back. Google allows about 9 stops
 * in between, so longer runs are split into legs (each leg starts where the last ended).
 */
export function routeLinks(depot: string, stops: Addr[], per = 9): string[] {
  const out: string[] = []
  for (let i = 0; i < stops.length; i += per) {
    const leg = stops.slice(i, i + per)
    const origin = i === 0 ? depot : addrText(stops[i - 1])
    const last = i + per >= stops.length
    const destination = last ? depot : addrText(leg[leg.length - 1])
    const way = (last ? leg : leg.slice(0, -1)).map(addrText)
    out.push(`https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(origin)}&destination=${encodeURIComponent(destination)}${way.length ? `&waypoints=${encodeURIComponent(way.join('|'))}` : ''}&travelmode=driving`)
  }
  return out
}

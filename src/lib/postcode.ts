import 'server-only'

const UK_POSTCODE = /^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i

export const formatPostcode = (raw: string) => {
  const c = raw.replace(/\s+/g, '').toUpperCase()
  return c.length > 3 ? `${c.slice(0, -3)} ${c.slice(-3)}` : c
}
export const isUkPostcode = (raw: string) => UK_POSTCODE.test(raw.trim())

/** Free UK postcode → lat/lng + town via postcodes.io (no API key). Never throws. */
export async function lookupPostcode(raw: string): Promise<{ lat: number; lng: number; town: string; county: string } | null> {
  if (!isUkPostcode(raw)) return null
  try {
    const res = await fetch(`https://api.postcodes.io/postcodes/${encodeURIComponent(raw.replace(/\s+/g, ''))}`, {
      signal: AbortSignal.timeout(2500),
      next: { revalidate: 60 * 60 * 24 * 30 },
    })
    if (!res.ok) return null
    const { result } = await res.json()
    if (!result) return null
    return { lat: result.latitude, lng: result.longitude, town: result.admin_district ?? '', county: result.admin_county ?? result.region ?? '' }
  } catch {
    return null
  }
}

import 'server-only'
import sharp from 'sharp'
import { isDemo } from '@/lib/demo/flag'

/** One product as the public WooCommerce Store API lists it (no API keys needed). */
export type StoreProduct = { id: number; name: string; short_description: string; description: string; images: { src: string }[]; variations?: { id: number }[] }

/** A single https web address, or '' when not set. Anything else (e.g. several pasted lines) is treated as invalid. */
export function isWebAddress(v: string) {
  return /^https?:\/\/[^\s/]+(\/[^\s]*)?$/i.test(v)
}

export function storeUrl() {
  const url = (process.env.WOO_STORE_URL || (isDemo() ? 'https://hertsgas.co.uk' : '')).trim()
  return url.replace(/\/+$/, '')
}

export async function fetchStoreProducts(base: string): Promise<StoreProduct[]> {
  const out: StoreProduct[] = []
  for (let page = 1; page <= 5; page++) {
    const res = await fetch(`${base}/wp-json/wc/store/v1/products?per_page=100&page=${page}`, { cache: 'no-store', signal: AbortSignal.timeout(20000), headers: { Accept: 'application/json', 'User-Agent': 'HertsGas-ERP/1.0 (+https://hertsgas-erp.vercel.app)' } })
    if (!res.ok) throw new Error(`Website returned ${res.status}`)
    const batch = (await res.json()) as StoreProduct[]
    out.push(...batch)
    if (batch.length < 100) break
  }
  return out
}

/** Website HTML blurb → one plain sentence or two for the product card and invoice. */
export function plainDescription(html: string) {
  const text = html.replace(/<[^>]+>/g, ' ').replace(/&#8211;|&ndash;/g, '–').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/&#\d+;/g, '').replace(/\s+/g, ' ').trim()
  if (/^choose your cylinder option/i.test(text)) return 'Refill delivered to your door. Exchange your empty cylinder, or add a new cylinder (+£50).'
  return text.replace(/\s*Features\b.*$/, '').slice(0, 400)
}

/** Download a website photo and squeeze it to a 480px WebP (~5–10 KB). Only from the store's own host. */
export async function compressedPhoto(src: string, base: string): Promise<Buffer> {
  const u = new URL(src)
  if (u.protocol !== 'https:' || u.host !== new URL(base).host) throw new Error('Photo is not on the store website')
  const res = await fetch(u, { signal: AbortSignal.timeout(20000) })
  if (!res.ok) throw new Error(`Photo download failed (${res.status})`)
  const input = Buffer.from(await res.arrayBuffer())
  if (input.length > 15 * 1024 * 1024) throw new Error('Photo too large')
  return sharp(input).rotate().resize(480, 480, { fit: 'contain', background: '#ffffff' }).flatten({ background: '#ffffff' }).webp({ quality: 78, effort: 5 }).toBuffer()
}

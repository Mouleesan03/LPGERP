'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireAdmin } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { toPence } from '@/lib/money'
import { pullProducts, pushProducts, writeBackOn } from '@/lib/woo/write'
import { env } from '@/lib/env'
import { compressedPhoto, fetchStoreProducts, isWebAddress, plainDescription, storeUrl } from '@/lib/woo/catalog'

const money = z.string().trim().regex(/^£?\d{1,5}(\.\d{1,2})?$/, 'Enter a price like 73.00').transform(toPence)
const ids = z.string().trim().max(400).transform((s) => s.split(/[\s,]+/).filter(Boolean).map(Number)).pipe(z.array(z.number().int().positive()).max(40))

const productSchema = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(2).max(120),
  sku: z.string().trim().max(60).default(''),
  category: z.enum(['propane', 'butane', 'bbq_patio', 'forklift', 'accessory']),
  size_kg: z.string().trim().max(8).transform((s) => (s ? Number(s) : null)).pipe(z.number().positive().max(999).nullable()),
  price: money,
  cylinder_charge: money,
  cost: money,
  vat_rate: z.coerce.number().refine((v) => [0, 5, 20].includes(v), 'VAT must be 0, 5 or 20'),
  woo_product_id: z.string().trim().max(20).transform((s) => (s ? Number(s) : null)).pipe(z.number().int().positive().nullable()),
  woo_variation_ids: ids,
  description: z.string().trim().max(600).default(''),
  stock: z.string().trim().max(6).transform((v) => (v === '' ? null : Number(v))).pipe(z.number().int('Stock must be a whole number').min(-99999, 'Stock is too low').max(99999).nullable()),
  low_stock_at: z.coerce.number().int().min(0).max(9999),
  active: z.boolean(),
})

export type ProductState = { ok?: boolean; error?: string; id?: string } | undefined

export async function saveProduct(_prev: ProductState, form: FormData): Promise<ProductState> {
  const member = await requireAdmin()
  const g = (k: string) => String(form.get(k) ?? '')
  const p = productSchema.safeParse({
    id: g('id') || undefined, name: g('name'), sku: g('sku'), category: g('category'), size_kg: g('size_kg'), price: g('price'),
    cylinder_charge: g('cylinder_charge') || '0', cost: g('cost') || '0', vat_rate: g('vat_rate'), woo_product_id: g('woo_product_id'), woo_variation_ids: g('woo_variation_ids'),
    description: g('description'), stock: g('stock'), low_stock_at: g('low_stock_at') || '5', active: form.get('active') === 'on',
  })
  if (!p.success) return { error: p.error.issues[0]?.message ?? 'Check the fields' }
  const d = p.data
  // Orders change the stock while this popup is open: only write it when the person changed the number.
  const stockTouched = !d.id || g('stock') !== g('stock_was')
  const row = {
    name: d.name, sku: d.sku, category: d.category, size_kg: d.size_kg, is_cylinder: d.category !== 'accessory',
    price_pence: d.price, cost_pence: d.cost, cylinder_charge_pence: d.category === 'accessory' ? 0 : d.cylinder_charge, vat_rate: d.vat_rate,
    woo_product_id: d.woo_product_id, woo_variation_ids: d.woo_variation_ids, description: d.description, active: d.active,
    ...(stockTouched ? { stock_qty: d.stock } : {}), low_stock_at: d.low_stock_at,
  }
  const supabase = await createClient()
  let id = d.id
  if (id) {
    const { error } = await supabase.from('products').update(row).eq('org_id', member.org.id).eq('id', id)
    if (error) return { error: 'Could not save the product.' }
  } else {
    const { data, error } = await supabase.from('products').insert({ ...row, org_id: member.org.id, sort_order: 999 }).select('id').single()
    if (error || !data) return { error: 'Could not save the product.' }
    id = data.id as string
  }
  revalidatePath('/products')
  revalidatePath('/orders/new')
  if (d.woo_product_id && writeBackOn(member.org.settings)) {
    const r = await pushProducts(member.org.id, [id])
    if (r.errors.length) return { ok: true, id, error: `Saved here, but the website was not updated: ${r.errors[0]}` }
  }
  return { ok: true, id }
}

const IMAGE_TYPES = new Map([['image/webp', 'webp'], ['image/jpeg', 'jpg'], ['image/png', 'png']])
const MAX_IMAGE_BYTES = 2 * 1024 * 1024

export type ImageState = { ok?: boolean; error?: string; url?: string | null } | undefined

/** Save a product photo. The browser shrinks it to WebP first, so uploads stay small and fast. */
export async function uploadProductImage(form: FormData): Promise<ImageState> {
  const member = await requireAdmin()
  const id = z.uuid().safeParse(form.get('id'))
  const file = form.get('image')
  if (!id.success || !(file instanceof File)) return { error: 'Choose an image.' }
  const ext = IMAGE_TYPES.get(file.type)
  if (!ext) return { error: 'Use a JPG, PNG or WebP image.' }
  if (file.size > MAX_IMAGE_BYTES) return { error: 'Image is too large (2 MB max).' }

  const supabase = await createClient()
  const { data: product } = await supabase.from('products').select('id, image_url').eq('org_id', member.org.id).eq('id', id.data).maybeSingle()
  if (!product) return { error: 'Product not found.' }

  let url: string
  const { isDemo } = await import('@/lib/demo/flag')
  if (isDemo()) {
    // Demo mode has no file storage: keep the (already small) image inline.
    url = `data:${file.type};base64,${Buffer.from(await file.arrayBuffer()).toString('base64')}`
  } else {
    const path = `${member.org.id}/${id.data}-${Date.now()}.${ext}`
    const { error } = await supabase.storage.from('product-images').upload(path, file, { contentType: file.type, cacheControl: '31536000', upsert: false })
    if (error) return { error: 'Upload failed. Please try again.' }
    url = supabase.storage.from('product-images').getPublicUrl(path).data.publicUrl
  }
  const { error: saveErr } = await supabase.from('products').update({ image_url: url }).eq('org_id', member.org.id).eq('id', id.data)
  if (saveErr) return { error: 'The photo could not be saved. Try again.' }
  if (!isDemo()) await removeStoredImage(supabase, product.image_url)
  revalidatePath('/products')
  revalidatePath('/orders/new')
  return { ok: true, url }
}

export async function removeProductImage(id: string): Promise<ImageState> {
  const member = await requireAdmin()
  const pid = z.uuid().parse(id)
  const supabase = await createClient()
  const { data: product } = await supabase.from('products').select('image_url').eq('org_id', member.org.id).eq('id', pid).maybeSingle()
  if (!product) return { error: 'Product not found.' }
  await supabase.from('products').update({ image_url: null }).eq('org_id', member.org.id).eq('id', pid)
  const { isDemo } = await import('@/lib/demo/flag')
  if (!isDemo()) await removeStoredImage(supabase, product.image_url)
  revalidatePath('/products')
  revalidatePath('/orders/new')
  return { ok: true, url: null }
}

async function removeStoredImage(supabase: Awaited<ReturnType<typeof createClient>>, url: string | null) {
  const marker = '/product-images/'
  if (!url || !url.includes(marker)) return
  await supabase.storage.from('product-images').remove([url.slice(url.indexOf(marker) + marker.length)])
}

export type ImportState = { ok?: boolean; error?: string; photos?: number; descriptions?: number; missing?: string[] } | undefined

/**
 * Pull product photos and descriptions from the website (public Store API, no keys), shrink each
 * photo to a 480px WebP and save it. Matches on the WooCommerce product / variation IDs.
 */
export async function importWebsiteProducts(replace: boolean): Promise<ImportState> {
  const member = await requireAdmin()
  const base = storeUrl()
  if (!base) return { error: 'Add WOO_STORE_URL first (Settings → Website).' }
  if (!isWebAddress(base)) return { error: 'WOO_STORE_URL in Vercel is not one web address. Set it to just https://hertsgas.co.uk and redeploy.' }
  let store
  try { store = await fetchStoreProducts(base) } catch (e) { console.error('Website import failed', e); const m = e instanceof Error ? e.message : ''
    const why = /^Website returned (\d{3})$/.test(m) ? ` (${m}${/^Website returned (403|429|503)$/.test(m) ? ', the website firewall may be blocking the server' : ''})` : e instanceof Error && e.name === 'TimeoutError' ? ' (it took too long to answer)' : ''
    return { error: `Could not read the website${why}. Check it is online and try again.` } }

  const supabase = await createClient()
  const { data } = await supabase.from('products').select('id, name, image_url, description, woo_product_id, woo_variation_ids').eq('org_id', member.org.id)
  const { isDemo } = await import('@/lib/demo/flag')
  let photos = 0, descriptions = 0
  const missing: string[] = []
  for (const p of (data ?? []) as { id: string; name: string; image_url: string | null; description: string | null; woo_product_id: number | null; woo_variation_ids: number[] }[]) {
    const w = store.find((s) => s.id === p.woo_product_id || s.variations?.some((v) => p.woo_variation_ids?.includes(v.id)))
    if (!w) { if (!p.image_url) missing.push(p.name); continue }
    const patch: Record<string, unknown> = {}
    const desc = plainDescription(w.short_description || w.description || '')
    if (desc && (!p.description || replace)) { patch.description = desc; descriptions++ }
    if (w.images[0]?.src && (!p.image_url || replace)) {
      try {
        const webp = await compressedPhoto(w.images[0].src, base)
        if (isDemo()) {
          patch.image_url = `data:image/webp;base64,${webp.toString('base64')}`
        } else {
          const path = `${member.org.id}/${p.id}-${Date.now()}.webp`
          const { error } = await supabase.storage.from('product-images').upload(path, webp, { contentType: 'image/webp', cacheControl: '31536000' })
          if (error) throw error
          patch.image_url = supabase.storage.from('product-images').getPublicUrl(path).data.publicUrl
          await removeStoredImage(supabase, p.image_url)
        }
        photos++
      } catch { missing.push(p.name) }
    }
    if (Object.keys(patch).length) await supabase.from('products').update(patch).eq('org_id', member.org.id).eq('id', p.id)
  }
  revalidatePath('/products')
  revalidatePath('/orders/new')
  return { ok: true, photos, descriptions, missing }
}

export type StockSyncState = { ok?: boolean; message?: string } | undefined

/** Copy prices and stock from the website into this app. */
export async function pullFromWebsite(): Promise<StockSyncState> {
  const member = await requireAdmin()
  if (!env.wooConfigured()) return { ok: false, message: 'Add the WooCommerce keys first.' }
  const r = await pullProducts(member.org.id)
  revalidatePath('/products')
  return { ok: !r.errors.length, message: `Checked ${r.checked} linked products: ${r.updated} updated from the website.${r.errors.length ? ` Problems: ${r.errors.slice(0, 2).join('; ')}` : ''}` }
}

/** Send every linked product's price and stock to the website. */
export async function pushToWebsite(): Promise<StockSyncState> {
  const member = await requireAdmin()
  if (!writeBackOn(member.org.settings)) return { ok: false, message: 'Turn on "Update the website from here" in Settings → Website first.' }
  const r = await pushProducts(member.org.id)
  return { ok: !r.errors.length, message: `Sent ${r.sent} products to the website.${r.errors.length ? ` Problems: ${r.errors.slice(0, 2).join('; ')}` : ''}` }
}

'use client'
/* eslint-disable @next/next/no-img-element -- local preview of a picked photo */
import { useRef, useState, useTransition } from 'react'
import { unstable_rethrow, useRouter } from 'next/navigation'
import { Icon } from '@/components/ui/icon'
import { Modal } from '@/components/ui/modal'
import { ProductThumb } from '@/components/ui/product-thumb'
import { importWebsiteProducts, pullFromWebsite, pushToWebsite, removeProductImage, saveProduct, uploadProductImage, type ImportState, type StockSyncState } from './actions'

export type P = { id?: string; name: string; sku: string; category: string; size_kg: number | null; price_pence: number; cost_pence?: number; cylinder_charge_pence: number; vat_rate: number; woo_product_id: number | null; woo_variation_ids: number[]; active: boolean; image_url: string | null; description?: string | null; stock_qty?: number | null; low_stock_at?: number }
const pounds = (p: number) => (p / 100).toFixed(2)
const gbp = (p: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(p / 100)
const CATS: [string, string][] = [['propane', 'Propane'], ['butane', 'Butane'], ['bbq_patio', 'BBQ & Patio'], ['forklift', 'Forklift'], ['accessory', 'Part']]

export function ProductRow({ p, canEdit }: { p: P; canEdit: boolean }) {
  const [open, setOpen] = useState(false)
  const linked = p.woo_product_id || p.woo_variation_ids.length
  return (
    <li className="border-b border-[#F1F1F2] last:border-0">
      <div className="flex items-center gap-3 px-4 md:px-5 py-3">
        <ProductThumb p={p} size={52} />
        <span className="flex-1 min-w-0">
          <span className={`block font-medium leading-snug ${p.active ? '' : 'text-[#A3A3A3] line-through'}`}>{p.name}</span>
          <span className="block cap truncate"><span className="hidden sm:inline">{p.sku || 'no SKU'} · VAT {Number(p.vat_rate)}%{p.cylinder_charge_pence ? ` · new +${gbp(p.cylinder_charge_pence)}` : ''}</span>{!linked ? <span className="sm:hidden text-[#B54708] inline-flex items-center gap-1"><Icon name="globe" size={12} />not linked</span> : null}{!p.active ? <span> · off sale</span> : null}</span>
        </span>
        <span className="src hidden sm:inline-flex" style={linked ? { background: '#F4EBFF', color: '#6941C6' } : { background: '#FFFAEB', color: '#B54708' }}>{linked ? 'WEB LINKED' : 'NOT LINKED'}</span>
        {p.stock_qty != null ? <span className="src num" title="In stock" style={p.stock_qty <= 0 ? { background: '#FEF3F2', color: '#B42318' } : p.stock_qty <= (p.low_stock_at ?? 5) ? { background: '#FFFAEB', color: '#B54708' } : { background: '#ECFDF3', color: '#067647' }}>{p.stock_qty <= 0 ? 'OUT' : `${p.stock_qty} left`}</span> : null}
        <span className="num font-semibold text-right whitespace-nowrap">{gbp(p.price_pence)}</span>
        {canEdit ? <button type="button" className="btn2 !h-10 !w-10 sm:!w-auto !px-0 sm:!px-3.5 text-sm" aria-label={`Edit ${p.name}`} onClick={() => setOpen(true)}><Icon name="pen" size={17} /><span className="hidden sm:inline">Edit</span></button> : null}
      </div>
      {canEdit ? <ProductModal open={open} onClose={() => setOpen(false)} p={p} /> : null}
    </li>
  )
}

export function AddProduct() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className="btn" onClick={() => setOpen(true)}><Icon name="plus" size={18} /><span className="lbl-long">Add product</span><span className="lbl-short">Add</span></button>
      <ProductModal open={open} onClose={() => setOpen(false)} />
    </>
  )
}

/** Shrink a photo in the browser to ≤800px before upload (WebP, or JPEG where the browser cannot make WebP, e.g. iPhone): fast on 4G and cheap to store. */
async function toWebp(file: File): Promise<File> {
  const bmp = await createImageBitmap(file)
  const scale = Math.min(1, 800 / Math.max(bmp.width, bmp.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bmp.width * scale)
  canvas.height = Math.round(bmp.height * scale)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height) // JPEG has no transparency
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height)
  const make = (type: string) => new Promise<Blob | null>((r) => canvas.toBlob(r, type, 0.85))
  let blob = await make('image/webp')
  if (blob?.type !== 'image/webp') blob = await make('image/jpeg')
  if (!blob) return file
  return new File([blob], file.name.replace(/\.\w+$/, '') + (blob.type === 'image/webp' ? '.webp' : '.jpg'), { type: blob.type })
}

function ProductModal({ open, onClose, p }: { open: boolean; onClose: () => void; p?: P }) {
  const router = useRouter()
  const formId = `product-${p?.id ?? 'new'}`
  const [cat, setCat] = useState(p?.category ?? 'propane')
  const [image, setImage] = useState<{ file: File; url: string } | null>(null)
  const [removeImage, setRemoveImage] = useState(false)
  const [error, setError] = useState('')
  const [savedId, setSavedId] = useState('') // a new product that saved but whose photo or website update failed: retry updates it
  const [pending, start] = useTransition()
  const fileRef = useRef<HTMLInputElement>(null)
  const isPart = cat === 'accessory'
  const shownImage = image?.url ?? (removeImage ? null : p?.image_url ?? null)

  const reset = () => { setImage(null); setRemoveImage(false); setError(''); setSavedId(''); setCat(p?.category ?? 'propane') }
  const close = () => { if (!pending) { reset(); onClose() } }

  const pick = async (f: File | undefined) => {
    if (!f) return
    if (!/^image\/(png|jpe?g|webp|heic|heif)$/.test(f.type)) { setError('Use a JPG, PNG or WebP photo.'); return }
    setError('')
    try {
      const small = await toWebp(f)
      setImage({ file: small, url: URL.createObjectURL(small) })
      setRemoveImage(false)
    } catch { setError('Could not read that photo. Try another one.') }
  }

  const submit = (form: FormData) => start(async () => { try { await save(form) } catch (e) { unstable_rethrow(e); setError('No connection. Try again.') } })
  const save = async (form: FormData) => {
    setError('')
    const r = await saveProduct(undefined, form)
    if (!r?.ok || !r.id) { setError(r?.error ?? 'Could not save the product.'); return }
    setSavedId(r.id)
    if (image) {
      const fd = new FormData(); fd.set('id', r.id); fd.set('image', image.file)
      const up = await uploadProductImage(fd)
      if (up?.error) { setError(`Saved, but the photo failed: ${up.error}`); return }
    } else if (removeImage && p?.id) {
      await removeProductImage(p.id)
    }
    if (r.error) { setError(r.error); router.refresh(); return } // saved here, website update failed
    reset(); onClose(); router.refresh()
  }

  return (
    <Modal open={open} onClose={close} size="lg" title={p ? 'Edit product' : 'New product'} subtitle={p ? p.name : 'Prices include VAT'}
      footer={<>
        {error ? <span role="alert" className="text-sm text-[#B42318] w-full md:w-auto md:flex-1">{error}</span> : <span className="cap hidden md:block flex-1">Changes show on new orders straight away.</span>}
        <button type="button" className="btn2 flex-1 md:flex-none" onClick={close} disabled={pending}>Cancel</button>
        <button form={formId} className="btn flex-1 md:flex-none md:min-w-[140px]" disabled={pending}>{pending ? 'Saving…' : p ? 'Save changes' : 'Add product'}</button>
      </>}>
      <form id={formId} onSubmit={(e) => { e.preventDefault(); submit(new FormData(e.currentTarget)) }} className="grid grid-cols-[minmax(0,1fr)] gap-5 md:grid-cols-[200px_minmax(0,1fr)]">
        {p?.id || savedId ? <input type="hidden" name="id" value={p?.id ?? savedId} /> : null}
        {p?.id ? <input type="hidden" name="stock_was" value={p.stock_qty ?? ''} /> : null}
        <input type="hidden" name="category" value={cat} />

        {/* Photo */}
        <div className="flex md:flex-col gap-3 items-center md:items-stretch">
          <button type="button" onClick={() => fileRef.current?.click()} className="relative group w-28 h-28 md:w-full md:h-auto md:aspect-square rounded-[20px] border border-dashed border-[#D4D4D4] bg-[#FAFAFA] flex items-center justify-center overflow-hidden flex-none hover:border-[#C2410C]" aria-label={shownImage ? 'Change photo' : 'Add photo'}>
            {shownImage
              ? <img src={shownImage} alt="" className="w-full h-full object-contain bg-white" />
              : <ProductThumb p={{ name: '', category: cat, size_kg: null, image_url: null }} size={96} rounded={18} />}
            <span className="absolute inset-x-2 bottom-2 rounded-xl glass text-[12px] font-semibold py-1.5 text-center opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-visible:opacity-100 transition">{shownImage ? 'Change photo' : 'Add photo'}</span>
          </button>
          <div className="flex-1 md:flex-none">
            <p className="cap">JPG, PNG or WebP. We shrink it automatically.</p>
            {shownImage ? <button type="button" className="text-sm font-semibold text-[#B42318] mt-1.5 min-h-[36px]" onClick={() => { setImage(null); setRemoveImage(true) }}>Remove photo</button> : null}
          </div>
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/heic" className="sr-only" tabIndex={-1} onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = '' }} />
        </div>

        {/* Details */}
        <div className="grid gap-3 grid-cols-[minmax(0,1fr)] sm:grid-cols-2 content-start min-w-0">
          <div className="sm:col-span-2">
            <span className="lbl">Type</span>
            <div className="seg w-full !grid grid-cols-3 sm:!flex [&>*]:justify-center sm:[&>*]:flex-1" role="radiogroup" aria-label="Product type">
              {CATS.map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={cat === v} onClick={() => setCat(v)}>{l}</button>)}
            </div>
          </div>
          <label className="sm:col-span-2"><span className="lbl">Name</span><input className="inp" name="name" defaultValue={p?.name} required placeholder="e.g. 19kg Propane" /></label>
          <label className="sm:col-span-2"><span className="lbl">Description <span className="font-normal text-[#A3A3A3]">(shows on invoices)</span></span><textarea className="inp !h-auto py-2.5 min-h-[76px] resize-y" name="description" rows={2} maxLength={600} defaultValue={p?.description ?? ''} placeholder="e.g. Refill delivered to your door. Exchange your empty cylinder." /></label>
          <label><span className="lbl">Price inc. VAT (£)</span><input className="inp num" name="price" inputMode="decimal" defaultValue={p ? pounds(p.price_pence) : ''} required placeholder="73.00" /></label>
          <label><span className="lbl">Cost ex. VAT (£) <span className="font-normal text-[#A3A3A3]">(for profit)</span></span><input className="inp num" name="cost" inputMode="decimal" defaultValue={p?.cost_pence ? pounds(p.cost_pence) : ''} placeholder="35.00" /></label>
          {!isPart
            ? <label><span className="lbl">Size (kg)</span><input className="inp num" name="size_kg" inputMode="decimal" defaultValue={p?.size_kg ?? ''} placeholder="19" /></label>
            : <input type="hidden" name="size_kg" value="" />}
          {!isPart
            ? <label><span className="lbl">New cylinder charge (£)</span><input className="inp num" name="cylinder_charge" inputMode="decimal" defaultValue={p ? pounds(p.cylinder_charge_pence) : '50.00'} /></label>
            : <input type="hidden" name="cylinder_charge" value="0" />}
          <label><span className="lbl">VAT</span>
            <select key={isPart ? 'part' : 'gas'} className="inp" name="vat_rate" defaultValue={String(p?.vat_rate ?? (isPart ? 20 : 5))}>
              <option value="5">5% (domestic fuel)</option><option value="20">20% (standard)</option><option value="0">0%</option>
            </select>
          </label>
          <label><span className="lbl">SKU</span><input className="inp" name="sku" defaultValue={p?.sku} placeholder="HG-PROPANE-19KG" /></label>
          <label><span className="lbl">In stock <span className="font-normal text-[#A3A3A3]">(blank = not counted)</span></span><input className="inp num" name="stock" inputMode="numeric" defaultValue={p?.stock_qty ?? ''} placeholder="e.g. 40" /></label>
          <label><span className="lbl">Warn when stock is at</span><input className="inp num" name="low_stock_at" inputMode="numeric" defaultValue={p?.low_stock_at ?? 5} /></label>
          <p className="sm:col-span-2 cap -mt-1">Stock goes down when an order is placed and back up if it is cancelled. With website updates on, the website gets the same number.</p>

          <div className="sm:col-span-2 mt-2 pt-4 border-t border-[#F1F1F2]">
            <div className="flex items-center gap-2 mb-2"><Icon name="globe" size={16} className="text-[#6941C6]" /><span className="text-sm font-semibold">Website link</span></div>
            <p className="cap mb-3">Matches website orders to this product. Find the IDs in WooCommerce → Products (hover a product).</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <label><span className="lbl">WooCommerce product ID</span><input className="inp num" name="woo_product_id" inputMode="numeric" defaultValue={p?.woo_product_id ?? ''} /></label>
              <label><span className="lbl">Variation IDs</span><input className="inp num" name="woo_variation_ids" defaultValue={p?.woo_variation_ids.join(', ')} placeholder="1201, 1202" /></label>
            </div>
          </div>
          <label className="sm:col-span-2 flex items-center justify-between gap-3 p-3 rounded-2xl bg-[#FAFAFA] border border-[#F1F1F2] cursor-pointer">
            <span><span className="block text-sm font-semibold">On sale</span><span className="cap">Turn off to hide it from new orders.</span></span>
            <input type="checkbox" name="active" defaultChecked={p?.active ?? true} className="w-5 h-5 accent-[#C2410C]" />
          </label>
        </div>
      </form>
    </Modal>
  )
}

export function ImportFromWebsite() {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [replace, setReplace] = useState(false)
  const [res, setRes] = useState<ImportState>()
  const [pending, start] = useTransition()
  const close = () => { if (!pending) { setOpen(false); setRes(undefined) } }
  const run = () => start(async () => { const r = await importWebsiteProducts(replace); setRes(r); if (r?.ok) router.refresh() })
  return (
    <>
      <button type="button" className="btn2 max-sm:!w-11 max-sm:!px-0" onClick={() => setOpen(true)} aria-label="Get photos from website"><Icon name="globe" size={18} /><span className="hidden sm:inline">From website</span></button>
      <Modal open={open} onClose={close} size="sm" title="Website" subtitle="hertsgas.co.uk"
        footer={res?.ok
          ? <button type="button" className="btn flex-1" onClick={close}>Done</button>
          : <><button type="button" className="btn2 flex-1" onClick={close} disabled={pending}>Cancel</button><button type="button" className="btn flex-1" onClick={run} disabled={pending}>{pending ? 'Getting photos…' : 'Get photos'}</button></>}>
        {res?.ok ? (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-3 p-3 rounded-2xl bg-[#ECFDF3] text-[#067647]"><Icon name="check" size={20} /><span className="text-sm font-semibold">{res.photos} photo{res.photos === 1 ? '' : 's'} and {res.descriptions} description{res.descriptions === 1 ? '' : 's'} updated</span></div>
            {res.missing?.length ? <p className="cap">Not found on the website (link the WooCommerce ID first): {res.missing.join(', ')}</p> : null}
          </div>
        ) : (
          <div className="flex flex-col gap-3 text-sm text-[#525252]">
            <p>Copies each product&apos;s photo and short description from the website, matched by the WooCommerce product ID. Photos are shrunk to small WebP files so pages stay fast on 4G.</p>
            <label className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-[#FAFAFA] border border-[#F1F1F2] cursor-pointer">
              <span><span className="block font-semibold text-ink">Replace existing photos</span><span className="cap">Off: only fill products with no photo.</span></span>
              <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} className="w-5 h-5 accent-[#C2410C]" />
            </label>
            {res?.error ? <p role="alert" className="text-[#B42318]">{res.error}</p> : null}
            <StockSync />
          </div>
        )}
      </Modal>
    </>
  )
}

/** Prices and stock: copy from the website once, then this app is in charge and sends its numbers back. */
function StockSync() {
  const router = useRouter()
  const [res, setRes] = useState<StockSyncState>()
  const [pending, start] = useTransition()
  const run = (fn: () => Promise<StockSyncState>) => start(async () => { const r = await fn(); setRes(r); router.refresh() })
  return (
    <div className="mt-2 pt-3 border-t border-[#F1F1F2] flex flex-col gap-2">
      <span className="font-semibold text-ink">Prices & stock</span>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="btn2 text-sm" disabled={pending} onClick={() => run(pullFromWebsite)}><Icon name="download" size={16} />Get from website</button>
        <button type="button" className="btn2 text-sm" disabled={pending} onClick={() => run(pushToWebsite)}><Icon name="sync" size={16} className={pending ? 'animate-spin' : ''} />Send to website</button>
      </div>
      {res?.message ? <p role="status" className={`text-[13px] ${res.ok ? 'text-[#067647]' : 'text-[#B42318]'}`}>{res.message}</p> : <p className="cap">Get: copy website prices and stock here (do this once, after importing orders). Send: put this app&apos;s prices and stock on the website.</p>}
    </div>
  )
}

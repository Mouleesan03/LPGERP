'use client'
import { useActionState, useState } from 'react'
import { Icon } from '@/components/ui/icon'
import { Modal } from '@/components/ui/modal'
import { ProductThumb } from '@/components/ui/product-thumb'
import { PriceEdit } from '@/components/ui/price-edit'
import { updateOrderItems, type ItemsState } from './actions'

export type EditProduct = { id: string; name: string; category: string; size_kg: number | null; is_cylinder: boolean; price_pence: number; cylinder_charge_pence: number; image_url: string | null }
type Row = { key: string; productId: string | null; label: string; qty: number; cylinder: 'exchange' | 'new' | null; price: number | null } // price: this order's price each (null = normal)

const gbp = (p: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(p / 100)

/** Change products and quantities before the order goes out. Unlinked website items get a product picker. */
export function EditItemsButton({ orderId, items, products }: {
  orderId: string
  items: { id: string; product_id: string | null; description: string; quantity: number; cylinder_option: string | null; unit_price_pence: number; cylinder_charge_pence: number }[]
  products: EditProduct[]
}) {
  const normalOf = (productId: string | null, cylinder: Row['cylinder']) => { const p = productId ? products.find((x) => x.id === productId) : null; return p ? p.price_pence + (cylinder === 'new' ? p.cylinder_charge_pence : 0) : 0 }
  // Keep the price the order already has (website or agreed price) unless it is the normal price.
  const start = (): Row[] => items.map((i) => {
    const cylinder = (i.cylinder_option as Row['cylinder']) ?? null
    const was = i.unit_price_pence + i.cylinder_charge_pence
    return { key: i.id, productId: i.product_id, label: i.description, qty: i.quantity, cylinder, price: i.product_id && was !== normalOf(i.product_id, cylinder) ? was : null }
  })
  const [open, setOpen] = useState(false)
  const [rows, setRows] = useState<Row[]>(start)
  const [adding, setAdding] = useState('')
  const [state, action, pending] = useActionState<ItemsState, FormData>(async (prev, fd) => {
    const r = await updateOrderItems(prev, fd)
    if (r?.ok) setOpen(false)
    return r
  }, undefined)
  const byId = new Map(products.map((p) => [p.id, p]))
  const total = rows.reduce((a, r) => a + (r.productId ? (r.price ?? normalOf(r.productId, r.cylinder)) * r.qty : 0), 0)
  const unlinked = rows.some((r) => !r.productId)
  const patch = (key: string, p: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r)))
  const add = (id: string) => {
    const p = byId.get(id); if (!p) return
    setRows((rs) => rs.some((r) => r.productId === id) ? rs.map((r) => (r.productId === id ? { ...r, qty: Math.min(50, r.qty + 1) } : r)) : [...rs, { key: `n-${id}`, productId: id, label: p.name, qty: 1, cylinder: p.is_cylinder ? 'exchange' : null, price: null }])
    setAdding('')
  }
  const payload = JSON.stringify(rows.filter((r) => r.productId).map((r) => ({ productId: r.productId, qty: r.qty, cylinder: byId.get(r.productId!)?.is_cylinder ? r.cylinder ?? 'exchange' : null, price: r.price })))

  return (
    <>
      <button type="button" onClick={() => { setRows(start()); setOpen(true) }} className="text-sm font-semibold text-[#C2410C] min-h-[40px] flex items-center gap-1.5"><Icon name="pen" size={15} />Edit</button>
      <Modal open={open} onClose={() => !pending && setOpen(false)} size="md" title="Edit items" subtitle={`New total ${gbp(total)}`}
        footer={<>
          {state?.error ? <span role="alert" className="text-sm text-[#B42318] w-full md:flex-1">{state.error}</span> : unlinked ? <span className="cap w-full md:flex-1">Pick a product for each item</span> : <span className="hidden md:block md:flex-1" />}
          <button type="button" className="btn2 flex-1 md:flex-none" onClick={() => setOpen(false)} disabled={pending}>Cancel</button>
          <button form={`items-${orderId}`} className="btn flex-1 md:flex-none md:min-w-[140px]" disabled={pending || unlinked || !rows.length}>{pending ? 'Saving…' : 'Save'}</button>
        </>}>
        <form id={`items-${orderId}`} action={action} className="flex flex-col gap-2">
          <input type="hidden" name="id" value={orderId} />
          <input type="hidden" name="items" value={payload} />
          {rows.map((r) => {
            const p = r.productId ? byId.get(r.productId) : null
            return (
              <div key={r.key} className={`rounded-2xl border p-3 ${p ? 'border-[#EBEBEB]' : 'border-[#FEDF89] bg-[#FFFAEB]'}`}>
                <div className="flex items-center gap-3">
                  {p ? <ProductThumb p={p} size={40} rounded={10} /> : <span className="w-10 h-10 rounded-[10px] bg-white text-[#B54708] flex items-center justify-center flex-none"><Icon name="alert" size={18} /></span>}
                  <div className="flex-1 min-w-0">
                    {p ? <div className="font-medium leading-snug truncate">{p.name}</div> : (
                      <select className="inp !h-10" value="" onChange={(e) => patch(r.key, { productId: e.target.value, cylinder: byId.get(e.target.value)?.is_cylinder ? 'exchange' : null, price: null })} aria-label={`Product for ${r.label}`}>
                        <option value="">{r.label}: choose product…</option>
                        {products.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                      </select>
                    )}
                    {p ? <PriceEdit value={r.price} normal={normalOf(r.productId, r.cylinder)} label={p.name} onChange={(v) => patch(r.key, { price: v })} /> : null}
                  </div>
                  <button type="button" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))} className="w-9 h-9 rounded-xl text-[#A3A3A3] hover:text-[#B42318] hover:bg-[#FEF3F2] flex items-center justify-center" aria-label={`Remove ${r.label}`}><Icon name="x" size={18} /></button>
                </div>
                {p ? (
                  <div className="flex items-center gap-2 mt-2.5">
                    {p.is_cylinder ? (
                      <div className="seg flex-1 [&>*]:flex-1 [&>*]:justify-center" role="radiogroup" aria-label="Cylinder">
                        <button type="button" role="radio" aria-checked={r.cylinder !== 'new'} onClick={() => patch(r.key, { cylinder: 'exchange', price: r.cylinder !== 'new' ? r.price : null })}>Exchange</button>
                        <button type="button" role="radio" aria-checked={r.cylinder === 'new'} onClick={() => patch(r.key, { cylinder: 'new', price: r.cylinder === 'new' ? r.price : null })} aria-label={`New cylinder, plus ${gbp(p.cylinder_charge_pence)}`}>New</button>
                      </div>
                    ) : <span className="flex-1" />}
                    <div className="flex items-center gap-1">
                      <button type="button" className="btn2 ib !w-10 !h-10" onClick={() => patch(r.key, { qty: Math.max(1, r.qty - 1) })} aria-label="One less">−</button>
                      <span className="num w-8 text-center font-semibold" aria-live="polite">{r.qty}</span>
                      <button type="button" className="btn2 ib !w-10 !h-10" onClick={() => patch(r.key, { qty: Math.min(50, r.qty + 1) })} aria-label="One more">+</button>
                    </div>
                  </div>
                ) : null}
              </div>
            )
          })}
          <label className="flex items-center gap-2 mt-1 rounded-2xl border border-dashed border-[#D4D4D4] px-3">
            <Icon name="plus" size={18} className="text-[#C2410C]" />
            <select className="flex-1 h-12 bg-transparent outline-none text-sm font-semibold text-[#C2410C]" value={adding} onChange={(e) => add(e.target.value)} aria-label="Add a product">
              <option value="">Add product</option>
              {products.map((x) => <option key={x.id} value={x.id}>{x.name} · {gbp(x.price_pence)}</option>)}
            </select>
          </label>
        </form>
      </Modal>
    </>
  )
}

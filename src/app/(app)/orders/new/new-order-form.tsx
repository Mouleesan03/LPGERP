'use client'
import Link from 'next/link'
import { useActionState, useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '@/components/ui/icon'
import { Avatar, customerName } from '@/components/ui/status'
import { ProductThumb } from '@/components/ui/product-thumb'
import { PriceEdit } from '@/components/ui/price-edit'
import { DELIVERY_SLOTS } from '@/lib/payments'
import { deliveryCharge, fmtMiles, roadMiles, type DeliveryRules } from '@/lib/delivery'
import { createOrder, getCustomerForOrder, type FoundCustomer, type OrderState } from './actions'

export type Product = { id: string; name: string; category: string; size_kg: number | null; is_cylinder: boolean; price_pence: number; cylinder_charge_pence: number; vat_rate: number; image_url: string | null }
type Line = { productId: string; qty: number; cylinder: 'exchange' | 'new' | null; price?: number | null } // price: agreed price each for this order (null = normal)

const gbp = (p: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(p / 100)
const CATS: [string, string][] = [['propane', 'Propane'], ['butane', 'Butane'], ['bbq_patio', 'BBQ & Patio'], ['forklift', 'Forklift'], ['accessory', 'Parts']]
const emptyCustomer = { type: 'domestic' as 'domestic' | 'trade', first_name: '', last_name: '', company_name: '', phone: '', email: '', delivery_instructions: '' }
const emptyAddress = { label: 'Home', line1: '', line2: '', town: '', postcode: '', access_notes: '' }

export function NewOrderForm({ products, suggestedDate, cutoff, preset, presetAddressId, repeat, depot, rules }: { products: Product[]; suggestedDate: string; cutoff: string; preset: FoundCustomer | null; presetAddressId?: string | null; repeat?: Line[]; depot: { lat: number; lng: number }; rules: DeliveryRules }) {
  const [state, action, saving] = useActionState<OrderState, FormData>(createOrder, undefined)
  const [customer, setCustomer] = useState<FoundCustomer | null>(preset)
  const [creating, setCreating] = useState(false)
  const [nc, setNc] = useState(emptyCustomer)
  const [addressId, setAddressId] = useState<string | 'new' | null>(() => preset?.customer_addresses.find((a) => a.id === presetAddressId)?.id ?? preset?.customer_addresses.find((a) => a.is_default)?.id ?? preset?.customer_addresses[0]?.id ?? null)
  const [na, setNa] = useState(emptyAddress)
  const [lines, setLines] = useState<Line[]>(() => (repeat ?? []).filter((l) => products.some((p) => p.id === l.productId)))
  const [cat, setCat] = useState('propane')
  const [plan, setPlan] = useState<'driver_collects' | 'prepaid' | 'on_account'>(preset?.is_trade_account ? 'on_account' : 'driver_collects')
  const [paid, setPaid] = useState(false)
  const [slot, setSlot] = useState('Any time')
  const [date, setDate] = useState(suggestedDate)
  const [notes, setNotes] = useState(preset?.delivery_instructions ?? '')
  const [source, setSource] = useState<'phone' | 'manual' | 'whatsapp'>('phone')
  const [autoNotes, setAutoNotes] = useState(preset?.delivery_instructions ?? '') // filled in from the customer, not typed
  // Delivery charge: worked out from the address, like the website; the person taking the order can change it.
  const [geo, setGeo] = useState<{ pc: string; lat: number; lng: number } | null>(null)
  const [feeFor, setFeeFor] = useState<{ key: string; pence: number } | null>(null) // a charge picked by hand, for this address only

  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products])
  const normal = (l: Line) => { const p = byId.get(l.productId)!; return p.price_pence + (l.cylinder === 'new' ? p.cylinder_charge_pence : 0) }
  const each = (l: Line) => l.price ?? normal(l)
  const total = lines.reduce((a, l) => a + each(l) * l.qty, 0)
  const vat = lines.reduce((a, l) => { const r = byId.get(l.productId)!.vat_rate; const g = each(l) * l.qty; return a + Math.round((g * r) / (100 + r)) }, 0)
  const count = lines.reduce((a, l) => a + l.qty, 0)

  const chosenAddr = customer && addressId && addressId !== 'new' ? customer.customer_addresses.find((a) => a.id === addressId) : null
  const typedPc = addressId === 'new' || (!customer && creating) ? na.postcode.replace(/\s+/g, '').toUpperCase() : ''
  useEffect(() => {
    if (!/^[A-Z]{1,2}\d[A-Z\d]?\d[A-Z]{2}$/.test(typedPc) || geo?.pc === typedPc) return
    let live = true
    fetch(`https://api.postcodes.io/postcodes/${typedPc}`).then((r) => (r.ok ? r.json() : null)).then((j) => { if (live && j?.result) setGeo({ pc: typedPc, lat: j.result.latitude, lng: j.result.longitude }) }).catch(() => {})
    return () => { live = false }
  }, [typedPc, geo?.pc])
  const point = chosenAddr?.lat != null ? { lat: chosenAddr.lat, lng: chosenAddr.lng } : typedPc && geo?.pc === typedPc ? geo : null
  const suggested = deliveryCharge(roadMiles(depot, point), rules)
  const addrKey = `${addressId}|${typedPc}`
  const fee = feeFor?.key === addrKey ? feeFor.pence : null
  const deliveryPence = fee ?? suggested?.pence ?? 0
  const deliveryVatRate = lines.length ? Math.max(...lines.map((l) => byId.get(l.productId)!.vat_rate)) : 5
  const grand = total + (lines.length ? deliveryPence : 0)
  const grandVat = vat + (lines.length ? Math.round((deliveryPence * deliveryVatRate) / (100 + deliveryVatRate)) : 0)
  const feeOptions: [number, string][] = [[0, 'Free'], [rules.tier1_pence, gbp(rules.tier1_pence).replace('.00', '')], [rules.tier2_pence, gbp(rules.tier2_pence).replace('.00', '')]]

  const add = (p: Product) => setLines((prev) => {
    const i = prev.findIndex((l) => l.productId === p.id && l.cylinder === (p.is_cylinder ? 'exchange' : null) && l.price == null)
    if (i >= 0) return prev.map((l, j) => (j === i ? { ...l, qty: Math.min(50, l.qty + 1) } : l))
    return [...prev, { productId: p.id, qty: 1, cylinder: p.is_cylinder ? 'exchange' : null }]
  })
  const update = (i: number, patch: Partial<Line>) => setLines((prev) => prev.map((l, j) => (j === i ? { ...l, ...patch } : l)).filter((l) => l.qty > 0))

  // "Paid" means the money is in, unless the box is unticked.
  const choosePlan = (v: typeof plan) => { setPlan(v); setPaid(v === 'prepaid') }
  const pick = (c: FoundCustomer) => {
    setCustomer(c); setCreating(false)
    const a = c.customer_addresses.find((x) => x.is_default) ?? c.customer_addresses[0]
    setAddressId(na.line1.trim() ? 'new' : a?.id ?? 'new') // keep an address that was just typed
    if (!notes || notes === autoNotes) setNotes(c.delivery_instructions ?? '')
    setAutoNotes(c.delivery_instructions ?? '')
    choosePlan(c.is_trade_account ? 'on_account' : 'driver_collects')
  }

  const payload = JSON.stringify({
    customerId: customer?.id, newCustomer: !customer && creating ? nc : undefined,
    addressId: addressId && addressId !== 'new' ? addressId : undefined,
    newAddress: addressId === 'new' || (!customer && creating) ? na : undefined,
    items: lines, paymentPlan: plan, paid: plan === 'prepaid' && paid, deliveryDate: date, notes, slot, source, deliveryPence,
  })
  const ready = lines.length > 0 && (customer || creating)
  const missing = !customer && !creating ? 'Choose a customer first' : lines.length === 0 ? 'Add at least one product' : ''
  const f = state?.fields ?? {}

  return (
    <form action={action} className="pb-24 md:pb-0">
      <input type="hidden" name="payload" value={payload} />

      <div className="flex flex-wrap items-center gap-3 mb-4 md:mb-5">
        <Link href="/orders" className="btn2 ib" aria-label="Back to orders"><Icon name="back" /></Link>
        <div className="flex-1 min-w-0"><h1 className="h1">New order</h1><p className="sub hidden sm:block">{repeat?.length ? 'Copied from an earlier order: check and save.' : `Orders before ${cutoff} go out the same working day.`}</p></div>
        <div className="seg w-full sm:w-auto [&>*]:flex-1 sm:[&>*]:flex-none" role="radiogroup" aria-label="Order came in by">
          {(['phone', 'whatsapp', 'manual'] as const).map((s) => <button key={s} type="button" role="radio" aria-checked={source === s} onClick={() => setSource(s)}>{s === 'phone' ? 'Phone' : s === 'whatsapp' ? 'WhatsApp' : 'Walk-in'}</button>)}
        </div>
      </div>

      {state?.error ? (
        <div role="alert" className="card px-4 py-3 mb-4 flex items-center gap-3 !border-[#FECDCA] !bg-[#FEF3F2] text-[#B42318] text-sm">
          <Icon name="alert" size={18} /><span className="flex-1">{state.error}</span>
          {state.duplicate ? (
            <span className="flex flex-wrap gap-2">
              <button type="button" className="btn2 !h-9 text-sm" onClick={async () => { const c = await getCustomerForOrder(state.duplicate!.id); if (c) pick(c) }}>Use {state.duplicate.name}</button>
              <button name="allowDuplicate" value="1" className="btn2 !h-9 text-sm" disabled={saving}>Create anyway</button>
            </span>
          ) : null}
        </div>
      ) : null}

      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_300px] lg:grid-cols-[minmax(0,1fr)_360px] items-start">
        <div className="flex flex-col gap-4 min-w-0">
          {/* Customer */}
          <section className="card p-4 md:p-5">
            <div className="flex items-center mb-3"><h2 className="h2 flex-1">Customer</h2>
              {customer || creating ? <button type="button" className="text-sm font-semibold text-[#C2410C]" onClick={() => { setCustomer(null); setCreating(false); setAddressId(null); setNa(emptyAddress); if (notes === autoNotes) setNotes(''); setAutoNotes(''); choosePlan('driver_collects') }}>Change</button> : null}
            </div>
            {customer ? (
              <div className="flex items-center gap-3"><Avatar name={customerName(customer)} size={44} /><div><div className="font-semibold">{customerName(customer)}</div><div className="cap">{customer.customer_no} · {customer.phone}</div></div>{customer.is_trade_account ? <span className="pill ml-auto" style={{ background: '#EFF4FF', color: '#1849A9' }}>Trade</span> : null}</div>
            ) : creating ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="seg sm:col-span-2 w-fit" role="radiogroup" aria-label="Customer type">
                  {(['domestic', 'trade'] as const).map((t) => <button key={t} type="button" role="radio" aria-checked={nc.type === t} onClick={() => setNc({ ...nc, type: t })}>{t === 'domestic' ? 'Home' : 'Business'}</button>)}
                </div>
                <Field label="First name" value={nc.first_name} onChange={(v) => setNc({ ...nc, first_name: v })} error={f['newCustomer.first_name']} autoComplete="off" />
                <Field label="Last name" value={nc.last_name} onChange={(v) => setNc({ ...nc, last_name: v })} />
                {nc.type === 'trade' ? <Field className="sm:col-span-2" label="Company" value={nc.company_name} onChange={(v) => setNc({ ...nc, company_name: v })} /> : null}
                <Field label="Phone" type="tel" value={nc.phone} onChange={(v) => setNc({ ...nc, phone: v })} error={f['newCustomer.phone']} />
                <Field label="Email (optional)" type="email" value={nc.email} onChange={(v) => setNc({ ...nc, email: v })} error={f['newCustomer.email']} />
              </div>
            ) : (
              <CustomerSearch onPick={pick} onCreate={(q) => { setCreating(true); setAddressId('new'); setNc({ ...emptyCustomer, ...(/^[\d\s+]+$/.test(q) ? { phone: q } : { first_name: q.split(' ')[0] ?? '', last_name: q.split(' ').slice(1).join(' ') }) }) }} />
            )}
          </section>

          {/* Address */}
          {customer || creating ? (
            <section className="card p-4 md:p-5">
              <h2 className="h2 mb-3">Deliver to</h2>
              <div className="flex flex-col gap-2">
                {customer?.customer_addresses.map((a) => (
                  <label key={a.id} className={`flex gap-3 items-start p-3 rounded-2xl border cursor-pointer ${addressId === a.id ? 'border-[#C2410C] bg-[#FFF8F3]' : 'border-[#EBEBEB]'}`}>
                    <input type="radio" name="addr" className="mt-1 accent-[#C2410C]" checked={addressId === a.id} onChange={() => setAddressId(a.id)} />
                    <span className="text-sm"><b className="font-semibold">{a.label}</b> · {a.line1}{a.line2 ? `, ${a.line2}` : ''}, {a.town} <b className="font-semibold">{a.postcode}</b>{a.access_notes ? <span className="block cap mt-0.5">{a.access_notes}</span> : null}</span>
                  </label>
                ))}
                {customer ? <label className={`flex gap-3 items-center p-3 rounded-2xl border cursor-pointer ${addressId === 'new' ? 'border-[#C2410C] bg-[#FFF8F3]' : 'border-[#EBEBEB]'}`}><input type="radio" name="addr" className="accent-[#C2410C]" checked={addressId === 'new'} onChange={() => setAddressId('new')} /><span className="text-sm font-medium">New address</span></label> : null}
              </div>
              {addressId === 'new' || (!customer && creating) ? (
                <div className="grid gap-3 sm:grid-cols-2 mt-3">
                  <Field className="sm:col-span-2" label="Address line 1" value={na.line1} onChange={(v) => setNa({ ...na, line1: v })} error={f['newAddress.line1']} autoComplete="address-line1" />
                  <Field label="Address line 2" value={na.line2} onChange={(v) => setNa({ ...na, line2: v })} autoComplete="address-line2" />
                  <Field label="Town" value={na.town} onChange={(v) => setNa({ ...na, town: v })} autoComplete="address-level2" />
                  <Field label="Postcode" value={na.postcode} onChange={(v) => setNa({ ...na, postcode: v.toUpperCase() })} error={f['newAddress.postcode']} autoComplete="postal-code" />
                  <Field label="Access notes" value={na.access_notes} onChange={(v) => setNa({ ...na, access_notes: v })} placeholder="Gate code, leave by side door…" />
                </div>
              ) : null}
            </section>
          ) : null}

          {/* Products */}
          <section className="card p-4 md:p-5">
            <div className="flex flex-wrap items-center gap-3 mb-3">
              <h2 className="h2 flex-1">Products</h2>
              <div className="seg overflow-x-auto max-w-full" role="tablist" aria-label="Product type">
                {CATS.map(([v, l]) => <button key={v} type="button" role="tab" aria-selected={cat === v} className={cat === v ? 'on' : ''} onClick={() => setCat(v)}>{l}</button>)}
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
              {products.filter((p) => p.category === cat).map((p) => {
                const inCart = lines.filter((l) => l.productId === p.id).reduce((a, l) => a + l.qty, 0)
                return (
                  <button key={p.id} type="button" onClick={() => add(p)} aria-label={`Add ${p.name}, ${gbp(p.price_pence)}`} className={`relative text-left p-3.5 rounded-2xl border min-h-[92px] transition active:scale-[.98] ${inCart ? 'border-[#C2410C] bg-[#FFF8F3]' : 'border-[#EBEBEB] bg-white hover:border-[#D4D4D4]'}`}>
                    <span className="flex items-start gap-2.5">
                      <ProductThumb p={p} size={44} rounded={12} />
                      <span className="min-w-0">
                        {p.size_kg ? <span className="block num text-lg font-semibold tracking-tight leading-6">{Number(p.size_kg)}<span className="text-sm text-[#737373] font-medium">kg</span></span> : null}
                        <span className="block text-[13px] text-[#525252] leading-snug line-clamp-2">{p.name.replace(/^[\d.]+kg\s*/, '')}</span>
                      </span>
                    </span>
                    <span className="block num text-sm font-semibold mt-2">{gbp(p.price_pence)}</span>
                    {inCart ? <span className="absolute top-2.5 right-2.5 min-w-6 h-6 px-1.5 rounded-full bg-[#C2410C] text-white text-xs font-bold flex items-center justify-center">{inCart}</span> : null}
                  </button>
                )
              })}
            </div>
          </section>
        </div>

        {/* Summary */}
        <aside className="card p-4 md:p-5 md:sticky md:top-[76px] desk:top-6 flex flex-col gap-4">
          <h2 className="h2">Order summary</h2>
          {lines.length === 0 ? <p className="cap py-4 text-center">Tap a product to add it.</p> : (
            <ul className="flex flex-col divide-y divide-[#F1F1F2] -my-1">
              {lines.map((l, i) => {
                const p = byId.get(l.productId)!
                return (
                  <li key={`${l.productId}-${l.cylinder}-${i}`} className="py-3">
                    <div className="flex items-start gap-2"><span className="flex-1 min-w-0"><span className="block text-sm font-medium">{p.name}</span><PriceEdit value={l.price ?? null} normal={normal(l)} label={p.name} onChange={(v) => update(i, { price: v })} /></span><span className="num text-sm font-semibold">{gbp(each(l) * l.qty)}</span></div>
                    <div className="flex items-center gap-2 mt-2">
                      {p.is_cylinder ? (
                        <div className="seg !p-0.5 text-xs" role="radiogroup" aria-label={`${p.name} cylinder`}>
                          <button type="button" role="radio" aria-checked={l.cylinder === 'exchange'} className="!h-8 !px-2.5" onClick={() => update(i, { cylinder: 'exchange', price: l.cylinder === 'exchange' ? l.price : null })}>Exchange</button>
                          <button type="button" role="radio" aria-checked={l.cylinder === 'new'} className="!h-8 !px-2.5" onClick={() => update(i, { cylinder: 'new', price: l.cylinder === 'new' ? l.price : null })}>New +{gbp(p.cylinder_charge_pence)}</button>
                        </div>
                      ) : null}
                      <div className="ml-auto flex items-center gap-1">
                        <button type="button" className="btn2 ib !w-9 !h-9" aria-label="Remove one" onClick={() => update(i, { qty: l.qty - 1 })}>−</button>
                        <span className="num w-7 text-center font-semibold">{l.qty}</span>
                        <button type="button" className="btn2 ib !w-9 !h-9" aria-label="Add one" onClick={() => update(i, { qty: Math.min(50, l.qty + 1) })}>+</button>
                      </div>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}

          <div className="grid grid-cols-2 gap-3">
            <label className="block"><span className="lbl">Delivery date</span><input type="date" className="inp" value={date} min={new Date().toISOString().slice(0, 10)} onChange={(e) => setDate(e.target.value)} required /></label>
            <label className="block"><span className="lbl">Time</span>
              <select className="inp" value={slot} onChange={(e) => setSlot(e.target.value)}>{DELIVERY_SLOTS.map((t) => <option key={t}>{t}</option>)}</select>
            </label>
          </div>
          <div>
            <span className="lbl">Payment</span>
            <div className="seg w-full" role="radiogroup" aria-label="Payment">
              {([['driver_collects', 'On delivery'], ['prepaid', 'Paid'], ['on_account', 'Account']] as const).map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={plan === v} className="flex-1" onClick={() => choosePlan(v)}>{l}</button>)}
            </div>
            {plan === 'prepaid' ? <label className="flex items-center gap-2 mt-2 text-sm"><input type="checkbox" className="accent-[#C2410C] w-4 h-4" checked={paid} onChange={(e) => setPaid(e.target.checked)} />Payment received (untick if still waiting)</label> : null}
          </div>
          <label><span className="lbl">Delivery notes</span><textarea className="inp !h-auto py-2.5 min-h-[72px]" value={notes} maxLength={1000} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Cylinders round the back" /></label>

          <div>
            <span className="lbl flex items-center gap-1.5"><Icon name="truck" size={15} className="text-[#A3A3A3]" />Delivery charge
              {suggested ? <span className="ml-auto cap normal-case flex items-center gap-1"><Icon name="near" size={12} />{fmtMiles(suggested.miles)} from shop</span> : null}</span>
            <div className="seg w-full" role="radiogroup" aria-label="Delivery charge">
              {feeOptions.map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={deliveryPence === v} className="flex-1" onClick={() => setFeeFor({ key: addrKey, pence: v })}>{l}</button>)}
            </div>
            {suggested?.band === 'too_far' ? <p className="mt-2 text-xs text-[#B42318] flex items-start gap-1.5"><Icon name="alert" size={14} className="mt-px flex-none" />Over {rules.tier2_miles} miles. The website does not take orders this far: check with the customer.</p>
              : suggested ? <p className="cap mt-1.5">{suggested.band === 'free' ? `Free up to ${rules.free_miles} miles` : `Same as the website: ${suggested.band === 'tier1' ? `${rules.free_miles}–${rules.tier1_miles}` : `${rules.tier1_miles}–${rules.tier2_miles}`} miles`}{fee != null && fee !== suggested.pence ? ' · changed by hand' : ''}</p>
              : <p className="cap mt-1.5">{customer || creating ? 'Add the address postcode to work out the charge.' : 'Worked out from the delivery address.'}</p>}
          </div>

          <div className="border-t border-[#F1F1F2] pt-3 text-sm flex flex-col gap-1">
            <div className="flex"><span className="flex-1 text-[#737373]">{count} item{count === 1 ? '' : 's'} · VAT included</span><span className="num">{gbp(grandVat)} VAT</span></div>
            {lines.length && deliveryPence ? <div className="flex"><span className="flex-1 text-[#737373]">Delivery</span><span className="num">{gbp(deliveryPence)}</span></div> : null}
            <div className="flex items-baseline"><span className="flex-1 font-semibold">Total</span><span className="num text-2xl font-semibold tracking-tight">{gbp(grand)}</span></div>
          </div>
          <button className="btn w-full hidden md:flex" disabled={!ready || saving}>{saving ? 'Saving…' : 'Create order'}</button>
          {missing ? <p className="cap text-center -mt-2 hidden md:block">{missing}</p> : null}
        </aside>
      </div>

      {/* Phone: sticky bottom bar */}
      <div className="md:hidden glass fixed left-3 right-3 z-30 rounded-[24px] p-2.5 pl-5 flex items-center gap-3" style={{ bottom: 'calc(12px + env(safe-area-inset-bottom))' }}>
        <div className="flex-1 min-w-0"><div className="cap truncate">{missing || `${count} item${count === 1 ? '' : 's'}`}</div><div className="num text-lg font-semibold">{gbp(grand)}</div></div>
        <button className="btn" disabled={!ready || saving}>{saving ? 'Saving…' : 'Create order'}</button>
      </div>
    </form>
  )
}

function Field({ label, value, onChange, error, className, ...rest }: { label: string; value: string; onChange: (v: string) => void; error?: string; className?: string } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  return (
    <label className={className}>
      <span className="lbl">{label}</span>
      <input className="inp" value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={!!error} {...rest} />
      {error ? <span className="block text-xs text-[#B42318] mt-1">{error}</span> : null}
    </label>
  )
}

function CustomerSearch({ onPick, onCreate }: { onPick: (c: FoundCustomer) => void; onCreate: (q: string) => void }) {
  const [q, setQ] = useState('')
  const [results, setResults] = useState<FoundCustomer[]>([])
  const [pending, setPending] = useState(false)
  const seq = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const onType = (value: string) => {
    setQ(value)
    clearTimeout(timer.current)
    const id = ++seq.current
    if (value.trim().length < 2) { setResults([]); setPending(false); return }
    setPending(true)
    timer.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/customers/search?q=${encodeURIComponent(value)}`, { cache: 'no-store' })
        const r: FoundCustomer[] = res.ok ? await res.json() : []
        if (id === seq.current) setResults(r)
      } finally {
        if (id === seq.current) setPending(false)
      }
    }, 220)
  }
  useEffect(() => () => clearTimeout(timer.current), [])
  return (
    <div>
      <div className="relative">
        <Icon name="search" size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#A3A3A3]" />
        <input autoFocus className="inp !pl-10" value={q} onChange={(e) => onType(e.target.value)} placeholder="Name, phone or postcode" aria-label="Find customer" />
      </div>
      <div className="mt-2 flex flex-col">
        {results.map((c) => (
          <button key={c.id} type="button" onClick={() => onPick(c)} className="flex items-center gap-3 p-2.5 rounded-xl hover:bg-[#F4F4F5] text-left">
            <Avatar name={customerName(c)} /><span className="flex-1 min-w-0"><span className="block text-sm font-medium truncate">{customerName(c)}</span><span className="block cap truncate">{c.phone} · {c.customer_addresses[0]?.postcode ?? 'no address'}</span></span><span className="cap">{c.customer_no}</span>
          </button>
        ))}
        {q.trim().length >= 2 && !pending && results.length === 0 ? <p className="cap px-2.5 py-2">No customer found.</p> : null}
        <button type="button" onClick={() => onCreate(q.trim())} className="flex items-center gap-3 p-2.5 rounded-xl hover:bg-[#F4F4F5] text-sm font-semibold text-[#C2410C]"><Icon name="plus" size={18} />New customer{q.trim() ? ` “${q.trim()}”` : ''}</button>
      </div>
    </div>
  )
}

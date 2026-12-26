'use client'
import { useActionState, useState } from 'react'
import { Icon } from '@/components/ui/icon'
import { Modal } from '@/components/ui/modal'
import { EXPENSE_CATEGORIES, type SeriesPoint, type Slice } from '@/lib/reports'
import { addExpense, type ExpenseState } from './actions'

const SALES = '#FB923C'
const PROFIT = '#9A3412'
const gbp0 = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: 0 })
const money = (p: number) => gbp0.format(p / 100)
const short = (p: number) => {
  const v = Math.abs(p / 100)
  const s = v >= 1000 ? `£${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}k` : `£${Math.round(v)}`
  return p < 0 ? `−${s}` : s
}
function niceMax(v: number) {
  if (v <= 0) return 100
  const p = 10 ** Math.floor(Math.log10(v))
  const n = v / p
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p
}

/** Sales with the gross-profit part of each bar in the darker shade. Tap or hover a bar to read it. */
export function TrendChart({ points }: { points: SeriesPoint[] }) {
  const [active, setActive] = useState<number | null>(null)
  const max = niceMax(Math.max(...points.map((p) => p.sales), 0))
  const shown = active ?? points.length - 1
  const p = points[shown]
  const step = Math.ceil(points.length / 6)
  return (
    <div>
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 min-h-[44px]" aria-live="polite">
        <span className="cap w-full">{p?.range}{active == null ? ' · latest' : ''}</span>
        <span className="num text-lg font-semibold">{money(p?.sales ?? 0)}<span className="cap ml-1.5 font-normal">sales</span></span>
        <span className="num text-sm font-semibold">{money(p?.gross ?? 0)}<span className="cap ml-1.5 font-normal">gross profit</span></span>
        <span className="num text-sm font-semibold">{p?.orders ?? 0}<span className="cap ml-1.5 font-normal">{p?.orders === 1 ? 'order' : 'orders'}</span></span>
      </div>
      <div className="relative h-[190px] md:h-[220px] mt-3 pl-10" onPointerLeave={() => setActive(null)}>
        {[1, 0.5, 0].map((f) => (
          <div key={f} className="absolute left-10 right-0 border-t border-dashed border-[#EBEBEB]" style={{ bottom: `${f * 100}%` }}>
            <span className="absolute -left-10 -translate-y-1/2 w-9 text-right text-[11px] text-[#A3A3A3] num">{short(max * f)}</span>
          </div>
        ))}
        <div className="absolute inset-0 left-10 flex items-end gap-[2px] md:gap-[3px]">
          {points.map((pt, i) => (
            <button key={i} type="button" className="relative flex-1 h-full flex items-end justify-center group outline-none" onPointerEnter={() => setActive(i)} onFocus={() => setActive(i)} onClick={() => setActive(i)}
              aria-label={`${pt.range}: sales ${money(pt.sales)}, gross profit ${money(pt.gross)}, ${pt.orders} order${pt.orders === 1 ? '' : 's'}`}>
              <span className={`absolute inset-y-0 -inset-x-[1px] rounded-md transition-colors ${shown === i && active != null ? 'bg-black/[.04]' : ''}`} />
              <span className="relative w-full max-w-[28px] rounded-t-[4px] overflow-hidden flex flex-col justify-end transition-opacity" style={{ height: `${(pt.sales / max) * 100}%`, background: SALES, opacity: active == null || active === i ? 1 : 0.55 }}>
                <span className="w-full border-t-2 border-white" style={{ height: pt.sales ? `${(Math.max(pt.gross, 0) / pt.sales) * 100}%` : 0, background: PROFIT }} />
              </span>
            </button>
          ))}
        </div>
      </div>
      <div className="flex gap-[2px] md:gap-[3px] pl-10 mt-1.5">
        {points.map((pt, i) => <span key={i} className="flex-1 text-center text-[11px] text-[#A3A3A3] whitespace-nowrap overflow-visible">{i % step === 0 ? pt.label : ''}</span>)}
      </div>
      <div className="flex gap-4 mt-3 cap">
        <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-[3px]" style={{ background: SALES }} />Sales (ex VAT)</span>
        <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-[3px]" style={{ background: PROFIT }} />Gross profit</span>
      </div>
    </div>
  )
}

type Tab = { key: string; label: string; rows: Slice[]; profit?: boolean }

/** One card, several ways to slice sales: products, channel, payment, area. */
export function BreakdownTabs({ tabs }: { tabs: Tab[] }) {
  const [key, setKey] = useState(tabs[0]?.key)
  const tab = tabs.find((t) => t.key === key) ?? tabs[0]
  const total = tab.rows.reduce((a, r) => a + r.value, 0)
  const top = tab.rows.slice(0, 7)
  const rest = tab.rows.slice(7)
  const rows = rest.length ? [...top, { label: `Other (${rest.length})`, value: rest.reduce((a, r) => a + r.value, 0), count: rest.reduce((a, r) => a + r.count, 0), extra: rest.reduce((a, r) => a + (r.extra ?? 0), 0) }] : top
  return (
    <div>
      <div className="seg w-full !flex [&>*]:flex-1 [&>*]:justify-center !px-[3px]" role="tablist" aria-label="Break down sales by">
        {tabs.map((t) => <button key={t.key} type="button" role="tab" aria-selected={t.key === tab.key} className={t.key === tab.key ? 'on' : ''} onClick={() => setKey(t.key)}>{t.label}</button>)}
      </div>
      {rows.length ? (
        <ul className="mt-3 flex flex-col gap-1.5" role="tabpanel">
          {rows.map((r) => {
            const share = total ? (r.value / total) * 100 : 0
            return (
              <li key={r.label} className="relative rounded-xl overflow-hidden">
                <span className="absolute inset-y-0 left-0 bg-[#FFF1E6]" style={{ width: `${Math.max(share, 1.5)}%` }} />
                <span className="relative flex items-center gap-2 px-3 py-2 text-sm">
                  <span className="flex-1 min-w-0 truncate font-medium">{r.label}</span>
                  <span className="cap num whitespace-nowrap">{tab.profit ? `×${r.count}` : r.count}</span>
                  {tab.profit ? <span className="cap num whitespace-nowrap hidden sm:inline w-[86px] text-right">{money(r.extra ?? 0)} profit</span> : null}
                  <span className="num font-semibold whitespace-nowrap w-[72px] text-right">{money(r.value)}</span>
                  <span className="cap num w-9 text-right">{Math.round(share)}%</span>
                </span>
              </li>
            )
          })}
        </ul>
      ) : <p className="cap py-6 text-center">No delivered orders in this period.</p>}
    </div>
  )
}

export function AddExpenseButton({ today }: { today: string }) {
  const [open, setOpen] = useState(false)
  const [state, action, pending] = useActionState<ExpenseState, FormData>(async (prev, fd) => {
    const r = await addExpense(prev, fd)
    if (r?.ok) setOpen(false)
    return r
  }, undefined)
  return (
    <>
      <button type="button" className="btn2 !h-10 !px-3 text-sm" onClick={() => setOpen(true)}><Icon name="plus" size={16} />Add</button>
      <Modal open={open} onClose={() => !pending && setOpen(false)} size="sm" title="Add expense" subtitle="Ex VAT. Counts against net profit, except stock you buy: the cost price of each sale already covers it."
        footer={<>
          {state?.error ? <span role="alert" className="text-sm text-[#B42318] w-full">{state.error}</span> : null}
          <button type="button" className="btn2 flex-1" onClick={() => setOpen(false)} disabled={pending}>Cancel</button>
          <button form="expense-form" className="btn flex-1" disabled={pending}>{pending ? 'Saving…' : 'Save'}</button>
        </>}>
        <form id="expense-form" action={action} className="grid grid-cols-2 gap-3">
          <label className="col-span-2"><span className="lbl">Type</span>
            <select className="inp" name="category" defaultValue="fuel">{EXPENSE_CATEGORIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          </label>
          <label><span className="lbl">Amount ex VAT (£)</span><input className="inp num" name="amount" inputMode="decimal" required placeholder="45.00" data-autofocus /></label>
          <label><span className="lbl">VAT paid (£) <span className="font-normal text-[#A3A3A3]">if any</span></span><input className="inp num" name="vat" inputMode="decimal" placeholder="9.00" /></label>
          <label className="col-span-2"><span className="lbl">Date</span><input className="inp" type="date" name="spent_on" defaultValue={today} max={today} required /></label>
          <label className="col-span-2"><span className="lbl">Note <span className="font-normal text-[#A3A3A3]">(optional)</span></span><input className="inp" name="description" maxLength={200} placeholder="e.g. Diesel, Shell Hemel" /></label>
        </form>
      </Modal>
    </>
  )
}

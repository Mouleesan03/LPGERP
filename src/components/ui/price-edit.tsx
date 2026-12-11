'use client'
import { useState } from 'react'
import { Icon } from '@/components/ui/icon'

const gbp = (p: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(p / 100)

/**
 * Price for one item on this order only (e.g. a phone customer with an agreed price).
 * `value` null = the normal price from Products. Tap to type a different price; "Normal price" puts it back.
 */
export function PriceEdit({ value, normal, onChange, label }: { value: number | null; normal: number; onChange: (pence: number | null) => void; label: string }) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState('')
  const changed = value != null && value !== normal
  const open = () => { setText(((value ?? normal) / 100).toFixed(2)); setEditing(true) }
  const save = () => {
    const n = Math.round(Number(text.replace(/[£,\s]/g, '')) * 100)
    if (Number.isFinite(n) && n >= 0 && n <= 1000000) onChange(n === normal ? null : n)
    setEditing(false)
  }
  if (editing) {
    return (
      <span className="inline-flex items-center gap-1">
        <span className="relative">
          <span className="absolute left-2 top-1/2 -translate-y-1/2 text-sm text-[#737373]">£</span>
          <input autoFocus inputMode="decimal" className="inp num !h-9 !w-[92px] !pl-5 !pr-2 text-sm" value={text} aria-label={`Price each for ${label}`}
            onFocus={(e) => e.currentTarget.select()} onChange={(e) => setText(e.target.value)} onBlur={save}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); save() } if (e.key === 'Escape') setEditing(false) }} />
        </span>
        {changed ? <button type="button" className="text-xs font-semibold text-[#737373] px-1" onMouseDown={(e) => e.preventDefault()} onClick={() => { onChange(null); setEditing(false) }}>Normal price</button> : null}
      </span>
    )
  }
  return (
    <button type="button" onClick={open} aria-label={`Change price for ${label}, now ${gbp(value ?? normal)} each`}
      className={`inline-flex items-center gap-1 rounded-lg px-1.5 -mx-1.5 py-0.5 text-xs num hover:bg-[#F4F4F5] ${changed ? 'text-[#B54708] font-semibold' : 'text-[#737373]'}`}>
      {gbp(value ?? normal)} each{changed ? <span className="line-through font-normal text-[#A3A3A3]">{gbp(normal)}</span> : null}<Icon name="pen" size={12} />
    </button>
  )
}

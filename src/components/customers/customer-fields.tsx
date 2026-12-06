'use client'
import { useState } from 'react'

type C = { type?: string; first_name?: string; last_name?: string; company_name?: string; email?: string | null; phone?: string; delivery_instructions?: string; internal_notes?: string; is_trade_account?: boolean }
const Err = ({ m }: { m?: string }) => (m ? <span className="block text-xs text-[#B42318] mt-1">{m}</span> : null)

export function CustomerFields({ c = {}, f = {} }: { c?: C; f?: Record<string, string> }) {
  const [type, setType] = useState(c.type ?? 'domestic')
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="type" value={type} />
      <div className="seg sm:col-span-2 w-fit" role="radiogroup" aria-label="Customer type">
        <button type="button" role="radio" aria-checked={type === 'domestic'} onClick={() => setType('domestic')}>Home</button>
        <button type="button" role="radio" aria-checked={type === 'trade'} onClick={() => setType('trade')}>Business</button>
      </div>
      <label><span className="lbl">First name</span><input className="inp" name="first_name" defaultValue={c.first_name} aria-invalid={!!f.first_name} /><Err m={f.first_name} /></label>
      <label><span className="lbl">Last name</span><input className="inp" name="last_name" defaultValue={c.last_name} /></label>
      {type === 'trade'
        ? <label className="sm:col-span-2"><span className="lbl">Company</span><input className="inp" name="company_name" defaultValue={c.company_name} /></label>
        : <input type="hidden" name="company_name" value={c.company_name ?? ''} />}
      <label><span className="lbl">Phone</span><input className="inp" name="phone" type="tel" defaultValue={c.phone} required aria-invalid={!!f.phone} /><Err m={f.phone} /></label>
      <label><span className="lbl">Email</span><input className="inp" name="email" type="email" defaultValue={c.email ?? ''} aria-invalid={!!f.email} /><Err m={f.email} /></label>
      <label className="sm:col-span-2"><span className="lbl">Delivery instructions (shown on every delivery)</span><input className="inp" name="delivery_instructions" defaultValue={c.delivery_instructions} maxLength={500} /></label>
      <label className="sm:col-span-2"><span className="lbl">Internal notes (office only)</span><textarea className="inp !h-auto py-2.5 min-h-[64px]" name="internal_notes" defaultValue={c.internal_notes} maxLength={1000} /></label>
      {type === 'trade'
        ? <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="is_trade_account" defaultChecked={c.is_trade_account} className="w-4 h-4 accent-[#C2410C]" />Trade account (pays monthly on account)</label>
        : null}
    </div>
  )
}

export function AddressFields({ f = {} }: { f?: Record<string, string> }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="sm:col-span-2"><span className="lbl">Address line 1</span><input className="inp" name="line1" autoComplete="address-line1" aria-invalid={!!f.line1} /><Err m={f.line1} /></label>
      <label><span className="lbl">Address line 2</span><input className="inp" name="line2" autoComplete="address-line2" /></label>
      <label><span className="lbl">Town</span><input className="inp" name="town" autoComplete="address-level2" /></label>
      <label><span className="lbl">Postcode</span><input className="inp uppercase" name="postcode" autoComplete="postal-code" aria-invalid={!!f.postcode} /><Err m={f.postcode} /></label>
      <label><span className="lbl">Label</span><input className="inp" name="label" defaultValue="Home" /></label>
      <label className="sm:col-span-2"><span className="lbl">Access notes</span><input className="inp" name="access_notes" placeholder="Gate code, where to leave cylinders…" /></label>
    </div>
  )
}

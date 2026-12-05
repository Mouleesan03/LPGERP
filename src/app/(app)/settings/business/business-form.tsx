'use client'
import { useActionState, useState } from 'react'
import { Icon, type IconName } from '@/components/ui/icon'
import { saveBusiness, type BusinessState } from './actions'

export type Biz = { name: string; address: string; phone: string; email: string; website: string; vat_no: string; company_no: string; bank: string }

export function BusinessForm({ initial, sampleUrl }: { initial: Biz; sampleUrl: string | null }) {
  const [b, setB] = useState(initial)
  const [saved, setSaved] = useState(JSON.stringify(initial))
  const [state, action, pending] = useActionState<BusinessState, FormData>(async (prev, fd) => {
    const r = await saveBusiness(prev, fd)
    if (r?.ok) setSaved(JSON.stringify(b))
    return r
  }, undefined)
  const dirty = JSON.stringify(b) !== saved
  const set = (k: keyof Biz) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setB({ ...b, [k]: e.target.value })

  const field = (k: keyof Biz, label: string, icon: IconName, o: { placeholder?: string; type?: string; inputMode?: 'tel' | 'email' | 'url' | 'text'; span?: boolean; area?: boolean; hint?: string } = {}) => (
    <label className={o.span ? 'sm:col-span-2' : ''}>
      <span className="lbl flex items-center gap-1.5"><Icon name={icon} size={14} className="text-[#A3A3A3]" />{label}</span>
      {o.area
        ? <textarea className={`inp !h-auto py-2.5 min-h-[72px] resize-y ${state?.field === k ? '!border-[#F04438]' : ''}`} name={k} rows={2} value={b[k]} onChange={set(k)} placeholder={o.placeholder} />
        : <input className={`inp ${state?.field === k ? '!border-[#F04438]' : ''}`} name={k} type={o.type ?? 'text'} inputMode={o.inputMode} value={b[k]} onChange={set(k)} placeholder={o.placeholder} autoComplete="off" />}
      {o.hint ? <span className="cap mt-1 block">{o.hint}</span> : null}
    </label>
  )

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px] items-start">
      <form action={action} className="card p-4 md:p-5 flex flex-col gap-5">
        <section className="grid gap-3 sm:grid-cols-2">
          {field('name', 'Business name', 'flame', { placeholder: 'HertsGas Ltd', span: true })}
          {field('address', 'Address', 'pin', { placeholder: 'Unit 1, Example Road, Hemel Hempstead HP1 3BP', span: true, area: true })}
          {field('phone', 'Phone', 'phone', { placeholder: '01442 000000', type: 'tel', inputMode: 'tel' })}
          {field('email', 'Email', 'mail', { placeholder: 'orders@hertsgas.co.uk', type: 'email', inputMode: 'email' })}
          {field('website', 'Website', 'globe', { placeholder: 'hertsgas.co.uk', span: true })}
        </section>
        <section className="grid gap-3 sm:grid-cols-2 pt-4 border-t border-[#F1F1F2]">
          {field('vat_no', 'VAT number', 'file', { placeholder: 'GB123456789', hint: b.vat_no ? undefined : 'Needed for a valid VAT invoice' })}
          {field('company_no', 'Company number', 'file', { placeholder: '12345678' })}
          {field('bank', 'Bank details', 'card', { placeholder: 'HertsGas Ltd · Sort 00-00-00 · Acc 00000000', span: true, hint: 'Shown on unpaid invoices' })}
        </section>
        <div className="flex items-center gap-3 sticky bottom-[92px] md:bottom-4 -mx-2 px-3 py-2 rounded-2xl glass">
          {state?.error ? <span role="alert" className="text-sm text-[#B42318] flex-1">{state.error}</span>
            : state?.ok && !dirty ? <span role="status" className="text-sm text-[#067647] flex-1 flex items-center gap-1.5"><Icon name="check" size={16} />Saved</span>
            : <span className="flex-1" />}
          <button className="btn min-w-[130px]" disabled={pending || (!dirty && !state?.error)}>{pending ? 'Saving…' : 'Save'}</button>
        </div>
      </form>

      {/* Live preview of the invoice letterhead */}
      <aside className="flex flex-col gap-3 lg:sticky lg:top-6">
        <div className="card p-4 overflow-hidden" aria-label="Invoice preview">
          <div className="h-1 -mx-4 -mt-4 mb-4 bg-[#C2410C]" />
          <div className="flex items-start gap-3">
            <div className="flex-1 min-w-0">
              <div className="text-lg font-bold text-[#C2410C] truncate">{b.name || 'Business name'}</div>
              <div className="text-[11px] text-[#737373] leading-snug whitespace-pre-line break-words">{b.address || 'Address'}</div>
              <div className="text-[11px] text-[#737373] truncate">{[b.phone, b.email].filter(Boolean).join(' · ')}</div>
            </div>
            <div className="text-right"><div className="text-sm font-bold">INVOICE</div><div className="text-[11px] text-[#737373]">HG-10001</div></div>
          </div>
          <div className="mt-4 h-2 rounded bg-[#F4F4F5]" /><div className="mt-1.5 h-2 w-2/3 rounded bg-[#F4F4F5]" />
          <div className="mt-4 pt-2 border-t border-[#F1F1F2] text-[10px] text-[#737373] truncate">{[b.vat_no && `VAT reg. no. ${b.vat_no}`, b.company_no && `Company no. ${b.company_no}`].filter(Boolean).join(' · ') || 'VAT number not set'}</div>
        </div>
        {sampleUrl ? <a href={sampleUrl} target="_blank" rel="noopener" className="btn2 w-full"><Icon name="file" size={18} />Preview a real invoice</a> : null}
      </aside>
    </div>
  )
}

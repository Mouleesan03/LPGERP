'use client'
import { useActionState, useState } from 'react'
import { Icon } from '@/components/ui/icon'
import { saveHandover, type FinState } from '../actions'

const gbp = (p: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(p / 100)

/** Type the cash the driver handed in; the difference shows as you type. */
export function HandoverForm({ driverId, day, expected, counted, note }: { driverId: string; day: string; expected: number; counted: number | null; note: string }) {
  const [state, action, pending] = useActionState<FinState, FormData>(saveHandover, undefined)
  const [text, setText] = useState(counted != null ? (counted / 100).toFixed(2) : '')
  const typed = text.trim() ? Math.round(Number(text.replace(/[£,\s]/g, '')) * 100) : null
  const diff = typed != null && Number.isFinite(typed) ? typed - expected : null
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="driver_id" value={driverId} />
      <input type="hidden" name="day" value={day} />
      <input type="hidden" name="expected" value={expected} />
      <div className="flex items-end gap-2">
        <label className="flex-1"><span className="lbl">Cash handed in</span>
          <span className="relative block"><span className="absolute left-3 top-1/2 -translate-y-1/2 text-[#737373]">£</span><input name="counted" inputMode="decimal" className="inp num !pl-7" value={text} onChange={(e) => setText(e.target.value)} placeholder={(expected / 100).toFixed(2)} required /></span>
        </label>
        <button className="btn !h-11" disabled={pending}>{pending ? 'Saving…' : counted != null ? 'Update' : 'Save'}</button>
      </div>
      <input name="note" className="inp !h-10 text-sm" defaultValue={note} maxLength={300} placeholder="Note (optional), e.g. £5 change given" />
      {diff != null ? (
        <p className={`text-sm font-semibold flex items-center gap-1.5 ${diff === 0 ? 'text-[#067647]' : 'text-[#B42318]'}`}><Icon name={diff === 0 ? 'check' : 'alert'} size={16} />{diff === 0 ? 'Matches' : `${diff > 0 ? 'Over' : 'Short'} by ${gbp(Math.abs(diff))}`}</p>
      ) : null}
      {state?.error ? <p role="alert" className="text-sm text-[#B42318]">{state.error}</p> : state?.ok ? <p className="text-sm text-[#067647]">{state.message}</p> : null}
    </form>
  )
}

'use client'
import { useActionState, useState } from 'react'
import { Modal } from '@/components/ui/modal'
import { Icon } from '@/components/ui/icon'
import { recordAccountPayment, type FinState } from '../../actions'

const METHODS: [string, string][] = [['bank_transfer', 'Bank transfer'], ['cash', 'Cash'], ['card', 'Card'], ['cheque', 'Cheque'], ['other', 'Other']]

/** A trade customer pays: settles their oldest unpaid deliveries first. */
export function RecordPayment({ customerId, owed, today }: { customerId: string; owed: number; today: string }) {
  const [round, setRound] = useState(0)
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className="btn" onClick={() => { setRound((r) => r + 1); setOpen(true) }}><Icon name="plus" size={18} />Record payment</button>
      {open ? <Popup key={round} customerId={customerId} owed={owed} today={today} onClose={() => setOpen(false)} /> : null}
    </>
  )
}

function Popup({ customerId, owed, today, onClose }: { customerId: string; owed: number; today: string; onClose: () => void }) {
  const [state, action, pending] = useActionState<FinState, FormData>(recordAccountPayment, undefined)
  return (
    <Modal open onClose={onClose} title="Record payment" footer={state?.ok ? <button className="btn flex-1" onClick={onClose}>Done</button> : <>
      <button type="button" className="btn2 flex-1" onClick={onClose} disabled={pending}>Cancel</button>
      <button form="pay-form" className="btn flex-1" disabled={pending}>{pending ? 'Saving…' : 'Save payment'}</button>
    </>}>
      {state?.ok ? <p className="text-[#067647] font-medium flex items-start gap-2"><Icon name="check" size={18} className="mt-0.5" />{state.message}</p> : (
        <form id="pay-form" action={action} className="grid grid-cols-2 gap-3">
          <input type="hidden" name="customer_id" value={customerId} />
          <label><span className="lbl">Amount (£)</span><input name="amount" className="inp num" inputMode="decimal" required defaultValue={owed > 0 ? (owed / 100).toFixed(2) : ''} data-autofocus /></label>
          <label><span className="lbl">Date received</span><input type="date" name="day" className="inp" defaultValue={today} max={today} required /></label>
          <label className="col-span-2"><span className="lbl">How</span><select name="method" className="inp" defaultValue="bank_transfer">{METHODS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label className="col-span-2"><span className="lbl">Reference <span className="font-normal text-[#A3A3A3]">(optional)</span></span><input name="note" className="inp" maxLength={300} placeholder="e.g. BACS ref NOV-INV" /></label>
          <p className="cap col-span-2">Pays off the oldest unpaid deliveries first. Anything extra stays as credit.</p>
          {state?.error ? <p role="alert" className="text-sm text-[#B42318] col-span-2">{state.error}</p> : null}
        </form>
      )}
    </Modal>
  )
}

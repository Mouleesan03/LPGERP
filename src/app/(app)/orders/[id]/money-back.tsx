'use client'
import { useState, useTransition } from 'react'
import { unstable_rethrow } from 'next/navigation'
import { Icon } from '@/components/ui/icon'
import { Modal } from '@/components/ui/modal'
import { formatPence } from '@/lib/money'
import { refundOrder, undoDelivered } from './actions'

const METHODS = [['cash', 'Cash'], ['card', 'Card'], ['bank_transfer', 'Bank transfer'], ['online', 'Website']] as const

/** Runs a form action, keeps what was typed, and shows the error inside the popup. */
function useSave(action: (f: FormData) => Promise<{ error?: string }>, done: () => void) {
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    start(async () => {
      try { const r = await action(fd); if (r.error) setError(r.error); else done() } catch (err) { unstable_rethrow(err); setError('No connection. Try again.') }
    })
  }
  return { error, setError, pending, onSubmit }
}

const Tile = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) => (
  <button type="button" role="radio" aria-checked={on} onClick={onClick}
    className={`min-h-12 px-3 py-2 rounded-2xl border text-sm font-semibold text-center ${on ? 'border-[#C2410C] bg-[#FFF7ED] text-[#9A3412] ring-2 ring-[#C2410C]/15' : 'border-[#E5E5E5] bg-white'}`}>{children}</button>
)

/** Record money given back to the customer. It does not move the money itself. */
export function RefundButton({ id, max, suggest, paidBy, delivered }: { id: string; max: number; suggest: number; paidBy: string; delivered: boolean }) {
  const [open, setOpen] = useState(false)
  const first = METHODS.some(([k]) => k === paidBy) ? paidBy : paidBy ? 'online' : 'bank_transfer'
  const [method, setMethod] = useState(first)
  const { error, setError, pending, onSubmit } = useSave(refundOrder, () => setOpen(false))
  return (
    <>
      <button type="button" className="btn2 text-sm" onClick={() => { setError(''); setMethod(first); setOpen(true) }}>Refund</button>
      <Modal open={open} onClose={() => !pending && setOpen(false)} size="sm" title="Record a refund" subtitle={`Up to ${formatPence(max)}`}
        footer={<>
          {error ? <p role="alert" className="text-sm text-[#B42318] w-full">{error}</p> : null}
          <button type="button" className="btn2 flex-1" onClick={() => setOpen(false)} disabled={pending}>Cancel</button>
          <button form={`refund-${id}`} className="btn flex-1" disabled={pending}>{pending ? 'Saving…' : 'Save refund'}</button>
        </>}>
        <form id={`refund-${id}`} onSubmit={onSubmit} className="flex flex-col gap-3">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="method" value={method} />
          <label><span className="lbl">Amount (£)</span><input className="inp num" name="amount" inputMode="decimal" required defaultValue={suggest ? (suggest / 100).toFixed(2) : ''} data-autofocus /></label>
          <div><span className="lbl">How you gave it back</span>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Refund method">{METHODS.map(([k, l]) => <Tile key={k} on={method === k} onClick={() => setMethod(k)}>{l}</Tile>)}</div>
          </div>
          <label><span className="lbl">Reason <span className="font-normal text-[#A3A3A3]">(optional)</span></span><input className="inp" name="note" maxLength={200} placeholder="e.g. Faulty regulator returned" /></label>
          <p className="cap">{method === 'online' ? 'This only records it. Send the money from the order in WooCommerce.' : 'This only records it. Give the money back yourself.'}{delivered ? ' Sales, profit and VAT go down by this amount.' : ''}</p>
        </form>
      </Modal>
    </>
  )
}

/** A stop was marked Delivered by mistake: put it back on the road. */
export function UndoDelivered({ id, orderNo, today, date, door, driver }: { id: string; orderNo: string; today: string; date: string; door: number; driver: string }) {
  const [open, setOpen] = useState(false)
  const [money, setMoney] = useState<'' | 'remove' | 'keep'>('')
  const { error, setError, pending, onSubmit } = useSave(undoDelivered, () => setOpen(false))
  return (
    <>
      <button type="button" className="w-full h-11 mt-2 text-sm font-semibold text-[#525252] flex items-center justify-center gap-1.5 rounded-2xl hover:bg-[#F4F4F5]" onClick={() => { setError(''); setMoney(''); setOpen(true) }}><Icon name="undo" size={16} />Not delivered? Undo</button>
      <Modal open={open} onClose={() => !pending && setOpen(false)} size="sm" title="Undo delivered" subtitle={orderNo}
        footer={<>
          {error ? <p role="alert" className="text-sm text-[#B42318] w-full">{error}</p> : null}
          <button type="button" className="btn2 flex-1" onClick={() => setOpen(false)} disabled={pending}>Cancel</button>
          <button form={`undo-${id}`} className="btn flex-1" disabled={pending || (door > 0 && !money)}>{pending ? 'Saving…' : 'Undo delivered'}</button>
        </>}>
        <form id={`undo-${id}`} onSubmit={onSubmit} className="flex flex-col gap-3">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="money" value={money} />
          <p className="text-[15px] text-[#404040] leading-relaxed">{driver ? `The job goes back to ${driver}.` : 'The order goes back to New.'} The signature and empties are cleared.</p>
          <label><span className="lbl">New delivery date</span><input className="inp" type="date" name="date" min={today} defaultValue={date > today ? date : today} required /></label>
          {door > 0 ? (
            <div><span className="lbl">{formatPence(door)} was recorded with this delivery. Was it really taken?</span>
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Payment"><Tile on={money === 'remove'} onClick={() => setMoney('remove')}>No, remove it</Tile><Tile on={money === 'keep'} onClick={() => setMoney('keep')}>Yes, keep it</Tile></div>
            </div>
          ) : null}
        </form>
      </Modal>
    </>
  )
}

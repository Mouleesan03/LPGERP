'use client'
import { useActionState, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Icon } from '@/components/ui/icon'
import { Modal } from '@/components/ui/modal'
import { bulkOrders, type BulkState } from './bulk-actions'

const plural = (n: number) => `${n} order${n === 1 ? '' : 's'}`
const CONFIRM: Record<string, (n: number) => string> = {
  cancelled: (n) => `Cancel ${plural(n)}? Customers will not get a delivery.`,
  delete: (n) => `Delete ${plural(n)} from this system? Items and history go too. This cannot be undone. Website orders stay on the website.`,
  delete_web: (n) => `Delete ${plural(n)} here AND move the website orders to the WooCommerce bin? Use this for test orders. This cannot be undone here.`,
}
const boxes = () => [...document.querySelectorAll<HTMLInputElement>('input[form="bulk"][name="ids"]')]

/** Appears when orders are ticked in the list: change many orders in one go. */
export function BulkBar({ today, admin = false, drivers = [] }: { today: string; admin?: boolean; drivers?: { id: string; name: string }[] }) {
  const router = useRouter()
  const [count, setCount] = useState(0)
  const [action, setAction] = useState('delivered')
  const [ask, setAsk] = useState<string | null>(null)
  const [state, run, pending] = useActionState<BulkState, FormData>(async (prev, fd) => {
    const r = await bulkOrders(prev, fd)
    if (r?.ok) { boxes().forEach((b) => (b.checked = false)); setCount(0); router.refresh() }
    return r
  }, undefined)

  useEffect(() => {
    const on = (e: Event) => { if ((e.target as HTMLInputElement).getAttribute?.('form') === 'bulk') setCount(boxes().filter((b) => b.checked).length) }
    document.addEventListener('change', on)
    return () => document.removeEventListener('change', on)
  }, [])

  const danger = ['cancelled', 'delete', 'delete_web'].includes(action)
  const all = () => { const b = boxes(); const every = b.every((x) => x.checked); b.forEach((x) => (x.checked = !every)); setCount(every ? 0 : b.length) }
  const clear = () => { boxes().forEach((x) => (x.checked = false)); setCount(0) }

  return (
    <>
      <form id="bulk" action={run} />
      {state?.message && !count ? <p role="status" className={`text-sm mb-3 ${state.ok ? 'text-[#067647]' : 'text-[#B42318]'}`}>{state.message}</p> : null}
      {count ? (
        <div className="fixed z-40 left-1/2 -translate-x-1/2 w-[min(760px,calc(100%-24px))] card !rounded-2xl shadow-xl p-3 flex flex-wrap items-center gap-2 bottom-[calc(96px+env(safe-area-inset-bottom))] desk:bottom-6" role="region" aria-label="Change ticked orders">
          <span className="font-semibold text-sm whitespace-nowrap">{count} ticked</span>
          <button type="button" className="text-sm font-semibold text-[#C2410C] px-1" onClick={all}>All on page</button>
          <select form="bulk" name="action" value={action} onChange={(e) => setAction(e.target.value)} className="inp !h-10 !w-auto flex-1 min-w-[150px]" aria-label="What to do">
            {drivers.length ? <option value="driver">Give to driver</option> : null}
            <option value="delivered">Mark delivered</option>
            <option value="out_for_delivery">Start delivery</option>
            <option value="date">Move delivery date</option>
            <option value="cancelled">Cancel orders</option>
            {admin ? <option value="delete">Delete (test orders)</option> : null}
            {admin ? <option value="delete_web">Delete here + on website</option> : null}
          </select>
          {action === 'driver' ? (
            <select form="bulk" name="driver" className="inp !h-10 !w-auto" aria-label="Driver" defaultValue={drivers[0]?.id}>
              {drivers.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              <option value="">No driver (take off)</option>
            </select>
          ) : null}
          {action === 'date' ? <input form="bulk" type="date" name="date" defaultValue={today} className="inp !h-10 !w-auto" aria-label="New delivery date" required /> : null}
          <button form="bulk" className={`btn !h-10 ${danger ? '!bg-none !bg-[#B42318]' : ''}`} disabled={pending}
            onClick={(e) => { const q = CONFIRM[action]?.(count); if (q) { e.preventDefault(); setAsk(q) } }}>{pending ? 'Saving…' : danger && action !== 'cancelled' ? <><Icon name="trash" size={16} />Delete</> : 'Apply'}</button>
          <button type="button" className="btn2 ib !w-10 !h-10" onClick={clear} aria-label="Clear ticks"><Icon name="x" size={16} /></button>
          {state?.message && !state.ok ? <p role="alert" className="w-full text-[13px] text-[#B42318]">{state.message}</p> : null}
        </div>
      ) : null}
      <Modal open={!!ask} onClose={() => setAsk(null)} title={action === 'cancelled' ? 'Cancel orders?' : 'Delete orders?'} size="sm"
        footer={<>
          <button type="button" className="btn2 flex-1" onClick={() => setAsk(null)}>Keep them</button>
          <button type="button" data-autofocus className="btn flex-1 !bg-none !bg-[#B42318]" onClick={() => { setAsk(null); (document.getElementById('bulk') as HTMLFormElement | null)?.requestSubmit() }}>{action === 'cancelled' ? 'Cancel orders' : 'Delete'}</button>
        </>}>
        <p className="text-[15px] text-[#404040] leading-relaxed">{ask}</p>
      </Modal>
    </>
  )
}

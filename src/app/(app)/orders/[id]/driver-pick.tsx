'use client'
import { useRef } from 'react'
import { useFormStatus } from 'react-dom'
import { Icon } from '@/components/ui/icon'
import { assignDriver } from './actions'

/** Driver for this order: picking one saves straight away. */
export function DriverPick({ id, driverId, drivers, locked }: { id: string; driverId: string | null; drivers: { id: string; name: string }[]; locked?: boolean }) {
  const form = useRef<HTMLFormElement>(null)
  const current = drivers.find((d) => d.id === driverId)
  return (
    <form ref={form} action={assignDriver} className="flex items-center gap-2.5 mb-4 px-3 py-2 rounded-2xl bg-[#F7F7F8]">
      <input type="hidden" name="id" value={id} />
      <span className="w-8 h-8 rounded-xl bg-white text-[#1849A9] flex items-center justify-center flex-none"><Icon name="truck" size={16} /></span>
      {locked ? <span className="flex-1 text-sm font-medium">{current?.name ?? 'No driver'}</span> : (
        <select name="driver_id" defaultValue={driverId ?? ''} key={driverId ?? ''} onChange={() => form.current?.requestSubmit()} aria-label="Driver"
          className="flex-1 min-w-0 h-9 bg-transparent text-sm font-semibold outline-none cursor-pointer">
          <option value="">{driverId && !current ? 'Driver (switched off)' : 'No driver yet'}</option>
          {drivers.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      )}
      <Saving />
    </form>
  )
}

function Saving() {
  const { pending } = useFormStatus()
  return pending ? <span className="cap">Saving…</span> : null
}

'use client'
import { useActionState } from 'react'
import { Icon, type IconName } from '@/components/ui/icon'
import { importCustomers, simulateWebsiteOrder, syncNow, testConnection, type SyncState } from './actions'

function ActionButton({ fn, label, icon, primary }: { fn: () => Promise<SyncState>; label: string; icon: IconName; primary?: boolean }) {
  const [state, action, pending] = useActionState<SyncState, FormData>(() => fn(), undefined)
  return (
    <form action={action} className="flex flex-col gap-2">
      <button className={primary ? 'btn' : 'btn2'} disabled={pending}><Icon name={icon} size={18} className={pending ? 'animate-spin' : ''} />{pending ? 'Working…' : label}</button>
      {state?.message ? <p role="status" className={`text-[13px] ${state.ok ? 'text-[#067647]' : 'text-[#B42318]'}`}>{state.message}</p> : null}
    </form>
  )
}

export function SyncButtons({ demo = false }: { demo?: boolean }) {
  return (
    <div className="grid gap-2.5 grid-cols-2 sm:grid-cols-3 items-start">
      <div className="col-span-2 sm:col-span-1"><ActionButton fn={syncNow} label="Sync orders now" icon="sync" primary /></div>
      <ActionButton fn={importCustomers} label="Import customers" icon="download" />
      <ActionButton fn={testConnection} label="Test connection" icon="check" />
      {demo ? <div className="col-span-2 sm:col-span-3 border-t border-dashed border-[#E5E5E5] pt-3"><p className="cap mb-2">Demo mode: send a fake website order through the real import code.</p><ActionButton fn={simulateWebsiteOrder} label="Simulate website order" icon="globe" primary /></div> : null}
    </div>
  )
}

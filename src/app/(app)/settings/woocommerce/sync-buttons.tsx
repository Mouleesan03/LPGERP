'use client'
import { useActionState, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Icon, type IconName } from '@/components/ui/icon'
import { importCustomers, importHistoryPage, simulateWebsiteOrder, syncNow, testConnection, type SyncState } from './actions'

function ActionButton({ fn, label, icon, primary }: { fn: () => Promise<SyncState>; label: string; icon: IconName; primary?: boolean }) {
  const [state, action, pending] = useActionState<SyncState, FormData>(() => fn(), undefined)
  return (
    <form action={action} className="flex flex-col gap-2">
      <button className={`${primary ? 'btn' : 'btn2'} w-full max-sm:!px-1.5 max-sm:!gap-1.5 max-sm:text-[13px] whitespace-nowrap`} disabled={pending}><Icon name={icon} size={18} className={pending ? 'animate-spin' : ''} />{pending ? 'Working…' : label}</button>
      {state?.message ? <p role="status" className={`text-[13px] ${state.ok ? 'text-[#067647]' : 'text-[#B42318]'}`}>{state.message}</p> : null}
    </form>
  )
}

/** Brings every past website order across, one page at a time, so no single request runs too long. */
function HistoryButton() {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  async function run() {
    setBusy(true)
    let created = 0, updated = 0, seen = 0, errors = 0, page = 1
    try {
      for (;;) {
        setMsg({ ok: true, text: `Working… ${seen} orders checked, ${created} added` })
        const r = await importHistoryPage(page)
        if (!r.ok) { setMsg({ ok: false, text: `${r.message ?? 'Import stopped.'} ${created} added so far. Press again to carry on.` }); return }
        seen += r.fetched ?? 0; created += r.created ?? 0; updated += r.updated ?? 0; errors += r.errors?.length ?? 0
        if (!r.more) break
        page++
      }
      setMsg({ ok: errors === 0, text: `Done. Checked ${seen} website orders: ${created} added, ${updated} updated, ${seen - created - updated - errors} already up to date${errors ? `, ${errors} had problems` : ''}.` })
      router.refresh()
    } catch {
      setMsg({ ok: false, text: `Connection lost. ${created} added so far. Press again to carry on.` })
    } finally { setBusy(false) }
  }
  return (
    <div className="flex flex-col gap-2">
      <button type="button" className="btn2" onClick={run} disabled={busy}><Icon name="download" size={18} className={busy ? 'animate-pulse' : ''} />{busy ? 'Importing…' : 'Import order history'}</button>
      <p className={`text-[13px] ${msg ? (msg.ok ? 'text-[#067647]' : 'text-[#B42318]') : 'text-[#737373]'}`} role="status">{msg?.text ?? 'Brings every website order across with its customer. Completed and older Processing orders (over 14 days) are recorded as delivered; recent ones stay open; cancelled stay cancelled. Safe to run again.'}</p>
    </div>
  )
}

export function SyncButtons({ demo = false }: { demo?: boolean }) {
  return (
    <div className="grid gap-2.5 grid-cols-2 sm:grid-cols-3 items-start">
      <div className="col-span-2 sm:col-span-1"><ActionButton fn={syncNow} label="Sync orders now" icon="sync" primary /></div>
      <ActionButton fn={importCustomers} label="Import customers" icon="download" />
      <ActionButton fn={testConnection} label="Test connection" icon="check" />
      <div className="col-span-2 sm:col-span-3 border-t border-dashed border-[#E5E5E5] pt-3"><HistoryButton /></div>
      {demo ? <div className="col-span-2 sm:col-span-3 border-t border-dashed border-[#E5E5E5] pt-3"><p className="cap mb-2">Demo mode: send a fake website order through the real import code.</p><ActionButton fn={simulateWebsiteOrder} label="Simulate website order" icon="globe" primary /></div> : null}
    </div>
  )
}

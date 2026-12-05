import { headers } from 'next/headers'
import { requireAdmin } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { env } from '@/lib/env'
import { formatDateTime, timeAgo } from '@/lib/dates'
import { Icon } from '@/components/ui/icon'
import { PageHead } from '@/components/ui/page-head'
import { SyncButtons } from './sync-buttons'
import { retryEvent, setWriteBack } from './actions'
import { writeBackOn } from '@/lib/woo/write'
import { isDemo } from '@/lib/demo/flag'
import { SettingsTabs } from '../settings-tabs'

export const metadata = { title: 'Website sync' }

const STATUS: Record<string, [string, string]> = { processed: ['#ECFDF3', '#067647'], failed: ['#FEF3F2', '#B42318'], pending: ['#FFFAEB', '#B54708'], skipped: ['#F4F4F5', '#525252'] }

export default async function WooSettingsPage() {
  const member = await requireAdmin()
  const supabase = await createClient()
  const h = await headers()
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'your-app.vercel.app'
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https')
  const webhookUrl = `${proto}://${host}/api/webhooks/woocommerce?org=${member.org.slug}`
  const configured = env.wooConfigured()
  const writeBack = writeBackOn(member.org.settings)
  const hasSecret = Boolean(process.env.WOO_WEBHOOK_SECRET)

  const [{ data: events }, { count: webCustomers }, { count: webOrders }] = await Promise.all([
    supabase.from('woo_sync_events').select('id, topic, woo_id, status, error, attempts, received_at').eq('org_id', member.org.id).order('received_at', { ascending: false }).limit(25),
    supabase.from('customers').select('id', { count: 'exact', head: true }).eq('org_id', member.org.id).eq('source', 'woocommerce'),
    supabase.from('orders').select('id', { count: 'exact', head: true }).eq('org_id', member.org.id).eq('source', 'woocommerce'),
  ])
  const tz = member.org.settings.timezone

  const checks = [
    { ok: configured, label: 'REST API keys', hint: configured ? (process.env.WOO_STORE_URL ?? '') : 'WOO_STORE_URL, WOO_CONSUMER_KEY, WOO_CONSUMER_SECRET' },
    { ok: hasSecret, label: 'Webhook secret', hint: hasSecret ? 'Set' : 'WOO_WEBHOOK_SECRET' },
    { ok: Boolean(process.env.CRON_SECRET), label: 'Backup sync once a day', hint: process.env.CRON_SECRET ? 'On' : 'CRON_SECRET' },
  ]

  return (
    <>
      <PageHead title="Settings" sub="hertsgas.co.uk → orders, live" />
      <SettingsTabs />

      <div className="grid gap-2 md:gap-3 grid-cols-3 mb-4">
        <div className="card p-3 md:p-4 min-w-0"><div className="cap truncate">Last sync</div><div className="text-base md:text-lg font-semibold mt-1 truncate">{member.org.wooLastSyncedAt ? timeAgo(member.org.wooLastSyncedAt) : 'Never'}</div></div>
        <div className="card p-3 md:p-4 min-w-0"><div className="cap truncate"><span className="md:hidden">Web orders</span><span className="hidden md:inline">Website orders imported</span></div><div className="num text-xl md:text-2xl font-semibold mt-1">{webOrders ?? 0}</div></div>
        <div className="card p-3 md:p-4 min-w-0"><div className="cap truncate"><span className="md:hidden">Customers</span><span className="hidden md:inline">Website customers</span></div><div className="num text-xl md:text-2xl font-semibold mt-1">{webCustomers ?? 0}</div></div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2 items-start mb-4 [&>*]:min-w-0">
        <section className="card p-4 md:p-5">
          <h2 className="h2 mb-3">Connection</h2>
          <ul className="flex flex-col gap-2.5 mb-4">
            {checks.map((c) => (
              <li key={c.label} className="flex items-center gap-3 text-sm">
                <span className="w-6 h-6 rounded-full flex items-center justify-center flex-none" style={{ background: c.ok ? '#ECFDF3' : '#FEF3F2', color: c.ok ? '#067647' : '#B42318' }}><Icon name={c.ok ? 'check' : 'x'} size={14} strokeWidth={2.4} /></span>
                <span className="flex-1 font-medium whitespace-nowrap">{c.label}</span><span className="cap truncate min-w-0 hidden sm:block">{c.hint}</span>
              </li>
            ))}
          </ul>
          <SyncButtons demo={isDemo()} />
          <form action={setWriteBack} className="mt-4 pt-4 border-t border-[#F1F1F2] flex items-center gap-3">
            <input type="hidden" name="on" value={writeBack ? '0' : '1'} />
            <span className="flex-1 min-w-0">
              <span className="block text-sm font-semibold">Update the website from here</span>
              <span className="cap">{writeBack ? 'On: prices and stock you set here go to the website, and orders delivered here are marked Completed there (WooCommerce emails the customer).' : 'Off: the website is only read. Turn on to manage prices, stock and order status from this app.'}</span>
            </span>
            <button className={writeBack ? 'btn2 !h-10 text-sm' : 'btn !h-10 text-sm'} disabled={!configured}>{writeBack ? 'Turn off' : 'Turn on'}</button>
          </form>
        </section>

        <details className="card p-4 md:p-5 text-sm group">
          <summary className="h2 cursor-pointer list-none flex items-center gap-2 min-h-[32px]"><Icon name="settings" size={18} className="text-[#737373]" /><span className="flex-1">Setup guide</span><Icon name="chev" size={18} className="text-[#A3A3A3] transition-transform group-open:rotate-90" /></summary>
          <div className="mt-3">
          <p className="text-[#525252] mb-3">In WordPress go to <b>WooCommerce → Settings → Advanced → Webhooks → Add webhook</b>. Create four webhooks with the same URL and secret:</p>
          <div className="lbl">Delivery URL</div>
          <code className="block p-3 rounded-xl bg-[#F4F4F5] text-[13px] break-all select-all mb-3">{webhookUrl}</code>
          <ul className="grid grid-cols-2 gap-1.5 mb-3">{['Order created', 'Order updated', 'Customer created', 'Customer updated'].map((t) => <li key={t} className="flex items-center gap-2"><span className="dot" style={{ background: '#C2410C' }} />{t}</li>)}</ul>
          <p className="text-[#525252]">Status <b>Active</b>, API version <b>WP REST API Integration v3</b>, Secret = the <code>WOO_WEBHOOK_SECRET</code> value. A new website order then appears here within seconds with a sound alert.</p>
          </div>
        </details>
      </div>

      <section className="card overflow-hidden">
        <h2 className="h2 px-4 md:px-5 pt-4 pb-2">Recent sync activity</h2>
        {events?.length ? (
          <table className="w-full">
            <thead><tr><th className="th">Event</th><th className="th hidden sm:table-cell">Received</th><th className="th">Result</th><th className="th" /></tr></thead>
            <tbody>
              {events.map((e) => {
                const [bg, fg] = STATUS[e.status] ?? STATUS.skipped
                return (
                  <tr key={e.id}>
                    <td className="td"><div className="font-medium">{e.topic}</div><div className="cap">#{e.woo_id ?? '—'}</div></td>
                    <td className="td hidden sm:table-cell cap">{formatDateTime(e.received_at, tz)}</td>
                    <td className="td"><span className="pill" style={{ background: bg, color: fg }}>{e.status}</span>{e.error ? <div className="cap mt-1 max-w-[320px] truncate" title={e.error}>{e.error}</div> : null}</td>
                    <td className="td text-right">{e.status === 'failed' ? <form action={retryEvent}><input type="hidden" name="id" value={e.id} /><button className="btn2 !h-9 text-sm">Retry</button></form> : null}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        ) : <p className="cap px-5 pb-5">No website events yet. Once the webhooks are added, every new order shows up here.</p>}
      </section>
    </>
  )
}

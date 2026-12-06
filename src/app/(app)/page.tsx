import Link from 'next/link'
import { requireStaff } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { todayIn, timeAgo } from '@/lib/dates'
import { env } from '@/lib/env'
import { statusMeta } from '@/lib/status'
import { Icon, type IconName } from '@/components/ui/icon'
import { PageHead, Empty } from '@/components/ui/page-head'
import { OrderList, ORDER_LIST_SELECT, type OrderListItem } from './order-row'

export const metadata = { title: 'Today' }

const FLOW = ['delivered', 'out_for_delivery', 'assigned', 'received'] as const
const SHORT: Record<string, string> = { delivered: 'done', out_for_delivery: 'out', assigned: 'assigned', received: 'new' }
const compact = (p: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: p >= 100000 ? 0 : 2 }).format(p / 100)

export default async function TodayPage() {
  const member = await requireStaff()
  const supabase = await createClient()
  const tz = member.org.settings.timezone
  const today = todayIn(tz)
  const org = member.org.id

  const [todays, waiting, web, failed, unmapped, failedSync, late] = await Promise.all([
    supabase.from('orders').select(ORDER_LIST_SELECT).eq('org_id', org).eq('delivery_date', today).neq('status', 'cancelled').order('created_at'),
    supabase.from('orders').select('id', { count: 'exact', head: true }).eq('org_id', org).eq('status', 'received'),
    supabase.from('orders').select('id', { count: 'exact', head: true }).eq('org_id', org).eq('source', 'woocommerce').gte('created_at', `${today}T00:00:00`),
    supabase.from('orders').select('id', { count: 'exact', head: true }).eq('org_id', org).eq('status', 'failed'),
    supabase.from('orders').select('id', { count: 'exact', head: true }).eq('org_id', org).eq('has_unmapped_items', true).in('status', ['received', 'assigned']),
    supabase.from('woo_sync_events').select('id', { count: 'exact', head: true }).eq('org_id', org).eq('status', 'failed'),
    supabase.from('orders').select('id', { count: 'exact', head: true }).eq('org_id', org).lt('delivery_date', today).in('status', ['received', 'assigned', 'out_for_delivery']),
  ])

  const rows = (todays.data ?? []) as unknown as OrderListItem[]
  const by = (s: string) => rows.filter((o) => o.status === s).length
  const value = rows.reduce((a, o) => a + o.total_pence, 0)
  const toCollect = rows.filter((o) => o.payment_status !== 'paid' && o.payment_plan === 'driver_collects').reduce((a, o) => a + o.total_pence, 0)
  const notAssigned = by('received')
  const greeting = new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'long', day: 'numeric', month: 'long' }).format(new Date())
  const firstName = member.fullName.split(/[\s@]/)[0]

  // Work that needs a person, most urgent first. Only shown when there is something to do.
  type Attention = { label: string; count: number; href: string; icon: IconName; tone: 'red' | 'amber' }
  const attention = ([
    { label: 'Overdue: not delivered', count: late.count ?? 0, href: '/orders?when=late', icon: 'alert', tone: 'red' },
    { label: 'Today: not started', count: notAssigned, href: '/deliveries', icon: 'planning', tone: 'amber' },
    { label: 'Failed: rebook', count: failed.count ?? 0, href: '/orders?status=failed', icon: 'alert', tone: 'red' },
    { label: 'Web items to check', count: unmapped.count ?? 0, href: '/orders?check=1', icon: 'globe', tone: 'amber' },
    { label: 'Sync problems', count: failedSync.count ?? 0, href: '/settings/woocommerce', icon: 'sync', tone: 'red' },
  ] satisfies Attention[]).filter((a) => a.count > 0)

  // List the day's deliveries in working order: still to go first, done last.
  const ORDER = ['received', 'assigned', 'out_for_delivery', 'failed', 'delivered']
  const sorted = [...rows].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status))

  return (
    <>
      <PageHead title={`Hello, ${firstName}`} sub={greeting}>
        <Link href="/orders/new" className="btn hidden desk:inline-flex"><Icon name="plus" size={18} />New order</Link>
      </PageHead>

      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3 mb-4">
        <Link href="/deliveries" className="card p-4 md:p-5 col-span-2 md:col-span-3 lg:col-span-2 hover:border-[#E5E5E5]">
          <div className="flex items-baseline"><span className="cap font-medium flex-1">Deliveries today</span><span className="cap">{by('delivered')}/{rows.length} done</span></div>
          <div className="num text-[30px] lg:text-[32px] font-semibold tracking-tight mt-1">{rows.length}</div>
          <div className="mt-2.5 h-2 rounded-full bg-[#F1F1F2] flex overflow-hidden" role="img" aria-label={FLOW.map((s) => `${by(s)} ${statusMeta(s).label.toLowerCase()}`).join(', ')}>
            {FLOW.map((s) => (by(s) ? <span key={s} style={{ width: `${(by(s) / rows.length) * 100}%`, background: statusMeta(s).dot }} /> : null))}
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1 mt-2">
            {FLOW.map((s) => <span key={s} className="cap flex items-center gap-1.5"><span className="dot" style={{ background: statusMeta(s).dot }} /><b className="font-semibold text-ink num">{by(s)}</b> <span className="sm:hidden">{SHORT[s]}</span><span className="hidden sm:inline">{statusMeta(s).label.toLowerCase()}</span></span>)}
          </div>
        </Link>
        <div className="col-span-2 md:col-span-3 lg:col-span-3 grid grid-cols-3 gap-3">
          <Stat href="/orders?status=received" icon="planning" label="Waiting" full="Not started yet" value={String(waiting.count ?? 0)} />
          <Stat href="/orders?source=woocommerce" icon="globe" label="Web today" full="Website orders today" value={String(web.count ?? 0)} />
          <Stat href="/orders?when=today" icon="finance" label="Due today" full={toCollect ? `Value due today, ${compact(toCollect)} to collect` : 'Value due today'} value={compact(value)} />
        </div>
      </div>

      {attention.length ? (
        <section className="card overflow-hidden mb-4" aria-labelledby="attention">
          <h2 id="attention" className="h2 px-4 md:px-5 pt-4 pb-1">Needs attention</h2>
          <ul>
            {attention.map((a) => (
              <li key={a.label} className="border-t border-[#F1F1F2] first:border-0">
                <Link href={a.href} className="flex items-center gap-3 px-4 md:px-5 py-3 min-h-[56px] hover:bg-[#FAFAFA]">
                  <span className="w-9 h-9 rounded-xl flex items-center justify-center flex-none" style={a.tone === 'red' ? { background: '#FEF3F2', color: '#B42318' } : { background: '#FFFAEB', color: '#B54708' }}><Icon name={a.icon} size={18} /></span>
                  <span className="flex-1 text-sm font-medium">{a.label}</span>
                  <span className="num font-semibold">{a.count}</span>
                  <Icon name="chev" size={18} className="text-[#A3A3A3]" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="flex items-center mb-3 mt-6"><h2 className="h2 flex-1">Today’s deliveries</h2><Link href="/orders" className="text-sm font-semibold text-[#C2410C] min-h-[44px] flex items-center">All</Link></div>
      {sorted.length
        ? <OrderList orders={sorted} tz={tz} />
        : <Empty title="Nothing to deliver today" body="New phone and website orders will show here."><Link href="/orders/new" className="btn">New order</Link></Empty>}

      <Link href="/settings/woocommerce" className="mt-4 flex items-center gap-2.5 px-1 py-2 text-[13px] text-[#525252]">
        <span className="dot" style={{ background: env.wooConfigured() ? '#12B76A' : '#F79009' }} />
        {env.wooConfigured()
          ? <>Website connected · last sync {member.org.wooLastSyncedAt ? timeAgo(member.org.wooLastSyncedAt) : 'not yet'}</>
          : <>Website not connected yet. Set it up in Settings.</>}
        <Icon name="chev" size={14} className="text-[#A3A3A3]" />
      </Link>
    </>
  )
}

function Stat({ href, icon, label, full, value }: { href: string; icon: IconName; label: string; full: string; value: string }) {
  return (
    <Link href={href} aria-label={`${full}: ${value}`} className="card p-3 sm:p-4 md:p-5 hover:border-[#E5E5E5] min-w-0">
      <Icon name={icon} size={18} className="text-[#A3A3A3]" />
      <div className="num text-[20px] sm:text-[26px] xl:text-[30px] font-semibold tracking-tight mt-1.5 truncate">{value}</div>
      <div className="cap truncate"><span className="desk:hidden">{label}</span><span className="hidden desk:inline">{full.split(',')[0]}</span></div>
    </Link>
  )
}

import Link from 'next/link'
import { requireStaff } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { todayIn, timeAgo } from '@/lib/dates'
import { env } from '@/lib/env'
import { statusMeta } from '@/lib/status'
import { formatPence } from '@/lib/money'
import { mapsLink } from '@/lib/phone'
import { depotFrom, isDeliveryLine } from '@/lib/delivery'
import { milesFor } from '@/lib/geo'
import { Icon, type IconName } from '@/components/ui/icon'
import { customerName, PaymentPill, SourceIcon, StatusPill } from '@/components/ui/status'
import { Miles, ORDER_LIST_SELECT, type OrderListItem } from './order-row'

export const metadata = { title: 'Today' }

const FLOW = ['delivered', 'out_for_delivery', 'assigned', 'received'] as const
const OPEN = ['received', 'assigned', 'out_for_delivery']
const compact = (p: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: p >= 100000 ? 0 : 2 }).format(p / 100)
const slotShort = (s?: string) => (!s || /^any ?time$/i.test(s) ? '' : s.replace(/\s*\(.*\)$/, ''))
const slotRank = (s?: string) => (/morning|am\b|before/i.test(s ?? '') ? 0 : /afternoon|pm\b/i.test(s ?? '') ? 1 : /evening/i.test(s ?? '') ? 2 : 3)

type Row = OrderListItem & { delivery_address: { postcode?: string; town?: string; line1?: string } | null }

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
    supabase.from('orders').select('id', { count: 'exact', head: true }).eq('org_id', org).lt('delivery_date', today).in('status', OPEN),
  ])

  const rows = (todays.data ?? []) as unknown as Row[]
  const dist = await milesFor(rows, depotFrom(member.org.settings))
  for (const o of rows) o.miles = dist.get(o)?.miles ?? null

  const by = (s: string) => rows.filter((o) => o.status === s).length
  const done = by('delivered')
  const togo = rows.filter((o) => OPEN.includes(o.status)).length
  const value = rows.reduce((a, o) => a + o.total_pence, 0)
  const toCollect = rows.filter((o) => OPEN.includes(o.status) && o.payment_status !== 'paid' && o.payment_plan === 'driver_collects').reduce((a, o) => a + o.total_pence, 0)
  const notStarted = by('received') + by('assigned')
  const date = new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'long', day: 'numeric', month: 'long' }).format(new Date())
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: 'numeric', hour12: false }).format(new Date()))
  const hello = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  const firstName = member.fullName.split(/[\s@]/)[0]
  const pct = rows.length ? done / rows.length : 0

  // Work that needs a person, most urgent first. Small chips: only shown when there is something to do.
  type Attention = { label: string; count: number; href: string; icon: IconName; tone: 'red' | 'amber' }
  const attention = ([
    { label: 'Overdue', count: late.count ?? 0, href: '/orders?when=late', icon: 'clock', tone: 'red' },
    { label: 'Failed: rebook', count: failed.count ?? 0, href: '/orders?status=failed', icon: 'alert', tone: 'red' },
    { label: 'Sync problems', count: failedSync.count ?? 0, href: '/settings/woocommerce', icon: 'sync', tone: 'red' },
    { label: 'Web items to check', count: unmapped.count ?? 0, href: '/orders?check=1', icon: 'globe', tone: 'amber' },
  ] satisfies Attention[]).filter((a) => a.count > 0)

  // Working order: still to go first (by time slot, then nearest), finished ones last.
  const rank = (o: Row) => (OPEN.includes(o.status) ? 0 : o.status === 'failed' ? 1 : 2)
  const sorted = [...rows].sort((a, b) => rank(a) - rank(b) || slotRank(a.delivery_slot) - slotRank(b.delivery_slot) || (a.miles ?? 1e9) - (b.miles ?? 1e9))

  return (
    <>
      {/* Hero: the day at a glance */}
      <section className="relative overflow-hidden rounded-[28px] p-5 md:p-6 mb-4 text-white desk:mr-14" style={{ background: 'radial-gradient(120% 140% at 100% 0%, #F97316 0%, #C2410C 45%, #7C2D12 100%)' }}>
        <div aria-hidden className="absolute -right-16 -bottom-24 w-72 h-72 rounded-full bg-white/10" />
        <div aria-hidden className="absolute right-24 -top-20 w-44 h-44 rounded-full bg-white/[.06]" />
        <div className="relative flex items-center gap-5">
          <div className="flex-1 min-w-0">
            <p className="text-[13px] font-medium text-white/75">{date}</p>
            <h1 className="text-[24px] md:text-[32px] font-semibold tracking-tight leading-tight mt-0.5">{hello}, {firstName}</h1>
            <p className="text-sm md:text-[15px] text-white/85 mt-1.5">
              {rows.length === 0 ? 'No deliveries booked for today yet.'
                : togo === 0 ? `All ${rows.length} deliveries done today. Nice work.`
                : <>{togo} deliver{togo === 1 ? 'y' : 'ies'} to go{toCollect ? <> · <b className="font-semibold text-white">{compact(toCollect)}</b> to collect</> : null}</>}
            </p>
          </div>
          <Ring pct={pct} label={`${done}/${rows.length}`} />
        </div>
        <div className="relative grid grid-cols-2 sm:flex gap-2 mt-4">
          <Link href="/deliveries" className="inline-flex items-center justify-center gap-2 h-11 px-4 whitespace-nowrap rounded-2xl bg-white text-[#9A3412] text-sm font-semibold shadow-sm hover:bg-white/95"><Icon name="route" size={18} />{notStarted ? `Start run (${notStarted})` : 'Delivery run'}</Link>
          <Link href="/orders/new" className="inline-flex items-center justify-center gap-2 h-11 px-4 whitespace-nowrap rounded-2xl bg-white/15 text-white text-sm font-semibold ring-1 ring-inset ring-white/25 hover:bg-white/20"><Icon name="plus" size={18} />New order</Link>
        </div>
      </section>

      {/* Key numbers */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
        <Stat href="/deliveries" icon="truck" tint={['#FFF4ED', '#C2410C']} label="Today" value={String(rows.length)}
          foot={<span className="flex h-1.5 rounded-full bg-[#F1F1F2] overflow-hidden mt-2">{FLOW.map((s) => (by(s) ? <span key={s} style={{ width: `${(by(s) / rows.length) * 100}%`, background: statusMeta(s).dot }} /> : null))}</span>} />
        <Stat href="/orders?status=received" icon="clock" tint={['#F4F4F5', '#404040']} label="Not started" value={String(waiting.count ?? 0)} />
        <Stat href="/orders?source=woocommerce" icon="globe" tint={['#F4EBFF', '#6941C6']} label="Website today" value={String(web.count ?? 0)} />
        <Stat href="/orders?when=today" icon="coins" tint={['#ECFDF3', '#067647']} label="Value today" value={compact(value)} />
      </div>

      {/* Needs attention: compact chips */}
      {attention.length ? (
        <div className="flex items-center gap-2 mb-5 overflow-x-auto -mx-1 px-1 pb-1 [scrollbar-width:none]" role="group" aria-label="Needs attention">
          <span className="cap font-semibold flex-none mr-0.5">Needs attention</span>
          {attention.map((a) => (
            <Link key={a.label} href={a.href} className={`flex-none inline-flex items-center gap-1.5 h-9 pl-2.5 pr-2 rounded-full border text-[13px] font-medium ${a.tone === 'red' ? 'bg-[#FEF3F2] border-[#FECDCA] text-[#B42318]' : 'bg-[#FFFAEB] border-[#FEDF89] text-[#B54708]'}`}>
              <Icon name={a.icon} size={15} />{a.label}<b className="num font-bold bg-white/70 rounded-full px-1.5 min-w-6 text-center">{a.count}</b><Icon name="chev" size={14} className="opacity-60" />
            </Link>
          ))}
        </div>
      ) : null}

      {/* Today's deliveries as cards */}
      <div className="flex items-center mb-3"><h2 className="h2 flex-1">Today’s deliveries</h2><Link href="/orders?when=today" className="text-sm font-semibold text-[#C2410C] min-h-[44px] flex items-center gap-1">All<Icon name="chev" size={16} /></Link></div>
      {sorted.length ? (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {sorted.map((o) => <DeliveryCard key={o.id} o={o} />)}
        </ul>
      ) : (
        <div className="card p-8 text-center">
          <span className="w-12 h-12 rounded-2xl bg-[#FFF4ED] text-[#C2410C] flex items-center justify-center mx-auto"><Icon name="truck" size={24} /></span>
          <p className="font-semibold mt-3">Nothing to deliver today</p>
          <p className="cap mt-1">New phone and website orders will show here.</p>
          <Link href="/orders/new" className="btn mt-4 inline-flex"><Icon name="plus" size={18} />New order</Link>
        </div>
      )}

      <Link href="/settings/woocommerce" className="mt-5 inline-flex items-center gap-2.5 px-3 py-2 rounded-full bg-white border border-[#EBEBEB] text-[13px] text-[#525252]">
        <span className="relative flex w-2 h-2"><span className="absolute inset-0 rounded-full animate-ping opacity-60" style={{ background: env.wooConfigured() ? '#12B76A' : '#F79009' }} /><span className="relative w-2 h-2 rounded-full" style={{ background: env.wooConfigured() ? '#12B76A' : '#F79009' }} /></span>
        {env.wooConfigured()
          ? <>Website connected · last sync {member.org.wooLastSyncedAt ? timeAgo(member.org.wooLastSyncedAt) : 'not yet'}</>
          : <>Website not connected yet. Set it up in Settings.</>}
        <Icon name="chev" size={14} className="text-[#A3A3A3]" />
      </Link>
    </>
  )
}

function Ring({ pct, label }: { pct: number; label: string }) {
  const r = 34, c = 2 * Math.PI * r
  return (
    <div className="relative w-[84px] h-[84px] md:w-[112px] md:h-[112px] flex-none" role="img" aria-label={`${label} delivered`}>
      <svg viewBox="0 0 80 80" className="w-full h-full -rotate-90">
        <circle cx="40" cy="40" r={r} fill="none" stroke="rgba(255,255,255,.18)" strokeWidth="7" />
        <circle cx="40" cy="40" r={r} fill="none" stroke="#fff" strokeWidth="7" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - pct)} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="num text-xl md:text-2xl font-semibold leading-none">{label}</span>
        <span className="text-[11px] text-white/75 mt-1">done</span>
      </div>
    </div>
  )
}

function Stat({ href, icon, tint, label, value, foot }: { href: string; icon: IconName; tint: [string, string]; label: string; value: string; foot?: React.ReactNode }) {
  return (
    <Link href={href} aria-label={`${label}: ${value}`} className="card p-4 hover:border-[#E5E5E5] min-w-0 transition hover:-translate-y-px">
      <div className="flex items-center gap-2">
        <span className="w-8 h-8 rounded-xl flex items-center justify-center flex-none" style={{ background: tint[0], color: tint[1] }}><Icon name={icon} size={17} /></span>
        <span className="cap font-medium truncate">{label}</span>
      </div>
      <div className="num text-[24px] md:text-[28px] font-semibold tracking-tight mt-2 truncate leading-tight">{value}</div>
      {foot}
    </Link>
  )
}

function DeliveryCard({ o }: { o: Row }) {
  const name = customerName(o.customers)
  const m = statusMeta(o.status)
  const finished = !OPEN.includes(o.status)
  const items = o.order_items.filter((i) => !isDeliveryLine(i))
  const phone = o.customers?.phone
  const a = o.delivery_address ?? {}
  return (
    <li className={`card relative overflow-hidden flex flex-col ${finished ? 'opacity-70' : ''}`}>
      <span aria-hidden className="absolute left-0 top-0 bottom-0 w-1" style={{ background: m.dot }} />
      <Link href={`/orders/${o.id}`} className="p-4 pl-5 flex-1 block hover:bg-[#FAFAFA]">
        <div className="flex items-start gap-2">
          <SourceIcon source={o.source} />
          <div className="flex-1 min-w-0">
            <div className="font-semibold truncate">{name}</div>
            <div className="cap flex items-center gap-1.5 mt-0.5 min-w-0"><span className="truncate">{[a.postcode, a.town].filter(Boolean).join(' ')}</span><Miles m={o.miles} /></div>
          </div>
          <span className="num font-semibold whitespace-nowrap">{formatPence(o.total_pence)}</span>
        </div>
        <ul className="mt-3 flex flex-col gap-1 text-[13px] text-[#404040]">
          {items.slice(0, 3).map((i, n) => <li key={n} className="flex items-center gap-2 min-w-0"><span className="num font-semibold text-[#737373] w-6 flex-none">{i.quantity}×</span><span className="truncate">{i.description}</span></li>)}
          {items.length > 3 ? <li className="cap pl-8">+{items.length - 3} more</li> : null}
        </ul>
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <StatusPill status={o.status} />
          <PaymentPill plan={o.payment_plan} status={o.payment_status} short />
          {slotShort(o.delivery_slot) ? <span className="pill !bg-[#EFF4FF] !text-[#1849A9]"><Icon name="clock" size={13} strokeWidth={2.2} className="-ml-0.5" />{slotShort(o.delivery_slot)}</span> : null}
        </div>
      </Link>
      {!finished ? (
        <div className="grid grid-cols-2 border-t border-[#F1F1F2] text-[13px] font-semibold text-[#404040]">
          <a href={phone ? `tel:${phone}` : undefined} aria-disabled={!phone} className={`flex items-center justify-center gap-1.5 h-11 hover:bg-[#FAFAFA] ${phone ? '' : 'opacity-40 pointer-events-none'}`}><Icon name="phone" size={16} />Call</a>
          <a href={mapsLink(a)} target="_blank" rel="noopener noreferrer" className="flex items-center justify-center gap-1.5 h-11 border-l border-[#F1F1F2] hover:bg-[#FAFAFA]"><Icon name="pin" size={16} />Navigate</a>
        </div>
      ) : null}
    </li>
  )
}

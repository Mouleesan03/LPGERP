import Link from 'next/link'
import { isManager, requireStaff } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { startOfDayUtc, todayIn, timeAgo } from '@/lib/dates'
import { addDays } from '@/lib/reports'
import { env } from '@/lib/env'
import { statusMeta } from '@/lib/status'
import { formatPence } from '@/lib/money'
import { mapsLink } from '@/lib/phone'
import { depotFrom, fmtMiles, isDeliveryLine, slotRank } from '@/lib/delivery'
import { milesFor, nearestRoute } from '@/lib/geo'
import { DeliverButton } from './orders/[id]/order-actions'
import { Icon, type IconName } from '@/components/ui/icon'
import { customerName } from '@/components/ui/status'
import { ORDER_LIST_SELECT, type OrderListItem } from './order-row'

export const metadata = { title: 'Today' }

const FLOW = ['delivered', 'out_for_delivery', 'assigned', 'received'] as const
const OPEN = ['received', 'assigned', 'out_for_delivery']
const compact = (p: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: p >= 100000 ? 0 : 2 }).format(p / 100)
const slotShort = (s?: string) => (!s || /^any ?time$/i.test(s) ? '' : s.replace(/\s*\(.*\)$/, ''))

type Row = OrderListItem & { delivery_address: { postcode?: string; town?: string; line1?: string } | null; order_items: { description: string; quantity: number; product_id?: string | null; cylinder_option?: string | null }[] }

export default async function TodayPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams
  const member = await requireStaff()
  const admin = isManager(member.role)
  const supabase = await createClient()
  const tz = member.org.settings.timezone
  const today = todayIn(tz)
  const org = member.org.id

  const [todays, waiting, web, failed, unmapped, failedSync, late, recentDone] = await Promise.all([
    supabase.from('orders').select(ORDER_LIST_SELECT).eq('org_id', org).eq('delivery_date', today).neq('status', 'cancelled').order('created_at'),
    supabase.from('orders').select('id', { count: 'exact', head: true }).eq('org_id', org).eq('status', 'received'),
    supabase.from('orders').select('id', { count: 'exact', head: true }).eq('org_id', org).eq('source', 'woocommerce').gte('created_at', startOfDayUtc(today, tz)),
    supabase.from('orders').select('id', { count: 'exact', head: true }).eq('org_id', org).eq('status', 'failed'),
    supabase.from('orders').select('id', { count: 'exact', head: true }).eq('org_id', org).eq('has_unmapped_items', true).in('status', ['received', 'assigned']),
    supabase.from('woo_sync_events').select('id', { count: 'exact', head: true }).eq('org_id', org).eq('status', 'failed'),
    supabase.from('orders').select('id', { count: 'exact', head: true }).eq('org_id', org).lt('delivery_date', today).in('status', OPEN),
    // Delivered in the last 7 days where the driver counted fewer empties than exchange cylinders
    supabase.from('orders').select('id, empties_back, order_items ( quantity, cylinder_option )').eq('org_id', org).eq('status', 'delivered').not('empties_back', 'is', null).gte('delivery_date', addDays(today, -7)),
  ])
  const emptiesShort = ((recentDone.data ?? []) as { empties_back: number; order_items: { quantity: number; cylinder_option: string | null }[] }[])
    .filter((o) => o.empties_back < o.order_items.filter((i) => i.cylinder_option === 'exchange').reduce((n, i) => n + i.quantity, 0)).length

  if (todays.error) throw new Error('Could not load today')
  const rows = (todays.data ?? []) as unknown as Row[]
  const dist = await milesFor(rows, depotFrom(member.org.settings))
  for (const o of rows) o.miles = dist.get(o)?.miles ?? null

  const by = (s: string) => rows.filter((o) => o.status === s).length
  const done = by('delivered')
  const togo = rows.filter((o) => OPEN.includes(o.status)).length
  const value = rows.reduce((a, o) => a + o.total_pence, 0)
  const toCollect = rows.filter((o) => OPEN.includes(o.status) && o.payment_status !== 'paid' && o.payment_plan === 'driver_collects').reduce((a, o) => a + o.total_pence - (o.paid_pence ?? 0), 0)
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
    { label: 'No driver today', count: rows.filter((o) => OPEN.includes(o.status) && !(o as { driver_id?: string | null }).driver_id).length, href: '/deliveries', icon: 'truck', tone: 'amber' },
    { label: 'Empties missing', count: emptiesShort, href: '/orders?status=delivered', icon: 'repeat', tone: 'amber' },
    { label: 'Sync problems', count: admin ? failedSync.count ?? 0 : 0, href: '/settings/woocommerce', icon: 'sync', tone: 'red' },
    { label: 'Web items to check', count: unmapped.count ?? 0, href: '/orders?check=1', icon: 'globe', tone: 'amber' },
  ] satisfies Attention[]).filter((a) => a.count > 0)

  // Same order as the Delivery run: each time slot in turn, always the nearest next stop from the shop.
  const shop = depotFrom(member.org.settings)
  const open = rows.filter((o) => OPEN.includes(o.status))
  const togoList: Row[] = []
  for (const r of [0, 1, 2, 3]) {
    const from = togoList.length ? dist.get(togoList[togoList.length - 1])?.point ?? shop : shop
    togoList.push(...nearestRoute(open.filter((o) => slotRank(o.delivery_slot) === r), (o) => dist.get(o)?.point ?? null, from))
  }
  const doneList = rows.filter((o) => !OPEN.includes(o.status)).sort((a, b) => (a.status === 'failed' ? -1 : 0) - (b.status === 'failed' ? -1 : 0))

  return (
    <>
      {error === 'admins-only' ? <p role="alert" className="card px-4 py-3 mb-4 text-sm !bg-[#FFFAEB] !border-[#FEDF89] text-[#B54708]">Only an owner or admin can open that page.</p> : null}
      {/* Hero: the day at a glance */}
      <section className="relative overflow-hidden rounded-[28px] p-5 md:p-6 mb-4 text-white" style={{ background: 'radial-gradient(120% 140% at 100% 0%, #F97316 0%, #C2410C 45%, #7C2D12 100%)' }}>
        <div aria-hidden className="absolute -right-16 -bottom-24 w-72 h-72 rounded-full bg-white/10" />
        <div aria-hidden className="absolute right-24 -top-20 w-44 h-44 rounded-full bg-white/[.06]" />
        <div className="relative flex items-center gap-5">
          <div className="flex-1 min-w-0">
            <p className="text-[13px] font-medium text-white/75">{date}</p>
            <h1 className="text-[24px] md:text-[32px] font-semibold tracking-tight leading-tight mt-0.5">{hello}, {firstName}</h1>
            <p className="text-sm md:text-[15px] text-white/85 mt-1.5">
              {rows.length === 0 ? 'No deliveries booked for today yet.'
                : togo === 0 ? (by('failed') ? `${done} delivered, ${by('failed')} failed today.` : `All ${rows.length} deliveries done today. Nice work.`)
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

      {/* Today's deliveries: what is left, as cards in route order; finished ones as slim rows */}
      <div className="flex items-center mb-3"><h2 className="h2 flex-1">To deliver{togoList.length ? <span className="num text-[#A3A3A3] font-medium"> · {togoList.length}</span> : null}</h2><Link href="/deliveries" className="text-sm font-semibold text-[#C2410C] min-h-[44px] flex items-center gap-1"><Icon name="route" size={16} />Open run</Link></div>
      {togoList.length ? (
        <ol className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {togoList.map((o, n) => <DeliveryCard key={o.id} o={o} n={n + 1} />)}
        </ol>
      ) : (
        <div className="card p-8 text-center">
          <span className="w-12 h-12 rounded-2xl bg-[#ECFDF3] text-[#067647] flex items-center justify-center mx-auto"><Icon name={rows.length ? 'check' : 'truck'} size={24} /></span>
          <p className="font-semibold mt-3">{rows.length ? 'All done for today' : 'Nothing to deliver today'}</p>
          <p className="cap mt-1">New phone and website orders will show here.</p>
          <Link href="/orders/new" className="btn mt-4 inline-flex"><Icon name="plus" size={18} />New order</Link>
        </div>
      )}

      {doneList.length ? (
        <section className="mt-6">
          <h2 className="h2 mb-3">Done<span className="num text-[#A3A3A3] font-medium"> · {doneList.length}</span></h2>
          <ul className="card divide-y divide-[#F2F2F2] overflow-hidden">
            {doneList.map((o) => {
              const ok = o.status === 'delivered'
              return (
                <li key={o.id}><Link href={`/orders/${o.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-[#FAFAFA]">
                  <span className={`w-7 h-7 rounded-full flex items-center justify-center flex-none ${ok ? 'bg-[#ECFDF3] text-[#067647]' : 'bg-[#FEF3F2] text-[#B42318]'}`}><Icon name={ok ? 'check' : 'alert'} size={15} strokeWidth={2.4} /></span>
                  <span className="flex-1 min-w-0 truncate"><span className="font-medium">{customerName(o.customers)}</span><span className="cap"> · {o.delivery_address?.postcode}</span>{ok ? null : <span className="text-[13px] font-semibold text-[#B42318]"> · Failed, rebook</span>}</span>
                  {o.payment_status !== 'paid' && ok && o.payment_plan === 'driver_collects' ? <span className="text-[12px] font-semibold text-[#B42318] whitespace-nowrap">Not paid</span> : null}
                  <span className="num font-semibold whitespace-nowrap">{formatPence(o.total_pence)}</span>
                </Link></li>
              )
            })}
          </ul>
        </section>
      ) : null}

      {admin ? <Link href="/settings/woocommerce" className="mt-5 inline-flex items-center gap-2.5 px-3 py-2 rounded-full bg-white border border-[#EBEBEB] text-[13px] text-[#525252]">
        <span className="relative flex w-2 h-2"><span className="absolute inset-0 rounded-full animate-ping opacity-60" style={{ background: env.wooConfigured() ? '#12B76A' : '#F79009' }} /><span className="relative w-2 h-2 rounded-full" style={{ background: env.wooConfigured() ? '#12B76A' : '#F79009' }} /></span>
        {env.wooConfigured()
          ? <>Website connected · last sync {member.org.wooLastSyncedAt ? timeAgo(member.org.wooLastSyncedAt) : 'not yet'}</>
          : <>Website not connected yet. Set it up in Settings.</>}
        <Icon name="chev" size={14} className="text-[#A3A3A3]" />
      </Link> : null}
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

function DeliveryCard({ o, n }: { o: Row; n: number }) {
  const name = customerName(o.customers)
  const items = o.order_items.filter((i) => !isDeliveryLine(i))
  const phone = o.customers?.phone
  const a = o.delivery_address ?? {}
  const collect = o.payment_status !== 'paid' && o.payment_plan === 'driver_collects'
  const onWay = o.status === 'out_for_delivery'
  const itemText = items.map((i) => `${i.quantity} × ${i.description}${i.cylinder_option === 'new' ? ' (new cylinder)' : i.cylinder_option === 'exchange' ? ' (collect empty)' : ''}`)
  return (
    <li className="card p-4 flex flex-col">
      <Link href={`/orders/${o.id}`} className="flex items-start gap-3 flex-1">
        <span className={`w-9 h-9 rounded-full num font-semibold flex items-center justify-center flex-none ${onWay ? 'bg-[#C2410C] text-white' : 'bg-[#FFF1E6] text-[#C2410C]'}`} title={onWay ? 'On the way' : 'Not started'}>{n}</span>
        <span className="flex-1 min-w-0">
          <span className="flex items-baseline gap-2"><span className="font-semibold truncate flex-1">{name}</span>{slotShort(o.delivery_slot) ? <span className="cap font-medium whitespace-nowrap">{slotShort(o.delivery_slot)}</span> : null}</span>
          <span className="block text-[13px] text-[#525252] mt-0.5">{[a.line1, a.postcode].filter(Boolean).join(', ')} {o.miles != null ? <span className="text-[#A3A3A3] whitespace-nowrap">· {fmtMiles(o.miles)}</span> : null}</span>
          <span className="block text-[13px] text-[#404040] mt-2">{items.map((i) => `${i.quantity}× ${i.description}`).join(', ')}</span>
          <span className="flex items-center gap-2 mt-2.5">
            {collect ? <span className="text-[15px] font-semibold text-[#B42318] flex items-center gap-1.5"><Icon name="coins" size={17} />Collect {formatPence(o.total_pence - (o.paid_pence ?? 0))}</span>
              : <span className="text-[13px] font-medium text-[#067647] flex items-center gap-1.5"><Icon name="check" size={15} strokeWidth={2.4} />{o.payment_status === 'paid' ? 'Paid' : o.payment_plan === 'on_account' ? 'On account' : 'Awaiting payment'} · <span className="num text-[#404040]">{formatPence(o.total_pence)}</span></span>}
          </span>
        </span>
      </Link>
      <div className="flex gap-2 mt-3.5">
        <div className="flex-1 min-w-0">
          <DeliverButton id={o.id} orderNo={o.order_no} customer={name} signer={o.customers?.company_name ? '' : name} total={o.total_pence - (o.paid_pence ?? 0)} items={itemText}
            address={[a.line1, a.town, a.postcode].filter(Boolean).join(', ')} collect={collect} empties={o.order_items.filter((i) => i.cylinder_option === 'exchange').reduce((n, i) => n + i.quantity, 0)} label="Delivered" icon="check" className="!h-11" />
        </div>
        <a href={phone ? `tel:${phone}` : undefined} aria-label={`Call ${name}`} aria-disabled={!phone} className={`btn2 ib !w-11 !h-11 ${phone ? '' : 'opacity-40 pointer-events-none'}`}><Icon name="phone" size={18} /></a>
        <a href={mapsLink(a)} target="_blank" rel="noopener noreferrer" aria-label={`Navigate to ${a.postcode ?? name}`} className="btn2 ib !w-11 !h-11"><Icon name="pin" size={18} /></a>
      </div>
    </li>
  )
}

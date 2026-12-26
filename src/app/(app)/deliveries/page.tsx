import { VanList } from './van-list'
import Link from 'next/link'
import { requireStaff } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { formatDay, todayIn } from '@/lib/dates'
import { addDays } from '@/lib/reports'
import { formatPence } from '@/lib/money'
import { mapsLink, routeLinks, waLink } from '@/lib/phone'
import { businessDetails } from '@/lib/invoice/business'
import { PageHead } from '@/components/ui/page-head'
import { Icon, WaIcon } from '@/components/ui/icon'
import { customerName, StatusPill } from '@/components/ui/status'
import { SubmitButton } from '@/components/ui/confirm-button'
import { DeliverButton } from '../orders/[id]/order-actions'
import { DriverChip, Miles } from '../order-row'
import { driversOf, firstName } from '@/lib/team'
import { milesFor, nearestRoute } from '@/lib/geo'
import { depotFrom, fmtMiles, isDeliveryLine, slotRank } from '@/lib/delivery'
import { moveOverdueToToday, startRun } from './actions'

export const metadata = { title: 'Delivery run' }

type Addr = { name?: string; company?: string; line1?: string; line2?: string; town?: string; postcode?: string; access_notes?: string }
type Stop = {
  id: string; order_no: string; status: string; delivery_date: string; delivery_slot: string; delivery_notes: string
  payment_plan: string; payment_status: string; total_pence: number; paid_pence?: number | null; delivery_address: Addr | null
  customers: { first_name: string; last_name: string; company_name: string; phone: string } | null
  order_items: { description: string; quantity: number; cylinder_option: string | null; product_id: string | null }[]
  address_id: string | null; customer_addresses: { lat: number | null; lng: number | null } | null
  driver_id: string | null
  failed_reason: string | null; empties_back: number | null; delivered_at: string | null; completed_by: string | null; signed_name: string | null
}
const SELECT = 'id, order_no, status, driver_id, failed_reason, empties_back, delivered_at, completed_by, signed_name, delivery_date, delivery_slot, delivery_notes, payment_plan, payment_status, total_pence, paid_pence, delivery_address, customers ( first_name, last_name, company_name, phone ), order_items ( description, quantity, cylinder_option, product_id ), address_id, customer_addresses ( lat, lng )'
const OPEN = ['received', 'assigned', 'out_for_delivery']
const backOf = (o: { order_items: { quantity: number; cylinder_option: string | null }[] }) => o.order_items.filter((i) => i.cylinder_option === 'exchange').reduce((n, i) => n + i.quantity, 0)


export default async function DeliveriesPage({ searchParams }: { searchParams: Promise<{ date?: string; driver?: string }> }) {
  const sp = await searchParams
  const member = await requireStaff()
  const tz = member.org.settings.timezone
  const today = todayIn(tz)
  const date = /^\d{4}-\d{2}-\d{2}$/.test(sp.date ?? '') ? sp.date! : today
  const supabase = await createClient()
  const [{ data: day, error: dayErr }, { data: late }] = await Promise.all([
    supabase.from('orders').select(SELECT).eq('org_id', member.org.id).eq('delivery_date', date).in('status', [...OPEN, 'delivered', 'failed']),
    date === today ? supabase.from('orders').select('id', { count: 'exact' }).eq('org_id', member.org.id).lt('delivery_date', today).in('status', OPEN) : Promise.resolve({ data: [] }),
  ])
  if (dayErr) throw new Error('Could not load the delivery run')
  const drivers = await driversOf(member.org.id)
  const everyone = ((day ?? []) as unknown as Stop[]).map((o) => ({ ...o, order_items: o.order_items.filter((i) => !isDeliveryLine(i)) }))
  // One driver's run (or the jobs nobody has yet)
  const who = sp.driver === 'none' || drivers.some((d) => d.user_id === sp.driver) ? sp.driver! : ''
  const all = who ? everyone.filter((o) => (who === 'none' ? !o.driver_id : o.driver_id === who)) : everyone
  const driverName = (id: string | null) => (id ? firstName(drivers.find((d) => d.user_id === id)?.full_name ?? '') : '')
  const q = (patch: Record<string, string | undefined>) => { const p = new URLSearchParams(); const m = { date: date === today ? undefined : date, driver: who || undefined, ...patch }; Object.entries(m).forEach(([k, v]) => { if (v) p.set(k, v) }); const x = p.toString(); return x ? `/deliveries?${x}` : '/deliveries' }
  const shop = depotFrom(member.org.settings)
  const geo = await milesFor(all, shop)
  // Route: each time slot in turn; inside a slot, always the nearest next stop (starting from the shop).
  const open = all.filter((o) => OPEN.includes(o.status))
  const togo: Stop[] = []
  for (const rank of [0, 1, 2, 3]) {
    const group = open.filter((o) => slotRank(o.delivery_slot) === rank)
    const from = togo.length ? geo.get(togo[togo.length - 1])?.point ?? shop : shop
    togo.push(...nearestRoute(group, (o) => geo.get(o)?.point ?? null, from))
  }
  const totalMiles = togo.reduce((a, o) => Math.max(a, geo.get(o)?.miles ?? 0), 0)
  const done = all.filter((o) => !OPEN.includes(o.status))
  const overdue = late?.length ?? 0
  const notStarted = togo.filter((o) => o.status !== 'out_for_delivery').length

  // What to put in the van: each product, split by exchange (bring an empty back) and new cylinder.
  const load = new Map<string, { qty: number; exchange: number; fresh: number }>()
  for (const o of togo) for (const i of o.order_items) {
    const l = load.get(i.description) ?? { qty: 0, exchange: 0, fresh: 0 }
    l.qty += i.quantity
    if (i.cylinder_option === 'exchange') l.exchange += i.quantity
    if (i.cylinder_option === 'new') l.fresh += i.quantity
    load.set(i.description, l)
  }
  const loadRows = [...load.entries()].sort((a, b) => b[1].qty - a[1].qty)
  const toCollect = togo.filter((o) => o.payment_status !== 'paid' && o.payment_plan === 'driver_collects').reduce((a, o) => a + o.total_pence - (o.paid_pence ?? 0), 0)
  const empties = loadRows.reduce((a, [, l]) => a + l.exchange, 0)
  const depot = member.org.settings.depot_postcode || 'HP1 3BP'
  const routes = routeLinks(depot, togo.map((o) => o.delivery_address ?? {}))
  const biz = businessDetails(member.org)

  return (
    <>
      <PageHead title="Delivery run" sub={`${formatDay(date, tz)} · ${togo.length} to go${done.length ? ` · ${done.length} done` : ''}`}>
        <div className="flex items-center gap-1.5">
          <Link href={q({ date: addDays(date, -1) })} className="btn2 ib" aria-label="Previous day"><Icon name="back" size={18} /></Link>
          {date !== today ? <Link href={q({ date: undefined })} className="btn2 !h-11 text-sm">Today</Link> : null}
          <Link href={q({ date: addDays(date, 1) })} className="btn2 ib" aria-label="Next day"><Icon name="chev" size={18} /></Link>
        </div>
      </PageHead>

      {drivers.length ? (
        <nav className="flex items-center gap-2 mb-4 overflow-x-auto -mx-1 px-1 pb-1 [scrollbar-width:none]" aria-label="Driver">
          <Icon name="truck" size={16} className="text-[#A3A3A3] flex-none" />
          {[{ id: '', label: 'Everyone', n: everyone.filter((o) => OPEN.includes(o.status)).length }, ...drivers.map((d) => ({ id: d.user_id, label: d.full_name, n: everyone.filter((o) => o.driver_id === d.user_id && OPEN.includes(o.status)).length })), { id: 'none', label: 'No driver', n: everyone.filter((o) => !o.driver_id && OPEN.includes(o.status)).length }].map((t) => (
            <Link key={t.id || 'all'} href={q({ driver: t.id || undefined })} aria-current={who === t.id ? 'true' : undefined} className={`pill flex-none !py-1.5 ${who === t.id ? '!bg-ink !text-white' : '!bg-white border border-[#E5E5E5] !text-[#404040]'}`}>{t.label}<span className="num opacity-70">{t.n}</span></Link>
          ))}
        </nav>
      ) : null}

      {overdue ? (
        <div role="status" className="card px-4 py-3 mb-4 flex flex-wrap items-center gap-3 !bg-[#FFFAEB] !border-[#FEDF89] text-[#B54708] text-sm">
          <Icon name="alert" size={18} /><span className="flex-1 min-w-[180px]"><b className="font-semibold">{overdue} order{overdue === 1 ? '' : 's'} from earlier days</b> not delivered yet.</span>
          <Link href="/orders?when=late" className="font-semibold underline">View</Link>
          <form action={moveOverdueToToday}><SubmitButton className="btn2 !h-9 text-sm">Move to today</SubmitButton></form>
        </div>
      ) : null}

      {togo.length ? (
        <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_300px] lg:grid-cols-[minmax(0,1fr)_340px] items-start">
          <ol className="flex flex-col gap-3 min-w-0">
            {togo.map((o, n) => {
              const a = o.delivery_address ?? {}
              const name = customerName(o.customers)
              const phone = o.customers?.phone ?? ''
              const first = o.customers?.first_name || name.split(' ')[0]
              const collect = o.payment_status !== 'paid' && o.payment_plan === 'driver_collects'
              const onWay = o.status === 'out_for_delivery'
              const items = o.order_items.map((i) => `${i.quantity} × ${i.description}${i.cylinder_option === 'new' ? ' (new cylinder)' : i.cylinder_option === 'exchange' ? ' (collect empty)' : ''}`)
              const empties = o.order_items.filter((i) => i.cylinder_option === 'exchange').reduce((x, i) => x + i.quantity, 0)
              // Access notes and delivery notes are often the same text: show it once.
              const notes = [...new Set([a.access_notes, o.delivery_notes].map((t) => t?.trim()).filter(Boolean))]
              const slot = o.delivery_slot && !/^any ?time$/i.test(o.delivery_slot) ? o.delivery_slot.replace(/\s*\(.*\)$/, '') : ''
              return (
                <li key={o.id} className="card p-4">
                  <Link href={`/orders/${o.id}`} className="flex items-start gap-3">
                    <span className={`w-9 h-9 rounded-full num font-semibold flex items-center justify-center flex-none ${onWay ? 'bg-[#C2410C] text-white' : 'bg-[#FFF1E6] text-[#C2410C]'}`} title={onWay ? 'On the way' : 'Not started'}>{n + 1}</span>
                    <span className="flex-1 min-w-0">
                      <span className="flex items-baseline gap-2"><span className="font-semibold truncate flex-1">{name}</span>{slot ? <span className="cap font-medium whitespace-nowrap flex items-center gap-1"><Icon name="clock" size={13} />{slot}</span> : null}</span>
                      <span className="block text-[13px] text-[#525252] mt-0.5">{[a.company && a.company !== name ? a.company : '', a.line1, a.town].filter(Boolean).join(', ')} <b className="font-semibold text-ink whitespace-nowrap">{a.postcode}</b> {geo.get(o)?.miles != null ? <span className="text-[#A3A3A3] whitespace-nowrap">· {fmtMiles(geo.get(o)?.miles)}</span> : null}</span>
                      {notes.length ? <span className="mt-2 flex items-start gap-1.5 text-[13px] text-[#B54708] bg-[#FFFAEB] rounded-lg px-2 py-1.5"><Icon name="alert" size={14} className="mt-0.5 flex-none" /><span className="whitespace-pre-line">{notes.join('\n')}</span></span> : null}
                      <span className="block text-[13px] text-[#404040] mt-2">{o.order_items.map((i) => `${i.quantity}× ${i.description}`).join(', ')}{empties ? <span className="text-[#737373]"> · {empties} empt{empties === 1 ? 'y' : 'ies'} back</span> : null}</span>
                      <span className="flex flex-wrap items-center gap-2 mt-2.5 [&>*]:whitespace-nowrap">
                        {collect ? <span className="text-[15px] font-semibold text-[#B42318] flex items-center gap-1.5"><Icon name="coins" size={17} />Collect {formatPence(o.total_pence - (o.paid_pence ?? 0))}</span>
                          : <span className="text-[13px] font-medium text-[#067647] flex items-center gap-1.5"><Icon name="check" size={15} strokeWidth={2.4} />{o.payment_status === 'paid' ? 'Paid' : o.payment_plan === 'on_account' ? 'On account' : 'Awaiting payment'} · <span className="num text-[#404040]">{formatPence(o.total_pence)}</span></span>}
                        <span className="ml-auto flex items-center gap-1.5">{!who && driverName(o.driver_id) ? <DriverChip name={driverName(o.driver_id)} /> : null}<span className="cap num whitespace-nowrap">{o.order_no}</span></span>
                      </span>
                    </span>
                  </Link>
                  <div className="flex gap-2 mt-3.5">
                    <div className="flex-1 min-w-0">
                      <DeliverButton id={o.id} orderNo={o.order_no} customer={name} signer={o.customers?.company_name ? '' : name} total={o.total_pence - (o.paid_pence ?? 0)} items={items}
                        address={[a.line1, a.line2, a.town, a.postcode].filter(Boolean).join(', ')} collect={collect} empties={backOf(o)} label="Delivered" icon="check" className="!h-12" />
                    </div>
                    <a href={mapsLink(a)} target="_blank" rel="noopener noreferrer" aria-label={`Navigate to ${a.postcode ?? name}`} title="Navigate" className="btn2 ib !w-12 !h-12"><Icon name="pin" size={19} /></a>
                    <a href={phone ? `tel:${phone}` : undefined} aria-label={`Call ${name}`} title="Call" aria-disabled={!phone} className={`btn2 ib !w-12 !h-12 ${phone ? '' : 'opacity-40 pointer-events-none'}`}><Icon name="phone" size={19} /></a>
                    <a href={phone ? waLink(phone, `Hi ${first}, this is ${biz.name || 'HertsGas'}. Your gas delivery is on the way and should be with you shortly.`) : undefined} target="_blank" rel="noopener noreferrer" aria-label={`Tell ${name} you are on the way (WhatsApp)`} title="On my way (WhatsApp)" aria-disabled={!phone} className={`btn2 ib !w-12 !h-12 ${phone ? '' : 'opacity-40 pointer-events-none'}`}><WaIcon size={19} /></a>
                  </div>
                </li>
              )
            })}
          </ol>

          <aside className="flex flex-col gap-4 order-first md:order-none md:sticky md:top-[76px] desk:top-6">
            <section className="card p-4 md:p-5">
              <div className="grid grid-cols-3 gap-2 mb-4">
                {([['route', String(togo.length), 'stops', '#FFF4ED', '#C2410C'], ['repeat', String(empties), 'empties', '#F4F4F5', '#404040'], ['coins', formatPence(toCollect).replace(/\.00$/, ''), 'to collect', toCollect ? '#FEF3F2' : '#ECFDF3', toCollect ? '#B42318' : '#067647']] as const).map(([ic, v, l, bg, fg]) => (
                  <div key={l} className="rounded-2xl px-1.5 py-2.5 text-center min-w-0" style={{ background: bg, color: fg }}>
                    <Icon name={ic} size={17} className="mx-auto" />
                    <div className="num text-base lg:text-lg font-semibold mt-1 leading-tight whitespace-nowrap tracking-tight">{v}</div>
                    <div className="text-[11px] font-medium opacity-80">{l}</div>
                  </div>
                ))}
              </div>
              {notStarted ? <form action={startRun} className="mb-2"><input type="hidden" name="date" value={date} /><input type="hidden" name="driver" value={who} /><SubmitButton className="btn w-full"><Icon name="truck" size={18} />Start run ({notStarted})</SubmitButton></form> : null}
              {routes.map((r, i) => <a key={r} href={r} target="_blank" rel="noopener noreferrer" className="btn2 w-full mb-2"><Icon name="pin" size={17} />{routes.length > 1 ? `Route part ${i + 1}` : 'Open route in Google Maps'}</a>)}
              <p className="cap flex items-start gap-1.5"><Icon name="flame" size={13} className="mt-0.5 flex-none text-[#C2410C]" />From {depot}, morning first, then nearest next.{totalMiles ? ` Furthest ${fmtMiles(totalMiles)}.` : ''}</p>
            </section>
            <VanList>
              <summary className="h2 flex items-center gap-2 cursor-pointer md:cursor-default list-none"><Icon name="box" size={18} className="text-[#A3A3A3]" />Load the van<span className="cap font-normal ml-auto">{loadRows.reduce((a, [, l]) => a + l.qty, 0)} items</span><Icon name="chev" size={16} className="md:hidden text-[#A3A3A3] rotate-90" /></summary>
              <ul className="flex flex-col gap-2 text-sm mt-3">
                {loadRows.map(([d, l]) => (
                  <li key={d} className="flex items-baseline gap-2"><span className="num font-semibold w-8">{l.qty}×</span><span className="flex-1 min-w-0">{d}{l.fresh ? <span className="block cap">{l.fresh} new cylinder{l.fresh === 1 ? '' : 's'}{l.exchange ? `, ${l.exchange} exchange` : ''}</span> : null}</span></li>
                ))}
              </ul>
            </VanList>
          </aside>
        </div>
      ) : (
        <div className="card p-8 text-center">
          <Icon name="check" size={28} className="mx-auto text-[#067647]" />
          <p className="font-semibold mt-2">{done.length ? 'All done for this day' : 'No deliveries on this day'}</p>
          <p className="cap mt-1">Orders show here by their delivery date.</p>
        </div>
      )}

      {done.length ? (
        <section className="mt-6">
          <h2 className="h2 mb-3">Done</h2>
          <ul className="card divide-y divide-[#F2F2F2]">
            {done.map((o) => (
              <li key={o.id}><Link href={`/orders/${o.id}`} className="flex items-center gap-3 px-4 py-3"><StatusPill status={o.status} />
                <span className="min-w-0 flex-1">
                  <span className="font-medium truncate block">{customerName(o.customers)}</span>
                  <span className="cap block truncate">{[
                    o.driver_id ? driverName(o.driver_id) : '',
                    o.status === 'failed' ? o.failed_reason : o.delivered_at ? new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' }).format(new Date(o.delivered_at)) : '',
                    o.completed_by && o.completed_by === o.driver_id ? 'by driver' : '',
                    o.signed_name ? `signed: ${o.signed_name}` : '',
                    o.empties_back != null && backOf(o) ? `${o.empties_back}/${backOf(o)} empties` : '',
                  ].filter(Boolean).join(' · ')}</span>
                </span>
                {o.empties_back != null && o.empties_back < backOf(o) ? <span className="pill" style={{ background: '#FFFAEB', color: '#B54708' }}>Empties short</span> : null}
                <span className="cap hidden sm:inline">{o.delivery_address?.postcode}</span><Miles m={geo.get(o)?.miles} /><span className="num font-semibold">{formatPence(o.total_pence)}</span></Link></li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  )
}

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
import { customerName, PaymentPill, StatusPill } from '@/components/ui/status'
import { SubmitButton } from '@/components/ui/confirm-button'
import { DeliverButton } from '../orders/[id]/order-actions'
import { Miles } from '../order-row'
import { milesFor, nearestRoute } from '@/lib/geo'
import { depotFrom, fmtMiles, isDeliveryLine } from '@/lib/delivery'
import { moveOverdueToToday, startRun } from './actions'

export const metadata = { title: 'Delivery run' }

type Addr = { name?: string; company?: string; line1?: string; line2?: string; town?: string; postcode?: string; access_notes?: string }
type Stop = {
  id: string; order_no: string; status: string; delivery_date: string; delivery_slot: string; delivery_notes: string
  payment_plan: string; payment_status: string; total_pence: number; delivery_address: Addr | null
  customers: { first_name: string; last_name: string; company_name: string; phone: string } | null
  order_items: { description: string; quantity: number; cylinder_option: string | null; product_id: string | null }[]
  address_id: string | null; customer_addresses: { lat: number | null; lng: number | null } | null
}
const SELECT = 'id, order_no, status, delivery_date, delivery_slot, delivery_notes, payment_plan, payment_status, total_pence, delivery_address, customers ( first_name, last_name, company_name, phone ), order_items ( description, quantity, cylinder_option, product_id ), address_id, customer_addresses ( lat, lng )'
const OPEN = ['received', 'assigned', 'out_for_delivery']

/** Morning stops first, then afternoon, evening, any time. */
const slotRank = (s: string) => (/morning|am\b/i.test(s) ? 0 : /afternoon|pm\b/i.test(s) ? 1 : /evening/i.test(s) ? 2 : 3)

export default async function DeliveriesPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const sp = await searchParams
  const member = await requireStaff()
  const tz = member.org.settings.timezone
  const today = todayIn(tz)
  const date = /^\d{4}-\d{2}-\d{2}$/.test(sp.date ?? '') ? sp.date! : today
  const supabase = await createClient()
  const [{ data: day }, { data: late }] = await Promise.all([
    supabase.from('orders').select(SELECT).eq('org_id', member.org.id).eq('delivery_date', date).in('status', [...OPEN, 'delivered', 'failed']),
    date === today ? supabase.from('orders').select('id', { count: 'exact' }).eq('org_id', member.org.id).lt('delivery_date', today).in('status', OPEN) : Promise.resolve({ data: [] }),
  ])
  const all = ((day ?? []) as unknown as Stop[]).map((o) => ({ ...o, order_items: o.order_items.filter((i) => !isDeliveryLine(i)) }))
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
  const toCollect = togo.filter((o) => o.payment_status !== 'paid' && o.payment_plan === 'driver_collects').reduce((a, o) => a + o.total_pence, 0)
  const empties = loadRows.reduce((a, [, l]) => a + l.exchange, 0)
  const depot = member.org.settings.depot_postcode || 'HP1 3BP'
  const routes = routeLinks(depot, togo.map((o) => o.delivery_address ?? {}))
  const biz = businessDetails(member.org)

  return (
    <>
      <PageHead title="Delivery run" sub={`${formatDay(date, tz)} · ${togo.length} to go${done.length ? ` · ${done.length} done` : ''}`}>
        <div className="flex items-center gap-1.5">
          <Link href={`/deliveries?date=${addDays(date, -1)}`} className="btn2 ib" aria-label="Previous day"><Icon name="back" size={18} /></Link>
          {date !== today ? <Link href="/deliveries" className="btn2 !h-11 text-sm">Today</Link> : null}
          <Link href={`/deliveries?date=${addDays(date, 1)}`} className="btn2 ib" aria-label="Next day"><Icon name="chev" size={18} /></Link>
        </div>
      </PageHead>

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
              const items = o.order_items.map((i) => `${i.quantity} × ${i.description}${i.cylinder_option === 'new' ? ' (new cylinder)' : i.cylinder_option === 'exchange' ? ' (collect empty)' : ''}`)
              return (
                <li key={o.id} className="card p-4">
                  <div className="flex items-start gap-3">
                    <span className="w-8 h-8 rounded-full bg-[#FFF1E6] text-[#C2410C] font-semibold num flex items-center justify-center flex-none">{n + 1}</span>
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><Link href={`/orders/${o.id}`} className="font-semibold">{name}</Link><StatusPill status={o.status} />{o.delivery_slot && !/^any ?time$/i.test(o.delivery_slot) ? <span className="pill !bg-[#EFF4FF] !text-[#1849A9]">{o.delivery_slot}</span> : null}</div>
                      <div className="text-sm mt-1">{[a.company !== name ? a.company : "", a.line1, a.line2, a.town].filter(Boolean).join(', ')} <span className="whitespace-nowrap"><b className="font-semibold">{a.postcode}</b> <Miles m={geo.get(o)?.miles} /></span></div>
                      {a.access_notes || o.delivery_notes ? <div className="cap mt-1 whitespace-pre-line">{[a.access_notes, o.delivery_notes].filter(Boolean).join('\n')}</div> : null}
                      <ul className="mt-2 text-sm text-[#404040]">{items.map((t) => <li key={t}>{t}</li>)}</ul>
                      <div className="mt-2 flex flex-wrap items-center gap-2"><span className="num font-semibold">{formatPence(o.total_pence)}</span><PaymentPill plan={o.payment_plan} status={o.payment_status} />{collect ? <span className="pill !bg-[#FEF3F2] !text-[#B42318]">Collect payment</span> : null}<span className="cap num ml-auto">{o.order_no}</span></div>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2 mt-3">
                    <a href={mapsLink(a)} target="_blank" rel="noopener noreferrer" className="btn2 !h-11 !px-2 text-sm"><Icon name="pin" size={17} />Navigate</a>
                    <a href={phone ? `tel:${phone}` : undefined} aria-disabled={!phone} className={`btn2 !h-11 !px-2 text-sm ${phone ? '' : 'opacity-40 pointer-events-none'}`}><Icon name="phone" size={17} />Call</a>
                    <a href={phone ? waLink(phone, `Hi ${first}, this is ${biz.name || 'HertsGas'}. Your gas delivery is on the way and should be with you shortly.`) : undefined} target="_blank" rel="noopener noreferrer" aria-disabled={!phone} className={`btn2 !h-11 !px-2 text-sm ${phone ? '' : 'opacity-40 pointer-events-none'}`}><WaIcon size={17} />On my way</a>
                  </div>
                  <div className="mt-2">
                    <DeliverButton id={o.id} orderNo={o.order_no} customer={name} signer={o.customers?.company_name ? '' : name} total={o.total_pence} items={items}
                      address={[a.line1, a.line2, a.town, a.postcode].filter(Boolean).join(', ')} collect={collect} />
                  </div>
                </li>
              )
            })}
          </ol>

          <aside className="flex flex-col gap-4 order-first md:order-none md:sticky md:top-[76px] desk:top-6">
            <section className="card p-4 md:p-5">
              <div className="grid grid-cols-3 gap-2 text-center mb-4">
                <div><div className="num text-xl font-semibold">{togo.length}</div><div className="cap">stops</div></div>
                <div><div className="num text-xl font-semibold">{empties}</div><div className="cap">empties back</div></div>
                <div><div className="num text-xl font-semibold">{formatPence(toCollect).replace(/\.00$/, '')}</div><div className="cap">to collect</div></div>
              </div>
              {notStarted ? <form action={startRun} className="mb-2"><input type="hidden" name="date" value={date} /><SubmitButton className="btn w-full">Start run ({notStarted})</SubmitButton></form> : null}
              {routes.map((r, i) => <a key={r} href={r} target="_blank" rel="noopener noreferrer" className="btn2 w-full mb-2"><Icon name="pin" size={17} />{routes.length > 1 ? `Route part ${i + 1}` : 'Open route in Google Maps'}</a>)}
              <p className="cap">Route starts and ends at {depot}. Stops are in the order shown: morning first, then always the nearest next stop.{totalMiles ? ` Furthest stop about ${fmtMiles(totalMiles)} away.` : ''}</p>
            </section>
            <section className="card p-4 md:p-5">
              <h2 className="h2 mb-3">Load the van</h2>
              <ul className="flex flex-col gap-2 text-sm">
                {loadRows.map(([d, l]) => (
                  <li key={d} className="flex items-baseline gap-2"><span className="num font-semibold w-8">{l.qty}×</span><span className="flex-1 min-w-0">{d}{l.fresh ? <span className="block cap">{l.fresh} new cylinder{l.fresh === 1 ? '' : 's'}{l.exchange ? `, ${l.exchange} exchange` : ''}</span> : null}</span></li>
                ))}
              </ul>
            </section>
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
              <li key={o.id}><Link href={`/orders/${o.id}`} className="flex items-center gap-3 px-4 py-3"><StatusPill status={o.status} /><span className="font-medium truncate flex-1">{customerName(o.customers)}</span><span className="cap">{o.delivery_address?.postcode}</span><Miles m={geo.get(o)?.miles} /><span className="num font-semibold">{formatPence(o.total_pence)}</span></Link></li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  )
}

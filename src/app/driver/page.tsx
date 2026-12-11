import Link from 'next/link'
import { requireDriver } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { formatDay, todayIn } from '@/lib/dates'
import { addDays } from '@/lib/reports'
import { formatPence } from '@/lib/money'
import { mapsLink, routeLinks, waLink } from '@/lib/phone'
import { businessDetails } from '@/lib/invoice/business'
import { milesFor, nearestRoute } from '@/lib/geo'
import { depotFrom, fmtMiles, isDeliveryLine } from '@/lib/delivery'
import { Icon, WaIcon } from '@/components/ui/icon'
import { customerName, StatusPill } from '@/components/ui/status'

type Addr = { name?: string; company?: string; line1?: string; line2?: string; town?: string; postcode?: string; access_notes?: string }
type Job = {
  id: string; order_no: string; status: string; delivery_slot: string; delivery_notes: string
  payment_plan: string; payment_status: string; total_pence: number; paid_pence: number; delivery_address: Addr | null
  customers: { first_name: string; last_name: string; company_name: string; phone: string } | null
  order_items: { description: string; quantity: number; cylinder_option: string | null; product_id: string | null }[]
  address_id: string | null; customer_addresses: { lat: number | null; lng: number | null } | null
}
const SELECT = 'id, order_no, status, delivery_slot, delivery_notes, payment_plan, payment_status, total_pence, paid_pence, delivery_address, customers ( first_name, last_name, company_name, phone ), order_items ( description, quantity, cylinder_option, product_id ), address_id, customer_addresses ( lat, lng )'
const OPEN = ['received', 'assigned', 'out_for_delivery']
const slotRank = (s: string) => (/morning|am\b/i.test(s) ? 0 : /afternoon|pm\b/i.test(s) ? 1 : /evening/i.test(s) ? 2 : 3)

/** The driver's jobs for a day, in driving order. Read only: the office marks them delivered. */
export default async function DriverJobs({ searchParams }: { searchParams: Promise<{ day?: string }> }) {
  const sp = await searchParams
  const member = await requireDriver()
  const tz = member.org.settings.timezone
  const today = todayIn(tz)
  const tomorrow = addDays(today, 1)
  const date = sp.day === 'tomorrow' ? tomorrow : today
  const supabase = await createClient()
  const { data } = await supabase.from('orders').select(SELECT).eq('org_id', member.org.id).eq('driver_id', member.userId).eq('delivery_date', date).in('status', [...OPEN, 'delivered', 'failed'])
  const jobs = ((data ?? []) as unknown as Job[]).map((o) => ({ ...o, order_items: o.order_items.filter((i) => !isDeliveryLine(i)) }))
  const shop = depotFrom(member.org.settings)
  const geo = await milesFor(jobs, shop)
  const open = jobs.filter((o) => OPEN.includes(o.status))
  const togo: Job[] = []
  for (const rank of [0, 1, 2, 3]) {
    const from = togo.length ? geo.get(togo[togo.length - 1])?.point ?? shop : shop
    togo.push(...nearestRoute(open.filter((o) => slotRank(o.delivery_slot) === rank), (o) => geo.get(o)?.point ?? null, from))
  }
  const done = jobs.filter((o) => !OPEN.includes(o.status))
  const owed = (o: Job) => (o.payment_status !== 'paid' && o.payment_plan === 'driver_collects' ? o.total_pence - (o.paid_pence ?? 0) : 0)
  const collect = togo.reduce((a, o) => a + owed(o), 0)
  const empties = togo.reduce((a, o) => a + o.order_items.filter((i) => i.cylinder_option === 'exchange').reduce((x, i) => x + i.quantity, 0), 0)
  const load = new Map<string, number>()
  for (const o of togo) for (const i of o.order_items) load.set(i.description, (load.get(i.description) ?? 0) + i.quantity)
  const depot = member.org.settings.depot_postcode || 'HP1 3BP'
  const routes = routeLinks(depot, togo.map((o) => o.delivery_address ?? {}))
  const biz = businessDetails(member.org)

  return (
    <>
      <section className="rounded-3xl p-5 text-white mb-4" style={{ background: 'linear-gradient(135deg,#C2410C,#9A3412)' }}>
        <p className="text-sm opacity-85">{formatDay(date, tz)}</p>
        <h1 className="text-2xl font-semibold tracking-tight mt-0.5">{togo.length ? `${togo.length} job${togo.length === 1 ? '' : 's'} to do` : done.length ? 'All done' : 'No jobs yet'}</h1>
        <div className="grid grid-cols-3 gap-2 mt-4">
          {([['box', String(togo.length), 'stops'], ['repeat', String(empties), 'empties back'], ['coins', formatPence(collect).replace(/\.00$/, ''), 'to collect']] as const).map(([ic, v, l]) => (
            <div key={l} className="rounded-2xl bg-white/15 px-2 py-2.5 text-center"><Icon name={ic} size={16} className="mx-auto opacity-90" /><div className="num text-lg font-semibold leading-tight mt-1 whitespace-nowrap">{v}</div><div className="text-[11px] opacity-85">{l}</div></div>
          ))}
        </div>
        {routes.length ? <div className="flex flex-col gap-2 mt-3">{routes.map((r, i) => <a key={r} href={r} target="_blank" rel="noopener noreferrer" className="h-11 rounded-2xl bg-white text-[#9A3412] font-semibold text-sm flex items-center justify-center gap-2"><Icon name="route" size={17} />{routes.length > 1 ? `Route part ${i + 1}` : 'Open full route in Maps'}</a>)}</div> : null}
      </section>

      <nav className="seg w-full [&>*]:flex-1 mb-4" aria-label="Day">
        <Link href="/driver" aria-current={date === today ? 'page' : undefined}>Today</Link>
        <Link href="/driver?day=tomorrow" aria-current={date === tomorrow ? 'page' : undefined}>Tomorrow</Link>
      </nav>

      {load.size ? (
        <details className="card p-4 mb-3">
          <summary className="font-semibold flex items-center gap-2 cursor-pointer"><Icon name="box" size={18} className="text-[#A3A3A3]" />Load the van<span className="cap ml-auto">{[...load.values()].reduce((a, b) => a + b, 0)} items</span></summary>
          <ul className="mt-3 flex flex-col gap-1.5 text-sm">{[...load.entries()].sort((a, b) => b[1] - a[1]).map(([d, q]) => <li key={d} className="flex gap-2"><span className="num font-semibold w-8">{q}×</span>{d}</li>)}</ul>
        </details>
      ) : null}

      {togo.length === 0 && done.length === 0 ? (
        <div className="card p-8 text-center"><Icon name="truck" size={28} className="mx-auto text-[#A3A3A3]" /><p className="font-semibold mt-2">Nothing given to you for this day</p><p className="cap mt-1">New jobs appear here by themselves.</p></div>
      ) : null}

      <ol className="flex flex-col gap-3">
        {togo.map((o, n) => {
          const a = o.delivery_address ?? {}
          const name = customerName(o.customers)
          const phone = o.customers?.phone ?? ''
          const first = o.customers?.first_name || name.split(' ')[0]
          const due = owed(o)
          const notes = [...new Set([a.access_notes, o.delivery_notes].map((t) => t?.trim()).filter(Boolean))]
          const slot = o.delivery_slot && !/^any ?time$/i.test(o.delivery_slot) ? o.delivery_slot.replace(/\s*\(.*\)$/, '') : ''
          const back = o.order_items.filter((i) => i.cylinder_option === 'exchange').reduce((x, i) => x + i.quantity, 0)
          return (
            <li key={o.id} className="card p-4">
              <div className="flex items-start gap-3">
                <span className={`w-9 h-9 rounded-full num font-semibold flex items-center justify-center flex-none ${o.status === 'out_for_delivery' ? 'bg-[#C2410C] text-white' : 'bg-[#FFF1E6] text-[#C2410C]'}`}>{n + 1}</span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-baseline gap-2"><span className="font-semibold truncate flex-1">{name}</span>{slot ? <span className="cap font-medium whitespace-nowrap flex items-center gap-1"><Icon name="clock" size={13} />{slot}</span> : null}</div>
                  <div className="text-[14px] text-[#404040] mt-0.5">{[a.company && a.company !== name ? a.company : '', a.line1, a.line2, a.town].filter(Boolean).join(', ')} <b className="font-semibold text-ink whitespace-nowrap">{a.postcode}</b>{geo.get(o)?.miles != null ? <span className="text-[#A3A3A3] whitespace-nowrap"> · {fmtMiles(geo.get(o)?.miles)}</span> : null}</div>
                  {notes.length ? <p className="mt-2 flex items-start gap-1.5 text-[13px] text-[#B54708] bg-[#FFFAEB] rounded-lg px-2 py-1.5"><Icon name="alert" size={14} className="mt-0.5 flex-none" /><span className="whitespace-pre-line">{notes.join('\n')}</span></p> : null}
                  <ul className="mt-2 text-[14px] flex flex-col gap-0.5">
                    {o.order_items.map((i, k) => <li key={k}><b className="num font-semibold">{i.quantity}×</b> {i.description}{i.cylinder_option === 'new' ? <span className="text-[#1849A9]"> · new cylinder</span> : i.cylinder_option === 'exchange' ? <span className="text-[#737373]"> · collect empty</span> : null}</li>)}
                  </ul>
                  <div className="mt-2.5 flex items-center gap-2">
                    {due ? <span className="text-[15px] font-semibold text-[#B42318] flex items-center gap-1.5"><Icon name="coins" size={17} />Collect {formatPence(due)}</span>
                      : <span className="text-[13px] font-medium text-[#067647] flex items-center gap-1.5"><Icon name="check" size={15} strokeWidth={2.4} />{o.payment_status === 'paid' ? 'Paid already' : o.payment_plan === 'on_account' ? 'On account: nothing to collect' : 'Paid online'}</span>}
                    {back ? <span className="cap ml-auto whitespace-nowrap">{back} empt{back === 1 ? 'y' : 'ies'} back</span> : null}
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2 mt-3.5">
                <a href={mapsLink(a)} target="_blank" rel="noopener noreferrer" className="btn !h-12"><Icon name="pin" size={18} />Go</a>
                <a href={phone ? `tel:${phone}` : undefined} aria-disabled={!phone} className={`btn2 !h-12 ${phone ? '' : 'opacity-40 pointer-events-none'}`}><Icon name="phone" size={18} />Call</a>
                <a href={phone ? waLink(phone, `Hi ${first}, this is ${biz.name || 'HertsGas'}. Your gas delivery is on the way and should be with you shortly.`) : undefined} target="_blank" rel="noopener noreferrer" aria-disabled={!phone} className={`btn2 !h-12 ${phone ? '' : 'opacity-40 pointer-events-none'}`}><WaIcon size={18} />On way</a>
              </div>
            </li>
          )
        })}
      </ol>

      {done.length ? (
        <section className="mt-5">
          <h2 className="h2 mb-2">Done</h2>
          <ul className="card divide-y divide-[#F2F2F2]">
            {done.map((o) => <li key={o.id} className="flex items-center gap-3 px-4 py-3"><StatusPill status={o.status} /><span className="font-medium truncate flex-1">{customerName(o.customers)}</span><span className="cap">{o.delivery_address?.postcode}</span></li>)}
          </ul>
        </section>
      ) : null}
      <p className="cap text-center mt-6">Call the office to mark a job delivered or failed.</p>
    </>
  )
}

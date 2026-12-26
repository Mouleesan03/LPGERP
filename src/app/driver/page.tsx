import Link from 'next/link'
import { cookies } from 'next/headers'
import { requireDriver } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { formatDay, todayIn } from '@/lib/dates'
import { addDays } from '@/lib/reports'
import { formatPence } from '@/lib/money'
import { MAP_COOKIE, navLink, routeLinks, waLink, type MapApp } from '@/lib/phone'
import { businessDetails } from '@/lib/invoice/business'
import { milesFor, nearestRoute } from '@/lib/geo'
import { depotFrom, fmtMiles, isDeliveryLine, slotRank } from '@/lib/delivery'
import { Icon, WaIcon } from '@/components/ui/icon'
import { customerName, StatusPill } from '@/components/ui/status'
import { setMapApp } from './actions'
import { InstallApp } from './install'
import { DeliverButton, FailButton } from '@/app/(app)/orders/[id]/order-actions'

type Addr = { name?: string; company?: string; line1?: string; line2?: string; town?: string; postcode?: string; access_notes?: string }
type Job = {
  id: string; order_no: string; status: string; delivery_date: string | null; failed_reason: string | null; empties_back: number | null; delivery_slot: string; delivery_notes: string
  payment_plan: string; payment_status: string; total_pence: number; paid_pence: number; delivery_address: Addr | null
  customers: { first_name: string; last_name: string; company_name: string; phone: string } | null
  order_items: { description: string; quantity: number; cylinder_option: string | null; product_id: string | null }[]
  address_id: string | null; customer_addresses: { lat: number | null; lng: number | null } | null
}
const SELECT = 'id, order_no, status, delivery_date, failed_reason, empties_back, delivery_slot, delivery_notes, payment_plan, payment_status, total_pence, paid_pence, delivery_address, customers ( first_name, last_name, company_name, phone ), order_items ( description, quantity, cylinder_option, product_id ), address_id, customer_addresses ( lat, lng )'
const OPEN = ['received', 'assigned', 'out_for_delivery']
const MAP_NAME: Record<MapApp, string> = { google: 'Google Maps', waze: 'Waze' }

/** The driver's jobs for a day, next stop first. They mark each one delivered or failed. */
export default async function DriverJobs({ searchParams }: { searchParams: Promise<{ day?: string }> }) {
  const sp = await searchParams
  const member = await requireDriver()
  const tz = member.org.settings.timezone
  const today = todayIn(tz)
  const tomorrow = addDays(today, 1)
  const date = sp.day === 'tomorrow' ? tomorrow : today
  const map: MapApp = (await cookies()).get(MAP_COOKIE)?.value === 'waze' ? 'waze' : 'google'
  // Drivers have no read access to the tables. The server reads only this driver's own jobs, and only these columns.
  const supabase = createAdminClient()
  const mine = () => supabase.from('orders').select(SELECT).eq('org_id', member.org.id).eq('driver_id', member.userId)
  const [day, late] = await Promise.all([
    mine().eq('delivery_date', date).in('status', [...OPEN, 'delivered', 'failed']),
    // Unfinished jobs from earlier days stay on today's list until they are done.
    date === today ? mine().lt('delivery_date', today).in('status', OPEN) : Promise.resolve({ data: [], error: null }),
  ])
  if (day.error || late.error) throw new Error('Could not load your jobs')
  const jobs = ([...(day.data ?? []), ...(late.data ?? [])] as unknown as Job[]).map((o) => ({ ...o, order_items: o.order_items.filter((i) => !isDeliveryLine(i)) }))
  const shop = depotFrom(member.org.settings)
  const geo = await milesFor(jobs, shop)
  const open = jobs.filter((o) => OPEN.includes(o.status))
  // Timed slots first (morning, afternoon, evening), nearest next within each
  const togo: Job[] = []
  for (const rank of [0, 1, 2, 3]) {
    const from = togo.length ? geo.get(togo[togo.length - 1])?.point ?? shop : shop
    togo.push(...nearestRoute(open.filter((o) => slotRank(o.delivery_slot) === rank), (o) => geo.get(o)?.point ?? null, from))
  }
  const done = jobs.filter((o) => !OPEN.includes(o.status))
  const owed = (o: Job) => (o.payment_status !== 'paid' && o.payment_plan === 'driver_collects' ? o.total_pence - (o.paid_pence ?? 0) : 0)
  const backOf = (o: Job) => o.order_items.filter((i) => i.cylinder_option === 'exchange').reduce((x, i) => x + i.quantity, 0)
  const collect = togo.reduce((a, o) => a + owed(o), 0)
  const empties = togo.reduce((a, o) => a + backOf(o), 0)
  const load = new Map<string, number>()
  for (const o of togo) for (const i of o.order_items) load.set(i.description, (load.get(i.description) ?? 0) + i.quantity)
  const depot = member.org.settings.depot_postcode || 'HP1 3BP'
  const routes = routeLinks(depot, togo.map((o) => o.delivery_address ?? {}))
  const biz = businessDetails(member.org)
  const hour = Number(new Date().toLocaleString('en-GB', { timeZone: tz, hour: '2-digit', hour12: false }))
  const hello = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
  const [next, ...later] = togo
  // Delivered (signature, payment, empties) and Failed (reason), done by the driver at the door
  const finish = (o: Job, big: boolean) => {
    const v = view(o)
    const items = o.order_items.map((i) => `${i.quantity} × ${i.description}${i.cylinder_option === 'new' ? ' (new cylinder)' : i.cylinder_option === 'exchange' ? ' (collect empty)' : ''}`)
    return (
      <div className={`grid grid-cols-[1fr_auto] gap-2 ${big ? 'mt-3' : 'mt-2'}`}>
        <DeliverButton as="driver" id={o.id} orderNo={o.order_no} customer={v.name} signer={o.customers?.company_name ? '' : v.name} address={[v.street, v.a.postcode].filter(Boolean).join(', ')}
          items={items} total={v.due || o.total_pence} collect={v.due > 0} empties={v.back} label="Delivered" icon="check" className={big ? '!h-14 !text-[17px] !bg-none !bg-[#067647]' : '!h-11 !bg-none !bg-[#067647]'} />
        <FailButton as="driver" id={o.id} orderNo={o.order_no} customer={v.name} label={big ? 'Failed' : ''} className={`btn2 !text-[#B42318] ${big ? '!h-14 !px-4' : 'ib !w-11 !h-11'}`} />
      </div>
    )
  }

  const view = (o: Job) => {
    const a = o.delivery_address ?? {}
    const name = customerName(o.customers)
    const phone = o.customers?.phone ?? ''
    return {
      a, name, phone, due: owed(o), late: !!o.delivery_date && o.delivery_date < today,
      waiting: o.payment_plan === 'prepaid' && o.payment_status !== 'paid', // should have been paid before delivery, and is not
      back: backOf(o),
      street: [a.company && a.company !== name ? a.company : '', a.line1, a.line2, a.town].filter(Boolean).join(', '),
      notes: [...new Set([a.access_notes, o.delivery_notes].map((t) => t?.trim()).filter(Boolean))] as string[],
      slot: o.delivery_slot && !/^any ?time$/i.test(o.delivery_slot) ? o.delivery_slot.replace(/\s*\(.*\)$/, '') : '',
      nav: navLink(map, a, geo.get(o)?.point),
      wa: phone ? waLink(phone, `Hi ${o.customers?.first_name || name.split(' ')[0]}, this is ${biz.name || 'HertsGas'}. Your gas delivery is on the way and should be with you shortly.`) : '',
      miles: geo.get(o)?.miles,
    }
  }

  return (
    <>
      <InstallApp />

      <div className="mb-3">
        <p className="cap">{formatDay(date, tz)}</p>
        <h1 className="text-[22px] font-semibold tracking-tight leading-tight">{date === today ? `${hello}, ${member.fullName.split(' ')[0]}` : 'Tomorrow’s jobs'}</h1>
      </div>

      <nav className="seg w-full [&>*]:flex-1 [&>*]:justify-center mb-3" aria-label="Day">
        <Link href="/driver" aria-current={date === today ? 'page' : undefined}>Today</Link>
        <Link href="/driver?day=tomorrow" aria-current={date === tomorrow ? 'page' : undefined}>Tomorrow</Link>
      </nav>

      {togo.length ? (
        <div className="grid grid-cols-3 gap-2 mb-3">
          {([['Stops left', String(togo.length), '#FFF4ED', '#C2410C'], ['To collect', formatPence(collect).replace(/\.00$/, ''), collect ? '#FEF3F2' : '#ECFDF3', collect ? '#B42318' : '#067647'], ['Empties back', String(empties), '#F4F4F5', '#404040']] as const).map(([l, v, bg, fg]) => (
            <div key={l} className="rounded-2xl px-2 py-2.5 text-center" style={{ background: bg, color: fg }}><div className="num text-xl font-semibold leading-tight">{v}</div><div className="text-[11px] font-medium opacity-85">{l}</div></div>
          ))}
        </div>
      ) : null}

      {/* Sat nav choice: one tap, remembered on this phone */}
      <form action={setMapApp} className="flex items-center gap-2 mb-4">
        <span className="text-[13px] text-[#525252] font-medium flex items-center gap-1.5 whitespace-nowrap"><Icon name="pin" size={15} />Sat nav</span>
        <div className="seg flex-1 [&>*]:flex-1 [&>*]:justify-center" role="radiogroup" aria-label="Sat nav app">
          {(['google', 'waze'] as const).map((k) => <button key={k} name="app" value={k} role="radio" aria-checked={map === k}>{MAP_NAME[k]}</button>)}
        </div>
      </form>

      {togo.length === 0 ? (
        <div className="card p-8 text-center">
          <Icon name={done.length ? 'check' : 'truck'} size={30} className={`mx-auto ${done.length ? 'text-[#067647]' : 'text-[#A3A3A3]'}`} />
          <p className="font-semibold mt-2 text-lg">{done.length ? 'All done. Thank you!' : 'No jobs for you yet'}</p>
          <p className="cap mt-1">{done.length ? 'Hand the cash in at the office.' : 'New jobs appear here by themselves.'}</p>
        </div>
      ) : null}

      {next ? (() => {
        const v = view(next)
        return (
          <section key={next.id} className="card p-4 mb-4 !border-2 !border-[#C2410C]" aria-label="Next stop">
            <p className="text-[12px] font-bold tracking-wider text-[#C2410C] mb-2 flex items-center gap-2">NEXT STOP{v.late ? <span className="pill !py-0.5 !text-[11px] tracking-normal" style={{ background: '#FEF3F2', color: '#B42318' }}>From {formatDay(next.delivery_date, tz)}</span> : null}{v.slot ? <span className="pill !py-0.5 !text-[11px] tracking-normal" style={{ background: '#FFF4ED', color: '#C2410C' }}><Icon name="clock" size={12} />{v.slot}</span> : null}{v.miles != null ? <span className="ml-auto text-[#A3A3A3] font-medium tracking-normal">{fmtMiles(v.miles)}</span> : null}</p>
            <h2 className="text-xl font-semibold leading-tight">{v.name}</h2>
            <p className="text-[15px] text-[#404040] mt-1">{v.street}</p>
            <p className="text-lg font-bold tracking-wide mt-0.5">{v.a.postcode}</p>
            {v.notes.length ? <p className="mt-3 flex items-start gap-2 text-[14px] text-[#B54708] bg-[#FFFAEB] rounded-xl px-3 py-2"><Icon name="alert" size={16} className="mt-0.5 flex-none" /><span className="whitespace-pre-line">{v.notes.join('\n')}</span></p> : null}
            <ul className="mt-3 flex flex-col gap-1 text-[15px]">
              {next.order_items.map((i, k) => <li key={k} className="flex gap-2"><b className="num font-semibold w-7 flex-none">{i.quantity}×</b><span>{i.description}{i.cylinder_option === 'new' ? <span className="text-[#1849A9] font-medium"> · NEW cylinder</span> : i.cylinder_option === 'exchange' ? <span className="text-[#737373]"> · swap empty</span> : null}</span></li>)}
            </ul>
            <div className={`mt-3 rounded-xl px-3 py-2.5 flex items-center gap-2 font-semibold ${v.due || v.waiting ? `bg-[#FEF3F2] text-[#B42318] ${v.due ? 'text-lg' : ''}` : 'bg-[#ECFDF3] text-[#067647]'}`}>
              <Icon name={v.due ? 'coins' : v.waiting ? 'alert' : 'check'} size={18} />{v.due ? `Collect ${formatPence(v.due)}` : v.waiting ? 'Not paid yet: call the office first' : next.payment_status === 'paid' ? 'Already paid' : next.payment_plan === 'on_account' ? 'On account: nothing to collect' : 'Paid online'}
              {v.back ? <span className="ml-auto text-[13px] font-medium text-[#525252] whitespace-nowrap">{v.back} empt{v.back === 1 ? 'y' : 'ies'} back</span> : null}
            </div>
            <a href={v.nav} target="_blank" rel="noopener noreferrer" className="btn w-full !h-14 !text-[17px] mt-3"><Icon name="pin" size={20} />Navigate with {MAP_NAME[map]}</a>
            <div className="grid grid-cols-2 gap-2 mt-2">
              <a href={v.phone ? `tel:${v.phone}` : undefined} aria-disabled={!v.phone} className={`btn2 !h-12 ${v.phone ? '' : 'opacity-40 pointer-events-none'}`}><Icon name="phone" size={18} />Call</a>
              <a href={v.wa || undefined} target="_blank" rel="noopener noreferrer" aria-disabled={!v.wa} className={`btn2 !h-12 ${v.wa ? '' : 'opacity-40 pointer-events-none'}`}><WaIcon size={18} />On my way</a>
            </div>
            {finish(next, true)}
          </section>
        )
      })() : null}

      {later.length ? (
        <section className="mb-4">
          <h2 className="h2 mb-2">After that · {later.length}</h2>
          <ol className="flex flex-col gap-2">
            {later.map((o, n) => {
              const v = view(o)
              return (
                <li key={o.id} className="card p-3.5">
                  <div className="flex items-start gap-3">
                    <span className="w-8 h-8 rounded-full bg-[#FFF1E6] text-[#C2410C] num font-semibold flex items-center justify-center flex-none">{n + 2}</span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-baseline gap-2"><span className="font-semibold truncate flex-1">{v.name}</span><b className="text-[14px] whitespace-nowrap">{v.a.postcode}</b></div>
                      <p className="text-[13px] text-[#525252] truncate">{v.street}{v.slot ? ` · ${v.slot}` : ''}{v.late ? <b className="font-semibold text-[#B42318]"> · from {formatDay(o.delivery_date, tz)}</b> : null}</p>
                      <p className="text-[13px] mt-1">{o.order_items.map((i) => `${i.quantity}× ${i.description}${i.cylinder_option === 'new' ? ' (NEW)' : ''}`).join(', ')}</p>
                      {v.notes.length ? <p className="text-[12px] text-[#B54708] mt-1 flex items-center gap-1"><Icon name="alert" size={12} className="flex-none" /><span className="truncate">{v.notes[0]}</span></p> : null}
                      <p className={`text-[13px] font-semibold mt-1 ${v.due || v.waiting ? 'text-[#B42318]' : 'text-[#067647]'}`}>{v.due ? `Collect ${formatPence(v.due)}` : v.waiting ? 'Not paid yet: call the office' : 'Nothing to collect'}</p>
                    </div>
                  </div>
                  <div className="grid grid-cols-[1fr_auto] gap-2 mt-2.5">
                    <a href={v.nav} target="_blank" rel="noopener noreferrer" className="btn2 !h-11"><Icon name="pin" size={17} />Navigate</a>
                    <a href={v.phone ? `tel:${v.phone}` : undefined} aria-label={`Call ${v.name}`} aria-disabled={!v.phone} className={`btn2 ib !w-11 !h-11 ${v.phone ? '' : 'opacity-40 pointer-events-none'}`}><Icon name="phone" size={17} /></a>
                  </div>
                  {finish(o, false)}
                </li>
              )
            })}
          </ol>
        </section>
      ) : null}

      {load.size ? (
        <details className="card p-4 mb-3">
          <summary className="font-semibold flex items-center gap-2 cursor-pointer"><Icon name="box" size={18} className="text-[#A3A3A3]" />What to load in the van<span className="cap ml-auto">{[...load.values()].reduce((a, b) => a + b, 0)} items</span></summary>
          <ul className="mt-3 flex flex-col gap-1.5 text-[15px]">{[...load.entries()].sort((a, b) => b[1] - a[1]).map(([d, q]) => <li key={d} className="flex gap-2"><span className="num font-semibold w-8">{q}×</span>{d}</li>)}</ul>
        </details>
      ) : null}

      {map === 'google' && togo.length > 1 ? routes.map((r, i) => <a key={r} href={r} target="_blank" rel="noopener noreferrer" className="btn2 w-full mb-3"><Icon name="route" size={17} />{routes.length > 1 ? `Whole route, part ${i + 1}` : 'Whole route in Google Maps'}</a>) : null}

      {done.length ? (
        <section className="mt-2">
          <h2 className="h2 mb-2">Done · {done.length}</h2>
          <ul className="card divide-y divide-[#F2F2F2]">
            {done.map((o) => <li key={o.id} className="flex items-center gap-3 px-4 py-3"><StatusPill status={o.status} /><span className="min-w-0 flex-1"><span className="font-medium truncate block">{customerName(o.customers)}</span>{o.status === 'failed' && o.failed_reason ? <span className="cap block truncate">{o.failed_reason}</span> : null}</span><span className="cap">{o.delivery_address?.postcode}</span></li>)}
          </ul>
        </section>
      ) : null}
      <p className="cap text-center mt-6">Tapped the wrong button? Call the office and they will fix it.</p>
    </>
  )
}

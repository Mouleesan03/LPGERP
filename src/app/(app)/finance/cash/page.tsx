import Link from 'next/link'
import { requireAdmin } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { formatDay, formatDateTime, todayIn } from '@/lib/dates'
import { addDays } from '@/lib/reports'
import { formatPence } from '@/lib/money'
import { tsRange } from '@/lib/finance'
import { teamOf } from '@/lib/team'
import { PageHead } from '@/components/ui/page-head'
import { Icon } from '@/components/ui/icon'
import { Avatar, customerName } from '@/components/ui/status'
import { FinanceTabs } from '../finance-tabs'
import { HandoverForm } from './handover-form'

export const metadata = { title: 'Driver cash' }

/** End of day: what each driver collected (from deliveries marked paid) against the cash they hand in. */
export default async function DriverCash({ searchParams }: { searchParams: Promise<{ day?: string }> }) {
  const sp = await searchParams
  const member = await requireAdmin()
  const tz = member.org.settings.timezone
  const today = todayIn(tz)
  const day = /^\d{4}-\d{2}-\d{2}$/.test(sp.day ?? '') && sp.day! <= today ? sp.day! : today
  const { start, end } = tsRange(day, day, tz)
  const supabase = await createClient()
  const [{ data: pays }, { data: hands }, { data: jobs }] = await Promise.all([
    supabase.from('payments').select('id, driver_id, amount_pence, method, received_at, orders ( order_no ), customers ( first_name, last_name, company_name )').eq('org_id', member.org.id).gte('received_at', start).lt('received_at', end).not('driver_id', 'is', null),
    supabase.from('cash_handovers').select('driver_id, expected_pence, counted_pence, note, created_at').eq('org_id', member.org.id).eq('day', day),
    supabase.from('orders').select('driver_id, status').eq('org_id', member.org.id).eq('delivery_date', day).not('driver_id', 'is', null).neq('status', 'cancelled'),
  ])
  type P = { id: string; driver_id: string; amount_pence: number; method: string; received_at: string; orders: { order_no: string } | null; customers: { first_name: string; last_name: string; company_name: string } | null }
  const payments = (pays ?? []) as unknown as P[]
  const team = await teamOf(member.org.id)
  const ids = [...new Set([...team.filter((m) => m.role === 'driver' && m.active).map((m) => m.user_id), ...payments.map((p) => p.driver_id)])]
  const drivers = ids.map((id) => {
    const mine = payments.filter((p) => p.driver_id === id)
    const j = (jobs ?? []).filter((o) => o.driver_id === id)
    return {
      id, name: team.find((m) => m.user_id === id)?.full_name ?? 'Former driver',
      cash: mine.filter((p) => p.method === 'cash'), card: mine.filter((p) => p.method === 'card').reduce((a, p) => a + p.amount_pence, 0),
      jobs: j.length, done: j.filter((o) => o.status === 'delivered').length,
      hand: (hands ?? []).find((h) => h.driver_id === id) ?? null,
    }
  })
  const cashTotal = payments.filter((p) => p.method === 'cash').reduce((a, p) => a + p.amount_pence, 0)
  const handedIn = (hands ?? []).reduce((a, h) => a + h.counted_pence, 0)

  return (
    <>
      <PageHead title="Finance" sub="Cash each driver collected and handed in" />
      <FinanceTabs />
      <div className="flex items-center gap-1.5 mb-4">
        <Link href={`/finance/cash?day=${addDays(day, -1)}`} className="btn2 ib" aria-label="Previous day"><Icon name="back" size={18} /></Link>
        <span className="font-semibold px-2 min-w-[110px] text-center">{formatDay(day, tz)}</span>
        {day < today ? <Link href={`/finance/cash?day=${addDays(day, 1)}`} className="btn2 ib" aria-label="Next day"><Icon name="chev" size={18} /></Link> : <span className="w-11" />}
        <span className="ml-auto text-sm text-right"><span className="cap block">Cash collected / handed in</span><span className="num font-semibold">{formatPence(cashTotal)} / {formatPence(handedIn)}</span></span>
      </div>

      {drivers.length === 0 ? <div className="card p-8 text-center"><p className="font-semibold">No drivers yet</p><p className="cap mt-1">Add drivers on the Drivers page, then give them jobs.</p></div> : (
        <div className="grid gap-3 md:grid-cols-2">
          {drivers.map((d) => {
            const expected = d.cash.reduce((a, p) => a + p.amount_pence, 0)
            const diff = d.hand ? d.hand.counted_pence - expected : null
            return (
              <article key={d.id} className="card p-4 flex flex-col gap-3">
                <div className="flex items-center gap-3">
                  <Avatar name={d.name} size={40} />
                  <div className="flex-1 min-w-0"><div className="font-semibold truncate">{d.name}</div><div className="cap">{d.done}/{d.jobs} jobs delivered</div></div>
                  {d.hand ? <span className="pill" style={diff === 0 ? { background: '#ECFDF3', color: '#067647' } : { background: '#FEF3F2', color: '#B42318' }}>{diff === 0 ? 'Matches' : `${diff! > 0 ? 'Over' : 'Short'} ${formatPence(Math.abs(diff!))}`}</span> : expected ? <span className="pill" style={{ background: '#FFFAEB', color: '#B54708' }}>Not handed in</span> : null}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-xl bg-[#F7F7F8] p-2.5"><span className="cap">Cash collected</span><span className="block num text-lg font-semibold">{formatPence(expected)}</span></div>
                  <div className="rounded-xl bg-[#F7F7F8] p-2.5"><span className="cap">Card taken</span><span className="block num text-lg font-semibold">{formatPence(d.card)}</span></div>
                </div>
                {d.cash.length ? (
                  <details className="text-sm"><summary className="cap cursor-pointer">{d.cash.length} cash payment{d.cash.length === 1 ? '' : 's'}</summary>
                    <ul className="mt-2 flex flex-col gap-1">{d.cash.map((p) => <li key={p.id} className="flex gap-2"><span className="num cap w-12">{formatDateTime(p.received_at, tz).split(', ')[1]}</span><span className="flex-1 truncate">{p.orders?.order_no} · {p.customers ? customerName(p.customers) : ''}</span><span className="num font-medium">{formatPence(p.amount_pence)}</span></li>)}</ul>
                  </details>
                ) : null}
                {expected || d.hand ? <HandoverForm key={`${d.id}-${day}`} driverId={d.id} day={day} expected={expected} counted={d.hand?.counted_pence ?? null} note={d.hand?.note ?? ''} /> : <p className="cap">No cash collected on this day.</p>}
              </article>
            )
          })}
        </div>
      )}
      <p className="cap mt-3">Cash shows here when a delivery is marked delivered with Cash (or Mark paid → Cash) on an order that has this driver.</p>
    </>
  )
}

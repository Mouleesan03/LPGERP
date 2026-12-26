import { allRows } from '@/lib/supabase/all-rows'
import Link from 'next/link'
import { requireAdmin } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { dayOf, formatDateTime, todayIn } from '@/lib/dates'
import { formatPence } from '@/lib/money'
import { LEDGER_METHODS, ledgerLabel, payKind, PAYMENT_SELECT, rangeFrom, tsRange, type Payment } from '@/lib/finance'
import { teamOf, firstName } from '@/lib/team'
import { PageHead } from '@/components/ui/page-head'
import { Icon } from '@/components/ui/icon'
import { customerName } from '@/components/ui/status'
import { FinanceTabs } from './finance-tabs'
import { RangeForm } from './range-form'

export const metadata = { title: 'Finance' }

/** Every payment that came in, from any source, in one list. */
export default async function PaymentsLedger({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; method?: string }> }) {
  const sp = await searchParams
  const member = await requireAdmin()
  const tz = member.org.settings.timezone
  const { from, to } = rangeFrom(sp, todayIn(tz))
  const method = LEDGER_METHODS.some(([k]) => k === sp.method) ? sp.method! : ''
  const { start, end } = tsRange(from, to, tz)
  const supabase = await createClient()
  const all = await allRows<Payment>(() => supabase.from('payments').select(PAYMENT_SELECT).eq('org_id', member.org.id).gte('received_at', start).lt('received_at', end).order('received_at', { ascending: false }))
  const rows = method ? all.filter((p) => p.method === method) : all
  const team = await teamOf(member.org.id)
  const who = (id: string | null) => (id ? firstName(team.find((m) => m.user_id === id)?.full_name ?? '') : '')
  const byMethod = LEDGER_METHODS.map(([k, l]) => ({ k, l, sum: all.filter((p) => p.method === k).reduce((a, p) => a + p.amount_pence, 0), n: all.filter((p) => p.method === k).length })).filter((m) => m.n)
  const back = -all.reduce((a, p) => a + (payKind(p) === 'Refund' ? p.amount_pence : 0), 0)
  const total = all.reduce((a, p) => a + p.amount_pence, 0)
  const qs = (patch: Record<string, string | undefined>) => { const p = new URLSearchParams(); Object.entries({ from, to, method: method || undefined, ...patch }).forEach(([k, v]) => { if (v) p.set(k, v) }); return `/finance?${p}` }

  return (
    <>
      <PageHead title="Finance" sub="Money in, driver cash, trade accounts and VAT">
        <a href={`/finance/export?type=payments&from=${from}&to=${to}`} className="btn2"><Icon name="download" size={18} /><span className="hidden sm:inline">Export CSV</span></a>
      </PageHead>
      <FinanceTabs />
      <RangeForm action="/finance" from={from} to={to} extra={method ? <input type="hidden" name="method" value={method} /> : null} />

      <div className="grid gap-2.5 grid-cols-2 md:grid-cols-4 lg:grid-cols-7 mb-4">
        <Link href={qs({ method: undefined })} aria-current={!method ? 'true' : undefined} className="card p-3 aria-[current=true]:!border-[#C2410C] col-span-2 md:col-span-1">
          <span className="cap">All money in</span><span className="block num text-xl font-semibold">{formatPence(total)}</span><span className="cap">{back ? `after ${formatPence(back)} refunds` : `${all.length} payment${all.length === 1 ? '' : 's'}`}</span>
        </Link>
        {byMethod.map((m) => (
          <Link key={m.k} href={qs({ method: m.k })} aria-current={method === m.k ? 'true' : undefined} className="card p-3 aria-[current=true]:!border-[#C2410C]">
            <span className="cap">{m.l}</span><span className="block num text-lg font-semibold whitespace-nowrap">{formatPence(m.sum)}</span><span className="cap">{m.n}</span>
          </Link>
        ))}
      </div>

      {rows.length === 0 ? <div className="card p-8 text-center"><p className="font-semibold">No payments in this period</p><p className="cap mt-1">Payments appear when an order is marked paid, delivered with cash or card, paid on the website, or a trade account pays.</p></div> : (
        <>
        <ul className="md:hidden card divide-y divide-[#F2F2F2]">
          {rows.slice(0, 500).map((p) => {
            const line = <><span className="flex-1 min-w-0"><span className="block font-medium truncate">{p.customers ? customerName(p.customers) : 'No customer'}</span><span className="cap block truncate">{payKind(p) ? <b className="font-semibold text-[#B42318]">{payKind(p)} · </b> : null}{ledgerLabel(p.method)} · {formatDateTime(p.received_at, tz)}{p.orders ? ` · ${p.orders.order_no}` : ' · Account payment'}</span></span><span className={`num font-semibold whitespace-nowrap ${p.amount_pence < 0 ? 'text-[#B42318]' : ''}`}>{formatPence(p.amount_pence)}</span></>
            return <li key={p.id}>{p.order_id ? <Link href={`/orders/${p.order_id}`} className="flex items-center gap-3 px-4 py-3">{line}</Link> : <div className="flex items-center gap-3 px-4 py-3">{line}</div>}</li>
          })}
        </ul>
        <div className="card overflow-hidden hidden md:block">
          <table className="w-full">
            <thead><tr><th className="th">When</th><th className="th">Customer</th><th className="th hidden md:table-cell">Order</th><th className="th">Method</th><th className="th hidden lg:table-cell">Driver</th><th className="th text-right">Amount</th></tr></thead>
            <tbody>
              {rows.slice(0, 500).map((p) => (
                <tr key={p.id} className="hover:bg-[#FAFAFA]">
                  <td className="td whitespace-nowrap text-[13px]">{formatDateTime(p.received_at, tz)}</td>
                  <td className="td"><span className="block truncate max-w-[200px] font-medium">{p.customers ? customerName(p.customers) : '–'}</span>{p.note ? <span className="cap block truncate max-w-[200px]">{p.note}</span> : null}</td>
                  <td className="td hidden md:table-cell">{p.order_id && p.orders ? <Link href={`/orders/${p.order_id}`} className="num font-medium text-[#C2410C]">{p.orders.order_no}</Link> : <span className="cap">Account payment</span>}</td>
                  <td className="td text-[13px]">{ledgerLabel(p.method)}{payKind(p) ? <span className="block text-[12px] font-semibold text-[#B42318]">{payKind(p)}</span> : null}</td>
                  <td className="td hidden lg:table-cell text-[13px]">{who(p.driver_id) || '–'}</td>
                  <td className={`td text-right num font-semibold ${p.amount_pence < 0 ? 'text-[#B42318]' : ''}`}>{formatPence(p.amount_pence)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.length > 500 ? <p className="cap mt-3">Showing the latest 500. Export CSV for all {rows.length}.</p> : null}
        </>
      )}
      <p className="cap mt-3">Dates are {tz.replace('_', ' ')} time. {dayOf(new Date().toISOString(), tz) === to ? 'Includes today so far.' : ''}</p>
    </>
  )
}

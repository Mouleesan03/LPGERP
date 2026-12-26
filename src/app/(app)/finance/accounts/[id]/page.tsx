import { saleRefunds } from '@/lib/refunds'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireAdmin } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { dayOf, todayIn } from '@/lib/dates'
import { addDays } from '@/lib/reports'
import { formatPence } from '@/lib/money'
import { buildStatement } from '@/lib/finance'
import { DetailHead } from '@/components/ui/page-head'
import { Icon } from '@/components/ui/icon'
import { customerName } from '@/components/ui/status'
import { RecordPayment } from './pay-form'

export const metadata = { title: 'Account statement' }

/** One trade customer's statement: deliveries charged, payments received, running balance. */
export default async function Statement({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string }> }) {
  const { id } = await params
  const sp = await searchParams
  const member = await requireAdmin()
  const tz = member.org.settings.timezone
  const supabase = await createClient()
  const org = member.org.id
  const { data: c } = await supabase.from('customers').select('id, customer_no, first_name, last_name, company_name, email, phone, is_trade_account').eq('org_id', org).eq('id', id).maybeSingle()
  if (!c) notFound()
  const [{ data: orders }, { data: pays }, back] = await Promise.all([
    supabase.from('orders').select('id, order_no, delivery_date, delivered_at, total_pence').eq('org_id', org).eq('customer_id', id).eq('payment_plan', 'on_account').eq('status', 'delivered'),
    supabase.from('payments').select('id, received_at, amount_pence, method, note, order_id, orders ( order_no, payment_plan )').eq('org_id', org).eq('customer_id', id),
    saleRefunds(supabase, org, { customer: id }),
  ])
  // Only money against account orders (or general account payments) belongs on the statement
  type Pay = { id: string; received_at: string; amount_pence: number; method: string; note: string; order_id: string | null; orders: { order_no: string; payment_plan: string } | null }
  const accountPays = ((pays ?? []) as unknown as Pay[]).filter((p) => !p.order_id || p.orders?.payment_plan === 'on_account')
  // Settling an order from an account payment sets paid_pence with the status, so the ledger trigger adds no second row.
  const st = buildStatement(orders ?? [], accountPays, back, (ts) => dayOf(ts, tz))
  const name = customerName(c)
  const today = todayIn(tz)
  // Show the last 3 months; everything older is one "brought forward" line.
  const from = sp.from === 'all' ? '' : /^\d{4}-\d{2}-\d{2}$/.test(sp.from ?? '') ? sp.from! : addDays(`${today.slice(0, 7)}-01`, -62).slice(0, 8) + '01'
  const older = from ? st.lines.filter((l) => l.date < from) : []
  const shown = from ? st.lines.filter((l) => l.date >= from) : st.lines
  const forward = older.length ? older[older.length - 1].balance : 0
  const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

  return (
    <>
      <DetailHead back={{ href: '/finance/accounts', label: 'Accounts' }} title={name} sub={`Account statement · ${c.customer_no}`}
        actions={<RecordPayment customerId={c.id} owed={Math.max(0, st.balance)} today={today} />} />
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 mb-4">
        <div className="card p-3"><span className="cap">Delivered</span><span className="block num text-lg font-semibold">{formatPence(st.charged)}</span></div>
        <div className="card p-3"><span className="cap">Paid</span><span className="block num text-lg font-semibold text-[#067647]">{formatPence(st.paid)}</span></div>
        <div className="card p-3 max-sm:col-span-2 max-sm:order-first"><span className="cap">{st.balance < 0 ? 'In credit' : 'Owes you'}</span><span className={`block num text-2xl sm:text-lg font-semibold ${st.balance > 0 ? 'text-[#B42318]' : ''}`}>{formatPence(Math.abs(st.balance))}</span></div>
      </div>
      {from ? <p className="cap mb-2">From {day(from)}. <Link href={`/finance/accounts/${c.id}?from=all`} className="underline">Show everything</Link></p> : null}
      {st.lines.length === 0 ? <div className="card p-8 text-center"><p className="font-semibold">Nothing on this account yet</p><p className="cap mt-1">Delivered orders with payment “On account” show here.</p></div> : (
        <>
        <ul className="md:hidden card divide-y divide-[#F2F2F2]">
          {older.length ? <li className="flex items-center gap-3 px-4 py-3 bg-[#FAFAFA]"><span className="flex-1 font-medium">Brought forward</span><span className="num font-semibold">{formatPence(forward)}</span></li> : null}
          {shown.map((l, i) => (
            <li key={i} className="flex items-start gap-3 px-4 py-3">
              <span className="flex-1 min-w-0"><span className="block font-medium">{l.href ? <Link href={l.href} className="num text-[#C2410C]">{l.ref}</Link> : <span className="num">{l.ref}</span>} {l.detail}</span><span className="cap block">{l.date ? day(l.date) : ''}</span></span>
              <span className="text-right whitespace-nowrap"><span className={`block num font-semibold ${l.credit ? 'text-[#067647]' : ''}`}>{l.credit ? `−${formatPence(l.credit)}` : formatPence(l.debit)}</span><span className="cap num block">Balance {formatPence(l.balance)}</span></span>
            </li>
          ))}
        </ul>
        <div className="card overflow-hidden hidden md:block">
          <table className="w-full">
            <thead><tr><th className="th">Date</th><th className="th">Detail</th><th className="th text-right">Charged</th><th className="th text-right">Paid</th><th className="th text-right">Balance</th></tr></thead>
            <tbody>
              {older.length ? <tr className="bg-[#FAFAFA]"><td className="td text-[13px]">{day(from)}</td><td className="td text-[13px] font-medium">Brought forward</td><td className="td" /><td className="td" /><td className="td text-right num font-semibold">{formatPence(forward)}</td></tr> : null}
              {shown.map((l, i) => (
                <tr key={i}>
                  <td className="td whitespace-nowrap text-[13px]">{l.date ? day(l.date) : ''}</td>
                  <td className="td text-[13px]">{l.href ? <Link href={l.href} className="num font-medium text-[#C2410C]">{l.ref}</Link> : l.ref ? <span className="num">{l.ref}</span> : null} {l.detail}</td>
                  <td className="td text-right num">{l.debit ? formatPence(l.debit) : ''}</td>
                  <td className="td text-right num text-[#067647]">{l.credit ? formatPence(l.credit) : ''}</td>
                  <td className="td text-right num font-semibold">{formatPence(l.balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}
      <div className="flex flex-wrap gap-2 mt-3">
        <a href={`/finance/export?type=statement&customer=${c.id}`} className="btn2"><Icon name="download" size={17} />Download CSV</a>
        <Link href={`/customers/${c.id}`} className="btn2"><Icon name="user" size={17} />Customer</Link>
      </div>
    </>
  )
}

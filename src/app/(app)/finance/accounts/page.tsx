import { allRows } from '@/lib/supabase/all-rows'
import Link from 'next/link'
import { requireAdmin } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { formatPence } from '@/lib/money'
import { PageHead } from '@/components/ui/page-head'
import { Icon } from '@/components/ui/icon'
import { Avatar, customerName } from '@/components/ui/status'
import { FinanceTabs } from '../finance-tabs'

export const metadata = { title: 'Trade accounts' }

/** Trade customers who pay later: who owes what, oldest debt first. */
export default async function Accounts() {
  const member = await requireAdmin()
  const supabase = await createClient()
  const org = member.org.id
  type Cust = { id: string; customer_no: string; first_name: string; last_name: string; company_name: string; phone: string; email: string | null }
  const [custs, owing] = await Promise.all([
    allRows<Cust>(() => supabase.from('customers').select('id, customer_no, first_name, last_name, company_name, phone, email').eq('org_id', org).eq('is_trade_account', true).order('company_name')),
    allRows<{ customer_id: string; total_pence: number; paid_pence: number | null; delivery_date: string | null }>(() => supabase.from('orders').select('id, customer_id, total_pence, paid_pence, delivery_date').eq('org_id', org).eq('payment_plan', 'on_account').eq('status', 'delivered').neq('payment_status', 'paid')),
  ])
  const due = new Map<string, { owed: number; n: number; oldest: string }>()
  for (const o of owing) {
    const d = due.get(o.customer_id) ?? { owed: 0, n: 0, oldest: '9999' }
    d.owed += o.total_pence - (o.paid_pence ?? 0); d.n++
    if (o.delivery_date && o.delivery_date < d.oldest) d.oldest = o.delivery_date
    due.set(o.customer_id, d)
  }
  // Customers who owe but are not flagged as trade still show (an on-account order was taken for them)
  const ids = new Set(custs.map((c) => c.id))
  const extra = [...due.keys()].filter((id) => !ids.has(id))
  const { data: more } = extra.length ? await supabase.from('customers').select('id, customer_no, first_name, last_name, company_name, phone, email').eq('org_id', org).in('id', extra) : { data: [] }
  const list = [...custs, ...(more ?? [])].map((c) => ({ ...c, d: due.get(c.id) })).sort((a, b) => (b.d?.owed ?? 0) - (a.d?.owed ?? 0))
  const total = list.reduce((a, c) => a + (c.d?.owed ?? 0), 0)
  const today = new Date().toISOString().slice(0, 10)
  const age = (d?: string) => (d && d !== '9999' ? Math.floor((Date.parse(today) - Date.parse(d)) / 86400000) : 0)

  return (
    <>
      <PageHead title="Finance" sub="Trade accounts: delivered on account, paid later" />
      <FinanceTabs />
      <div className="card p-4 mb-4 flex items-center gap-3">
        <span className="w-11 h-11 rounded-2xl bg-[#EFF4FF] text-[#1849A9] flex items-center justify-center"><Icon name="file" size={20} /></span>
        <span className="flex-1"><span className="cap block">Owed to you on accounts</span><span className="num text-2xl font-semibold">{formatPence(total)}</span></span>
        <span className="cap text-right">{list.filter((c) => c.d?.owed).length} of {list.length} accounts owe</span>
      </div>
      {list.length === 0 ? <div className="card p-8 text-center"><p className="font-semibold">No trade accounts yet</p><p className="cap mt-1">Turn on “Trade account” on a customer to let them pay later.</p></div> : (
        <ul className="card divide-y divide-[#F2F2F2]">
          {list.map((c) => {
            const name = customerName(c)
            const days = age(c.d?.oldest)
            return (
              <li key={c.id}>
                <Link href={`/finance/accounts/${c.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-[#FAFAFA]">
                  <Avatar name={name} size={38} />
                  <span className="flex-1 min-w-0"><span className="block font-medium truncate">{name}</span><span className="cap block truncate">{c.customer_no}{c.d?.n ? ` · ${c.d.n} unpaid · oldest ${days} day${days === 1 ? '' : 's'}` : ' · nothing owed'}</span></span>
                  {c.d?.owed ? <span className={`num font-semibold ${days > 30 ? 'text-[#B42318]' : ''}`}>{formatPence(c.d.owed)}</span> : <span className="cap text-[#067647]">Clear</span>}
                  <Icon name="chev" size={18} className="text-[#A3A3A3]" />
                </Link>
              </li>
            )
          })}
        </ul>
      )}
      <p className="cap mt-3">Red = oldest unpaid delivery is over 30 days.</p>
    </>
  )
}

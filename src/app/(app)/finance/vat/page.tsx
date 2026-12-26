import Link from 'next/link'
import { requireAdmin } from '@/lib/auth'
import { todayIn } from '@/lib/dates'
import { formatPence } from '@/lib/money'
import { loadVat, vatPeriod } from '@/lib/finance'
import { PageHead } from '@/components/ui/page-head'
import { Icon } from '@/components/ui/icon'
import { FinanceTabs } from '../finance-tabs'

export const metadata = { title: 'VAT' }

/** The numbers for the quarterly VAT return, laid out like HMRC's 9 boxes. */
export default async function Vat({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const sp = await searchParams
  const member = await requireAdmin()
  const tz = member.org.settings.timezone
  const today = todayIn(tz)
  const p = vatPeriod(sp.q, today)
  const v = await loadVat(member.org.id, tz, p.from, p.to)
  const open = p.to >= today
  const boxes: [string, string, number, boolean?][] = [
    ['1', 'VAT due on sales', v.box1],
    ['2', 'VAT due on EU acquisitions', v.box2],
    ['3', 'Total VAT due (1 + 2)', v.box3, true],
    ['4', 'VAT reclaimed on purchases', v.box4],
    ['5', v.box5 >= 0 ? 'Net VAT to pay HMRC' : 'Net VAT HMRC owes you', Math.abs(v.box5), true],
    ['6', 'Total sales ex VAT', v.box6],
    ['7', 'Total purchases ex VAT', v.box7],
    ['8', 'Supplies to EU ex VAT', v.box8],
    ['9', 'Acquisitions from EU ex VAT', v.box9],
  ]
  return (
    <>
      <PageHead title="Finance" sub="VAT return figures for a quarter">
        <a href={`/finance/export?type=vat&q=${p.key}`} className="btn2"><Icon name="download" size={18} /><span className="hidden sm:inline">Export CSV</span></a>
      </PageHead>
      <FinanceTabs />
      <div className="flex items-center gap-1.5 mb-4">
        <Link href={`/finance/vat?q=${p.prev}`} className="btn2 ib" aria-label="Previous quarter"><Icon name="back" size={18} /></Link>
        <span className="font-semibold px-2 text-center min-w-[150px]">{p.label}</span>
        <Link href={`/finance/vat?q=${p.next}`} className="btn2 ib" aria-label="Next quarter"><Icon name="chev" size={18} /></Link>
        {open ? <span className="pill ml-2" style={{ background: '#FFFAEB', color: '#B54708' }}>Not finished yet</span> : null}
      </div>
      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_300px] items-start">
        <ul className="card divide-y divide-[#F2F2F2]">
          {boxes.map(([n, l, val, strong]) => (
            <li key={n} className={`flex items-center gap-3 px-4 py-3 ${strong ? 'bg-[#FAFAFA]' : ''}`}>
              <span className="w-8 h-8 rounded-lg bg-[#F4F4F5] num text-sm font-semibold flex items-center justify-center flex-none">{n}</span>
              <span className={`flex-1 text-sm ${strong ? 'font-semibold' : ''}`}>{l}</span>
              <span className={`num ${strong ? 'text-lg font-semibold' : 'font-medium'} ${n === '5' ? (v.box5 >= 0 ? 'text-[#B42318]' : 'text-[#067647]') : ''}`}>{formatPence(val)}</span>
            </li>
          ))}
        </ul>
        <aside className="flex flex-col gap-3">
          <section className="card p-4 text-sm flex flex-col gap-2">
            <p><b className="font-semibold">{v.orders.length}</b> delivered orders{v.refunds.length ? `, ${v.refunds.length} refund${v.refunds.length === 1 ? '' : 's'} (taken off)` : ''} and <b className="font-semibold">{v.expenses.length}</b> expenses from {p.from} to {p.to}.</p>
            <p className="cap">Sales count on the day they were delivered. Domestic LPG is 5% VAT, business 20%: each order already has the right VAT.</p>
            {v.noVat ? <p className="text-[#B54708] flex items-start gap-1.5"><Icon name="alert" size={15} className="mt-0.5 flex-none" />{v.noVat} expense{v.noVat === 1 ? ' has' : 's have'} no VAT entered. Add VAT on Reports if there was any, to reclaim it.</p> : null}
          </section>
          <p className="cap">Check these figures with your accountant before you submit the return in your HMRC (Making Tax Digital) software.</p>
        </aside>
      </div>
    </>
  )
}

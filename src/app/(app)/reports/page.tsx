import Link from 'next/link'
import { requireAdmin } from '@/lib/auth'
import { Icon, type IconName } from '@/components/ui/icon'
import { formatDay } from '@/lib/dates'
import { breakdowns, delta, expenseLabel, expensesByCategory, PERIODS, rangeLabel, series, totals } from '@/lib/reports'
import { loadReport, parsePeriod } from '@/lib/reports-data'
import { ConfirmButton } from '@/components/ui/confirm-button'
import { deleteExpense } from './actions'
import { AddExpenseButton, BreakdownTabs, TrendChart } from './parts'

export const metadata = { title: 'Reports' }

const gbp0 = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: 0 })
const gbp2 = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' })
const money = (p: number) => gbp0.format(p / 100)
const exact = (p: number) => gbp2.format(p / 100)

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const member = await requireAdmin()
  const period = parsePeriod((await searchParams).period)
  const r = await loadReport(member, period)
  const tz = member.org.settings.timezone
  const cur = totals(r.orders, r.expenses, r.costs, r.cur, r.refunds)
  const prev = totals(r.orders, r.expenses, r.costs, r.prev, r.refunds)
  const points = series(r.orders, r.expenses, r.costs, r.buckets, r.refunds)
  const parts = breakdowns(r.orders, r.costs, r.cur)
  const costsBy = expensesByCategory(r.expenses, r.cur)
  const periodExpenses = r.expenses.filter((e) => e.spent_on >= r.cur.start && e.spent_on <= r.cur.end)
  const margin = cur.sales ? Math.round((cur.gross / cur.sales) * 100) : 0
  const owedTotal = r.debtors.reduce((a, d) => a + d.amount, 0)
  const meta = PERIODS.find((p) => p.key === period)!
  // Only compare when the previous period has a fair amount of history (not the first weeks of using the system)
  const comparable = prev.orders > 0 && prev.orders * 4 >= cur.orders
  const vs = (a: number, b: number) => (comparable ? delta(a, b) : null)

  return (
    <>
      <header className="flex items-start gap-3 mb-3">
        <div className="flex-1 min-w-0">
          <h1 className="h1">Reports</h1>
          <p className="sub mt-1 truncate">{rangeLabel(r.cur)}{comparable ? <span className="hidden sm:inline"> · compared with the {meta.long.toLowerCase().replace('last', 'previous').replace('this', 'previous')}</span> : null}</p>
        </div>
        <a href={`/reports/export?period=${period}`} className="btn2 ib ibl" aria-label="Download CSV" download><Icon name="download" size={18} /><span className="hidden sm:inline">Export</span></a>
      </header>

      <nav className="seg w-full sm:w-auto !flex sm:!inline-flex [&>*]:flex-1 sm:[&>*]:flex-none [&>*]:justify-center mb-4" aria-label="Period">
        {PERIODS.map((p) => <Link key={p.key} href={`/reports?period=${p.key}`} aria-current={p.key === period ? 'page' : undefined} scroll={false}>{p.label}</Link>)}
      </nav>

      {r.noCost ? (
        <div className="card px-4 py-3 mb-4 flex items-center gap-3 !bg-[#FFFAEB] !border-[#FEDF89] text-[#B54708] text-sm">
          <Icon name="alert" size={18} /><span className="flex-1">{r.noCost} product{r.noCost > 1 ? 's have' : ' has'} no cost price, so profit shows too high. Stock you buy is counted through these costs.</span>
          <Link href="/products" className="font-semibold underline whitespace-nowrap">Set costs</Link>
        </div>
      ) : null}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 md:gap-3 mb-4 [&>*]:min-w-0">
        <Kpi icon="coins" label="Sales" value={money(cur.sales)} d={vs(cur.sales, prev.sales)} note={`${cur.orders} order${cur.orders === 1 ? '' : 's'}`} />
        <Kpi icon="up" label="Gross profit" value={money(cur.gross)} d={vs(cur.gross, prev.gross)} note={`${margin}% margin`} />
        <Kpi icon="receipt" label="Expenses" value={money(cur.expenses)} d={vs(cur.expenses, prev.expenses)} invert note={cur.stock ? 'not counting stock bought' : `${periodExpenses.length} items`} />
        <Kpi icon={cur.net >= 0 ? 'check' : 'alert'} label={cur.net >= 0 ? 'Net profit' : 'Net loss'} value={money(cur.net)} d={vs(cur.net, prev.net)} tone={cur.net >= 0 ? 'good' : 'bad'} note={cur.sales ? `${Math.round((cur.net / cur.sales) * 100)}% of sales` : '—'} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px] items-start mb-4">
        <section className="card p-4 md:p-5 min-w-0">
          <h2 className="h2 mb-2">Sales and profit</h2>
          <TrendChart points={points} />
        </section>

        <section className="card p-4 md:p-5" aria-labelledby="pl">
          <h2 id="pl" className="h2 mb-3">Profit and loss</h2>
          <dl className="text-sm">
            <Line label="Sales (ex VAT)" value={exact(cur.sales + cur.refunds)} />
            {cur.refunds ? <Line label="Refunds" value={`−${exact(cur.refunds)}`} muted /> : null}
            <Line label="Cost of gas and parts" value={`−${exact(cur.cost)}`} muted />
            <Line label={`Gross profit · ${margin}%`} value={exact(cur.gross)} strong />
            {costsBy.map((c) => <Line key={c.label} label={c.label} value={`−${exact(c.value)}`} muted indent />)}
            {!costsBy.length ? <Line label="Expenses" value={exact(0)} muted indent /> : null}
            <div className={`flex items-center gap-2 mt-2 -mx-2 px-3 py-2.5 rounded-xl ${cur.net >= 0 ? 'bg-[#ECFDF3] text-[#067647]' : 'bg-[#FEF3F2] text-[#B42318]'}`}>
              <Icon name={cur.net >= 0 ? 'up' : 'down'} size={16} />
              <dt className="flex-1 font-semibold">{cur.net >= 0 ? 'Net profit' : 'Net loss'}</dt>
              <dd className="num font-semibold text-base">{exact(cur.net)}</dd>
            </div>
          </dl>
          {cur.stock ? <p className="cap mt-3">Stock bought: {exact(cur.stock)}. Not taken off here, because “Cost of gas and parts” already counts what was sold.</p> : null}
          <div className="grid grid-cols-3 gap-2 mt-4 pt-3 border-t border-[#F1F1F2] text-center">
            <Mini label="VAT collected" value={money(cur.vat)} />
            <Mini label="Failed" value={String(cur.failed)} />
            <Mini label="Cancelled" value={String(cur.cancelled)} />
          </div>
        </section>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3 items-start">
        <section className="card p-4 md:p-5 md:col-span-2 lg:col-span-1 min-w-0">
          <h2 className="h2 mb-3">What sells</h2>
          <BreakdownTabs tabs={[
            { key: 'products', label: 'Products', rows: parts.products, profit: true },
            { key: 'channels', label: 'Channel', rows: parts.channels },
            { key: 'payments', label: 'Payment', rows: parts.payments },
            { key: 'areas', label: 'Area', rows: parts.areas },
          ]} />
        </section>

        <section className="card overflow-hidden min-w-0">
          <div className="px-4 md:px-5 pt-4 pb-2 flex items-baseline gap-2"><h2 className="h2 flex-1">Owed to you</h2><span className="num font-semibold text-[#B42318]">{exact(owedTotal)}</span></div>
          {r.debtors.length ? (
            <ul className="divide-y divide-[#F1F1F2] md:max-h-[420px] md:overflow-y-auto max-md:[&>li:nth-child(n+7)]:hidden">
              {r.debtors.slice(0, 12).map((d) => (
                <li key={d.id}><Link href={`/customers/${d.id}`} className="flex items-center gap-3 px-4 md:px-5 py-3 hover:bg-[#FAFAFA]">
                  <span className="flex-1 min-w-0"><span className="block font-medium truncate">{d.name}</span><span className="block cap">{d.orders} order{d.orders > 1 ? 's' : ''} · since {formatDay(d.oldest, tz)}</span></span>
                  <span className="num font-semibold whitespace-nowrap">{exact(d.amount)}</span>
                  <Icon name="chev" size={16} className="text-[#A3A3A3]" />
                </Link></li>
              ))}
            </ul>
          ) : <p className="cap px-5 pb-5 flex items-center gap-1.5"><Icon name="check" size={14} />Nobody owes money.</p>}
        </section>

        <section className="card overflow-hidden min-w-0">
          <div className="px-4 md:px-5 pt-4 pb-2 flex items-center gap-2"><h2 className="h2 flex-1">Expenses</h2><AddExpenseButton today={r.today} /></div>
          {periodExpenses.length ? (
            <ul className="divide-y divide-[#F1F1F2] md:max-h-[420px] md:overflow-y-auto max-md:[&>li:nth-child(n+9)]:hidden">
              {periodExpenses.slice(0, 40).map((e) => (
                <li key={e.id} className="flex items-center gap-3 pl-4 md:pl-5 pr-2 py-2.5">
                  <span className="flex-1 min-w-0"><span className="block text-sm font-medium truncate">{e.description || expenseLabel(e.category)}</span><span className="block cap">{expenseLabel(e.category)} · {formatDay(e.spent_on, tz)}</span></span>
                  <span className="num text-sm font-semibold whitespace-nowrap">{exact(e.amount_pence)}</span>
                  <form action={deleteExpense}><input type="hidden" name="id" value={e.id} /><ConfirmButton title="Delete expense?" confirmLabel="Delete" message={`${e.description || expenseLabel(e.category)}, ${exact(e.amount_pence)} on ${formatDay(e.spent_on, tz)}. This cannot be undone.`} className="w-9 h-9 flex items-center justify-center rounded-full text-[#A3A3A3] hover:text-[#B42318] hover:bg-[#FEF3F2]"><Icon name="trash" size={16} /><span className="sr-only">Delete {e.description || expenseLabel(e.category)}</span></ConfirmButton></form>
                </li>
              ))}
            </ul>
          ) : <p className="cap px-5 pb-5">No expenses in this period.</p>}
          {periodExpenses.length > 8 ? <p className={`cap px-5 py-3 border-t border-[#F1F1F2] ${periodExpenses.length > 40 ? '' : 'md:hidden'}`}>Latest {periodExpenses.length > 40 ? 40 : 8} shown. Export for the full list.</p> : null}
        </section>
      </div>
    </>
  )
}

function Kpi({ icon, label, value, d, note, invert, tone }: { icon: IconName; label: string; value: string; d: number | null; note: string; invert?: boolean; tone?: 'good' | 'bad' }) {
  const good = d == null ? null : invert ? d <= 0 : d >= 0
  return (
    <div className="card p-3 md:p-4">
      <div className="flex items-center gap-2">
        <span className={`w-8 h-8 rounded-[10px] flex items-center justify-center flex-none ${tone === 'bad' ? 'bg-[#FEF3F2] text-[#B42318]' : tone === 'good' ? 'bg-[#ECFDF3] text-[#067647]' : 'bg-[#F4F4F5] text-[#525252]'}`}><Icon name={icon} size={16} /></span>
        <span className="cap font-medium truncate flex-1">{label}</span>
      </div>
      <div className={`num text-xl md:text-2xl font-semibold mt-2 truncate ${tone === 'bad' ? 'text-[#B42318]' : ''}`}>{value}</div>
      <div className="flex items-center gap-1.5 mt-1 min-w-0">
        {d != null ? (
          <span className={`inline-flex items-center gap-0.5 text-[11px] font-semibold px-1.5 py-0.5 rounded-md num ${good ? 'bg-[#ECFDF3] text-[#067647]' : 'bg-[#FEF3F2] text-[#B42318]'}`} title="Against the previous period">
            <Icon name={d >= 0 ? 'up' : 'down'} size={11} strokeWidth={2.4} />{d > 0 ? '+' : ''}{d}%
          </span>
        ) : null}
        <span className="cap truncate">{note}</span>
      </div>
    </div>
  )
}

function Line({ label, value, strong, muted, indent }: { label: string; value: string; strong?: boolean; muted?: boolean; indent?: boolean }) {
  return (
    <div className={`flex items-center gap-2 py-1.5 ${strong ? 'border-t border-[#F1F1F2] mt-1 pt-2.5 font-semibold' : ''} ${indent ? 'pl-3' : ''}`}>
      <dt className={`flex-1 min-w-0 truncate ${muted ? 'text-[#737373]' : ''}`}>{label}</dt>
      <dd className={`num ${muted ? 'text-[#737373]' : ''}`}>{value}</dd>
    </div>
  )
}

const Mini = ({ label, value }: { label: string; value: string }) => (
  <div className="min-w-0"><div className="num font-semibold truncate">{value}</div><div className="cap truncate">{label}</div></div>
)

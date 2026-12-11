import 'server-only'
import { createClient } from '@/lib/supabase/server'
import { todayIn } from '@/lib/dates'
import type { Member } from '@/lib/auth'
import { PERIODS, periodRanges, type CostBook, type PeriodKey, type ReportExpense, type ReportOrder } from '@/lib/reports'

const PAGE = 1000 // Supabase returns at most 1000 rows per request

export const parsePeriod = (p: string | undefined): PeriodKey => (PERIODS.some((x) => x.key === p) ? (p as PeriodKey) : '30d')

/** Everything the Reports page and CSV export need for one period and the one before it. */
export async function loadReport(member: Member, period: PeriodKey) {
  const supabase = await createClient()
  const today = todayIn(member.org.settings.timezone)
  const { cur, prev, buckets } = periodRanges(period, today)
  const org = member.org.id

  const orders: ReportOrder[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from('orders')
      .select('id, order_no, delivery_date, status, source, payment_status, payment_method, payment_method_title, subtotal_pence, vat_pence, total_pence, delivery_address, order_items ( product_id, description, quantity, cylinder_option, cylinder_charge_pence, vat_rate, line_total_pence )')
      .eq('org_id', org).in('status', ['delivered', 'failed', 'cancelled']).gte('delivery_date', prev.start).lte('delivery_date', cur.end)
      .order('delivery_date').order('id').range(from, from + PAGE - 1)
    if (error) throw new Error('Could not load orders for the report')
    orders.push(...((data ?? []) as unknown as ReportOrder[]))
    if (!data || data.length < PAGE) break
  }

  const [{ data: products }, { data: expenses }, { data: owed }] = await Promise.all([
    supabase.from('products').select('id, name, cost_pence, active').eq('org_id', org),
    supabase.from('expenses').select('id, spent_on, category, description, amount_pence').eq('org_id', org).gte('spent_on', prev.start).lte('spent_on', cur.end).order('spent_on', { ascending: false }),
    supabase.from('orders').select('id, customer_id, total_pence, paid_pence, delivery_date, customers ( id, first_name, last_name, company_name )').eq('org_id', org).eq('status', 'delivered').neq('payment_status', 'paid').limit(PAGE),
  ])

  const costs: CostBook = new Map((products ?? []).map((p) => [p.id as string, Number(p.cost_pence ?? 0)]))
  const noCost = (products ?? []).filter((p) => p.active && !Number(p.cost_pence)).length

  // who owes money, biggest first
  type Owed = { id: string; name: string; amount: number; orders: number; oldest: string }
  const debtors = new Map<string, Owed>()
  for (const o of (owed ?? []) as unknown as { customer_id: string; total_pence: number; paid_pence: number | null; delivery_date: string; customers: { id: string; first_name: string; last_name: string; company_name: string } | null }[]) {
    const c = o.customers
    const d = debtors.get(o.customer_id) ?? { id: o.customer_id, name: c ? (c.company_name || `${c.first_name} ${c.last_name}`).trim() : 'Unknown', amount: 0, orders: 0, oldest: o.delivery_date }
    d.amount += o.total_pence - (o.paid_pence ?? 0)
    d.orders++
    if (o.delivery_date < d.oldest) d.oldest = o.delivery_date
    debtors.set(o.customer_id, d)
  }

  return { today, cur, prev, buckets, orders, expenses: (expenses ?? []) as ReportExpense[], costs, noCost, debtors: [...debtors.values()].sort((a, b) => b.amount - a.amount) }
}

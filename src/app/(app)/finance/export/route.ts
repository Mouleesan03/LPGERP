import { refundVat, saleRefunds } from '@/lib/refunds'
import { allRows } from '@/lib/supabase/all-rows'
import { requireAdmin } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { csvRow, expenseLabel } from '@/lib/reports'
import { dayOf, todayIn } from '@/lib/dates'
import { buildStatement, ledgerLabel, payKind, loadVat, PAYMENT_SELECT, rangeFrom, tsRange, vatPeriod, type Payment } from '@/lib/finance'
import { teamOf } from '@/lib/team'

const pounds = (p: number) => (p / 100).toFixed(2)
const name = (c: { first_name: string; last_name: string; company_name: string } | null) => (c ? c.company_name || `${c.first_name} ${c.last_name}`.trim() : '')
const csv = (lines: string[], file: string) => new Response('﻿' + lines.join('\r\n'), { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${file}"`, 'Cache-Control': 'no-store' } })

/** Finance CSVs: payments ledger, VAT quarter, one account statement. */
export async function GET(request: Request) {
  const member = await requireAdmin()
  const tz = member.org.settings.timezone
  const sp = Object.fromEntries(new URL(request.url).searchParams) as Record<string, string>
  const supabase = await createClient()
  const org = member.org.id

  if (sp.type === 'vat') {
    const p = vatPeriod(sp.q, todayIn(tz))
    const v = await loadVat(org, tz, p.from, p.to)
    return csv([
      csvRow(['HertsGas VAT summary', `${p.from} to ${p.to}`]),
      ...([['Box 1 VAT due on sales', v.box1], ['Box 2 VAT due on EU acquisitions', v.box2], ['Box 3 Total VAT due', v.box3], ['Box 4 VAT reclaimed on purchases', v.box4], ['Box 5 Net VAT', v.box5], ['Box 6 Total sales ex VAT', v.box6], ['Box 7 Total purchases ex VAT', v.box7], ['Box 8 Supplies to EU', v.box8], ['Box 9 Acquisitions from EU', v.box9]] as const).map(([l, n]) => csvRow([l, pounds(n)])),
      '',
      csvRow(['Delivered', 'Order', 'Customer', 'Postcode', 'Net', 'VAT', 'Total']),
      ...v.orders.map((o) => csvRow([dayOf(o.delivered_at, tz), o.order_no, o.delivery_address?.company || o.delivery_address?.name || '', o.delivery_address?.postcode ?? '', pounds(o.subtotal_pence), pounds(o.vat_pence), pounds(o.total_pence)])),
      ...(v.refunds.length ? ['', csvRow(['Refunded', 'Order', 'Customer', 'Postcode', 'Net', 'VAT', 'Total']), ...v.refunds.map((r) => csvRow([dayOf(r.received_at, tz), r.orders?.order_no ?? '', r.orders?.delivery_address?.company || r.orders?.delivery_address?.name || '', r.orders?.delivery_address?.postcode ?? '', pounds(refundVat(r) - r.sale_refund_pence), pounds(-refundVat(r)), pounds(-r.sale_refund_pence)]))] : []),
      '',
      csvRow(['Expense date', 'Type', 'Note', 'Net', 'VAT']),
      ...v.expenses.map((e) => csvRow([e.spent_on, expenseLabel(e.category), e.description, pounds(e.amount_pence), pounds(e.vat_pence ?? 0)])),
    ], `hertsgas-vat-${p.from}-to-${p.to}.csv`)
  }

  if (sp.type === 'statement' && sp.customer) {
    const { data: c } = await supabase.from('customers').select('id, customer_no, first_name, last_name, company_name').eq('org_id', org).eq('id', sp.customer).maybeSingle()
    if (!c) return new Response('Not found', { status: 404 })
    const [{ data: orders }, { data: pays }, back] = await Promise.all([
      supabase.from('orders').select('id, order_no, delivery_date, delivered_at, total_pence').eq('org_id', org).eq('customer_id', c.id).eq('payment_plan', 'on_account').eq('status', 'delivered'),
      supabase.from('payments').select('id, received_at, amount_pence, method, note, order_id, orders ( order_no, payment_plan )').eq('org_id', org).eq('customer_id', c.id),
      saleRefunds(supabase, org, { customer: c.id }),
    ])
    const ps = ((pays ?? []) as unknown as { id: string; received_at: string; amount_pence: number; method: string; note: string; order_id: string | null; orders: { order_no: string; payment_plan: string } | null }[]).filter((p) => !p.order_id || p.orders?.payment_plan === 'on_account')
    const st = buildStatement(orders ?? [], ps, back, (ts) => dayOf(ts, tz))
    return csv([
      csvRow(['Statement', name(c), c.customer_no, `as at ${todayIn(tz)}`]),
      csvRow(['Date', 'Ref', 'Detail', 'Charged', 'Paid', 'Balance']),
      ...st.lines.map((l) => csvRow([l.date, l.ref, l.detail, l.debit ? pounds(l.debit) : '', l.credit ? pounds(l.credit) : '', pounds(l.balance)])),
      csvRow(['', '', 'Balance owed', '', '', pounds(st.balance)]),
    ], `statement-${c.customer_no}-${todayIn(tz)}.csv`)
  }

  const { from, to } = rangeFrom(sp, todayIn(tz))
  const { start, end } = tsRange(from, to, tz)
  const rows = await allRows<Payment>(() => supabase.from('payments').select(PAYMENT_SELECT).eq('org_id', org).gte('received_at', start).lt('received_at', end).order('received_at'))
  const team = await teamOf(org)
  return csv([
    csvRow(['Date', 'Time', 'Customer', 'Customer no', 'Order', 'Method', 'Type', 'Driver', 'Note', 'Amount']),
    ...rows.map((p) => {
      const local = new Date(p.received_at).toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' })
      return csvRow([dayOf(p.received_at, tz), local, name(p.customers), p.customers?.customer_no ?? '', p.orders?.order_no ?? 'Account payment', ledgerLabel(p.method), payKind(p) || 'Payment', team.find((m) => m.user_id === p.driver_id)?.full_name ?? '', p.note, pounds(p.amount_pence)])
    }),
  ], `hertsgas-payments-${from}-to-${to}.csv`)
}

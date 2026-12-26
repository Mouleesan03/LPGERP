import { requireAdmin } from '@/lib/auth'
import { csvRow, expenseLabel, orderCost, totals } from '@/lib/reports'
import { loadReport, parsePeriod } from '@/lib/reports-data'
import { paymentMethodLabel } from '@/lib/payments'

const pounds = (p: number) => (p / 100).toFixed(2)

/** Profit and loss summary, every delivered order and every expense for the chosen period, as one CSV. */
export async function GET(request: Request) {
  const member = await requireAdmin()
  const period = parsePeriod(new URL(request.url).searchParams.get('period') ?? undefined)
  const r = await loadReport(member, period)
  const t = totals(r.orders, r.expenses, r.costs, r.cur, r.refunds)
  const inCur = (d: string | null) => !!d && d >= r.cur.start && d <= r.cur.end

  const lines = [
    csvRow(['HertsGas profit and loss', `${r.cur.start} to ${r.cur.end}`]),
    csvRow(['Sales ex VAT', pounds(t.sales + t.refunds)]),
    ...(t.refunds ? [csvRow(['Refunds ex VAT', pounds(-t.refunds)])] : []),
    csvRow(['Cost of gas and parts', pounds(-t.cost)]),
    csvRow(['Gross profit', pounds(t.gross)]),
    csvRow(['Expenses', pounds(-t.expenses)]),
    csvRow(['Net profit', pounds(t.net)]),
    ...(t.stock ? [csvRow(['Stock bought (not taken off: cost of gas sold is already counted)', pounds(t.stock)])] : []),
    csvRow(['VAT collected', pounds(t.vat)]),
    '',
    csvRow(['Delivered on', 'Order', 'Customer', 'Postcode', 'Channel', 'Payment', 'Paid', 'Net', 'VAT', 'Total', 'Cost', 'Gross profit']),
    ...r.orders.filter((o) => o.status === 'delivered' && inCur(o.delivery_date)).map((o) => {
      const cost = orderCost(o, r.costs).cost
      const who = o.delivery_address?.company || o.delivery_address?.name || ''
      return csvRow([o.delivery_date ?? '', o.order_no, who, o.delivery_address?.postcode ?? '', o.source === 'woocommerce' ? 'Website' : 'Phone', paymentMethodLabel(o.payment_method, o.payment_method_title), o.payment_status === 'paid' ? 'Yes' : 'No',
        pounds(o.subtotal_pence), pounds(o.vat_pence), pounds(o.total_pence), pounds(cost), pounds(o.subtotal_pence - cost)])
    }),
    '',
    csvRow(['Expense date', 'Type', 'Note', 'Amount ex VAT']),
    ...r.expenses.filter((e) => inCur(e.spent_on)).map((e) => csvRow([e.spent_on, expenseLabel(e.category), e.description, pounds(e.amount_pence)])),
  ]

  return new Response('﻿' + lines.join('\r\n'), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="hertsgas-report-${r.cur.start}-to-${r.cur.end}.csv"`,
      'Cache-Control': 'private, no-store',
    },
  })
}

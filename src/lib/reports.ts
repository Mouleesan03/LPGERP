import { paymentMethodLabel } from '@/lib/payments'

/** Report periods. Every number on the Reports page uses delivered orders by delivery day. */
export const PERIODS = [
  { key: '7d', label: '7D', long: 'Last 7 days' },
  { key: '30d', label: '30D', long: 'Last 30 days' },
  { key: 'mtd', label: 'Month', long: 'This month' },
  { key: '90d', label: '90D', long: 'Last 90 days' },
  { key: '12m', label: '12M', long: 'Last 12 months' },
] as const
export type PeriodKey = (typeof PERIODS)[number]['key']

export const EXPENSE_CATEGORIES = [
  ['fuel', 'Fuel'], ['wages', 'Wages'], ['vehicle', 'Vehicle'], ['rent', 'Rent'],
  ['insurance', 'Insurance'], ['stock', 'Stock & cylinders'], ['marketing', 'Marketing'], ['other', 'Other'],
] as const
export const expenseLabel = (c: string) => EXPENSE_CATEGORIES.find(([k]) => k === c)?.[1] ?? 'Other'

// ── date helpers on plain YYYY-MM-DD strings (UTC arithmetic, no DST drift) ──
const toDate = (iso: string) => new Date(`${iso}T00:00:00Z`)
const toIso = (d: Date) => d.toISOString().slice(0, 10)
export const addDays = (iso: string, n: number) => { const d = toDate(iso); d.setUTCDate(d.getUTCDate() + n); return toIso(d) }
const addMonths = (iso: string, n: number) => { const d = toDate(iso); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n); return toIso(d) }
const daysBetween = (a: string, b: string) => Math.round((toDate(b).getTime() - toDate(a).getTime()) / 86400000)

export type Range = { start: string; end: string }
export type Bucket = { key: string; label: string; start: string; end: string }

export function periodRanges(key: PeriodKey, today: string): { cur: Range; prev: Range; buckets: Bucket[] } {
  let cur: Range
  let prev: Range
  if (key === '12m') {
    const start = addMonths(today.slice(0, 8) + '01', -11)
    cur = { start, end: today }
    prev = { start: addMonths(start, -12), end: addDays(start, -1) }
  } else if (key === 'mtd') {
    const start = today.slice(0, 8) + '01'
    const len = daysBetween(start, today)
    const pStart = addMonths(start, -1)
    cur = { start, end: today }
    prev = { start: pStart, end: addDays(pStart, len) }
  } else {
    const n = key === '7d' ? 7 : key === '30d' ? 30 : 90
    cur = { start: addDays(today, -(n - 1)), end: today }
    prev = { start: addDays(cur.start, -n), end: addDays(cur.start, -1) }
  }
  return { cur, prev, buckets: makeBuckets(key, cur) }
}

const dayFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const monFmt = new Intl.DateTimeFormat('en-GB', { month: 'short', timeZone: 'UTC' })
const wdFmt = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' })

function makeBuckets(key: PeriodKey, r: Range): Bucket[] {
  const out: Bucket[] = []
  if (key === '12m') {
    for (let s = r.start; s <= r.end; s = addMonths(s, 1)) out.push({ key: s.slice(0, 7), label: monFmt.format(toDate(s)), start: s, end: addDays(addMonths(s, 1), -1) })
  } else if (key === '90d') {
    for (let s = r.start; s <= r.end; s = addDays(s, 7)) { const e = addDays(s, 6) < r.end ? addDays(s, 6) : r.end; out.push({ key: s, label: dayFmt.format(toDate(s)), start: s, end: e }) }
  } else {
    for (let s = r.start; s <= r.end; s = addDays(s, 1)) out.push({ key: s, label: key === '7d' ? wdFmt.format(toDate(s)) : dayFmt.format(toDate(s)), start: s, end: s })
  }
  return out
}

export const rangeLabel = (r: Range) => {
  const a = toDate(r.start), b = toDate(r.end)
  const y = (d: Date) => d.getUTCFullYear()
  return `${dayFmt.format(a)}${y(a) !== y(b) ? ` ${y(a)}` : ''} – ${dayFmt.format(b)} ${y(b)}`
}

// ── aggregation ──
export type ReportItem = { product_id: string | null; description: string; quantity: number; cylinder_option: string | null; cylinder_charge_pence: number; vat_rate: number; line_total_pence: number }
export type ReportOrder = {
  id: string; order_no: string; delivery_date: string | null; status: string; source: string; payment_status: string; payment_method: string; payment_method_title: string
  subtotal_pence: number; vat_pence: number; total_pence: number; delivery_address: { postcode?: string; name?: string; company?: string } | null; order_items: ReportItem[]
}
export type ReportExpense = { id: string; spent_on: string; category: string; description: string; amount_pence: number }
export type CostBook = Map<string, number> // product id → cost ex VAT per unit

/** Cost of one delivered order: product buy price × qty, plus new-cylinder charges passed straight to the supplier. */
export function orderCost(o: ReportOrder, costs: CostBook) {
  let cost = 0, missing = 0
  for (const i of o.order_items) {
    const unit = i.product_id ? costs.get(i.product_id) ?? 0 : 0
    if (!unit) missing++
    cost += unit * i.quantity
    if (i.cylinder_option === 'new') cost += Math.round((i.cylinder_charge_pence * i.quantity) / (1 + Number(i.vat_rate) / 100))
  }
  return { cost, missing }
}

/** Money given back on delivered goods, counted on the day it went back. */
export type ReportRefund = { date: string; net: number; vat: number }
/** Buying stock is not an expense here: each sale already takes off the cost of what was sold. */
export const isStockBuy = (e: ReportExpense) => e.category === 'stock'

export type Totals = { refunds: number; stock: number; sales: number; vat: number; cost: number; gross: number; expenses: number; net: number; orders: number; failed: number; cancelled: number }
const empty = (): Totals => ({ refunds: 0, stock: 0, sales: 0, vat: 0, cost: 0, gross: 0, expenses: 0, net: 0, orders: 0, failed: 0, cancelled: 0 })
const inRange = (d: string | null, r: Range) => !!d && d >= r.start && d <= r.end

export function totals(orders: ReportOrder[], expenses: ReportExpense[], costs: CostBook, r: Range, refunds: ReportRefund[] = []): Totals {
  const t = empty()
  for (const o of orders) {
    if (!inRange(o.delivery_date, r)) continue
    if (o.status === 'failed') { t.failed++; continue }
    if (o.status === 'cancelled') { t.cancelled++; continue }
    if (o.status !== 'delivered') continue
    t.orders++
    t.sales += o.subtotal_pence
    t.vat += o.vat_pence
    t.cost += orderCost(o, costs).cost
  }
  for (const e of expenses) if (inRange(e.spent_on, r)) { if (isStockBuy(e)) t.stock += e.amount_pence; else t.expenses += e.amount_pence }
  for (const b of refunds) if (inRange(b.date, r)) { t.refunds += b.net; t.sales -= b.net; t.vat -= b.vat }
  t.gross = t.sales - t.cost
  t.net = t.gross - t.expenses
  return t
}

export type SeriesPoint = { label: string; range: string; sales: number; gross: number; net: number; orders: number }
export function series(orders: ReportOrder[], expenses: ReportExpense[], costs: CostBook, buckets: Bucket[], refunds: ReportRefund[] = []): SeriesPoint[] {
  return buckets.map((b) => {
    const t = totals(orders, expenses, costs, b, refunds)
    return { label: b.label, range: b.start === b.end ? dayFmt.format(toDate(b.start)) : rangeLabel(b), sales: t.sales, gross: t.gross, net: t.net, orders: t.orders }
  })
}

export type Slice = { label: string; value: number; count: number; extra?: number }
const group = (rows: Slice[]) => {
  const m = new Map<string, Slice>()
  for (const r of rows) { const s = m.get(r.label) ?? { label: r.label, value: 0, count: 0, extra: 0 }; s.value += r.value; s.count += r.count; s.extra = (s.extra ?? 0) + (r.extra ?? 0); m.set(r.label, s) }
  return [...m.values()].sort((a, b) => b.value - a.value)
}

/** Breakdowns of delivered sales (ex VAT) in a range. */
export function breakdowns(orders: ReportOrder[], costs: CostBook, r: Range) {
  const done = orders.filter((o) => o.status === 'delivered' && inRange(o.delivery_date, r))
  const products: Slice[] = []
  for (const o of done) for (const i of o.order_items) {
    const net = i.line_total_pence - Math.round((i.line_total_pence * Number(i.vat_rate)) / (100 + Number(i.vat_rate)))
    const unit = i.product_id ? costs.get(i.product_id) ?? 0 : 0
    const pass = i.cylinder_option === 'new' ? Math.round((i.cylinder_charge_pence * i.quantity) / (1 + Number(i.vat_rate) / 100)) : 0
    products.push({ label: i.description, value: net, count: i.quantity, extra: net - unit * i.quantity - pass })
  }
  return {
    products: group(products),
    channels: group(done.map((o) => ({ label: o.source === 'woocommerce' ? 'Website' : o.source === 'phone' ? 'Phone' : 'Office', value: o.subtotal_pence, count: 1 }))),
    payments: group(done.map((o) => ({ label: o.payment_status === 'paid' ? paymentMethodLabel(o.payment_method, o.payment_method_title) || 'Paid' : 'Not paid yet', value: o.subtotal_pence, count: 1 }))),
    areas: group(done.map((o) => ({ label: (o.delivery_address?.postcode ?? '').trim().split(/\s+/)[0]?.toUpperCase() || 'Unknown', value: o.subtotal_pence, count: 1 }))),
  }
}

export function expensesByCategory(expenses: ReportExpense[], r: Range): Slice[] {
  return group(expenses.filter((e) => !isStockBuy(e) && inRange(e.spent_on, r)).map((e) => ({ label: expenseLabel(e.category), value: e.amount_pence, count: 1 })))
}

/** Change against the previous period as a whole percentage, or null when there is nothing to compare. */
export const delta = (cur: number, prev: number) => (prev === 0 ? null : Math.round(((cur - prev) / Math.abs(prev)) * 100))

const csvCell = (v: string | number) => {
  if (typeof v === 'number' || /^-?\d+(\.\d+)?$/.test(v)) return String(v) // plain numbers, including negatives
  const s = v
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s // stop spreadsheet formula injection
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}
export const csvRow = (cells: (string | number)[]) => cells.map(csvCell).join(',')

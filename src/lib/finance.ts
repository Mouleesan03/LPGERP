import 'server-only'
import { addDays } from '@/lib/reports'
import { startOfDayUtc } from '@/lib/dates'
import { refundVat, saleRefunds, type SaleRefund } from '@/lib/refunds'

/** How money came in, as kept in the payments ledger. */
export const LEDGER_METHODS: [string, string][] = [['cash', 'Cash'], ['card', 'Card'], ['bank_transfer', 'Bank transfer'], ['online', 'Online (website)'], ['cheque', 'Cheque'], ['other', 'Other']]
export const ledgerLabel = (m: string) => LEDGER_METHODS.find(([k]) => k === m)?.[1] ?? m

export type Payment = {
  id: string; amount_pence: number; method: string; received_at: string; driver_id: string | null; note: string; order_id: string | null; customer_id: string | null
  orders: { order_no: string; payment_plan: string } | null
  customers: { first_name: string; last_name: string; company_name: string; customer_no: string } | null
}
/** What a ledger row is called: a minus row is a refund, or a correction after an undone delivery. */
export const payKind = (p: { amount_pence: number; note: string }) => (p.amount_pence >= 0 ? '' : p.note.startsWith('Correction') ? 'Correction' : 'Refund')
export const PAYMENT_SELECT = 'id, amount_pence, method, received_at, driver_id, note, order_id, customer_id, orders ( order_no, payment_plan ), customers ( first_name, last_name, company_name, customer_no )'

/** A date range from the URL (YYYY-MM-DD), defaulting to this month so far. */
export function rangeFrom(sp: { from?: string; to?: string }, today: string) {
  const ok = (d?: string) => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d)
  const from = ok(sp.from) ? sp.from! : `${today.slice(0, 7)}-01`
  const to = ok(sp.to) && sp.to! >= from ? sp.to! : today
  return { from, to }
}
/** UTC timestamps covering whole local days from..to (inclusive). */
export const tsRange = (from: string, to: string, tz: string) => ({ start: startOfDayUtc(from, tz), end: startOfDayUtc(addDays(to, 1), tz) })

/** VAT periods: three months starting on the 1st of `start` (YYYY-MM). Default: the last finished quarter on the calendar. */
export function vatPeriod(start: string | undefined, today: string) {
  let y: number, m: number
  if (start && /^\d{4}-\d{2}$/.test(start)) { y = +start.slice(0, 4); m = +start.slice(5, 7) }
  else {
    const ty = +today.slice(0, 4), tm = +today.slice(5, 7)
    const qStart = tm - ((tm - 1) % 3) // this quarter's first month
    m = qStart - 3; y = ty
    if (m < 1) { m += 12; y -= 1 }
  }
  const from = `${y}-${String(m).padStart(2, '0')}-01`
  let ey = y, em = m + 3
  if (em > 12) { em -= 12; ey += 1 }
  const to = addDays(`${ey}-${String(em).padStart(2, '0')}-01`, -1)
  const label = `${new Date(`${from}T12:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })} – ${new Date(`${to}T12:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })}`
  const shift = (n: number) => { let mm = m + n, yy = y; while (mm > 12) { mm -= 12; yy++ } while (mm < 1) { mm += 12; yy-- } return `${yy}-${String(mm).padStart(2, '0')}` }
  return { from, to, label, key: `${y}-${String(m).padStart(2, '0')}`, prev: shift(-3), next: shift(3) }
}

export type StatementLine = { date: string; kind: 'order' | 'payment'; ref: string; detail: string; debit: number; credit: number; balance: number; href?: string }

/**
 * A trade customer's account: delivered "on account" orders are charges, payments are credits,
 * oldest first with a running balance. Positive balance = the customer owes HertsGas.
 */
export function buildStatement(
  orders: { id: string; order_no: string; delivery_date: string | null; delivered_at: string | null; total_pence: number }[],
  payments: { id: string; received_at: string; amount_pence: number; method: string; note: string; orders: { order_no: string } | null }[],
  refunds: SaleRefund[],
  dayOf: (ts: string) => string,
): { lines: StatementLine[]; balance: number; charged: number; paid: number } {
  // A refund on delivered goods is money back for a smaller sale: the two cancel out, so it is left off.
  const off = new Map(refunds.map((r) => [r.id, r.sale_refund_pence]))
  const money = payments.map((p) => ({ ...p, amount_pence: p.amount_pence + (off.get(p.id) ?? 0) })).filter((p) => p.amount_pence)
  const rows: Omit<StatementLine, 'balance'>[] = [
    ...orders.map((o) => ({ date: o.delivered_at ? dayOf(o.delivered_at) : o.delivery_date ?? '', kind: 'order' as const, ref: o.order_no, detail: 'Delivery', debit: o.total_pence, credit: 0, href: `/orders/${o.id}` })),
    ...money.map((p) => ({ date: dayOf(p.received_at), kind: 'payment' as const, ref: p.orders?.order_no ?? '', detail: `${p.amount_pence < 0 ? 'Refund' : 'Payment'} · ${ledgerLabel(p.method)}${p.note ? ` · ${p.note}` : ''}`, debit: Math.max(0, -p.amount_pence), credit: Math.max(0, p.amount_pence) })),
  ].sort((a, b) => a.date.localeCompare(b.date) || (a.kind === b.kind ? 0 : a.kind === 'order' ? -1 : 1))
  let bal = 0
  const lines = rows.map((r) => { bal += r.debit - r.credit; return { ...r, balance: bal } })
  return { lines, balance: bal, charged: rows.reduce((a, r) => a + r.debit, 0), paid: rows.reduce((a, r) => a + r.credit, 0) }
}

/** Sales VAT (delivered orders, by delivery time) and purchase VAT (expenses) for a period. */
export async function loadVat(orgId: string, tz: string, from: string, to: string) {
  const { createClient } = await import('@/lib/supabase/server')
  const { allRows } = await import('@/lib/supabase/all-rows')
  const supabase = await createClient()
  const { start, end } = tsRange(from, to, tz)
  type O = { id: string; order_no: string; delivered_at: string; subtotal_pence: number; vat_pence: number; total_pence: number; delivery_address: { name?: string; company?: string; postcode?: string } | null }
  type E = { id: string; spent_on: string; category: string; description: string; amount_pence: number; vat_pence: number }
  const [o, e, back] = await Promise.all([
    allRows<O>(() => supabase.from('orders').select('id, order_no, delivered_at, subtotal_pence, vat_pence, total_pence, delivery_address').eq('org_id', orgId).eq('status', 'delivered').gte('delivered_at', start).lt('delivered_at', end).order('delivered_at')),
    allRows<E>(() => supabase.from('expenses').select('id, spent_on, category, description, amount_pence, vat_pence').eq('org_id', orgId).gte('spent_on', from).lte('spent_on', to).order('spent_on')),
    saleRefunds(supabase, orgId, { start, end }), // counted on the day the money went back
  ])
  const buys = e.filter((x) => x.category !== 'wages') // wages are outside VAT, so not in box 7
  const sum = <T,>(a: T[], f: (x: T) => number) => a.reduce((s, x) => s + (f(x) || 0), 0)
  const backVat = sum(back, refundVat)
  const box1 = sum(o, (x) => x.vat_pence) - backVat
  const box4 = sum(e, (x) => x.vat_pence)
  return {
    orders: o, expenses: e, refunds: back,
    // The 9-box VAT return layout HMRC uses (boxes 2, 8, 9 are EU trade: zero for a UK-only gas business)
    box1, box2: 0, box3: box1, box4, box5: box1 - box4,
    box6: sum(o, (x) => x.subtotal_pence) - (sum(back, (x) => x.sale_refund_pence) - backVat), box7: sum(buys, (x) => x.amount_pence), box8: 0, box9: 0,
    noVat: buys.filter((x) => !x.vat_pence).length,
  }
}

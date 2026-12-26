import 'server-only'

export type SaleRefund = { id: string; order_id: string; received_at: string; sale_refund_pence: number; orders: { order_no: string; vat_pence: number; total_pence: number; delivery_address: { name?: string; company?: string; postcode?: string } | null } | null }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = { from: (t: string) => any }

/**
 * Refunds that reduce a delivered sale (not money returned for a cancelled or overpaid order).
 * Before database update 009 is run there cannot be any, so a missing column means an empty list.
 */
export async function saleRefunds(db: Db, orgId: string, by: { start?: string; end?: string; customer?: string }): Promise<SaleRefund[]> {
  const out: SaleRefund[] = []
  for (let from = 0; ; from += 1000) {
    let q = db.from('payments').select('id, order_id, received_at, sale_refund_pence, orders ( order_no, vat_pence, total_pence, delivery_address )').eq('org_id', orgId).gte('sale_refund_pence', 1)
    if (by.start) q = q.gte('received_at', by.start)
    if (by.end) q = q.lt('received_at', by.end)
    if (by.customer) q = q.eq('customer_id', by.customer)
    const { data, error } = await q.order('received_at').order('id').range(from, from + 999)
    if (error?.code === '42703') return []
    if (error) throw new Error('Could not load refunds')
    out.push(...((data ?? []) as SaleRefund[]))
    if (!data || data.length < 1000) return out
  }
}

/** The VAT inside a refund, in the same share as on the order. */
export const refundVat = (r: SaleRefund) => (r.orders?.total_pence ? Math.round((r.sale_refund_pence * r.orders.vat_pence) / r.orders.total_pence) : 0)

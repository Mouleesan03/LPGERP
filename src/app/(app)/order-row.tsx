import Link from 'next/link'
import { formatPence } from '@/lib/money'
import { formatDay } from '@/lib/dates'
import { Avatar, customerName, PaymentPill, SourceBadge, SourceIcon, StatusPill } from '@/components/ui/status'

export type OrderListItem = {
  id: string; order_no: string; status: string; source: string; payment_plan: string; payment_status: string
  delivery_date: string | null; delivery_slot?: string; total_pence: number; created_at: string; has_unmapped_items: boolean
  delivery_address: { postcode?: string; town?: string } | null
  customers: { first_name: string; last_name: string; company_name: string; phone: string } | null
  order_items: { description: string; quantity: number }[]
}

export const ORDER_LIST_SELECT =
  'id, order_no, status, source, payment_plan, payment_status, delivery_date, delivery_slot, total_pence, created_at, has_unmapped_items, delivery_address, customers ( first_name, last_name, company_name, phone ), order_items ( description, quantity )'

const itemsText = (o: OrderListItem) => o.order_items.map((i) => `${i.quantity}× ${i.description}`).join(', ')

/** Table on iPad/desktop, stacked cards on phone. */
export function OrderList({ orders, tz }: { orders: OrderListItem[]; tz: string }) {
  return (
    <>
      <div className="card overflow-hidden hidden md:block">
        <table className="w-full">
          <thead><tr><th className="th">Order</th><th className="th">Customer</th><th className="th hidden lg:table-cell">Items</th><th className="th">Delivery</th><th className="th">Status</th><th className="th text-right">Total</th></tr></thead>
          <tbody>
            {orders.map((o) => {
              const name = customerName(o.customers)
              return (
                <tr key={o.id} className="hover:bg-[#FAFAFA] relative">
                  <td className="td"><Link href={`/orders/${o.id}`} className="font-semibold num after:absolute after:inset-0">{o.order_no}</Link><div className="mt-1 flex gap-1"><SourceBadge source={o.source} />{o.has_unmapped_items ? <span className="src" style={{ background: '#FFFAEB', color: '#B54708' }}>CHECK</span> : null}</div></td>
                  <td className="td"><div className="flex items-center gap-2.5"><Avatar name={name} /><div className="min-w-0"><div className="font-medium truncate">{name}</div><div className="cap">{o.delivery_address?.postcode ?? ''} {o.delivery_address?.town ?? ''}</div></div></div></td>
                  <td className="td hidden lg:table-cell max-w-[260px]"><span className="block truncate text-[#525252]">{itemsText(o)}</span></td>
                  <td className="td whitespace-nowrap">{formatDay(o.delivery_date, tz)}{slotShort(o.delivery_slot) ? <span className="block cap">{slotShort(o.delivery_slot)}</span> : null}</td>
                  <td className="td"><div className="flex flex-col items-start gap-1"><StatusPill status={o.status} /><PaymentPill plan={o.payment_plan} status={o.payment_status} /></div></td>
                  <td className="td text-right num font-semibold">{formatPence(o.total_pence)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="md:hidden flex flex-col gap-2.5">
        {orders.map((o) => {
          const name = customerName(o.customers)
          return (
            <Link key={o.id} href={`/orders/${o.id}`} className="card p-3.5 block active:scale-[.99] transition-transform">
              <div className="flex items-center gap-2"><SourceIcon source={o.source} /><span className="font-semibold truncate">{name}</span><span className="ml-auto num font-semibold">{formatPence(o.total_pence)}</span></div>
              <div className="cap mt-1 truncate"><span className="num font-medium text-[#525252]">{o.order_no}</span> · {o.delivery_address?.postcode} · {itemsText(o)}</div>
              <div className="mt-2.5 flex items-center gap-1.5"><StatusPill status={o.status} /><PaymentPill plan={o.payment_plan} status={o.payment_status} short />{o.has_unmapped_items ? <span className="src" style={{ background: '#FFFAEB', color: '#B54708' }}>CHECK</span> : null}<span className="cap ml-auto font-medium whitespace-nowrap">{formatDay(o.delivery_date, tz)}{slotShort(o.delivery_slot) ? ` · ${slotShort(o.delivery_slot)}` : ''}</span></div>
            </Link>
          )
        })}
      </div>
    </>
  )
}

/** "Morning (8am–12pm)" → "Morning"; "Any time" hidden to keep rows calm. */
function slotShort(s?: string) {
  if (!s || /^any ?time$/i.test(s)) return ''
  return s.replace(/\s*\(.*\)$/, '')
}

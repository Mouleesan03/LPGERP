import Link from 'next/link'
import { formatPence } from '@/lib/money'
import { formatDay } from '@/lib/dates'
import { fmtMiles, isDeliveryLine } from '@/lib/delivery'
import { Icon } from '@/components/ui/icon'
import { Avatar, customerName, PaymentPill, SourceBadge, SourceIcon, StatusPill } from '@/components/ui/status'

export type OrderListItem = {
  id: string; order_no: string; status: string; source: string; payment_plan: string; payment_status: string
  delivery_date: string | null; delivery_slot?: string; total_pence: number; paid_pence?: number | null; created_at: string; has_unmapped_items: boolean
  delivery_address: { postcode?: string; town?: string } | null
  customers: { first_name: string; last_name: string; company_name: string; phone: string } | null
  order_items: { description: string; quantity: number; product_id?: string | null; cylinder_option?: string | null }[]
  address_id?: string | null
  customer_addresses?: { lat: number | null; lng: number | null } | null
  miles?: number | null
  driver_id?: string | null
  driver?: string | null // first name, filled in by the page
}

export const ORDER_LIST_SELECT =
  'id, order_no, status, driver_id, source, payment_plan, payment_status, delivery_date, delivery_slot, total_pence, paid_pence, created_at, has_unmapped_items, address_id, delivery_address, customers ( first_name, last_name, company_name, phone ), order_items ( description, quantity, product_id, cylinder_option ), customer_addresses ( lat, lng )'

const itemsText = (o: OrderListItem) => o.order_items.filter((i) => !isDeliveryLine(i)).map((i) => `${i.quantity}× ${i.description}`).join(', ')

/** Table on iPad/desktop, stacked cards on phone. */
export function OrderList({ orders, tz, selectable = false }: { orders: OrderListItem[]; tz: string; selectable?: boolean }) {
  const tick = (o: OrderListItem) => selectable ? <label className="relative z-10 flex-none w-11 h-11 -m-3 flex items-center justify-center cursor-pointer"><input type="checkbox" form="bulk" name="ids" value={o.id} aria-label={`Tick ${o.order_no}`} className="w-5 h-5 accent-[#C2410C] cursor-pointer" /></label> : null
  return (
    <>
      <div className="card overflow-hidden hidden md:block">
        <table className="w-full max-lg:[&_.td]:px-2.5 max-lg:[&_.th]:px-2.5">
          <thead><tr>{selectable ? <th className="th w-10"><span className="sr-only">Tick</span></th> : null}<th className="th">Order</th><th className="th">Customer</th><th className="th hidden xl:table-cell">Items</th><th className="th">Delivery</th><th className="th">Status</th><th className="th text-right">Total</th></tr></thead>
          <tbody>
            {orders.map((o) => {
              const name = customerName(o.customers)
              return (
                <tr key={o.id} className="hover:bg-[#FAFAFA] relative">
                  {selectable ? <td className="td !pr-0">{tick(o)}</td> : null}
                  <td className="td"><Link href={`/orders/${o.id}`} className="font-semibold num after:absolute after:inset-0">{o.order_no}</Link><div className="mt-1 flex gap-1"><SourceBadge source={o.source} />{o.has_unmapped_items ? <span className="src" style={{ background: '#FFFAEB', color: '#B54708' }}>CHECK</span> : null}</div></td>
                  <td className="td"><div className="flex items-center gap-2.5"><span className="hidden lg:block"><Avatar name={name} /></span><div className="min-w-0 max-w-[150px] lg:max-w-[230px]"><div className="font-medium truncate">{name}</div><div className="cap flex items-center gap-1.5 whitespace-nowrap"><span className="truncate">{o.delivery_address?.postcode ?? ''} {o.delivery_address?.town ?? ''}</span><Miles m={o.miles} /></div></div></div></td>
                  <td className="td hidden xl:table-cell max-w-[240px]"><span className="block truncate text-[#525252]">{itemsText(o)}</span></td>
                  <td className="td whitespace-nowrap">{formatDay(o.delivery_date, tz)}{slotShort(o.delivery_slot) ? <span className="block cap">{slotShort(o.delivery_slot)}</span> : null}</td>
                  <td className="td"><div className="flex flex-wrap items-center gap-1"><StatusPill status={o.status} /><PaymentPill plan={o.payment_plan} status={o.payment_status} short />{o.driver ? <DriverChip name={o.driver} /> : null}</div></td>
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
            <div key={o.id} className="card p-3.5 relative active:scale-[.99] transition-transform">
              <div className="flex items-center gap-2">{tick(o)}<SourceIcon source={o.source} /><Link href={`/orders/${o.id}`} className="font-semibold truncate after:absolute after:inset-0">{name}</Link><span className="ml-auto num font-semibold">{formatPence(o.total_pence)}</span></div>
              <div className="cap mt-1 flex items-center gap-1.5 min-w-0"><span className="num font-medium text-[#525252] flex-none">{o.order_no}</span><span className="flex-none">· {o.delivery_address?.postcode}</span><Miles m={o.miles} /><span className="truncate">· {itemsText(o)}</span></div>
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5"><StatusPill status={o.status} /><PaymentPill plan={o.payment_plan} status={o.payment_status} short />{o.driver ? <DriverChip name={o.driver} /> : null}{o.has_unmapped_items ? <span className="src" style={{ background: '#FFFAEB', color: '#B54708' }}>CHECK</span> : null}<span className="cap ml-auto font-medium whitespace-nowrap">{formatDay(o.delivery_date, tz)}{slotShort(o.delivery_slot) ? ` · ${slotShort(o.delivery_slot)}` : ''}</span></div>
            </div>
          )
        })}
      </div>
    </>
  )
}

export function DriverChip({ name }: { name: string }) {
  return <span className="src inline-flex items-center gap-1" style={{ background: '#EFF4FF', color: '#1849A9' }} title={`Driver: ${name}`}><Icon name="truck" size={11} />{name}</span>
}

/** "Morning (8am–12pm)" → "Morning"; "Any time" hidden to keep rows calm. */
function slotShort(s?: string) {
  if (!s || /^any ?time$/i.test(s)) return ''
  return s.replace(/\s*\(.*\)$/, '')
}

/** "4.2 mi" from the shop, coloured by the website's charge bands. */
export function Miles({ m }: { m?: number | null }) {
  if (m == null) return null
  const tone = m <= 20 ? 'text-[#067647] bg-[#ECFDF3]' : m <= 35 ? 'text-[#B54708] bg-[#FFFAEB]' : 'text-[#B42318] bg-[#FEF3F2]'
  return <span className={`inline-flex items-center gap-0.5 rounded-md px-1.5 py-px text-[11px] font-semibold num flex-none ${tone}`} title="Estimated road miles from the shop"><Icon name="near" size={10} />{fmtMiles(m)}</span>
}

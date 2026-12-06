import Link from 'next/link'
import { notFound } from 'next/navigation'
import { z } from 'zod'
import { requireStaff } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { formatPence } from '@/lib/money'
import { formatDay } from '@/lib/dates'
import { Icon, WaIcon, type IconName } from '@/components/ui/icon'
import { waLink } from '@/lib/phone'
import { Avatar, customerName, SourceBadge, StatusPill } from '@/components/ui/status'
import { removeAddress } from '../actions'
import { AddAddress, EditCustomer } from './forms'
import { DeleteCustomer } from './delete-customer'
import { ConfirmButton } from '@/components/ui/confirm-button'
import { DetailHead } from '@/components/ui/page-head'

export const metadata = { title: 'Customer' }

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!z.uuid().safeParse(id).success) notFound()
  const member = await requireStaff()
  const supabase = await createClient()
  const tz = member.org.settings.timezone
  const [{ data: c }, { data: orders }, { data: all }] = await Promise.all([
    supabase.from('customers').select('*, customer_addresses ( id, label, line1, line2, town, county, postcode, access_notes, is_default, lat )').eq('org_id', member.org.id).eq('id', id).maybeSingle(),
    supabase.from('orders').select('id, order_no, status, delivery_date, total_pence, source, order_items ( description, quantity )').eq('org_id', member.org.id).eq('customer_id', id).order('created_at', { ascending: false }).limit(20),
    supabase.from('orders').select('status, payment_status, total_pence').eq('org_id', member.org.id).eq('customer_id', id),
  ])
  if (!c) notFound()
  const name = customerName(c)
  // Money view for this customer: what was delivered, what came in, what is still owed.
  const live = (all ?? []).filter((o) => o.status !== 'cancelled' && o.status !== 'failed')
  const stats = {
    orders: (all ?? []).filter((o) => o.status !== 'cancelled').length,
    delivered: live.filter((o) => o.status === 'delivered').length,
    received: live.filter((o) => o.payment_status === 'paid').reduce((a, o) => a + o.total_pence, 0),
    owed: live.filter((o) => o.status === 'delivered' && o.payment_status !== 'paid').reduce((a, o) => a + o.total_pence, 0), // delivered but not paid, same as Reports
  }

  return (
    <>
      <DetailHead back={{ href: '/customers', label: 'Customers' }}
        lead={<Avatar name={name} size={44} />}
        title={name}
        badges={c.source === 'woocommerce' ? <SourceBadge source="woocommerce" /> : null}
        sub={<>{c.customer_no}{c.phone ? <> · {c.phone}</> : null}</>}
        actions={<>
          {c.phone ? <a href={`tel:${c.phone}`} className="btn2 ib ibl" aria-label={`Call ${name}`}><Icon name="phone" size={18} /><span className="hidden sm:inline">Call</span></a> : null}
          {c.phone ? <a href={waLink(c.phone)} target="_blank" rel="noopener noreferrer" className="btn2 ib ibl" aria-label={`WhatsApp ${name}`}><WaIcon size={18} /><span className="hidden sm:inline">WhatsApp</span></a> : null}
          {member.role === 'owner' || member.role === 'admin' ? <DeleteCustomer id={c.id} name={name} /> : null}
          <Link href={`/orders/new?customer=${c.id}`} className="btn !px-3.5"><Icon name="plus" size={18} />Order</Link>
        </>} />

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 md:gap-3 mb-4 [&>*]:min-w-0">
        <Tile icon="orders" label="Orders" value={String(stats.orders)} />
        <Tile icon="check" label="Delivered" value={String(stats.delivered)} />
        <Tile icon="card" label="Received" value={formatPence(stats.received)} />
        <Tile icon="alert" label="Owed" value={formatPence(stats.owed)} tone={stats.owed ? 'red' : undefined} />
      </div>

      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_300px] lg:grid-cols-[minmax(0,1fr)_360px] items-start">
        <div className="flex flex-col gap-4 min-w-0">
          <section className="card overflow-hidden">
            <h2 className="h2 px-4 md:px-5 pt-4 pb-2">Orders</h2>
            {orders?.length ? (
              <ul className="divide-y divide-[#F1F1F2]">
                {orders.map((o) => (
                  <li key={o.id}><Link href={`/orders/${o.id}`} className="flex items-center gap-3 px-4 md:px-5 py-3 hover:bg-[#FAFAFA]">
                    <span className="min-w-0 flex-1"><span className="flex items-center gap-2"><b className="num font-semibold whitespace-nowrap">{o.order_no}</b><span className="hidden sm:inline-flex"><SourceBadge source={o.source} /></span></span><span className="block cap truncate">{o.order_items.map((i) => `${i.quantity}× ${i.description}`).join(', ')}</span></span>
                    <span className="hidden sm:block cap whitespace-nowrap">{formatDay(o.delivery_date, tz)}</span>
                    <StatusPill status={o.status} />
                    <span className="num font-semibold text-right whitespace-nowrap">{formatPence(o.total_pence)}</span>
                  </Link></li>
                ))}
              </ul>
            ) : <p className="cap px-5 pb-5">No orders yet.</p>}
          </section>
          <section className="card p-4 md:p-5"><h2 className="h2 mb-3">Details</h2><EditCustomer c={{ ...c, email: c.email ?? '' }} /></section>
        </div>

        <section className="card p-4 md:p-5 flex flex-col gap-3">
          <h2 className="h2">Addresses</h2>
          {c.customer_addresses.map((a: { id: string; label: string; line1: string; line2: string; town: string; postcode: string; access_notes: string; is_default: boolean; lat: number | null }) => (
            <div key={a.id} className="p-3 rounded-2xl border border-[#EBEBEB] text-sm">
              <div className="flex items-center gap-2 mb-1"><b className="font-semibold">{a.label}</b>{a.is_default ? <span className="src" style={{ background: '#FFF4ED', color: '#B93815' }}>MAIN</span> : null}{a.lat == null ? <span className="src" style={{ background: '#FFFAEB', color: '#B54708' }} title="Postcode not found on the map">NO MAP PIN</span> : null}
                <form action={removeAddress} className="ml-auto"><input type="hidden" name="id" value={a.id} /><input type="hidden" name="customer_id" value={c.id} /><ConfirmButton message={`Remove the ${a.label} address (${a.postcode})?`} className="w-9 h-9 -m-2 flex items-center justify-center rounded-full text-[#737373] hover:text-[#B42318] hover:bg-[#FEF3F2]"><Icon name="x" size={16} /><span className="sr-only">Remove {a.label} address</span></ConfirmButton></form>
              </div>
              <div>{a.line1}{a.line2 ? `, ${a.line2}` : ''}</div><div>{a.town} <b className="font-semibold">{a.postcode}</b></div>
              {a.access_notes ? <div className="cap mt-1">{a.access_notes}</div> : null}
            </div>
          ))}
          <AddAddress customerId={c.id} />
        </section>
      </div>
    </>
  )
}

function Tile({ icon, label, value, tone }: { icon: IconName; label: string; value: string; tone?: 'red' }) {
  return (
    <div className="card p-3 md:p-4" style={tone ? { background: '#FEF3F2', borderColor: '#FECDCA' } : undefined}>
      <div className="cap truncate flex items-center gap-1.5" style={tone ? { color: '#B42318' } : undefined}><Icon name={icon} size={14} />{label}</div>
      <div className="num text-xl md:text-2xl font-semibold mt-1 truncate" style={tone ? { color: '#B42318' } : undefined}>{value}</div>
    </div>
  )
}

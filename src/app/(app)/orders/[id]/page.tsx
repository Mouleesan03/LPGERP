import Link from 'next/link'
import { isDeliveryLine } from '@/lib/delivery'
import { notFound } from 'next/navigation'
import { z } from 'zod'
import { requireStaff } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { formatPence } from '@/lib/money'
import { formatDateTime } from '@/lib/dates'
import { statusMeta } from '@/lib/status'
import { env } from '@/lib/env'
import { mapsLink, waLink } from '@/lib/phone'
import { DetailHead } from '@/components/ui/page-head'
import { Icon, WaIcon } from '@/components/ui/icon'
import { Avatar, customerName, PaymentPill, SourceBadge, StatusPill } from '@/components/ui/status'
import { deleteOrder, setOrderStatus, updateOrderDetails } from './actions'
import { ConfirmButton, SubmitButton } from '@/components/ui/confirm-button'
import { headers } from 'next/headers'
import { invoiceToken } from '@/lib/invoice/token'
import { businessDetails } from '@/lib/invoice/business'
import { documentTitle } from '@/lib/invoice/pdf'
import { DELIVERY_SLOTS, paymentMethodLabel } from '@/lib/payments'
import { DeliverButton, InvoiceShare, MarkPaidButton } from './order-actions'
import { EditItemsButton, type EditProduct } from './edit-items'

export const metadata = { title: 'Order' }

type Addr = { name?: string; company?: string; line1?: string; line2?: string; town?: string; county?: string; postcode?: string; access_notes?: string }

export default async function OrderPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ created?: string }> }) {
  const [{ id }, { created }] = await Promise.all([params, searchParams])
  if (!z.uuid().safeParse(id).success) notFound()
  const member = await requireStaff()
  const supabase = await createClient()
  const tz = member.org.settings.timezone

  const [{ data: o }, { data: events }, { data: catalogue }] = await Promise.all([
    supabase.from('orders').select('*, customers ( id, customer_no, first_name, last_name, company_name, phone, email, is_trade_account ), order_items ( id, description, quantity, cylinder_option, unit_price_pence, cylinder_charge_pence, vat_rate, line_total_pence, product_id )').eq('org_id', member.org.id).eq('id', id).maybeSingle(),
    supabase.from('order_events').select('id, type, from_status, to_status, note, created_at').eq('order_id', id).order('created_at', { ascending: false }).limit(30),
    supabase.from('products').select('id, name, category, size_kg, is_cylinder, price_pence, cylinder_charge_pence, image_url').eq('org_id', member.org.id).eq('active', true).order('sort_order'),
  ])
  if (!o) notFound()
  const a = (o.delivery_address ?? {}) as Addr
  const name = customerName(o.customers)
  // The owner delivers for now, so "Assigned" (a driver) only shows if an order is actually in that state.
  const STEPS: string[] = o.status === 'assigned' ? ['received', 'assigned', 'out_for_delivery', 'delivered'] : ['received', 'out_for_delivery', 'delivered']
  const stepIndex = STEPS.indexOf(o.status)
  // The one obvious next move for this order, plus the less common exits
  const NEXT: Record<string, { to: string; label: string } | undefined> = {
    received: { to: 'out_for_delivery', label: 'Start delivery' },
    assigned: { to: 'out_for_delivery', label: 'Mark out for delivery' },
    out_for_delivery: { to: 'delivered', label: 'Mark delivered' },
    failed: { to: 'received', label: 'Rebook delivery' },
    cancelled: { to: 'received', label: 'Reopen order' },
  }
  const primary = NEXT[o.status]
  const canFail = ['received', 'assigned', 'out_for_delivery'].includes(o.status)
  const canCancel = !['delivered', 'cancelled'].includes(o.status)
  const canStepBack = stepIndex > 0 && o.status !== 'delivered'
  const storeUrl = process.env.WOO_STORE_URL
  const h = await headers()
  const origin = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, '') || `${h.get('x-forwarded-proto') ?? 'http'}://${h.get('host')}`
  const publicInvoiceUrl = `${origin}/api/invoices/${o.id}?t=${invoiceToken(o.id)}`
  const biz = businessDetails(member.org)
  const docTitle = documentTitle(o)
  const method = paymentMethodLabel(o.payment_method, o.payment_method_title)
  const paid = o.payment_status === 'paid'
  const itemLines = o.order_items.filter((i: { product_id: string | null; description: string }) => !isDeliveryLine(i)).map((i: { quantity: number; description: string; cylinder_option: string | null }) => `${i.quantity} × ${i.description}${i.cylinder_option === 'new' ? ' (new cylinder)' : i.cylinder_option === 'exchange' ? ' (collect empty)' : ''}`)

  const deliverProps = {
    id: o.id, orderNo: o.order_no, customer: name, signer: o.customers?.company_name ? '' : name, total: o.total_pence, items: itemLines,
    address: [a.line1, a.line2, a.town, a.postcode].filter(Boolean).join(', '), collect: !paid && o.payment_plan === 'driver_collects',
  }
  const deliver = <DeliverButton {...deliverProps} />
  const phone = o.customers?.phone ?? ''
  const firstName = o.customers?.first_name || name.split(' ')[0]

  return (
    <>
      <DetailHead back={{ href: '/orders', label: 'Orders' }}
        title={<span className="num">{o.order_no}</span>}
        badges={<><StatusPill status={o.status} /><SourceBadge source={o.source} /></>}
        sub={<>{formatDateTime(o.created_at, tz)}{o.woo_order_number ? <> · Web #{o.woo_order_number}</> : null}</>}
        actions={<>
          {o.customers?.phone ? <a href={`tel:${o.customers.phone}`} className="btn2 ib md:hidden" aria-label={`Call ${name}`}><Icon name="phone" size={18} /></a> : null}
          {o.woo_order_id && storeUrl && env.wooConfigured() ? <a className="btn2 ib ibl" href={`${storeUrl.replace(/\/$/, '')}/wp-admin/post.php?post=${o.woo_order_id}&action=edit`} target="_blank" rel="noopener noreferrer" aria-label="Open in WooCommerce"><Icon name="globe" size={18} /><span className="hidden sm:inline">WooCommerce</span></a> : null}
          {o.customer_id && o.order_items.some((i: { product_id: string | null }) => i.product_id) ? <Link href={`/orders/new?repeat=${o.id}`} className="btn2 ib ibl" aria-label="Order again (copy this order)"><Icon name="repeat" size={18} /><span className="hidden sm:inline">Order again</span></Link> : null}
          {member.role === 'owner' || member.role === 'admin' ? (
            <form action={deleteOrder}><input type="hidden" name="id" value={o.id} />
              <ConfirmButton className="btn2 ib" title={`Delete ${o.order_no}?`} confirmLabel="Delete" message={`The order, its items and its history will be removed. It will no longer count in Reports. This cannot be undone.${o.woo_order_id ? ' If it is still open on the website, the next sync may bring it back.' : ''}`}>
                <Icon name="trash" size={18} /><span className="sr-only">Delete order</span>
              </ConfirmButton>
            </form>
          ) : null}
        </>} />

      {created && o.status === 'received' ? <div role="status" className="card px-4 py-3 mb-4 flex items-center gap-3 !bg-[#ECFDF3] !border-[#ABEFC6] text-[#067647] text-sm"><Icon name="check" size={18} />Order created. <Link href="/orders/new" className="font-semibold underline ml-auto">Take another order</Link></div> : null}
      {o.has_unmapped_items ? <div className="card px-4 py-3 mb-4 flex items-center gap-3 !bg-[#FFFAEB] !border-[#FEDF89] text-[#B54708] text-sm"><Icon name="alert" size={18} /><span className="flex-1">Website item not linked to a product.</span><Link href="/products" className="font-semibold underline whitespace-nowrap">Fix</Link></div> : null}

      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_300px] lg:grid-cols-[minmax(0,1fr)_340px] items-start">
        <div className="flex flex-col gap-4 min-w-0">
          <section className="card overflow-hidden">
            <div className="px-4 md:px-5 pt-4 pb-2 flex items-center"><h2 className="h2 flex-1">Items</h2>{['received', 'assigned', 'failed'].includes(o.status) ? <EditItemsButton orderId={o.id} items={o.order_items.filter((i: { product_id: string | null; description: string }) => !isDeliveryLine(i))} products={(catalogue ?? []) as EditProduct[]} /> : null}</div>
            <ul>
              {o.order_items.map((i: { id: string; description: string; quantity: number; cylinder_option: string | null; cylinder_charge_pence: number; vat_rate: number; line_total_pence: number; product_id: string | null }) => (
                <li key={i.id} className="flex items-center gap-3 px-4 md:px-5 py-3 border-t border-[#F1F1F2]">
                  {isDeliveryLine(i)
                    ? <span className="w-8 h-8 rounded-lg bg-[#EFF4FF] text-[#1849A9] flex items-center justify-center flex-none"><Icon name="truck" size={16} /></span>
                    : <span className="num text-sm font-semibold w-8 h-8 rounded-lg bg-[#F4F4F5] flex items-center justify-center flex-none">{i.quantity}×</span>}
                  <span className="flex-1 min-w-0">
                    <span className="block font-medium leading-snug">{i.description}</span>
                    <span className="block cap">
                      {isDeliveryLine(i) ? <>By distance from the shop<span className="hidden sm:inline"> · VAT {Number(i.vat_rate)}%</span></>
                        : !i.product_id
                        ? <span className="text-[#B54708]">Not linked</span>
                        : <>{i.cylinder_option === 'new' ? `New cylinder +${formatPence(i.cylinder_charge_pence)}` : i.cylinder_option === 'exchange' ? 'Exchange' : 'Part'}<span className="hidden sm:inline"> · VAT {Number(i.vat_rate)}%</span></>}
                    </span>
                  </span>
                  <span className="num font-medium whitespace-nowrap">{formatPence(i.line_total_pence)}</span>
                </li>
              ))}
            </ul>
            <div className="px-4 md:px-5 py-4 text-sm flex flex-col gap-1 items-end border-t border-[#F1F1F2]">
              <div className="flex gap-6"><span className="text-[#737373]">Net</span><span className="num w-24 text-right">{formatPence(o.subtotal_pence)}</span></div>
              <div className="flex gap-6"><span className="text-[#737373]">VAT</span><span className="num w-24 text-right">{formatPence(o.vat_pence)}</span></div>
              <div className="flex gap-6 items-baseline"><span className="font-semibold">Total</span><span className="num w-24 text-right text-xl font-semibold">{formatPence(o.total_pence)}</span></div>
            </div>
          </section>

          <section className="card p-4 md:p-5">
            <h2 className="h2 mb-3">Delivery</h2>
            <form action={updateOrderDetails} className="grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-[170px_230px_minmax(0,1fr)_auto] items-end">
              <input type="hidden" name="id" value={o.id} />
              <label><span className="lbl">Date</span><input className="inp" type="date" name="delivery_date" defaultValue={o.delivery_date ?? ''} required /></label>
              <label><span className="lbl flex items-center gap-1">Time{o.source === 'woocommerce' && o.delivery_slot ? <Icon name="globe" size={13} className="text-[#6941C6]" /> : null}</span><input className="inp" name="delivery_slot" list="slots" defaultValue={o.delivery_slot ?? ''} maxLength={80} placeholder="Any time" /></label>
              <datalist id="slots">{DELIVERY_SLOTS.map((t) => <option key={t} value={t} />)}</datalist>
              <label className="sm:col-span-2 lg:col-span-1"><span className="lbl">Delivery notes</span><input className="inp" name="delivery_notes" defaultValue={o.delivery_notes} maxLength={1000} /></label>
              <SubmitButton className="btn2 sm:col-span-2 lg:col-span-1">Save</SubmitButton>
            </form>
          </section>

          {o.status === 'delivered' ? (
            <section className="card p-4 md:p-5" aria-labelledby="pod">
              <div className="flex items-center gap-2 mb-3"><h2 id="pod" className="h2 flex-1">Proof of delivery</h2><span className="pill" style={{ background: '#ECFDF3', color: '#067647' }}>Delivered</span></div>
              <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] items-end">
                {o.signature_data
                  // eslint-disable-next-line @next/next/no-img-element -- inline signature PNG
                  ? <img src={o.signature_data} alt={`Signature of ${o.signed_name}`} className="w-full max-w-[420px] h-[110px] object-contain object-left rounded-xl border border-[#F1F1F2] bg-[#FAFAFA]" />
                  : <p className="text-sm text-[#525252] px-3 py-3 rounded-xl bg-[#FAFAFA] border border-[#F1F1F2]">No signature: customer was not available.</p>}
                <dl className="text-sm grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                  {o.signed_name ? <><dt className="text-[#737373]">Received by</dt><dd className="font-medium">{o.signed_name}</dd></> : null}
                  {o.delivered_at ? <><dt className="text-[#737373]">Delivered</dt><dd className="font-medium">{formatDateTime(o.delivered_at, tz)}</dd></> : null}
                </dl>
              </div>
            </section>
          ) : null}

          <section className="card p-4 md:p-5">
            <h2 className="h2 mb-3">History</h2>
            <ol className="flex flex-col gap-3">
              {(events ?? []).map((e) => (
                <li key={e.id} className="flex gap-3 text-sm">
                  <span className="dot mt-1.5" style={{ background: e.to_status ? statusMeta(e.to_status).dot : '#A3A3A3' }} />
                  <span className="flex-1">{e.type === 'status' ? <>Status changed to <b className="font-semibold">{statusMeta(e.to_status!).label}</b></> : e.type === 'created' ? 'Order created' : e.type === 'payment' ? 'Payment recorded' : e.type === 'edited' ? 'Order changed' : e.type === 'note' ? 'Website' : e.type}{e.note ? <span className="block cap">{e.note}</span> : null}</span>
                  <span className="cap whitespace-nowrap">{formatDateTime(e.created_at, tz)}</span>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <aside className="flex flex-col gap-4 order-first md:order-none md:sticky md:top-[76px] desk:top-6">
          <section className="card p-4 md:p-5" aria-labelledby="progress">
            <h2 id="progress" className="h2 mb-4">Progress</h2>
            {o.status === 'failed' || o.status === 'cancelled' ? (
              <p className="text-sm mb-4 px-3 py-2.5 rounded-xl flex items-center gap-2" style={{ background: statusMeta(o.status).bg, color: statusMeta(o.status).fg }}><Icon name={o.status === 'failed' ? 'alert' : 'x'} size={16} />{o.status === 'failed' ? 'Delivery failed' : 'Cancelled'}</p>
            ) : (
              <ol className="flex items-start mb-5" aria-label="Order progress">
                {STEPS.map((s, i) => {
                  const done = i <= stepIndex
                  return (
                    <li key={s} className="flex-1 flex flex-col items-center relative text-center" aria-current={i === stepIndex ? 'step' : undefined}>
                      {i > 0 ? <span className="absolute top-[11px] right-1/2 w-full h-0.5" style={{ background: i <= stepIndex ? '#C2410C' : '#E5E5E5' }} /> : null}
                      <span className="relative z-10 w-6 h-6 rounded-full flex items-center justify-center border-2" style={done ? { background: '#C2410C', borderColor: '#C2410C', color: '#fff' } : { background: '#fff', borderColor: '#E5E5E5' }}>{done ? <Icon name="check" size={13} strokeWidth={3} /> : null}</span>
                      <span className={`mt-1.5 text-[11px] leading-tight ${i === stepIndex ? 'font-semibold' : 'text-[#737373]'}`}>{statusMeta(s).label}</span>
                    </li>
                  )
                })}
              </ol>
            )}
            {o.status === 'out_for_delivery' ? deliver : primary ? (
              <div className="flex flex-col gap-2">
                <form action={setOrderStatus}><input type="hidden" name="id" value={o.id} /><input type="hidden" name="status" value={primary.to} /><SubmitButton className="btn w-full">{primary.label}</SubmitButton></form>
                {o.status === 'received' || o.status === 'assigned' ? <DeliverButton {...deliverProps} secondary label="Already delivered" /> : null}
              </div>
            ) : <p className="cap text-center">Delivered. Nothing more to do.</p>}
            {canFail || canCancel || canStepBack ? (
              <div className="flex gap-2 mt-2">
                {canStepBack ? <form action={setOrderStatus} className="flex-1"><input type="hidden" name="id" value={o.id} /><input type="hidden" name="status" value={STEPS[stepIndex - 1]} /><SubmitButton className="btn2 w-full text-sm !px-2" pendingText="…" label={`Back to ${statusMeta(STEPS[stepIndex - 1]).label.toLowerCase()}`}><Icon name="back" size={16} />Back</SubmitButton></form> : null}
                {canFail ? <form action={setOrderStatus} className="flex-1"><input type="hidden" name="id" value={o.id} /><input type="hidden" name="status" value="failed" /><SubmitButton className="btn2 w-full text-sm !px-2 text-[#B42318]" pendingText="…" label="Delivery failed"><Icon name="alert" size={16} />Failed</SubmitButton></form> : null}
                {canCancel ? <form action={setOrderStatus} className="flex-1"><input type="hidden" name="id" value={o.id} /><input type="hidden" name="status" value="cancelled" /><ConfirmButton message={`Cancel order ${o.order_no}? The customer will not get a delivery.`} className="btn2 w-full text-sm !px-2 text-[#737373]"><Icon name="x" size={16} />Cancel</ConfirmButton></form> : null}
              </div>
            ) : null}
          </section>

          <section className="card p-4 md:p-5" aria-labelledby="payment">
            <div className="flex items-center gap-3">
              <div className="flex-1 min-w-0"><div id="payment" className="cap">Payment</div><div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1"><span className="num text-lg font-semibold">{formatPence(o.total_pence)}</span><PaymentPill plan={o.payment_plan} status={o.payment_status} /></div></div>
              {!paid ? <MarkPaidButton id={o.id} total={o.total_pence} /> : <span className="w-9 h-9 rounded-full bg-[#ECFDF3] text-[#067647] flex items-center justify-center"><Icon name="check" size={18} /></span>}
            </div>
            {method || o.paid_at ? (
              <div className="mt-3 pt-3 border-t border-[#F1F1F2] flex items-center gap-2 text-sm min-w-0">
                <Icon name={o.source === 'woocommerce' ? 'globe' : 'card'} size={16} className="text-[#737373] flex-none" />
                <span className="font-medium truncate" title={o.source === 'woocommerce' ? 'Paid at website checkout' : undefined}>{method || 'Paid'}</span>
                {o.paid_at ? <span className="cap ml-auto whitespace-nowrap flex items-center gap-1"><Icon name="clock" size={13} />{formatDateTime(o.paid_at, tz)}</span> : null}
              </div>
            ) : null}
          </section>
          {o.status !== 'cancelled' ? (
            <InvoiceShare id={o.id} orderNo={o.order_no} title={docTitle} firstName={o.customers?.first_name || name.split(' ')[0]} total={o.total_pence}
              phone={o.customers?.phone ?? ''} email={o.customers?.email ?? ''} publicUrl={publicInvoiceUrl} business={biz.name} fixVat={!biz.vat_no && (member.role === 'owner' || member.role === 'admin')} />
          ) : null}
          <section className="card p-4 md:p-5">
            <h2 className="h2 mb-3">Customer</h2>
            <Link href={`/customers/${o.customers?.id}`} className="flex items-center gap-3"><Avatar name={name} size={44} /><span><span className="block font-semibold">{name}</span><span className="block cap">{o.customers?.customer_no}</span></span><Icon name="chev" size={18} className="ml-auto text-[#A3A3A3]" /></Link>
            <div className="mt-4 flex flex-col gap-2 text-sm">
              {phone ? <a href={`tel:${phone}`} className="flex items-center gap-2.5"><Icon name="phone" size={17} className="text-[#737373]" />{phone}</a> : null}
              {o.customers?.email ? <a href={`mailto:${o.customers.email}`} className="flex items-center gap-2.5 break-all"><Icon name="mail" size={17} className="text-[#737373]" />{o.customers.email}</a> : null}
              <div className="flex items-start gap-2.5"><Icon name="pin" size={17} className="text-[#737373] mt-0.5" /><span>{[a.company, a.line1, a.line2, a.town].filter(Boolean).join(', ')} <b className="font-semibold">{a.postcode}</b>{a.access_notes ? <span className="block cap">{a.access_notes}</span> : null}</span></div>
            </div>
            <div className="grid grid-cols-3 gap-2 mt-4">
              <a href={phone ? `tel:${phone}` : undefined} aria-disabled={!phone} className={`btn2 !h-11 !px-2 text-sm ${phone ? '' : 'opacity-40 pointer-events-none'}`}><Icon name="phone" size={17} />Call</a>
              <a href={phone ? waLink(phone, o.status === 'out_for_delivery' ? `Hi ${firstName}, this is ${biz.name || 'HertsGas'}. Your gas delivery (${o.order_no}) is on the way.` : `Hi ${firstName}, this is ${biz.name || 'HertsGas'} about your order ${o.order_no}.`) : undefined} target="_blank" rel="noopener noreferrer" aria-disabled={!phone} className={`btn2 !h-11 !px-2 text-sm ${phone ? '' : 'opacity-40 pointer-events-none'}`}><WaIcon size={17} />WhatsApp</a>
              <a href={mapsLink(a)} target="_blank" rel="noopener noreferrer" className="btn2 !h-11 !px-2 text-sm"><Icon name="pin" size={17} />Map</a>
            </div>
          </section>

        </aside>
      </div>
    </>
  )
}

import Link from 'next/link'
import { isDeliveryLine } from '@/lib/delivery'
import { notFound } from 'next/navigation'
import { z } from 'zod'
import { requireStaff } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { formatPence } from '@/lib/money'
import { formatDateTime, todayIn } from '@/lib/dates'
import { addDays } from '@/lib/reports'
import { statusMeta } from '@/lib/status'
import { env } from '@/lib/env'
import { mapsLink, waLink } from '@/lib/phone'
import { DetailHead } from '@/components/ui/page-head'
import { Icon, WaIcon, type IconName } from '@/components/ui/icon'
import { Avatar, customerName, SourceBadge, StatusPill } from '@/components/ui/status'
import { deleteOrder, setOrderStatus, updateOrderDetails } from './actions'
import { ConfirmButton, SubmitButton } from '@/components/ui/confirm-button'
import { headers } from 'next/headers'
import { invoiceToken } from '@/lib/invoice/token'
import { businessDetails } from '@/lib/invoice/business'
import { documentTitle } from '@/lib/invoice/pdf'
import { DELIVERY_SLOTS, paymentMethodLabel } from '@/lib/payments'
import { DeliverButton, FailButton, InvoiceShare, MarkPaidButton } from './order-actions'
import { RefundButton, UndoDelivered } from './money-back'
import { DriverPick } from './driver-pick'
import { driversOf } from '@/lib/team'
import { EditItemsButton, type EditProduct } from './edit-items'

export const metadata = { title: 'Order' }

type Addr = { name?: string; company?: string; line1?: string; line2?: string; town?: string; county?: string; postcode?: string; access_notes?: string }

export default async function OrderPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ created?: string; error?: string }> }) {
  const [{ id }, { created, error }] = await Promise.all([params, searchParams])
  if (!z.uuid().safeParse(id).success) notFound()
  const member = await requireStaff()
  const supabase = await createClient()
  const tz = member.org.settings.timezone

  const [{ data: o }, { data: events }, { data: catalogue }, { data: pays }] = await Promise.all([
    supabase.from('orders').select('*, customers ( id, customer_no, first_name, last_name, company_name, phone, email, is_trade_account ), order_items ( id, description, quantity, cylinder_option, unit_price_pence, cylinder_charge_pence, vat_rate, line_total_pence, product_id )').eq('org_id', member.org.id).eq('id', id).maybeSingle(),
    supabase.from('order_events').select('id, type, from_status, to_status, note, created_at').eq('order_id', id).order('created_at', { ascending: false }).limit(30),
    supabase.from('products').select('id, name, category, size_kg, is_cylinder, price_pence, cylinder_charge_pence, image_url').eq('org_id', member.org.id).eq('active', true).order('sort_order'),
    supabase.from('payments').select('amount_pence, received_at').eq('org_id', member.org.id).eq('order_id', id),
  ])
  if (!o) notFound()
  const a = (o.delivery_address ?? {}) as Addr
  const today = todayIn(tz), tomorrow = addDays(today, 1)
  const name = customerName(o.customers)
  const drivers = (await driversOf(member.org.id)).map((d) => ({ id: d.user_id, name: d.full_name }))
  // "Assigned" (a driver) shows once the business has drivers or the order has one.
  const STEPS: string[] = o.status === 'assigned' || o.driver_id || drivers.length ? ['received', 'assigned', 'out_for_delivery', 'delivered'] : ['received', 'out_for_delivery', 'delivered']
  const stepIndex = STEPS.indexOf(o.status)
  // The one obvious next move for this order, plus the less common exits
  const NEXT: Record<string, { to: string; label: string; icon: IconName } | undefined> = {
    received: { to: 'out_for_delivery', label: 'Start delivery', icon: 'truck' },
    assigned: { to: 'out_for_delivery', label: 'Start delivery', icon: 'truck' },
    out_for_delivery: { to: 'delivered', label: 'Delivered', icon: 'check' },
    failed: { to: 'received', label: 'Rebook delivery', icon: 'repeat' },
    cancelled: { to: 'received', label: 'Reopen order', icon: 'undo' },
  }
  const STEP_ICON: Record<string, IconName> = { received: 'clock', assigned: 'user', out_for_delivery: 'truck', delivered: 'box' }
  const STEP_LABEL: Record<string, string> = { received: 'New', assigned: 'Assigned', out_for_delivery: 'On the way', delivered: 'Delivered' }
  const mini = 'w-full flex flex-col items-center justify-center gap-1 h-[58px] rounded-2xl bg-[#F7F7F8] text-[12px] font-semibold text-[#525252] hover:bg-[#F1F1F2] active:scale-[.97] transition'
  const tileCls = 'flex flex-col items-center justify-center gap-1 h-[62px] min-w-0 rounded-2xl bg-[#F7F7F8] text-[12px] font-semibold text-[#404040] hover:bg-[#F1F1F2] active:scale-[.97] transition'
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
  const due = Math.max(0, o.total_pence - (o.paid_pence ?? 0)) // still to pay
  const refund = o.status === 'cancelled' ? o.paid_pence ?? 0 : Math.max(0, (o.paid_pence ?? 0) - o.total_pence)
  const manager = member.role === 'owner' || member.role === 'admin'
  const given = o.refunded_pence ?? 0 // refunded on delivered goods
  const canRefund = refund + (o.status === 'delivered' ? Math.max(0, Math.min(o.paid_pence ?? 0, o.total_pence) - given) : 0)
  // Money recorded at the same moment as the delivery
  const door = o.delivered_at ? (pays ?? []).filter((p) => Date.parse(p.received_at) === Date.parse(o.delivered_at)).reduce((x, p) => x + p.amount_pence, 0) : 0
  const itemLines = o.order_items.filter((i: { product_id: string | null; description: string }) => !isDeliveryLine(i)).map((i: { quantity: number; description: string; cylinder_option: string | null }) => `${i.quantity} × ${i.description}${i.cylinder_option === 'new' ? ' (new cylinder)' : i.cylinder_option === 'exchange' ? ' (collect empty)' : ''}`)

  // Empties: each exchange cylinder should come back with an empty one
  const emptiesExpected = o.order_items.filter((i: { cylinder_option: string | null }) => i.cylinder_option === 'exchange').reduce((n: number, i: { quantity: number }) => n + i.quantity, 0)
  const emptiesShort = o.status === 'delivered' && o.empties_back != null && o.empties_back < emptiesExpected
  const completedBy = o.completed_by ? drivers.find((d) => d.id === o.completed_by)?.name : undefined
  const deliverProps = {
    id: o.id, empties: emptiesExpected, orderNo: o.order_no, customer: name, signer: o.customers?.company_name ? '' : name, total: due, items: itemLines,
    address: [a.line1, a.line2, a.town, a.postcode].filter(Boolean).join(', '), collect: !paid && o.payment_plan === 'driver_collects',
  }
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

      {error === 'has-payments' ? <div role="alert" className="card px-4 py-3 mb-4 flex items-center gap-3 !bg-[#FEF3F2] !border-[#FECDCA] text-[#B42318] text-sm"><Icon name="alert" size={18} />This order has a payment recorded, so it cannot be deleted. Cancel it instead.</div> : null}
      {created && o.status === 'received' ? <div role="status" className="card px-4 py-3 mb-4 flex items-center gap-3 !bg-[#ECFDF3] !border-[#ABEFC6] text-[#067647] text-sm"><Icon name="check" size={18} />Order created. <Link href="/orders/new" className="font-semibold underline ml-auto">Take another order</Link></div> : null}
      {o.has_unmapped_items ? <div className="card px-4 py-3 mb-4 flex items-center gap-3 !bg-[#FFFAEB] !border-[#FEDF89] text-[#B54708] text-sm"><Icon name="alert" size={18} /><span className="flex-1">Website item not linked to a product.</span><Link href="/products" className="font-semibold underline whitespace-nowrap">Fix</Link></div> : null}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-[minmax(0,1fr)_300px] lg:grid-cols-[minmax(0,1fr)_340px] items-start">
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
            <form action={updateOrderDetails} className="grid gap-3 grid-cols-1 sm:grid-cols-2 md:grid-cols-1 lg:grid-cols-2 xl:grid-cols-[170px_230px_minmax(0,1fr)_auto] items-end">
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
                  : <p className="text-sm text-[#525252] px-3 py-3 rounded-xl bg-[#FAFAFA] border border-[#F1F1F2]">{(events ?? []).find((e) => e.to_status === 'delivered')?.note?.startsWith('Customer not in') ? 'No signature: customer was not in.' : 'No signature taken.'}</p>}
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
                  <span className="flex-1">{e.type === 'status' ? <>Status changed to <b className="font-semibold">{statusMeta(e.to_status!).label}</b></> : e.type === 'created' ? 'Order created' : e.type === 'payment' ? 'Payment recorded' : e.type === 'refund' ? 'Refund recorded' : e.type === 'edited' ? 'Order changed' : e.type === 'note' ? 'Website' : e.type}{e.note ? <span className="block cap">{e.note}</span> : null}</span>
                  <span className="cap whitespace-nowrap">{formatDateTime(e.created_at, tz)}</span>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <aside className="flex flex-col gap-4 order-first md:order-none md:sticky md:top-[76px] desk:top-6">
          {/* Status + the one next step */}
          <section className="card p-4 md:p-5" aria-label="Order progress">
            {o.status === 'failed' || o.status === 'cancelled' ? (
              <p className="text-sm font-semibold mb-4 px-3 py-3 rounded-2xl flex items-center gap-2" style={{ background: statusMeta(o.status).bg, color: statusMeta(o.status).fg }}><Icon name={o.status === 'failed' ? 'alert' : 'ban'} size={18} /><span>{o.status === 'failed' ? 'Delivery failed' : 'Order cancelled'}{o.status === 'failed' && o.failed_reason ? <span className="block font-normal mt-0.5">{o.failed_reason}{completedBy ? ` · ${completedBy}` : ''}</span> : null}</span></p>
            ) : (
              <ol className="flex items-start mb-5">
                {STEPS.map((s, i) => {
                  const done = i < stepIndex || o.status === 'delivered'
                  const now = i === stepIndex && o.status !== 'delivered'
                  return (
                    <li key={s} className="flex-1 flex flex-col items-center relative text-center" aria-current={i === stepIndex ? 'step' : undefined}>
                      {i > 0 ? <span className="absolute top-[17px] right-1/2 w-full h-[3px] rounded-full" style={{ background: i <= stepIndex ? '#C2410C' : '#EDEDED' }} /> : null}
                      <span className={`relative z-10 w-9 h-9 rounded-full flex items-center justify-center ${now ? 'ring-4 ring-[#C2410C]/15' : ''}`} style={done || now ? { background: '#C2410C', color: '#fff' } : { background: '#F4F4F5', color: '#A3A3A3' }}>
                        <Icon name={done ? 'check' : (STEP_ICON[s] ?? 'clock')} size={17} strokeWidth={done ? 2.6 : 2} />
                      </span>
                      <span className={`mt-1.5 text-[11px] leading-tight ${now ? 'font-semibold text-ink' : 'text-[#737373]'}`}>{STEP_LABEL[s] ?? statusMeta(s).label}</span>
                    </li>
                  )
                })}
              </ol>
            )}
            {drivers.length || o.driver_id ? <DriverPick id={o.id} driverId={o.driver_id} drivers={drivers} locked={['delivered', 'cancelled'].includes(o.status)} /> : null}
            {o.status === 'out_for_delivery' ? <DeliverButton {...deliverProps} label="Delivered" icon="check" /> : primary ? (
              <div className="flex flex-col gap-2">
                <form action={setOrderStatus}><input type="hidden" name="id" value={o.id} /><input type="hidden" name="status" value={primary.to} />{o.status === 'failed' ? <label className="block mb-2"><span className="lbl">New delivery date</span><input className="inp" type="date" name="date" min={today} defaultValue={tomorrow} required /></label> : null}<SubmitButton className="btn w-full"><Icon name={primary.icon} size={18} />{primary.label}</SubmitButton></form>
                {o.status === 'received' || o.status === 'assigned' ? <DeliverButton {...deliverProps} secondary label="Already delivered" icon="check" /> : null}
              </div>
            ) : <p className="text-sm font-medium text-[#067647] flex items-center justify-center gap-1.5 py-1"><Icon name="check" size={16} strokeWidth={2.4} />Delivered{o.delivered_at ? ` · ${formatDateTime(o.delivered_at, tz)}` : ''}{completedBy ? ` · by ${completedBy}` : ''}</p>}
            {o.status === 'delivered' && !given ? <UndoDelivered id={o.id} orderNo={o.order_no} today={today} date={o.delivery_date ?? today} door={door} driver={drivers.find((d) => d.id === o.driver_id)?.name ?? (o.driver_id ? 'the driver' : '')} /> : null}
            {o.status === 'delivered' && emptiesExpected && o.empties_back != null ? (
              <p className={`text-sm mt-2 px-3 py-2.5 rounded-2xl flex items-center gap-2 ${emptiesShort ? 'bg-[#FFFAEB] text-[#B54708] font-semibold' : 'bg-[#F7F7F8] text-[#525252]'}`}>
                <Icon name={emptiesShort ? 'alert' : 'repeat'} size={16} />Empties back: {o.empties_back} of {emptiesExpected}{emptiesShort ? ' · missing: charge new cylinder?' : ''}
              </p>
            ) : null}
            {canFail || canCancel || canStepBack ? (
              <div className="grid grid-flow-col auto-cols-fr gap-2 mt-3">
                {canStepBack ? <form action={setOrderStatus}><input type="hidden" name="id" value={o.id} /><input type="hidden" name="status" value={STEPS[stepIndex - 1]} /><SubmitButton className={mini} pendingText="…" label={`Back to ${statusMeta(STEPS[stepIndex - 1]).label.toLowerCase()}`}><Icon name="undo" size={18} />Undo</SubmitButton></form> : null}
                {canFail ? <FailButton id={o.id} orderNo={o.order_no} customer={name} className={`${mini} !text-[#B42318]`} /> : null}
                {canCancel ? <form action={setOrderStatus}><input type="hidden" name="id" value={o.id} /><input type="hidden" name="status" value="cancelled" /><ConfirmButton message={`Cancel order ${o.order_no}? The customer will not get a delivery.${o.paid_pence ? ` ${formatPence(o.paid_pence)} is already paid: remember to refund it.` : ''}`} className={mini}><Icon name="ban" size={18} />Cancel</ConfirmButton></form> : null}
              </div>
            ) : null}
          </section>

          {/* Money */}
          <section className="card p-4 md:p-5" aria-label="Payment">
            <div className="flex items-center gap-3">
              <span className={`w-11 h-11 rounded-2xl flex items-center justify-center flex-none ${paid ? 'bg-[#ECFDF3] text-[#067647]' : o.payment_plan === 'on_account' ? 'bg-[#EFF4FF] text-[#1849A9]' : 'bg-[#FEF3F2] text-[#B42318]'}`}><Icon name={paid ? 'check' : o.payment_plan === 'on_account' ? 'file' : 'coins'} size={20} /></span>
              <div className="flex-1 min-w-0">
                <div className="num text-xl font-semibold leading-tight">{formatPence(o.total_pence)}</div>
                <div className={`text-[13px] font-medium truncate ${paid ? 'text-[#067647]' : o.payment_plan === 'on_account' ? 'text-[#1849A9]' : 'text-[#B42318]'}`}>{paid ? (method || 'Paid') : o.paid_pence > 0 ? `${formatPence(o.paid_pence)} paid · ${formatPence(o.total_pence - o.paid_pence)} left` : o.payment_plan === 'on_account' ? 'On account' : o.payment_plan === 'prepaid' ? 'Awaiting payment' : 'Collect on delivery'}{paid && o.paid_at ? <span className="text-[#A3A3A3] font-normal"> · {formatDateTime(o.paid_at, tz)}</span> : null}</div>
              </div>
              {!paid && o.status !== 'cancelled' ? <MarkPaidButton id={o.id} total={due} /> : null}
              {manager && canRefund ? <RefundButton id={o.id} max={canRefund} suggest={refund} paidBy={o.payment_method ?? ''} delivered={o.status === 'delivered' && !refund} /> : null}
            </div>
            {given ? <p className="text-sm mt-3 px-3 py-2.5 rounded-2xl bg-[#F7F7F8] text-[#525252] font-medium flex items-center gap-2"><Icon name="undo" size={16} className="flex-none" />{formatPence(given)} refunded</p> : null}
            {refund ? <p className="text-sm mt-3 px-3 py-2.5 rounded-2xl bg-[#FFFAEB] text-[#B54708] font-medium flex items-center gap-2"><Icon name="alert" size={16} className="flex-none" />{formatPence(refund)} to refund to the customer</p> : null}
          </section>

          {o.status !== 'cancelled' ? (
            <InvoiceShare id={o.id} orderNo={o.order_no} title={docTitle} firstName={o.customers?.first_name || name.split(' ')[0]} total={o.total_pence}
              phone={o.customers?.phone ?? ''} email={o.customers?.email ?? ''} publicUrl={publicInvoiceUrl} business={biz.name} fixVat={!biz.vat_no && (member.role === 'owner' || member.role === 'admin')} />
          ) : null}

          {/* Customer */}
          <section className="card p-4 md:p-5" aria-label="Customer">
            <Link href={`/customers/${o.customers?.id}`} className="flex items-center gap-3"><Avatar name={name} size={44} /><span className="min-w-0 flex-1"><span className="block font-semibold truncate">{name}</span><span className="block cap truncate">{phone || o.customers?.customer_no}</span></span><Icon name="chev" size={18} className="text-[#A3A3A3]" /></Link>
            <div className="mt-3 flex items-start gap-2.5 text-sm text-[#404040]"><Icon name="pin" size={17} className="text-[#A3A3A3] mt-0.5 flex-none" /><span>{[a.company !== name ? a.company : '', a.line1, a.line2, a.town].filter(Boolean).join(', ')} <b className="font-semibold">{a.postcode}</b>{a.access_notes ? <span className="block cap">{a.access_notes}</span> : null}</span></div>
            <div className="grid grid-cols-4 gap-2 mt-4">
              <a href={phone ? `tel:${phone}` : undefined} aria-disabled={!phone} aria-label={`Call ${name}`} className={`${tileCls} ${phone ? '' : 'opacity-40 pointer-events-none'}`}><Icon name="phone" size={20} />Call</a>
              <a href={phone ? waLink(phone, o.status === 'out_for_delivery' ? `Hi ${firstName}, this is ${biz.name || 'HertsGas'}. Your gas delivery (${o.order_no}) is on the way.` : `Hi ${firstName}, this is ${biz.name || 'HertsGas'} about your order ${o.order_no}.`) : undefined} target="_blank" rel="noopener noreferrer" aria-disabled={!phone} className={`${tileCls} ${phone ? '' : 'opacity-40 pointer-events-none'}`}><WaIcon size={20} />WhatsApp</a>
              <a href={o.customers?.email ? `mailto:${o.customers.email}` : undefined} aria-disabled={!o.customers?.email} className={`${tileCls} ${o.customers?.email ? '' : 'opacity-40 pointer-events-none'}`}><Icon name="mail" size={20} />Email</a>
              <a href={mapsLink(a)} target="_blank" rel="noopener noreferrer" className={tileCls}><Icon name="pin" size={20} />Map</a>
            </div>
          </section>
        </aside>
      </div>
    </>
  )
}

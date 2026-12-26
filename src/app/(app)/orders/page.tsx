import { formatPostcode, isUkPostcode } from '@/lib/postcode'
import Link from 'next/link'
import { requireStaff } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { todayIn } from '@/lib/dates'
import { ORDER_STATUSES } from '@/lib/status'
import { normalizePhone } from '@/lib/phone'
import { Icon } from '@/components/ui/icon'
import { PageHead, Empty } from '@/components/ui/page-head'
import { OrderList, ORDER_LIST_SELECT, type OrderListItem } from '../order-row'
import { BulkBar } from './bulk-bar'
import { DateFilter } from './date-filter'
import { milesFor } from '@/lib/geo'
import { depotFrom } from '@/lib/delivery'
import { driversOf, firstName } from '@/lib/team'

export const metadata = { title: 'Orders' }

type SP = Promise<{ status?: string; q?: string; source?: string; when?: string; date?: string; check?: string; page?: string; sort?: string }>
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10)
const WHEN: [string, string][] = [['', 'Any day'], ['late', 'Overdue'], ['today', 'Today'], ['tomorrow', 'Tomorrow'], ['week', 'Next 7 days']]
const PAGE = 50

export default async function OrdersPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams
  const member = await requireStaff()
  const supabase = await createClient()
  const tz = member.org.settings.timezone
  const q = (sp.q ?? '').trim().slice(0, 60)
  // A search looks through every order, finished ones too, unless a tab was picked.
  const status = sp.status === 'all' || sp.status === 'open' || ORDER_STATUSES.some((s) => s.value === sp.status) ? sp.status! : q ? 'all' : 'open'
  const page = Math.max(0, Number(sp.page ?? 0) || 0)

  let query = supabase.from('orders').select(ORDER_LIST_SELECT, { count: 'exact' }).eq('org_id', member.org.id)
  if (status === 'open') query = query.in('status', ['received', 'assigned', 'out_for_delivery'])
  else if (status !== 'all') query = query.eq('status', status)
  if (sp.source === 'woocommerce') query = query.eq('source', 'woocommerce')
  const today = todayIn(tz)
  const date = /^\d{4}-\d{2}-\d{2}$/.test(sp.date ?? '') ? sp.date! : ''
  if (date) query = query.eq('delivery_date', date)
  else if (sp.when === 'today') query = query.eq('delivery_date', today)
  else if (sp.when === 'late') query = query.lt('delivery_date', today).in('status', ['received', 'assigned', 'out_for_delivery'])
  else if (sp.when === 'tomorrow') query = query.eq('delivery_date', addDays(today, 1))
  else if (sp.when === 'week') query = query.gte('delivery_date', today).lte('delivery_date', addDays(today, 6))
  if (sp.check === '1') query = query.eq('has_unmapped_items', true)

  if (q) {
    // Search by order number, or by matching customers (name / phone / email / customer no)
    const safe = q.replace(/[%_,()]/g, ' ')
    const phone = normalizePhone(q)
    const { data: cust } = await supabase.from('customers').select('id').eq('org_id', member.org.id)
      .or(`search.ilike.%${safe.toLowerCase()}%${phone.length > 6 ? `,phone_normalized.ilike.%${phone.replace('+', '')}%` : ''}`).limit(50)
    const ids = (cust ?? []).map((c) => c.id)
    const ors = [`order_no.ilike.%${safe}%`, `woo_order_number.eq.${safe.replace(/\D/g, '') || '0'}`, `delivery_address->>postcode.ilike.%${isUkPostcode(q) ? formatPostcode(q) : safe.toUpperCase()}%`]
    if (ids.length) ors.push(`customer_id.in.(${ids.join(',')})`)
    query = query.or(ors.join(','))
  }

  // Counts for the status tabs (respecting the other filters is not needed: these are the day-to-day totals)
  const countFor = (statuses: string[]) => supabase.from('orders').select('id', { count: 'exact', head: true }).eq('org_id', member.org.id).in('status', statuses)
  // List and tab counts in one round of parallel requests
  const [{ data, count }, cOpen, ...cEach] = await Promise.all([
    query.order('delivery_date', { ascending: status === 'open', nullsFirst: false }).order('created_at', { ascending: false }).range(page * PAGE, page * PAGE + PAGE - 1),
    countFor(['received', 'assigned', 'out_for_delivery']),
    ...ORDER_STATUSES.map((s) => countFor([s.value])),
  ])
  const tabCount: Record<string, number> = { open: cOpen.count ?? 0 }
  ORDER_STATUSES.forEach((s, i) => { tabCount[s.value] = cEach[i].count ?? 0 })
  const orders = (data ?? []) as unknown as OrderListItem[]
  const [dist, drivers] = await Promise.all([milesFor(orders, depotFrom(member.org.settings)), driversOf(member.org.id)])
  for (const o of orders) o.driver = o.driver_id ? firstName(drivers.find((d) => d.user_id === o.driver_id)?.full_name ?? '') || null : null
  for (const o of orders) o.miles = dist.get(o)?.miles ?? null
  const near = sp.sort === 'near'
  if (near) orders.sort((a, b) => (a.miles ?? 1e9) - (b.miles ?? 1e9))

  // The Assigned tab only shows once there are drivers or assigned orders
  const tabs = [{ value: 'open', label: 'Open' }, { value: 'all', label: 'All' }, ...ORDER_STATUSES.filter((s) => s.value !== 'assigned' || drivers.length || tabCount.assigned || status === 'assigned').map((s) => ({ value: s.value, label: s.label }))]
  const href = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams()
    const merged = { status: sp.status, q: sp.q, source: sp.source, when: sp.when, date: sp.date, check: sp.check, sort: sp.sort, ...patch }
    Object.entries(merged).forEach(([k, v]) => { if (v) p.set(k, v) })
    const s = p.toString()
    return s ? `/orders?${s}` : '/orders'
  }

  return (
    <>
      <PageHead title="Orders" sub={`${count ?? 0} ${status === 'all' ? '' : status === 'open' ? 'open' : ORDER_STATUSES.find((s) => s.value === status)?.label.toLowerCase()} orders${sp.source === 'woocommerce' ? ' from the website' : ''}`}>
        <Link href="/orders/new" className="btn hidden desk:inline-flex"><Icon name="plus" size={18} />New order</Link>
      </PageHead>

      <div className="flex flex-col lg:flex-row gap-3 mb-4">
        <nav className="seg overflow-x-auto max-w-full" aria-label="Filter by status">
          {tabs.map((t) => <Link key={t.value} href={href({ status: t.value === 'open' && !q ? undefined : t.value, page: undefined })} aria-current={status === t.value ? 'page' : undefined}>{t.label}{tabCount[t.value] && !['delivered', 'cancelled'].includes(t.value) ? <span className="num text-[11px] font-semibold text-[#737373] bg-black/5 rounded-full px-1.5 min-w-5 text-center">{tabCount[t.value]}</span> : null}</Link>)}
        </nav>
        <form action="/orders" className="relative flex-1 lg:max-w-sm lg:ml-auto">
          {sp.status ? <input type="hidden" name="status" value={sp.status} /> : null}
          <Icon name="search" size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#A3A3A3]" />
          <input name="q" defaultValue={q} placeholder="Order no, name, phone, postcode" aria-label="Search orders" className="inp !pl-10" />
        </form>
      </div>
      <div className="flex items-center gap-2 mb-4 overflow-x-auto -mx-1 px-1 pb-1 [scrollbar-width:none]" role="group" aria-label="Delivery day">
        <Icon name="clock" size={16} className="text-[#A3A3A3] flex-none" />
        {WHEN.map(([v, l]) => {
          const on = !date && (sp.when ?? '') === v
          return <Link key={v || 'any'} href={href({ when: v || undefined, date: undefined, page: undefined })} aria-current={on ? 'true' : undefined} className={`pill flex-none !py-1.5 ${on ? '!bg-ink !text-white' : '!bg-white border border-[#E5E5E5] !text-[#404040]'}`}>{l}</Link>
        })}
        <DateFilter value={date} />
        <Link href={href({ sort: near ? undefined : 'near' })} aria-current={near ? 'true' : undefined} className={`pill flex-none !py-1.5 ml-auto ${near ? '!bg-ink !text-white' : '!bg-white border border-[#E5E5E5] !text-[#404040]'}`}><Icon name="near" size={13} />Nearest first</Link>
      </div>
      {(sp.source || sp.check) ? (
        <div className="flex flex-wrap gap-2 mb-4">
          {sp.check ? <Link href={href({ check: undefined })} className="pill" style={{ background: '#fff', border: '1px solid #E5E5E5' }}>Products to check <Icon name="x" size={14} /></Link> : null}
          {sp.source ? <Link href={href({ source: undefined })} className="pill" style={{ background: '#fff', border: '1px solid #E5E5E5' }}>Website only <Icon name="x" size={14} /></Link> : null}
        </div>
      ) : null}

      <BulkBar listKey={orders.map((o) => o.id).join()} today={today} admin={member.role === 'owner' || member.role === 'admin'} drivers={drivers.map((d) => ({ id: d.user_id, name: d.full_name }))} />
      {orders.length ? <OrderList orders={orders} tz={tz} selectable /> : <Empty title={q ? 'No matching orders' : 'Nothing here'} body={q ? `Nothing found for “${q}”.` : 'Orders will show here as they come in.'} />}

      {(count ?? 0) > PAGE ? (
        <div className="flex justify-center gap-2 mt-5">
          {page > 0 ? <Link className="btn2" href={href({ page: String(page - 1) })}>Previous</Link> : null}
          {(page + 1) * PAGE < (count ?? 0) ? <Link className="btn2" href={href({ page: String(page + 1) })}>Next</Link> : null}
        </div>
      ) : null}
    </>
  )
}

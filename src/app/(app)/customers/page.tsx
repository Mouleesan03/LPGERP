import { formatPostcode, isUkPostcode } from '@/lib/postcode'
import Link from 'next/link'
import { requireStaff } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { formatPence } from '@/lib/money'
import { timeAgo } from '@/lib/dates'
import { Icon } from '@/components/ui/icon'
import { Avatar, customerName, SourceBadge } from '@/components/ui/status'
import { PageHead, Empty } from '@/components/ui/page-head'

export const metadata = { title: 'Customers' }
const PAGE = 50

export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ q?: string; type?: string; page?: string }> }) {
  const sp = await searchParams
  const member = await requireStaff()
  const supabase = await createClient()
  const q = (sp.q ?? '').trim().slice(0, 60)
  const page = Math.max(0, Number(sp.page ?? 0) || 0)

  let query = supabase.from('customers').select('id, customer_no, type, first_name, last_name, company_name, phone, email, source, is_trade_account, customer_addresses ( postcode, town, is_default )', { count: 'exact' }).eq('org_id', member.org.id)
  if (sp.type === 'trade' || sp.type === 'domestic') query = query.eq('type', sp.type)
  if (sp.type === 'web') query = query.eq('source', 'woocommerce')
  if (q) {
    const safe = q.replace(/[%_,()]/g, ' ').toLowerCase()
    const digits = safe.replace(/\D/g, '')
    const ors = [`search.ilike.%${safe}%`]
    if (digits.length >= 6) ors.push(`phone_normalized.ilike.%${digits.replace(/^0/, '')}%`)
    const { data: byPc } = await supabase.from('customer_addresses').select('customer_id').eq('org_id', member.org.id).ilike('postcode', `${isUkPostcode(q) ? formatPostcode(q) : safe.toUpperCase()}%`).limit(50)
    if (byPc?.length) ors.push(`id.in.(${[...new Set(byPc.map((r) => r.customer_id))].join(',')})`)
    query = query.or(ors.join(','))
  }
  const { data, count, error } = await query.order('created_at', { ascending: false }).range(page * PAGE, page * PAGE + PAGE - 1)
  if (error) throw new Error('Could not load customers')
  const rows = data ?? []
  const { data: balances } = rows.length ? await supabase.from('customer_balances').select('customer_id, order_count, total_spent_pence, last_order_at').in('customer_id', rows.map((r) => r.id)) : { data: [] }
  const bal = new Map((balances ?? []).map((b) => [b.customer_id, b]))
  const tab = (v: string | undefined, l: string) => <Link href={v ? `/customers?type=${v}${q ? `&q=${encodeURIComponent(q)}` : ''}` : `/customers${q ? `?q=${encodeURIComponent(q)}` : ''}`} aria-current={(sp.type ?? undefined) === v ? 'page' : undefined}>{l}</Link>

  return (
    <>
      <PageHead title="Customers" sub={`${count ?? 0} customers`}>
        <Link href="/customers/new" className="btn"><Icon name="plus" size={18} /><span className="lbl-long">Add customer</span><span className="lbl-short">Add</span></Link>
      </PageHead>
      <div className="flex flex-col lg:flex-row gap-3 mb-4">
        <nav className="seg w-fit" aria-label="Filter customers">{tab(undefined, 'All')}{tab('domestic', 'Home')}{tab('trade', 'Business')}{tab('web', 'From website')}</nav>
        <form action="/customers" className="relative flex-1 lg:max-w-sm lg:ml-auto">
          {sp.type ? <input type="hidden" name="type" value={sp.type} /> : null}
          <Icon name="search" size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#A3A3A3]" />
          <input name="q" defaultValue={q} className="inp !pl-10" placeholder="Name, phone, email, postcode" aria-label="Search customers" />
        </form>
      </div>
      {rows.length === 0 ? <Empty title={q ? 'No matching customers' : 'No customers yet'} body={q ? `Nothing found for “${q}”.` : 'Add one, or import your website customers from Settings → Website.'}><Link href="/customers/new" className="btn">Add customer</Link><Link href="/settings/woocommerce" className="btn2">Import from website</Link></Empty> : (
        <div className="grid gap-2.5 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((c) => {
            const name = customerName(c)
            const b = bal.get(c.id)
            const addr = c.customer_addresses.find((a) => a.is_default) ?? c.customer_addresses[0]
            return (
              <Link key={c.id} href={`/customers/${c.id}`} className="card p-4 flex gap-3 items-start hover:border-[#E5E5E5]">
                <Avatar name={name} size={42} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5"><span className="font-semibold truncate">{name}</span>{c.source === 'woocommerce' ? <SourceBadge source="woocommerce" /> : null}{c.is_trade_account ? <span className="src" style={{ background: '#EFF4FF', color: '#1849A9' }}>TRADE</span> : null}</div>
                  <div className="cap truncate">{c.phone || c.email || '—'}{addr ? ` · ${addr.postcode}` : ''}</div>
                  <div className="flex gap-4 mt-2 text-[13px]"><span><b className="num font-semibold">{b?.order_count ?? 0}</b> <span className="text-[#737373]">{b?.order_count === 1 ? 'order' : 'orders'}</span></span><span className="num">{formatPence(b?.total_spent_pence ?? 0)}</span><span className="text-[#737373] ml-auto">{b?.last_order_at ? timeAgo(b.last_order_at) : c.customer_no}</span></div>
                </div>
              </Link>
            )
          })}
        </div>
      )}
      {(count ?? 0) > PAGE ? (
        <div className="flex justify-center gap-2 mt-5">
          {page > 0 ? <Link className="btn2" href={`/customers?page=${page - 1}${sp.type ? `&type=${encodeURIComponent(sp.type)}` : ''}${q ? `&q=${encodeURIComponent(q)}` : ''}`}>Previous</Link> : null}
          {(page + 1) * PAGE < (count ?? 0) ? <Link className="btn2" href={`/customers?page=${page + 1}${sp.type ? `&type=${encodeURIComponent(sp.type)}` : ''}${q ? `&q=${encodeURIComponent(q)}` : ''}`}>Next</Link> : null}
        </div>
      ) : null}
    </>
  )
}

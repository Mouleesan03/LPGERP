import { z } from 'zod'
import { createAdminClient } from '@/lib/supabase/admin'
import { requireStaff } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { verifyInvoiceToken } from '@/lib/invoice/token'
import { businessDetails } from '@/lib/invoice/business'
import { documentTitle, renderInvoicePdf, type InvoiceOrder } from '@/lib/invoice/pdf'

const INVOICE_SELECT = 'id, org_id, order_no, status, created_at, source, woo_order_number, delivery_date, delivery_slot, delivered_at, signed_name, signature_data, payment_plan, payment_status, payment_method, payment_method_title, paid_at, subtotal_pence, paid_pence, vat_pence, total_pence, delivery_address, customers ( customer_no, first_name, last_name, company_name, phone, email ), order_items ( description, quantity, cylinder_option, unit_price_pence, cylinder_charge_pence, vat_rate, line_total_pence, product_id )'

/**
 * PDF invoice for one order.
 * - Staff (signed in) open it from the order page.
 * - Customers open it from a WhatsApp / email link carrying a signed token (?t=…), no login.
 */
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params
  if (!z.uuid().safeParse(id).success) return new Response('Not found', { status: 404 })
  const url = new URL(request.url)
  const token = url.searchParams.get('t')

  let db, orgFilter: string | null = null
  if (token) {
    if (!verifyInvoiceToken(id, token)) return new Response('This invoice link is not valid.', { status: 403 })
    db = createAdminClient()
  } else {
    const member = await requireStaff()
    db = await createClient()
    orgFilter = member.org.id
  }

  let q = db.from('orders').select(INVOICE_SELECT).eq('id', id)
  if (orgFilter) q = q.eq('org_id', orgFilter)
  const { data: o } = await q.maybeSingle()
  if (!o) return new Response('Not found', { status: 404 })
  const { data: org } = await db.from('organizations').select('name, settings').eq('id', o.org_id).single()

  const items = (o.order_items ?? []) as (InvoiceOrder['order_items'][number] & { product_id: string | null })[]
  const pids = items.map((i) => i.product_id).filter(Boolean) as string[]
  if (pids.length) {
    const { data: prods } = await db.from('products').select('id, description').in('id', pids)
    for (const i of items) i.products = (prods ?? []).find((p) => p.id === i.product_id) ?? null
  }

  // Read apart from the main query, so invoices keep working until database update 009 is run
  const { data: back } = await db.from('orders').select('refunded_pence').eq('id', id).maybeSingle()

  const order = { ...o, refunded_pence: back?.refunded_pence ?? 0, order_items: items } as unknown as InvoiceOrder
  const pdf = await renderInvoicePdf(order, businessDetails(org as never), (org?.settings as { timezone?: string })?.timezone ?? 'Europe/London')
  const name = `${documentTitle(order).replace(' ', '-')}-${order.order_no}.pdf`
  return new Response(Buffer.from(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `${url.searchParams.get('download') ? 'attachment' : 'inline'}; filename="${name}"`,
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex',
    },
  })
}

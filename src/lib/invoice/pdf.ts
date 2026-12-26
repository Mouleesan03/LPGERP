import 'server-only'
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import { formatPence } from '@/lib/money'
import { paymentMethodLabel } from '@/lib/payments'

export type Business = { name: string; address: string; phone?: string; email?: string; website?: string; vat_no?: string; company_no?: string; bank?: string }

export type InvoiceOrder = {
  order_no: string; status: string; created_at: string; source: string; woo_order_number: string | null
  delivery_date: string | null; delivery_slot: string; delivered_at: string | null; signed_name: string; signature_data: string | null
  payment_plan: string; payment_status: string; paid_pence?: number | null; refunded_pence?: number; payment_method: string; payment_method_title: string; paid_at: string | null
  subtotal_pence: number; vat_pence: number; total_pence: number
  delivery_address: { name?: string; company?: string; line1?: string; line2?: string; town?: string; county?: string; postcode?: string }
  customers: { customer_no: string; first_name: string; last_name: string; company_name: string; phone: string; email: string | null } | null
  order_items: { description: string; quantity: number; cylinder_option: string | null; unit_price_pence: number; cylinder_charge_pence: number; vat_rate: number; line_total_pence: number; products?: { description?: string | null } | null }[]
}

const INK = rgb(0.09, 0.09, 0.1), MUTED = rgb(0.45, 0.45, 0.47), LINE = rgb(0.91, 0.91, 0.92), BRAND = rgb(0.76, 0.25, 0.05), SOFT = rgb(0.98, 0.98, 0.98)

/** Delivered or paid → a VAT invoice; otherwise an order confirmation (same layout). */
export const documentTitle = (o: Pick<InvoiceOrder, 'status' | 'payment_status'>) => (o.status === 'delivered' || o.payment_status === 'paid' ? 'Invoice' : 'Order confirmation')

export async function renderInvoicePdf(o: InvoiceOrder, biz: Business, tz: string): Promise<Uint8Array> {
  // Absolute dates only: a PDF is read days later, so never "Today".
  const formatDay = (d: string | null) => (d ? new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(`${d.slice(0, 10)}T12:00:00Z`)) : '')
  const formatDateTime = (ts: string, zone: string) => new Intl.DateTimeFormat('en-GB', { timeZone: zone, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(ts))
  const doc = await PDFDocument.create()
  const title = documentTitle(o)
  doc.setTitle(`${title} ${o.order_no} · ${biz.name}`)
  doc.setAuthor(biz.name)
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const chars = new Set(font.getCharacterSet())
  const safe = (s: string) => [...(s ?? '')].map((c) => (chars.has(c.codePointAt(0)!) ? c : c === '–' || c === '—' ? '-' : '?')).join('')

  let page = doc.addPage([595.28, 841.89])
  const W = page.getWidth(), M = 44
  let y = page.getHeight() - M

  const text = (p: PDFPage, s: string, x: number, yy: number, o2: { size?: number; f?: PDFFont; color?: ReturnType<typeof rgb>; right?: boolean; max?: number } = {}) => {
    const size = o2.size ?? 9.5, f = o2.f ?? font
    let str = safe(s)
    if (o2.max) while (str.length > 1 && f.widthOfTextAtSize(str, size) > o2.max) str = str.slice(0, -2) + '…'
    if (o2.max && !chars.has(8230)) str = str.replace('…', '.')
    const w = f.widthOfTextAtSize(str, size)
    p.drawText(str, { x: o2.right ? x - w : x, y: yy, size, font: f, color: o2.color ?? INK })
  }
  const wrap = (s: string, size: number, max: number, f = font) => {
    const words = safe(s).split(/\s+/).filter(Boolean), lines: string[] = []
    let cur = ''
    for (const w of words) { const t = cur ? `${cur} ${w}` : w; if (f.widthOfTextAtSize(t, size) > max && cur) { lines.push(cur); cur = w } else cur = t }
    if (cur) lines.push(cur)
    return lines
  }

  // ── Header ──
  page.drawRectangle({ x: 0, y: page.getHeight() - 6, width: W, height: 6, color: BRAND })
  text(page, biz.name, M, y - 14, { size: 20, f: bold, color: BRAND })
  let hy = y - 30
  for (const l of [...(biz.address ?? '').split(/\r?\n/).map((l) => l.trim()), [biz.phone, biz.email].filter(Boolean).join('  ·  '), biz.website ?? ''].filter(Boolean)) { text(page, l, M, hy, { size: 8.5, color: MUTED }); hy -= 11 }
  text(page, title.toUpperCase(), W - M, y - 14, { size: 16, f: bold, right: true })
  const meta: [string, string][] = [
    [title === 'Invoice' ? 'Invoice no.' : 'Order no.', o.order_no],
    ['Date', formatDay(new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(o.delivered_at ?? o.created_at)))],
    ...(o.woo_order_number ? [['Website order', `#${o.woo_order_number}`] as [string, string]] : []),
    ...(o.customers?.customer_no ? [['Customer no.', o.customers.customer_no] as [string, string]] : []),
  ]
  let my = y - 32
  for (const [k, v] of meta) { text(page, k, W - M - 110, my, { size: 8.5, color: MUTED, right: true }); text(page, v, W - M, my, { size: 8.5, f: bold, right: true }); my -= 12 }
  y = Math.min(hy, my) - 18

  // ── Bill to / Deliver to ──
  const c = o.customers, a = o.delivery_address ?? {}
  const custName = c ? c.company_name?.trim() || `${c.first_name} ${c.last_name}`.trim() : a.name ?? ''
  const colW = (W - 2 * M - 16) / 2
  const box = (x: number, label: string, lines: string[]) => {
    text(page, label.toUpperCase(), x, y, { size: 7.5, f: bold, color: MUTED })
    let ly = y - 14
    lines.filter(Boolean).forEach((l, i) => { text(page, l, x, ly, { size: 9.5, f: i === 0 ? bold : font, max: colW }); ly -= 12.5 })
    return ly
  }
  const b1 = box(M, 'Bill to', [custName, c?.phone ?? '', c?.email ?? ''])
  const b2 = box(M + colW + 16, 'Deliver to', [a.name || custName, a.company ?? '', a.line1 ?? '', a.line2 ?? '', [a.town, a.postcode].filter(Boolean).join('  ')])
  y = Math.min(b1, b2) - 14

  // ── Items ──
  const cols = { desc: M + 10, qty: W - M - 190, unit: W - M - 120, vat: W - M - 66, amt: W - M - 10 }
  page.drawRectangle({ x: M, y: y - 8, width: W - 2 * M, height: 22, color: SOFT, borderColor: LINE, borderWidth: 0.6 })
  text(page, 'Item', cols.desc, y - 1, { size: 8, f: bold, color: MUTED })
  text(page, 'Qty', cols.qty, y - 1, { size: 8, f: bold, color: MUTED, right: true })
  text(page, 'Unit', cols.unit, y - 1, { size: 8, f: bold, color: MUTED, right: true })
  text(page, 'VAT', cols.vat, y - 1, { size: 8, f: bold, color: MUTED, right: true })
  text(page, 'Amount', cols.amt, y - 1, { size: 8, f: bold, color: MUTED, right: true })
  y -= 26
  for (const i of o.order_items) {
    if (y < 220) { page = doc.addPage([595.28, 841.89]); y = page.getHeight() - M }
    const unit = i.unit_price_pence + i.cylinder_charge_pence
    text(page, i.description, cols.desc, y, { size: 9.5, f: bold, max: cols.qty - cols.desc - 40 })
    text(page, String(i.quantity), cols.qty, y, { right: true })
    text(page, formatPence(unit), cols.unit, y, { right: true })
    text(page, `${Number(i.vat_rate)}%`, cols.vat, y, { right: true })
    text(page, formatPence(i.line_total_pence), cols.amt, y, { f: bold, right: true })
    y -= 12
    const sub = [i.cylinder_option === 'new' ? `Includes new cylinder ${formatPence(i.cylinder_charge_pence)}` : i.cylinder_option === 'exchange' ? 'Exchange: empty cylinder collected' : '', i.products?.description ?? ''].filter(Boolean).join(' · ')
    for (const l of wrap(sub, 8, cols.qty - cols.desc - 40).slice(0, 2)) { text(page, l, cols.desc, y, { size: 8, color: MUTED }); y -= 10 }
    y -= 6
    page.drawLine({ start: { x: M, y: y + 4 }, end: { x: W - M, y: y + 4 }, thickness: 0.5, color: LINE })
    y -= 8
  }

  // ── Totals ──
  const vatRates = [...new Set(o.order_items.map((i) => Number(i.vat_rate)))]
  const rows: [string, string, boolean][] = [
    ['Net', formatPence(o.subtotal_pence), false],
    [`VAT${vatRates.length === 1 ? ` (${vatRates[0]}%)` : ''}`, formatPence(o.vat_pence), false],
    ['Total', formatPence(o.total_pence), true],
  ]
  for (const [k, v, strong] of rows) {
    text(page, k, cols.vat, y, { size: strong ? 11 : 9.5, f: strong ? bold : font, color: strong ? INK : MUTED, right: true })
    text(page, v, cols.amt, y, { size: strong ? 12 : 9.5, f: strong ? bold : font, right: true })
    y -= strong ? 18 : 13
  }
  y -= 8

  // ── Payment + delivery ──
  const paid = o.payment_status === 'paid'
  const method = paymentMethodLabel(o.payment_method, o.payment_method_title)
  const payLines = [
    paid ? `Paid${o.paid_at ? ` on ${formatDateTime(o.paid_at, tz)}` : ''}` : o.payment_plan === 'on_account' ? 'On account: payment due by your agreed terms' : 'Not paid yet',
    o.refunded_pence ? `Refunded ${formatPence(o.refunded_pence)}` : '',
    !paid && o.paid_pence ? `Paid so far ${formatPence(o.paid_pence)}, balance ${formatPence(o.total_pence - o.paid_pence)}` : '',
    method ? `Method: ${method}${o.source === 'woocommerce' ? ' (website)' : ''}` : '',
    !paid && biz.bank ? `Bank transfer: ${biz.bank}` : '',
  ]
  const delLines = [
    o.delivery_date ? `Date: ${formatDay(o.delivery_date)}` : '',
    o.delivery_slot ? `Time: ${o.delivery_slot}` : '',
    o.delivered_at ? `Delivered: ${formatDateTime(o.delivered_at, tz)}` : '',
    o.signed_name ? `Received by: ${o.signed_name}` : '',
  ]
  const top = y
  const panel = (x: number, label: string, lines: string[]) => {
    text(page, label.toUpperCase(), x, top, { size: 7.5, f: bold, color: MUTED })
    let ly = top - 14
    for (const l of lines.filter(Boolean)) for (const w of wrap(l, 9, colW)) { text(page, w, x, ly, { size: 9 }); ly -= 12 }
    return ly
  }
  const p1 = panel(M, 'Payment', payLines)
  let p2 = panel(M + colW + 16, 'Delivery', delLines)
  if (o.signature_data?.startsWith('data:image/png;base64,')) {
    try {
      const img = await doc.embedPng(Buffer.from(o.signature_data.split(',')[1], 'base64'))
      const h = 54, w = Math.min(colW, (img.width / img.height) * h)
      page.drawRectangle({ x: M + colW + 16, y: p2 - h - 6, width: colW, height: h + 8, borderColor: LINE, borderWidth: 0.6, color: rgb(1, 1, 1) })
      page.drawImage(img, { x: M + colW + 20, y: p2 - h - 2, width: w, height: h })
      p2 -= h + 18
      text(page, 'Customer signature', M + colW + 16, p2, { size: 7.5, color: MUTED })
      p2 -= 10
    } catch { /* a broken signature never blocks the invoice */ }
  }
  y = Math.min(p1, p2) - 10

  // ── Footer ──
  const foot = [biz.vat_no ? `VAT reg. no. ${biz.vat_no}` : '', biz.company_no ? `Company no. ${biz.company_no}` : ''].filter(Boolean).join('  ·  ')
  page.drawLine({ start: { x: M, y: 64 }, end: { x: W - M, y: 64 }, thickness: 0.5, color: LINE })
  text(page, `Thank you for your order. Questions? ${[biz.phone, biz.email].filter(Boolean).join(' or ') || biz.name}`, M, 50, { size: 8.5, color: MUTED })
  if (foot) text(page, foot, M, 38, { size: 8, color: MUTED })
  text(page, 'Keep cylinders upright and outdoors, away from drains and heat.', W - M, 38, { size: 7.5, color: MUTED, right: true })

  return doc.save()
}

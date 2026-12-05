import 'server-only'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { isDemo } from '@/lib/demo/flag'

function secret() {
  const s = process.env.INVOICE_LINK_SECRET || process.env.CRON_SECRET
  if (s) return s
  if (isDemo()) return 'demo-invoice-links'
  throw new Error('Missing INVOICE_LINK_SECRET. See .env.example')
}

/** Unguessable token so a customer can open their own invoice from a WhatsApp or email link without signing in. */
export function invoiceToken(orderId: string) {
  return createHmac('sha256', secret()).update(`invoice:${orderId}`).digest('base64url').slice(0, 32)
}

export function verifyInvoiceToken(orderId: string, token: string | null) {
  if (!token) return false
  const a = Buffer.from(invoiceToken(orderId)), b = Buffer.from(token)
  return a.length === b.length && timingSafeEqual(a, b)
}

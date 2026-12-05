import { NextResponse } from 'next/server'
import { env } from '@/lib/env'
import { verifyWooSignature } from '@/lib/woo/verify'
import { createAdminClient } from '@/lib/supabase/admin'
import { getOrgIdBySlug, processEvent } from '@/lib/woo/sync'

export const maxDuration = 30

/**
 * WooCommerce → ERP webhook.
 * Woo admin → Settings → Advanced → Webhooks, Delivery URL:
 *   https://<app>/api/webhooks/woocommerce?org=hertsgas
 * Topics: Order created, Order updated, Customer created, Customer updated. Secret = WOO_WEBHOOK_SECRET.
 */
export async function POST(request: Request) {
  const raw = await request.text()
  const topic = request.headers.get('x-wc-webhook-topic')

  // Woo sends an unsigned "ping" (webhook_id=…) when a webhook is first saved.
  if (!topic) return NextResponse.json({ ok: true, ping: true })

  if (!process.env.WOO_WEBHOOK_SECRET) return NextResponse.json({ error: 'webhook not configured' }, { status: 503 })
  if (!verifyWooSignature(raw, request.headers.get('x-wc-webhook-signature'), env.wooWebhookSecret())) {
    return NextResponse.json({ error: 'invalid signature' }, { status: 401 })
  }

  const slug = new URL(request.url).searchParams.get('org') || env.defaultOrgSlug()
  const orgId = await getOrgIdBySlug(slug)
  if (!orgId) return NextResponse.json({ error: 'unknown org' }, { status: 404 })

  let payload: { id?: number }
  try {
    payload = JSON.parse(raw)
  } catch {
    return NextResponse.json({ error: 'bad json' }, { status: 400 })
  }

  const db = createAdminClient()
  const deliveryId = request.headers.get('x-wc-webhook-delivery-id')
  // Store first (durable), then process. A duplicate delivery id is ignored.
  const { data: ev, error } = await db
    .from('woo_sync_events')
    .upsert({ org_id: orgId, delivery_id: deliveryId, topic, woo_id: payload.id ?? null, payload }, { onConflict: 'org_id,delivery_id', ignoreDuplicates: true })
    .select('id')
    .maybeSingle()
  if (error) return NextResponse.json({ error: 'store failed' }, { status: 500 })
  if (ev) await processEvent(ev.id) // failures are recorded on the event and retried by the cron

  return NextResponse.json({ ok: true })
}

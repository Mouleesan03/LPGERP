import { NextResponse } from 'next/server'
import { timingSafeEqual } from 'node:crypto'
import { env } from '@/lib/env'
import { createAdminClient } from '@/lib/supabase/admin'
import { reconcile } from '@/lib/woo/sync'

export const maxDuration = 60

function authorised(request: Request) {
  if (!process.env.CRON_SECRET) return false // fail closed when not configured
  const given = Buffer.from(request.headers.get('authorization') ?? '')
  const expected = Buffer.from(`Bearer ${env.cronSecret()}`)
  return given.length === expected.length && timingSafeEqual(given, expected)
}

/** Vercel Cron (see vercel.json): daily on Hobby (every 15 min possible on Pro), for every business. Webhooks do the real-time work. */
export async function GET(request: Request) {
  if (!authorised(request)) return NextResponse.json({ error: 'unauthorised' }, { status: 401 })
  if (!env.wooConfigured()) return NextResponse.json({ ok: true, skipped: 'woo not configured' })
  const db = createAdminClient()
  const { data: orgs } = await db.from('organizations').select('id, slug')
  const results: Record<string, unknown> = {}
  for (const o of orgs ?? []) results[o.slug] = await reconcile(o.id)
  return NextResponse.json({ ok: true, results })
}

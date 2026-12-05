'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireAdmin } from '@/lib/auth'
import { env } from '@/lib/env'
import { pingStore } from '@/lib/woo/client'
import { importAllCustomers, importOrderHistoryPage, processEvent, reconcile } from '@/lib/woo/sync'
import { createClient } from '@/lib/supabase/server'

export type SyncState = { ok?: boolean; message?: string } | undefined

const notConfigured = { ok: false, message: 'Add the WooCommerce keys to the server settings first (see setup guide).' }

export async function testConnection(): Promise<SyncState> {
  await requireAdmin()
  if (!env.wooConfigured()) return notConfigured
  return pingStore()
}

export async function syncNow(): Promise<SyncState> {
  const member = await requireAdmin()
  if (!env.wooConfigured()) return notConfigured
  const r = await reconcile(member.org.id)
  revalidatePath('/', 'layout')
  return { ok: r.errors.length === 0, message: `Checked ${r.pulled} website orders: ${r.created} new, ${r.updated} updated${r.retried ? `, ${r.retried} retried` : ''}.${r.errors.length ? ` Problems: ${r.errors.slice(0, 2).join('; ')}` : ''}` }
}

export async function importCustomers(): Promise<SyncState> {
  const member = await requireAdmin()
  if (!env.wooConfigured()) return notConfigured
  try {
    const r = await importAllCustomers(member.org.id)
    revalidatePath('/customers')
    return { ok: true, message: `Imported ${r.total} website customers: ${r.created} new, ${r.updated} matched to existing.` }
  } catch (e) {
    return { ok: false, message: `Import stopped: ${(e as Error).message}` }
  }
}

export type HistoryStep = { ok: boolean; message?: string; fetched?: number; created?: number; updated?: number; skipped?: number; errors?: string[]; more?: boolean }

/** One page of past website orders. The button calls this again and again until `more` is false. */
export async function importHistoryPage(page: number): Promise<HistoryStep> {
  const member = await requireAdmin()
  if (!env.wooConfigured()) return notConfigured
  if (!Number.isInteger(page) || page < 1 || page > 500) return { ok: false, message: 'Bad page' }
  try {
    const r = await importOrderHistoryPage(member.org.id, page)
    return { ok: true, ...r }
  } catch (e) {
    return { ok: false, message: `Import stopped on page ${page}: ${(e as Error).message}` }
  }
}

export async function retryEvent(form: FormData) {
  const member = await requireAdmin()
  const id = z.coerce.number().int().positive().parse(form.get('id'))
  // Make sure the event belongs to this business before the server processes it
  const supabase = await createClient()
  const { data } = await supabase.from('woo_sync_events').select('id').eq('org_id', member.org.id).eq('id', id).maybeSingle()
  if (data) await processEvent(id)
  revalidatePath('/settings/woocommerce')
}

/** Demo mode only: push a fake website order through the real import code to test the alert. */
export async function simulateWebsiteOrder(): Promise<SyncState> {
  const member = await requireAdmin()
  const { isDemo } = await import('@/lib/demo/flag')
  if (!isDemo()) return { ok: false, message: 'Only available in local demo mode.' }
  const { fakeWooOrder } = await import('@/lib/demo/simulate')
  const { processWooOrder } = await import('@/lib/woo/sync')
  const { createAdminClient } = await import('@/lib/supabase/admin')
  const wo = fakeWooOrder()
  const r = await processWooOrder(createAdminClient(), member.org.id, wo)
  revalidatePath('/', 'layout')
  return { ok: r === 'created', message: r === 'created' ? `Website order #${wo.number} imported. Watch for the alert.` : `Result: ${r}` }
}

/** The switch that makes this app the control centre: prices, stock and completed orders go to the website. */
export async function setWriteBack(form: FormData) {
  const member = await requireAdmin()
  const on = form.get('on') === '1'
  const supabase = await createClient()
  const { data: org } = await supabase.from('organizations').select('settings').eq('id', member.org.id).single()
  const settings = { ...((org?.settings as Record<string, unknown>) ?? {}), woo_write_back: on }
  await supabase.from('organizations').update({ settings }).eq('id', member.org.id)
  revalidatePath('/', 'layout')
}

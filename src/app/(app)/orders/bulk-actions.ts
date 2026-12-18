'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireStaff } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { pushProducts, syncOrderToWebsite, trashWooOrders, writeBackOn } from '@/lib/woo/write'
import { after } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { assignOrders } from '@/lib/assign'

export type BulkState = { ok?: boolean; message?: string } | undefined

const schema = z.object({
  ids: z.array(z.uuid()).min(1, 'Tick at least one order').max(100, 'Up to 100 orders at a time'),
  action: z.enum(['out_for_delivery', 'delivered', 'date', 'cancelled', 'delete', 'delete_web', 'driver']),
  date: z.string().optional(),
  driver: z.string().optional(),
})

// Which orders each action may touch, so a bulk click never undoes finished work.
const FROM: Record<string, string[]> = {
  out_for_delivery: ['received', 'assigned'],
  delivered: ['received', 'assigned', 'out_for_delivery', 'failed'],
  cancelled: ['received', 'assigned', 'out_for_delivery', 'failed'],
  date: ['received', 'assigned', 'out_for_delivery', 'failed'],
}

export async function bulkOrders(_prev: BulkState, form: FormData): Promise<BulkState> {
  const member = await requireStaff()
  const p = schema.safeParse({ ids: form.getAll('ids').map(String), action: form.get('action'), date: String(form.get('date') ?? '') || undefined, driver: String(form.get('driver') ?? '') })
  if (!p.success) return { ok: false, message: p.error.issues[0]?.message ?? 'Check the selection' }
  const { ids, action, date } = p.data
  if (action === 'date' && !z.iso.date().safeParse(date).success) return { ok: false, message: 'Pick a delivery date' }
  if (action === 'delete' || action === 'delete_web') return deleteOrders(member, ids, action === 'delete_web')
  if (action === 'driver') {
    const d = p.data.driver ? z.uuid().safeParse(p.data.driver) : null
    if (d && !d.success) return { ok: false, message: 'Pick a driver' }
    const r = await assignOrders(member, ids, d?.data ?? null)
    revalidatePath('/', 'layout')
    return r
  }

  const supabase = await createClient()
  const org = member.org.id
  const { data: rows } = await supabase.from('orders').select('id, status, delivery_date').eq('org_id', org).in('id', ids).in('status', FROM[action])
  const list = rows ?? []
  if (!list.length) return { ok: false, message: 'None of the ticked orders can change that way.' }
  const now = new Date().toISOString()
  const patch = action === 'date' ? { delivery_date: date } : action === 'delivered' ? { status: 'delivered', delivered_at: now } : { status: action }
  const { error } = await supabase.from('orders').update(patch).eq('org_id', org).in('id', list.map((r) => r.id))
  if (error) return { ok: false, message: 'Could not save. Try again.' }
  await supabase.from('order_events').insert(list.map((r) => action === 'date'
    ? { org_id: org, order_id: r.id, type: 'edited', note: `Delivery moved from ${r.delivery_date ?? 'no date'} to ${date}`, actor_id: member.userId }
    : { org_id: org, order_id: r.id, type: 'status', from_status: r.status, to_status: action, note: 'Changed with several orders at once', actor_id: member.userId }))
  if (action !== 'date') for (const r of list) syncOrderToWebsite(org, member.org.settings, r.id, { delivered: action === 'delivered' })
  revalidatePath('/', 'layout')
  const skipped = ids.length - list.length
  const verb = action === 'date' ? `moved to ${date}` : action === 'delivered' ? 'marked delivered' : action === 'cancelled' ? 'cancelled' : 'set out for delivery'
  return { ok: true, message: `${list.length} order${list.length === 1 ? '' : 's'} ${verb}.${skipped ? ` ${skipped} skipped (already finished).` : ''}` }
}

/**
 * Owner/admin only: remove orders completely (e.g. test orders), with their items and history.
 * With "also on website", website orders are moved to the WooCommerce bin too, so no sync brings them back.
 */
async function deleteOrders(member: Awaited<ReturnType<typeof requireStaff>>, ids: string[], alsoWebsite: boolean): Promise<BulkState> {
  if (member.role !== 'owner' && member.role !== 'admin') return { ok: false, message: 'Only an owner or admin can delete orders.' }
  const org = member.org.id
  // Row security has no delete rule, so use the server key after the role check, always scoped to this business.
  const db = createAdminClient()
  const { data: rows } = await db.from('orders').select('id, woo_order_id, order_items ( product_id )').eq('org_id', org).in('id', ids)
  const all = (rows ?? []) as { id: string; woo_order_id: number | null; order_items: { product_id: string | null }[] }[]
  // Money recorded against an order is never deleted: those orders are skipped (cancel them instead).
  const { data: paidRows } = await db.from('payments').select('order_id').eq('org_id', org).in('order_id', all.map((o) => o.id))
  const paid = new Set((paidRows ?? []).map((p: { order_id: string }) => p.order_id))
  const list = all.filter((o) => !paid.has(o.id))
  if (!list.length) return { ok: false, message: paid.size ? 'These orders have payments recorded, so they cannot be deleted. Cancel them instead.' : 'Nothing to delete.' }
  const productIds = [...new Set(list.flatMap((o) => o.order_items.map((i) => i.product_id)).filter(Boolean) as string[])]
  const wooIds = list.map((o) => o.woo_order_id).filter((x): x is number => x != null)
  await db.from('notifications').delete().eq('org_id', org).in('link', list.map((o) => `/orders/${o.id}`))
  const { error } = await db.from('orders').delete().eq('org_id', org).in('id', list.map((o) => o.id))
  if (error) return { ok: false, message: 'Could not delete. Try again.' }
  let webNote = ''
  if (alsoWebsite && wooIds.length) {
    const r = await trashWooOrders(wooIds)
    webNote = r.errors.length ? ` Website: ${r.trashed} moved to bin, ${r.errors.length} failed (${r.errors[0]}).` : ` ${r.trashed} also moved to the website bin.`
  } else if (wooIds.length) webNote = ` ${wooIds.length} website order${wooIds.length === 1 ? ' is' : 's are'} still on the website.`
  if (writeBackOn(member.org.settings) && productIds.length) after(() => pushProducts(org, productIds).then(() => undefined))
  revalidatePath('/', 'layout')
  return { ok: true, message: `${list.length} order${list.length === 1 ? '' : 's'} deleted.${webNote}${paid.size ? ` ${paid.size} kept: payments recorded (cancel instead).` : ''}` }
}

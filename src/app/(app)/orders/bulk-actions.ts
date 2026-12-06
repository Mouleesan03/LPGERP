'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireStaff } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { syncOrderToWebsite } from '@/lib/woo/write'

export type BulkState = { ok?: boolean; message?: string } | undefined

const schema = z.object({
  ids: z.array(z.uuid()).min(1, 'Tick at least one order').max(100, 'Up to 100 orders at a time'),
  action: z.enum(['out_for_delivery', 'delivered', 'date', 'cancelled']),
  date: z.string().optional(),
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
  const p = schema.safeParse({ ids: form.getAll('ids').map(String), action: form.get('action'), date: String(form.get('date') ?? '') || undefined })
  if (!p.success) return { ok: false, message: p.error.issues[0]?.message ?? 'Check the selection' }
  const { ids, action, date } = p.data
  if (action === 'date' && !z.iso.date().safeParse(date).success) return { ok: false, message: 'Pick a delivery date' }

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

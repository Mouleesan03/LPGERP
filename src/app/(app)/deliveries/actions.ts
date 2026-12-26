'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireStaff } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { todayIn } from '@/lib/dates'

const OPEN = ['received', 'assigned', 'out_for_delivery']

/** Load the van: every not-started order for the day (or for one driver) goes "Out for delivery". */
export async function startRun(form: FormData) {
  const member = await requireStaff()
  const date = z.iso.date().safeParse(form.get('date'))
  if (!date.success) return
  const driver = String(form.get('driver') ?? '')
  const supabase = await createClient()
  let q = supabase.from('orders').select('id, status').eq('org_id', member.org.id).eq('delivery_date', date.data).in('status', ['received', 'assigned'])
  if (driver === 'none') q = q.is('driver_id', null)
  else if (z.uuid().safeParse(driver).success) q = q.eq('driver_id', driver)
  const { data: rows } = await q
  if (!rows?.length) return
  const { error } = await supabase.from('orders').update({ status: 'out_for_delivery' }).eq('org_id', member.org.id).in('id', rows.map((r) => r.id)).in('status', ['received', 'assigned'])
  if (error) throw new Error('Could not start the run')
  await supabase.from('order_events').insert(rows.map((r) => ({ org_id: member.org.id, order_id: r.id, type: 'status', from_status: r.status, to_status: 'out_for_delivery', note: 'Delivery run started', actor_id: member.userId })))
  revalidatePath('/deliveries')
  revalidatePath('/', 'layout')
}

/** Orders from earlier days that were never delivered move onto today's run. */
export async function moveOverdueToToday() {
  const member = await requireStaff()
  const today = todayIn(member.org.settings.timezone)
  const supabase = await createClient()
  const { data: rows } = await supabase.from('orders').select('id, delivery_date').eq('org_id', member.org.id).lt('delivery_date', today).in('status', OPEN)
  if (!rows?.length) return
  const { error } = await supabase.from('orders').update({ delivery_date: today }).eq('org_id', member.org.id).in('id', rows.map((r) => r.id)).in('status', OPEN)
  if (error) throw new Error('Could not move the orders')
  await supabase.from('order_events').insert(rows.map((r) => ({ org_id: member.org.id, order_id: r.id, type: 'edited', note: `Delivery moved from ${r.delivery_date} to today`, actor_id: member.userId })))
  revalidatePath('/deliveries')
  revalidatePath('/', 'layout')
}

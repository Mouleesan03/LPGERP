'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireStaff } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'

export async function markNotificationRead(id: number) {
  const member = await requireStaff()
  const supabase = await createClient()
  await supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('org_id', member.org.id).eq('id', z.number().int().parse(id))
}

export async function markAllNotificationsRead() {
  const member = await requireStaff()
  const supabase = await createClient()
  await supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('org_id', member.org.id).is('read_at', null)
  revalidatePath('/', 'layout')
}

/** Demo mode only (no Realtime): fetch notifications newer than the last one seen. */
export async function pollNotifications(afterId: number) {
  const member = await requireStaff()
  const supabase = await createClient()
  const { data } = await supabase.from('notifications').select('id, type, title, body, link, read_at, created_at').eq('org_id', member.org.id).order('id', { ascending: false }).limit(10)
  return (data ?? []).filter((n) => Number(n.id) > afterId).reverse()
}

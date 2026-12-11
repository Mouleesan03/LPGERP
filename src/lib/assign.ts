import 'server-only'
import type { Member } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { driversOf } from '@/lib/team'

/**
 * Give orders to a driver (or take them back with null). A new order becomes "Assigned";
 * taking the driver off an assigned order puts it back to "New". Finished orders are left alone.
 */
export async function assignOrders(member: Member, ids: string[], driverId: string | null): Promise<{ ok: boolean; message: string }> {
  const drivers = await driversOf(member.org.id)
  const driver = driverId ? drivers.find((d) => d.user_id === driverId) : null
  if (driverId && !driver) return { ok: false, message: 'That driver is not active.' }
  const supabase = await createClient()
  const org = member.org.id
  const { data: rows } = await supabase.from('orders').select('id, status, driver_id').eq('org_id', org).in('id', ids).in('status', ['received', 'assigned', 'out_for_delivery', 'failed'])
  const list = (rows ?? []).filter((r) => r.driver_id !== driverId)
  if (!list.length) return { ok: false, message: driverId ? 'Those orders already have this driver, or are finished.' : 'No open orders with a driver were ticked.' }
  for (const r of list) {
    const status = driverId && r.status === 'received' ? 'assigned' : !driverId && r.status === 'assigned' ? 'received' : r.status
    await supabase.from('orders').update({ driver_id: driverId, status }).eq('org_id', org).eq('id', r.id)
    const was = r.driver_id ? drivers.find((d) => d.user_id === r.driver_id)?.full_name ?? 'another driver' : null
    await supabase.from('order_events').insert({
      org_id: org, order_id: r.id, type: status !== r.status ? 'status' : 'edited', from_status: status !== r.status ? r.status : null, to_status: status !== r.status ? status : null,
      note: driver ? `Driver: ${driver.full_name}${was ? ` (was ${was})` : ''}` : `Driver taken off${was ? ` (${was})` : ''}`, actor_id: member.userId,
    })
  }
  const n = `${list.length} order${list.length === 1 ? '' : 's'}`
  return { ok: true, message: driver ? `${n} given to ${driver.full_name}.` : `Driver taken off ${n}.` }
}

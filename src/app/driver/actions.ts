'use server'
import { cookies } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { requireDriver } from '@/lib/auth'
import { MAP_COOKIE } from '@/lib/phone'
import { createAdminClient } from '@/lib/supabase/admin'
import { deliveryInput, failInput, recordDelivered, recordFailed, type DeliveryState } from '@/lib/delivery-complete'


/** The driver's sat nav app, remembered on this phone for a year. */
export async function setMapApp(form: FormData) {
  await requireDriver()
  const app = form.get('app') === 'waze' ? 'waze' : 'google'
  ;(await cookies()).set(MAP_COOKIE, app, { path: '/', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax', httpOnly: false })
  revalidatePath('/driver')
}

// Drivers have no write rule on any table. These actions check the job is the signed-in driver's
// own and still on the road (recordDelivered/recordFailed with driverId), then write with the server key,
// always scoped to the driver's business.
const asDriver = async () => {
  const m = await requireDriver()
  return { orgId: m.org.id, settings: m.org.settings, userId: m.userId, driverId: m.userId }
}
const refresh = (id: string) => {
  revalidatePath('/driver')
  revalidatePath(`/orders/${id}`)
  revalidatePath('/', 'layout')
}

/** Driver: delivered, with optional customer signature, payment taken and empties back. */
export async function driverDelivered(_prev: DeliveryState, form: FormData): Promise<DeliveryState> {
  const actor = await asDriver()
  const p = deliveryInput(form)
  if (!p.success) return { error: 'Signature could not be saved. Clear it and sign again.' }
  const r = await recordDelivered(createAdminClient(), actor, p.data)
  // On an error (e.g. the office moved the job to someone else) keep the popup open with the message
  if (r?.ok) refresh(p.data.id)
  return r
}

/** Driver: could not deliver, with the reason for the office. */
export async function driverFailed(_prev: DeliveryState, form: FormData): Promise<DeliveryState> {
  const actor = await asDriver()
  const p = failInput(form)
  if (!p.success) return { error: 'Choose a reason.' }
  const r = await recordFailed(createAdminClient(), actor, p.data)
  // On an error (e.g. the office moved the job to someone else) keep the popup open with the message
  if (r?.ok) refresh(p.data.id)
  return r
}

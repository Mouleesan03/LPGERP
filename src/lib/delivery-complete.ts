import 'server-only'
import { z } from 'zod'
import { MANUAL_METHODS, PAYMENT_METHODS } from '@/lib/payments'
import { syncOrderToWebsite } from '@/lib/woo/write'
import type { OrgSettings } from '@/lib/auth'

/**
 * One place that marks a stop delivered or failed, for the office (order page, delivery run)
 * and for the driver's own app. The caller decides who may act; a driver may only touch a job
 * that is theirs and still on the road (checked here when `driverId` is given).
 */

// Small structural type so both the user client and the server-key client fit.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = { from: (table: string) => any }
export type Actor = { orgId: string; settings: OrgSettings; userId: string; driverId?: string }
export type DeliveryState = { ok?: boolean; error?: string } | undefined

export const FAIL_REASONS = {
  not_home: 'Customer not home',
  no_access: 'No access / gate locked',
  unsafe: 'Unsafe to leave',
  dog: 'Dog / safety problem',
  refused: 'Customer refused',
  wrong_address: 'Wrong address',
  out_of_stock: 'Ran out of stock on van',
  other: 'Other',
} as const
export type FailReason = keyof typeof FAIL_REASONS
const OPEN = ['received', 'assigned', 'out_for_delivery']

export const deliverySchema = z.object({
  id: z.uuid(),
  signed_name: z.string().trim().max(120).default(''),
  // small PNG from the signature pad (~10–40 KB)
  signature: z.string().max(280000).regex(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/).or(z.literal('')).default(''),
  not_present: z.boolean(),
  note: z.string().trim().max(300).default(''),
  collected: z.enum(['', ...MANUAL_METHODS]).default(''),
  empties: z.number().int().min(0).max(200).nullable(),
})

export const deliveryInput = (form: FormData) => {
  const e = String(form.get('empties') ?? '')
  return deliverySchema.safeParse({
    id: form.get('id'), signed_name: form.get('signed_name') ?? '', signature: form.get('signature') ?? '',
    not_present: form.get('not_present') === 'on', note: form.get('note') ?? '', collected: form.get('collected') ?? '',
    empties: e === '' ? null : Number(e),
  })
}

const failSchema = z.object({
  id: z.uuid(),
  reason: z.enum(Object.keys(FAIL_REASONS) as [FailReason, ...FailReason[]]),
  note: z.string().trim().max(300).default(''),
})
export const failInput = (form: FormData) => failSchema.safeParse({ id: form.get('id'), reason: form.get('reason'), note: form.get('note') ?? '' })

const CHANGED = 'This order changed while you had it open. Close this and try again.'

/** Writes only if the order is still as we read it, so a late tap never overwrites someone else's work. */
async function save(db: Db, a: Actor, cur: { id: string; status: string }, patch: Record<string, unknown>): Promise<string | null> {
  let q = db.from('orders').update(patch).eq('org_id', a.orgId).eq('id', cur.id).eq('status', cur.status)
  if (a.driverId) q = q.eq('driver_id', a.driverId)
  const { data, error } = await q.select('id')
  if (error) return 'Could not save. Check your signal and try again.'
  return data?.length ? null : CHANGED
}

async function load(db: Db, a: Actor, id: string) {
  const { data } = await db.from('orders').select('id, status, payment_status, payment_plan, driver_id').eq('org_id', a.orgId).eq('id', id).maybeSingle()
  const cur = data as { id: string; status: string; payment_status: string; payment_plan: string; driver_id: string | null } | null
  if (!cur) return { error: 'Order not found.' }
  if (a.driverId && (cur.driver_id !== a.driverId || !OPEN.includes(cur.status))) return { error: 'This job is no longer yours or is already finished. Close this and your list will update.' }
  if (cur.status === 'cancelled') return { error: 'This order is cancelled.' }
  if (cur.status === 'delivered') return { error: 'This order is already delivered. Close this to see the latest.' }
  return { cur }
}

/** Delivered: optional signature, payment taken at the door, empties collected. */
export async function recordDelivered(db: Db, a: Actor, d: z.infer<typeof deliverySchema>): Promise<DeliveryState> {
  const got = await load(db, a, d.id)
  if (!got.cur) return { error: got.error }
  const cur = got.cur
  const signed = !d.not_present && !!d.signature
  const now = new Date().toISOString()
  const patch: Record<string, unknown> = {
    status: 'delivered', delivered_at: now, failed_reason: '', completed_by: a.userId,
    signed_name: d.not_present ? '' : d.signed_name, signature_data: signed ? d.signature : null,
    ...(d.empties != null ? { empties_back: d.empties } : {}),
  }
  // Money is only taken at the door on collect orders: never book cash against a trade account or a website payment.
  if (d.collected && cur.payment_status !== 'paid' && cur.payment_plan === 'driver_collects') Object.assign(patch, { payment_status: 'paid', payment_method: d.collected, payment_method_title: PAYMENT_METHODS[d.collected], paid_at: now })
  const failed = await save(db, a, cur, patch)
  if (failed) return { error: failed }
  const who = a.driverId ? ' (by driver)' : ''
  const note = [
    (d.not_present ? 'Customer not in' : signed ? `Signed by ${d.signed_name || 'customer'}` : d.signed_name ? `Received by ${d.signed_name}` : 'Delivered') + who,
    d.empties != null ? `${d.empties} empt${d.empties === 1 ? 'y' : 'ies'} back` : '',
    d.note,
  ].filter(Boolean).join(': ')
  await db.from('order_events').insert({ org_id: a.orgId, order_id: d.id, type: 'status', from_status: cur.status, to_status: 'delivered', note, actor_id: a.userId })
  if (patch.payment_status) await db.from('order_events').insert({ org_id: a.orgId, order_id: d.id, type: 'payment', note: `Collected on delivery: ${PAYMENT_METHODS[d.collected as keyof typeof PAYMENT_METHODS]}${who}`, actor_id: a.userId })
  syncOrderToWebsite(a.orgId, a.settings, d.id, { delivered: true })
  return { ok: true }
}

/** Could not deliver: a reason the office can act on (rebook from the order page). */
export async function recordFailed(db: Db, a: Actor, f: z.infer<typeof failSchema>): Promise<DeliveryState> {
  const got = await load(db, a, f.id)
  if (!got.cur) return { error: got.error }
  if (got.cur.status === 'failed') return { ok: true }
  const reason = FAIL_REASONS[f.reason] + (f.note ? `: ${f.note}` : '')
  const failed = await save(db, a, got.cur, { status: 'failed', failed_reason: reason, completed_by: a.userId })
  if (failed) return { error: failed }
  await db.from('order_events').insert({ org_id: a.orgId, order_id: f.id, type: 'status', from_status: got.cur.status, to_status: 'failed', note: reason + (a.driverId ? ' (by driver)' : ''), actor_id: a.userId })
  syncOrderToWebsite(a.orgId, a.settings, f.id) // the stock came back
  return { ok: true }
}

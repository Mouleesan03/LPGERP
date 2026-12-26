'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireAdmin } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { startOfDayUtc, todayIn } from '@/lib/dates'

export type FinState = { ok?: boolean; error?: string; message?: string } | undefined

const pounds = z.string().trim().regex(/^£?\s*\d{1,7}(\.\d{1,2})?$/, 'Enter an amount like 120 or 120.50').transform((v) => Math.round(Number(v.replace(/[£\s]/g, '')) * 100))

const paySchema = z.object({
  customer_id: z.uuid(),
  amount: pounds,
  method: z.enum(['bank_transfer', 'cash', 'card', 'cheque', 'other']),
  day: z.iso.date(),
  note: z.string().trim().max(300).default(''),
})

/**
 * A trade customer pays (usually a bank transfer for the month). The money is recorded once in the
 * ledger, then settles their oldest delivered "on account" orders first; anything left is credit.
 */
export async function recordAccountPayment(_prev: FinState, form: FormData): Promise<FinState> {
  const member = await requireAdmin()
  const p = paySchema.safeParse(Object.fromEntries(form))
  if (!p.success) return { error: p.error.issues[0]?.message ?? 'Check the form' }
  const d = p.data
  if (d.amount <= 0) return { error: 'Enter an amount above £0' }
  const supabase = await createClient()
  const org = member.org.id
  const tz = member.org.settings.timezone
  const { data: c } = await supabase.from('customers').select('id').eq('org_id', org).eq('id', d.customer_id).maybeSingle()
  if (!c) return { error: 'Customer not found' }
  // Noon on the chosen day (local), or now when it is today
  const at = d.day === todayIn(tz) ? new Date().toISOString() : new Date(Date.parse(startOfDayUtc(d.day, tz)) + 12 * 3600000).toISOString()

  const { error } = await supabase.from('payments').insert({ org_id: org, customer_id: d.customer_id, order_id: null, amount_pence: d.amount, method: d.method, received_at: at, note: d.note, created_by: member.userId })
  if (error) return { error: 'Could not save the payment. Try again.' }

  const { data: open } = await supabase.from('orders').select('id, order_no, total_pence, paid_pence, delivery_date').eq('org_id', org).eq('customer_id', d.customer_id)
    .eq('payment_plan', 'on_account').eq('status', 'delivered').neq('payment_status', 'paid').order('delivery_date', { ascending: true })
  let left = d.amount
  const settled: string[] = []
  for (const o of open ?? []) {
    if (left <= 0) break
    const due = o.total_pence - (o.paid_pence ?? 0)
    if (due <= 0) continue
    const take = Math.min(due, left)
    left -= take
    const full = take === due
    const { data: ok } = await supabase.from('orders').update({ paid_pence: (o.paid_pence ?? 0) + take, payment_status: full ? 'paid' : 'part_paid', ...(full ? { payment_method: d.method, payment_method_title: '', paid_at: at } : {}) }).eq('org_id', org).eq('id', o.id).eq('paid_pence', o.paid_pence ?? 0).select('id')
    if (!ok?.length) { left += take; continue } // changed by someone else: leave the money as credit
    await supabase.from('order_events').insert({ org_id: org, order_id: o.id, type: 'payment', note: `${full ? 'Paid' : 'Part paid'} from account payment: £${(take / 100).toFixed(2)}`, actor_id: member.userId })
    if (full) settled.push(o.order_no)
  }
  revalidatePath('/finance', 'layout')
  revalidatePath(`/customers/${d.customer_id}`)
  return { ok: true, message: `£${(d.amount / 100).toFixed(2)} recorded.${settled.length ? ` Settled ${settled.join(', ')}.` : ''}${left > 0 ? ` £${(left / 100).toFixed(2)} left as credit.` : ''}` }
}

const handoverSchema = z.object({
  driver_id: z.uuid(),
  day: z.iso.date(),
  counted: pounds,
  expected: z.coerce.number().int().min(0),
  note: z.string().trim().max(300).default(''),
})

/** End of day: the cash a driver hands in, against what the ledger says they collected. */
export async function saveHandover(_prev: FinState, form: FormData): Promise<FinState> {
  const member = await requireAdmin()
  const p = handoverSchema.safeParse(Object.fromEntries(form))
  if (!p.success) return { error: p.error.issues[0]?.message ?? 'Check the amount' }
  const d = p.data
  const supabase = await createClient()
  const row = { org_id: member.org.id, driver_id: d.driver_id, day: d.day, expected_pence: d.expected, counted_pence: d.counted, note: d.note, received_by: member.userId }
  const { data: existing } = await supabase.from('cash_handovers').select('id').eq('org_id', member.org.id).eq('driver_id', d.driver_id).eq('day', d.day).maybeSingle()
  const { error } = existing
    ? await supabase.from('cash_handovers').update(row).eq('id', existing.id)
    : await supabase.from('cash_handovers').insert(row)
  if (error) return { error: 'Could not save. Try again.' }
  revalidatePath('/finance/cash')
  return { ok: true, message: 'Saved.' }
}

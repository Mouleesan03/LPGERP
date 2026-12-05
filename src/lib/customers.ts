import 'server-only'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import { normalizePhone } from '@/lib/phone'
import { formatPostcode, isUkPostcode, lookupPostcode } from '@/lib/postcode'

const text = (max: number) => z.string().trim().max(max).default('')

export const customerSchema = z.object({
  type: z.enum(['domestic', 'trade']).default('domestic'),
  first_name: text(80),
  last_name: text(80),
  company_name: text(120),
  email: z.union([z.email().max(200), z.literal('')]).default(''),
  phone: z.string().trim().min(7, 'Enter a phone number').max(30),
  delivery_instructions: text(500),
  internal_notes: text(1000),
  is_trade_account: z.boolean().default(false),
}).refine((c) => c.first_name || c.last_name || c.company_name, { message: 'Enter a name or company', path: ['first_name'] })

export const addressSchema = z.object({
  label: z.string().trim().max(40).default('Home'),
  line1: z.string().trim().min(2, 'Enter the first line of the address').max(160),
  line2: text(160),
  town: text(80),
  postcode: z.string().trim().refine(isUkPostcode, 'Enter a valid UK postcode'),
  access_notes: text(500),
})

export type CustomerInput = z.infer<typeof customerSchema>
export type AddressInput = z.infer<typeof addressSchema>

/** Find an existing customer by phone or email before creating a duplicate. */
export async function findDuplicate(db: SupabaseClient, orgId: string, c: { phone: string; email: string }) {
  const phone = normalizePhone(c.phone)
  const ors = [phone ? `phone_normalized.eq.${phone}` : '', c.email ? `email.eq.${c.email.toLowerCase()}` : ''].filter(Boolean)
  if (!ors.length) return null
  const { data } = await db.from('customers').select('id, customer_no, first_name, last_name, company_name').eq('org_id', orgId).or(ors.join(',')).limit(1).maybeSingle()
  return data
}

export async function insertCustomer(db: SupabaseClient, orgId: string, c: CustomerInput, source: 'manual' | 'phone' = 'manual') {
  const { data, error } = await db.from('customers').insert({
    org_id: orgId, type: c.type, first_name: c.first_name, last_name: c.last_name, company_name: c.company_name,
    email: c.email ? c.email.toLowerCase() : null, phone: c.phone, phone_normalized: normalizePhone(c.phone),
    delivery_instructions: c.delivery_instructions, internal_notes: c.internal_notes, is_trade_account: c.is_trade_account, source,
  }).select('id, customer_no').single()
  if (error) throw new Error(error.message)
  return data as { id: string; customer_no: string }
}

export async function insertAddress(db: SupabaseClient, orgId: string, customerId: string, a: AddressInput, makeDefault: boolean) {
  const postcode = formatPostcode(a.postcode)
  const geo = await lookupPostcode(postcode)
  if (makeDefault) await db.from('customer_addresses').update({ is_default: false }).eq('customer_id', customerId)
  const { data, error } = await db.from('customer_addresses').insert({
    org_id: orgId, customer_id: customerId, label: a.label || 'Home', line1: a.line1, line2: a.line2,
    town: a.town || geo?.town || '', county: geo?.county ?? '', postcode, lat: geo?.lat ?? null, lng: geo?.lng ?? null,
    access_notes: a.access_notes, is_default: makeDefault,
  }).select('id, label, line1, line2, town, county, postcode, access_notes').single()
  if (error) throw new Error(error.message)
  return data
}

/** zod issues → { field: message } for inline form errors. */
export function fieldErrors(err: z.ZodError) {
  const out: Record<string, string> = {}
  for (const i of err.issues) { const k = i.path.join('.'); if (!out[k]) out[k] = i.message }
  return out
}

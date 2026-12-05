'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireAdmin } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'

const opt = (max: number) => z.string().trim().max(max).default('')

const schema = z.object({
  name: z.string().trim().min(2, 'Add the business name').max(80),
  address: z.string().trim().min(5, 'Add the business address').max(200),
  phone: opt(30),
  email: z.email('Check the email address').or(z.literal('')).default(''),
  website: opt(80),
  // UK VAT: 9 digits (12 for branch traders), optional GB prefix
  vat_no: z.string().trim().toUpperCase().transform((s) => s.replace(/\s+/g, '')).pipe(z.string().regex(/^(GB)?(\d{9}|\d{12})$/, 'VAT number looks wrong (e.g. GB123456789)').or(z.literal(''))).default(''),
  company_no: z.string().trim().toUpperCase().max(8).regex(/^[A-Z0-9]{0,8}$/, 'Company number is up to 8 letters/numbers').default(''),
  bank: opt(160),
})

export type BusinessState = { ok?: boolean; error?: string; field?: string } | undefined

/** Saves the invoice letterhead into organizations.settings.business (owners/admins only, RLS enforced). */
export async function saveBusiness(_prev: BusinessState, form: FormData): Promise<BusinessState> {
  const member = await requireAdmin()
  const raw = Object.fromEntries(['name', 'address', 'phone', 'email', 'website', 'vat_no', 'company_no', 'bank'].map((k) => [k, String(form.get(k) ?? '')]))
  const p = schema.safeParse(raw)
  if (!p.success) { const i = p.error.issues[0]; return { error: i?.message ?? 'Check the form', field: String(i?.path[0] ?? '') } }
  const supabase = await createClient()
  const { data: org } = await supabase.from('organizations').select('settings').eq('id', member.org.id).single()
  const settings = { ...((org?.settings as Record<string, unknown>) ?? {}), business: p.data }
  const { error } = await supabase.from('organizations').update({ settings }).eq('id', member.org.id)
  if (error) return { error: 'Could not save. Only owners and admins can change this.' }
  revalidatePath('/', 'layout')
  return { ok: true }
}

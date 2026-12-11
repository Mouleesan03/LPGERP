'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireAdmin } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { toPence } from '@/lib/money'
import { todayIn } from '@/lib/dates'
import { EXPENSE_CATEGORIES } from '@/lib/reports'

const schema = z.object({
  spent_on: z.iso.date('Pick a date'),
  category: z.enum(EXPENSE_CATEGORIES.map(([k]) => k) as [string, ...string[]]),
  amount: z.string().trim().regex(/^£?\d{1,6}(\.\d{1,2})?$/, 'Enter an amount like 45.00').transform(toPence).pipe(z.number().int().positive('Enter an amount above zero')),
  vat: z.string().trim().regex(/^(£?\d{1,6}(\.\d{1,2})?)?$/, 'Enter VAT like 9.00, or leave it empty').transform((v) => (v ? toPence(v) : 0)),
  description: z.string().trim().max(200).default(''),
})

export type ExpenseState = { ok?: boolean; error?: string } | undefined

export async function addExpense(_prev: ExpenseState, form: FormData): Promise<ExpenseState> {
  const member = await requireAdmin()
  const p = schema.safeParse({ spent_on: form.get('spent_on'), category: form.get('category'), amount: form.get('amount'), vat: form.get('vat') ?? '', description: form.get('description') ?? '' })
  if (!p.success) return { error: p.error.issues[0]?.message ?? 'Check the fields' }
  if (p.data.spent_on > todayIn(member.org.settings.timezone)) return { error: 'Date cannot be in the future' }
  const supabase = await createClient()
  const { error } = await supabase.from('expenses').insert({ org_id: member.org.id, spent_on: p.data.spent_on, category: p.data.category, amount_pence: p.data.amount, vat_pence: p.data.vat, description: p.data.description, created_by: member.userId })
  if (error) return { error: 'Could not save the expense.' }
  revalidatePath('/reports')
  return { ok: true }
}

export async function deleteExpense(form: FormData) {
  const member = await requireAdmin()
  const id = z.uuid().safeParse(form.get('id'))
  if (!id.success) return
  const supabase = await createClient()
  await supabase.from('expenses').delete().eq('org_id', member.org.id).eq('id', id.data)
  revalidatePath('/reports')
}

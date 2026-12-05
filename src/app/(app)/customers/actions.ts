'use server'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireAdmin, requireStaff } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { normalizePhone } from '@/lib/phone'
import { addressSchema, customerSchema, fieldErrors, findDuplicate, insertAddress, insertCustomer } from '@/lib/customers'

export type CustomerFormState = { error?: string; fields?: Record<string, string>; duplicate?: { id: string; name: string } } | undefined

const str = (f: FormData, k: string) => String(f.get(k) ?? '')
const customerFrom = (f: FormData) => ({
  type: str(f, 'type') || 'domestic', first_name: str(f, 'first_name'), last_name: str(f, 'last_name'), company_name: str(f, 'company_name'),
  email: str(f, 'email'), phone: str(f, 'phone'), delivery_instructions: str(f, 'delivery_instructions'), internal_notes: str(f, 'internal_notes'),
  is_trade_account: f.get('is_trade_account') === 'on',
})
const addressFrom = (f: FormData) => ({ label: str(f, 'label') || 'Home', line1: str(f, 'line1'), line2: str(f, 'line2'), town: str(f, 'town'), postcode: str(f, 'postcode'), access_notes: str(f, 'access_notes') })

export async function createCustomer(_prev: CustomerFormState, form: FormData): Promise<CustomerFormState> {
  const member = await requireStaff()
  const c = customerSchema.safeParse(customerFrom(form))
  const a = addressSchema.safeParse(addressFrom(form))
  if (!c.success || !a.success) return { error: 'Check the highlighted fields', fields: { ...(c.success ? {} : fieldErrors(c.error)), ...(a.success ? {} : fieldErrors(a.error)) } }
  const supabase = await createClient()
  const dup = await findDuplicate(supabase, member.org.id, c.data)
  if (dup && form.get('allowDuplicate') !== '1') return { error: 'A customer with this phone or email already exists.', duplicate: { id: dup.id, name: `${dup.company_name || `${dup.first_name} ${dup.last_name}`.trim()} (${dup.customer_no})` } }
  let id: string
  try {
    id = (await insertCustomer(supabase, member.org.id, c.data)).id
    await insertAddress(supabase, member.org.id, id, a.data, true)
  } catch (e) {
    console.error('createCustomer', e)
    return { error: 'Could not save the customer. Please try again.' }
  }
  revalidatePath('/customers')
  redirect(form.get('then') === 'order' ? `/orders/new?customer=${id}` : `/customers/${id}`)
}

export async function updateCustomer(_prev: CustomerFormState, form: FormData): Promise<CustomerFormState> {
  const member = await requireStaff()
  const id = z.uuid().parse(form.get('id'))
  const c = customerSchema.safeParse(customerFrom(form))
  if (!c.success) return { error: 'Check the highlighted fields', fields: fieldErrors(c.error) }
  const supabase = await createClient()
  const { error } = await supabase.from('customers').update({
    type: c.data.type, first_name: c.data.first_name, last_name: c.data.last_name, company_name: c.data.company_name,
    email: c.data.email ? c.data.email.toLowerCase() : null, phone: c.data.phone, phone_normalized: normalizePhone(c.data.phone),
    delivery_instructions: c.data.delivery_instructions, internal_notes: c.data.internal_notes, is_trade_account: c.data.is_trade_account,
  }).eq('org_id', member.org.id).eq('id', id)
  if (error) return { error: 'Could not save changes.' }
  revalidatePath(`/customers/${id}`)
  return { error: undefined }
}

export async function addAddress(_prev: CustomerFormState, form: FormData): Promise<CustomerFormState> {
  const member = await requireStaff()
  const id = z.uuid().parse(form.get('customer_id'))
  const a = addressSchema.safeParse(addressFrom(form))
  if (!a.success) return { error: 'Check the address', fields: fieldErrors(a.error) }
  const supabase = await createClient()
  try { await insertAddress(supabase, member.org.id, id, a.data, form.get('is_default') === 'on') } catch { return { error: 'Could not save the address.' } }
  revalidatePath(`/customers/${id}`)
  return {}
}

export async function removeAddress(form: FormData) {
  const member = await requireStaff()
  const id = z.uuid().parse(form.get('id'))
  const customerId = z.uuid().parse(form.get('customer_id'))
  const supabase = await createClient()
  await supabase.from('customer_addresses').delete().eq('org_id', member.org.id).eq('id', id)
  revalidatePath(`/customers/${customerId}`)
}

export type DeleteCustomerState = { error?: string } | undefined

/** Owner/admin only, and only when the customer has no orders (orders keep the sales history). */
export async function deleteCustomer(_prev: DeleteCustomerState, form: FormData): Promise<DeleteCustomerState> {
  const member = await requireAdmin()
  const id = z.uuid().safeParse(form.get('id'))
  if (!id.success) return { error: 'Unknown customer' }
  // Row security has no delete rule for these tables, so use the server key after the owner/admin check, always scoped to this business.
  const supabase = createAdminClient()
  const { count } = await supabase.from('orders').select('id', { count: 'exact', head: true }).eq('org_id', member.org.id).eq('customer_id', id.data)
  if (count) return { error: `This customer has ${count} order${count === 1 ? '' : 's'}. Delete those orders first.` }
  const { error } = await supabase.from('customers').delete().eq('org_id', member.org.id).eq('id', id.data)
  if (error) return { error: 'Could not delete the customer.' }
  revalidatePath('/customers')
  redirect('/customers?deleted=1')
}

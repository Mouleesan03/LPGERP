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
  const { count: money } = await supabase.from('payments').select('id', { count: 'exact', head: true }).eq('org_id', member.org.id).eq('customer_id', id.data)
  if (money) return { error: 'This customer has payments recorded, so they cannot be deleted.' }
  const { error } = await supabase.from('customers').delete().eq('org_id', member.org.id).eq('id', id.data)
  if (error) return { error: 'Could not delete the customer.' }
  revalidatePath('/customers')
  redirect('/customers?deleted=1')
}

export type MergeState = { error?: string } | undefined

/**
 * Owner/admin only. The same person saved twice (e.g. a website guest and a phone customer):
 * moves the other record's orders and addresses onto this one, fills any blank details, then deletes it.
 */
export async function mergeCustomers(_prev: MergeState, form: FormData): Promise<MergeState> {
  const member = await requireAdmin()
  const keep = z.uuid().safeParse(form.get('keep'))
  const drop = z.uuid().safeParse(form.get('drop'))
  if (!keep.success || !drop.success || keep.data === drop.data) return { error: 'Choose two different customers.' }
  const org = member.org.id
  const db = createAdminClient()
  const [{ data: k }, { data: d }] = await Promise.all([
    db.from('customers').select('*, customer_addresses ( id, line1, postcode )').eq('org_id', org).eq('id', keep.data).maybeSingle(),
    db.from('customers').select('*, customer_addresses ( id, line1, postcode )').eq('org_id', org).eq('id', drop.data).maybeSingle(),
  ])
  if (!k || !d) return { error: 'Customer not found.' }
  // Any step that fails stops the merge before the other record is deleted.
  const must = async (q: PromiseLike<{ error: { message: string } | null }>) => { const { error } = await q; if (error) throw new Error(error.message) }
  try {
    // Addresses: the same address already on the kept customer is reused; others move across.
    const key = (a: { line1: string; postcode: string }) => `${a.line1.trim().toLowerCase()}|${a.postcode.replace(/\s+/g, '').toUpperCase()}`
    const have = new Map((k.customer_addresses as { id: string; line1: string; postcode: string }[]).map((a) => [key(a), a.id]))
    for (const a of d.customer_addresses as { id: string; line1: string; postcode: string }[]) {
      const same = have.get(key(a))
      if (same) {
        await must(db.from('orders').update({ address_id: same }).eq('org_id', org).eq('address_id', a.id))
        await must(db.from('customer_addresses').delete().eq('org_id', org).eq('id', a.id))
      } else {
        await must(db.from('customer_addresses').update({ customer_id: k.id, is_default: false }).eq('org_id', org).eq('id', a.id))
      }
    }
    await must(db.from('orders').update({ customer_id: k.id }).eq('org_id', org).eq('customer_id', d.id))
    await must(db.from('payments').update({ customer_id: k.id }).eq('org_id', org).eq('customer_id', d.id)) // account statement

    // Blank details on the kept record are filled from the other one.
    const fill: Record<string, unknown> = {}
    for (const f of ['first_name', 'last_name', 'company_name', 'phone', 'delivery_instructions', 'internal_notes'] as const) if (!k[f] && d[f]) fill[f] = d[f]
    // Different notes on both records: keep both. A second phone or email goes into the notes too.
    const extra = [k.internal_notes && d.internal_notes !== k.internal_notes ? d.internal_notes : '', k.phone && d.phone && normalizePhone(d.phone) !== normalizePhone(k.phone) ? `Other phone: ${d.phone}` : '', k.email && d.email && d.email !== k.email ? `Other email: ${d.email}` : ''].filter(Boolean)
    if (extra.length) fill.internal_notes = [k.internal_notes || fill.internal_notes, ...extra].filter(Boolean).join('\n').slice(0, 2000)
    if (!k.email && d.email) fill.email = d.email
    if (d.is_trade_account && !k.is_trade_account) fill.is_trade_account = true
    if (k.woo_customer_id == null && d.woo_customer_id != null) {
      await must(db.from('customers').update({ woo_customer_id: null }).eq('org_id', org).eq('id', d.id))
      fill.woo_customer_id = d.woo_customer_id
    }
    if (fill.phone) fill.phone_normalized = normalizePhone(String(fill.phone))
    if (Object.keys(fill).length) await must(db.from('customers').update(fill).eq('org_id', org).eq('id', k.id))

    const { error } = await db.from('customers').delete().eq('org_id', org).eq('id', d.id)
    if (error) throw new Error(error.message)
  } catch (e) {
    console.error('mergeCustomers', e)
    return { error: 'Could not merge. Nothing important was lost: try again.' }
  }
  revalidatePath('/customers')
  revalidatePath(`/customers/${k.id}`)
  redirect(`/customers/${k.id}?merged=1`)
}

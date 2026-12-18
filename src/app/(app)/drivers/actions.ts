'use server'
import { revalidatePath } from 'next/cache'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { requireAdmin } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { DEMO_AS_COOKIE, DEMO_USER_ID, isDemo } from '@/lib/demo/flag'

export type TeamState = { ok?: boolean; error?: string; message?: string } | undefined

const password = z.string().min(8, 'Password: at least 8 characters').max(72)
const addSchema = z.object({
  full_name: z.string().trim().min(2, 'Enter the name').max(80),
  email: z.email('Enter a valid email').max(200).transform((e) => e.toLowerCase()),
  phone: z.string().trim().max(30).default(''),
  role: z.enum(['driver', 'office', 'admin']),
  password,
})

/**
 * Owner/admin only. Creates a sign-in (email + temporary password chosen by the owner) and adds the
 * person to this business. The owner gives the password to the driver in person.
 */
export async function addMember(_prev: TeamState, form: FormData): Promise<TeamState> {
  const member = await requireAdmin()
  const p = addSchema.safeParse(Object.fromEntries(form))
  if (!p.success) return { error: p.error.issues[0]?.message ?? 'Check the form' }
  const d = p.data
  if (d.role === 'admin' && member.role !== 'owner') return { error: 'Only the owner can add another admin.' }
  const db = createAdminClient()
  const { data, error } = await db.auth.admin.createUser({ email: d.email, password: d.password, email_confirm: true, user_metadata: { full_name: d.full_name } })
  if (error || !data.user) return { error: /already/i.test(error?.message ?? '') ? 'This email already has a sign-in. Use another email.' : 'Could not create the sign-in. Try again.' }
  const { error: mErr } = await db.from('memberships').insert({ user_id: data.user.id, org_id: member.org.id, role: d.role, full_name: d.full_name, email: d.email, phone: d.phone, active: true })
  if (mErr) {
    await db.auth.admin.deleteUser(data.user.id)
    return { error: 'Could not add them to the team. Try again.' }
  }
  revalidatePath('/drivers')
  return { ok: true, message: `${d.full_name} added. Sign in at this app with ${d.email} and the password you set.` }
}

const idSchema = z.uuid()

/** Owner/admin: set a new password (the person changes nothing; give them the new one). */
export async function resetPassword(_prev: TeamState, form: FormData): Promise<TeamState> {
  const member = await requireAdmin()
  const id = idSchema.safeParse(form.get('user_id'))
  const pw = password.safeParse(form.get('password'))
  if (!id.success) return { error: 'Unknown person' }
  if (!pw.success) return { error: pw.error.issues[0]?.message }
  const db = createAdminClient()
  const { data: m } = await db.from('memberships').select('role').eq('org_id', member.org.id).eq('user_id', id.data).maybeSingle()
  if (!m) return { error: 'Unknown person' }
  if (m.role === 'owner' && member.role !== 'owner') return { error: 'Only the owner can change the owner password.' }
  const { error } = await db.auth.admin.updateUserById(id.data, { password: pw.data })
  if (error) return { error: 'Could not change the password. Try again.' }
  return { ok: true, message: 'Password changed. Give the new one to them.' }
}

/** Owner/admin: stop someone signing in (their history stays). Their open jobs go back to unassigned. */
export async function setActive(form: FormData) {
  const member = await requireAdmin()
  const id = idSchema.safeParse(form.get('user_id'))
  const active = form.get('active') === '1'
  if (!id.success || id.data === member.userId) return
  const db = createAdminClient()
  const { data: m } = await db.from('memberships').select('role').eq('org_id', member.org.id).eq('user_id', id.data).maybeSingle()
  if (!m || m.role === 'owner') return
  await db.from('memberships').update({ active }).eq('org_id', member.org.id).eq('user_id', id.data)
  if (!active) {
    await db.from('orders').update({ driver_id: null }).eq('org_id', member.org.id).eq('driver_id', id.data).in('status', ['received', 'assigned'])
    await db.auth.admin.updateUserById(id.data, { ban_duration: '876000h' })
  } else {
    await db.auth.admin.updateUserById(id.data, { ban_duration: 'none' })
  }
  revalidatePath('/drivers')
}

/** Demo only: see the app as a driver (or go back). */
export async function demoViewAs(form: FormData) {
  if (!isDemo()) return
  const jar = await cookies()
  const id = String(form.get('user_id') ?? '')
  // The cookie is the demo session: "Back to office" signs in as the demo owner again
  jar.set(DEMO_AS_COOKIE, id || DEMO_USER_ID, { path: '/', httpOnly: true, sameSite: 'lax', maxAge: 60 * 60 * 24 * 30 })
  redirect(id ? '/driver' : '/drivers')
}

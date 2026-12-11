import 'server-only'
import { cache } from 'react'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'

export type Role = 'owner' | 'admin' | 'office' | 'driver'
export type OrgSettings = {
  timezone: string
  cutoff: string
  depot_postcode: string
  depot_lat: number
  depot_lng: number
  cylinder_charge_pence: number
  working_days: number[]
  business?: { name?: string; address?: string; phone?: string; email?: string; website?: string; vat_no?: string; company_no?: string; bank?: string }
}
export type Member = {
  userId: string
  email: string
  fullName: string
  role: Role
  org: { id: string; slug: string; name: string; settings: OrgSettings; wooLastSyncedAt: string | null }
}

/**
 * Data Access Layer: the one place that decides who is signed in and which business
 * they belong to. Cached per request. Redirects to /login when there is no valid session.
 */
export const getMember = cache(async (): Promise<Member> => {
  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const claims = claimsData?.claims
  if (!claims?.sub) redirect('/login')

  const { data: m } = await supabase
    .from('memberships')
    .select('role, full_name, organizations ( id, slug, name, settings, woo_last_synced_at )')
    .eq('user_id', claims.sub)
    .eq('active', true)
    .order('created_at')
    .limit(1)
    .maybeSingle()

  if (!m || !m.organizations) redirect('/login?error=no-access')
  const org = m.organizations as unknown as { id: string; slug: string; name: string; settings: OrgSettings; woo_last_synced_at: string | null }
  return {
    userId: claims.sub,
    email: String(claims.email ?? ''),
    fullName: m.full_name || String(claims.email ?? ''),
    role: m.role as Role,
    org: { id: org.id, slug: org.slug, name: org.name, settings: org.settings, wooLastSyncedAt: org.woo_last_synced_at },
  }
})

/** Office staff only (owner, admin, office). Drivers are sent to their own jobs screen. */
export async function requireStaff() {
  const member = await getMember()
  if (member.role === 'driver') redirect('/driver')
  return member
}

/** Drivers only: everyone else goes back to the office app. */
export async function requireDriver() {
  const member = await getMember()
  if (member.role !== 'driver') redirect('/')
  return member
}

export const isManager = (role: Role) => role === 'owner' || role === 'admin'

export async function requireAdmin() {
  const member = await getMember()
  if (member.role !== 'owner' && member.role !== 'admin') redirect('/?error=admins-only')
  return member
}

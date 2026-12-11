import 'server-only'
import { cache } from 'react'
import { createAdminClient } from '@/lib/supabase/admin'
import type { Role } from '@/lib/auth'

export type TeamMember = { user_id: string; full_name: string; role: Role; email: string; phone: string; active: boolean; created_at: string }

/**
 * Everyone in the business. Read with the server key because office staff may only read their own
 * membership row, but need driver names to assign jobs. Always scoped to one business.
 */
export const teamOf = cache(async (orgId: string): Promise<TeamMember[]> => {
  const db = createAdminClient()
  const { data } = await db.from('memberships').select('user_id, full_name, role, email, phone, active, created_at').eq('org_id', orgId).order('created_at')
  return (data ?? []) as TeamMember[]
})

export const driversOf = async (orgId: string) => (await teamOf(orgId)).filter((m) => m.role === 'driver' && m.active)

export const firstName = (n: string) => n.trim().split(/\s+/)[0] || n

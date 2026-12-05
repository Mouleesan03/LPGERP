import 'server-only'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { env } from '@/lib/env'
import { isDemo } from '@/lib/demo/flag'
import { createDemoClient } from '@/lib/demo/db'

/** Supabase client acting as the signed-in user (RLS applies). Create one per request. */
async function createRealClient() {
  const cookieStore = await cookies()
  return createServerClient(env.supabaseUrl(), env.supabasePublishableKey(), {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options))
        } catch {
          // Called from a Server Component: the proxy refreshes the session instead.
        }
      },
    },
  })
}

/** Supabase client acting as the signed-in user (RLS applies). In local demo mode: in-memory data. */
export async function createClient(): ReturnType<typeof createRealClient> {
  if (isDemo()) return createDemoClient() as unknown as Awaited<ReturnType<typeof createRealClient>>
  return createRealClient()
}

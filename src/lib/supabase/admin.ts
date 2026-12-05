import 'server-only'
import { createClient } from '@supabase/supabase-js'
import { env } from '@/lib/env'
import { isDemo } from '@/lib/demo/flag'
import { createDemoClient } from '@/lib/demo/db'

/**
 * Service-role client: BYPASSES Row Level Security.
 * Only for trusted server code (WooCommerce webhook, cron). Always filter by org_id.
 */
function createRealAdminClient() {
  return createClient(env.supabaseUrl(), env.supabaseSecretKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

export function createAdminClient(): ReturnType<typeof createRealAdminClient> {
  if (isDemo()) return createDemoClient() as unknown as ReturnType<typeof createRealAdminClient>
  return createRealAdminClient()
}

import 'server-only'

function required(name: string): string {
  const v = process.env[name]
  if (!v) throw new Error(`Missing environment variable ${name}. See .env.example`)
  return v
}

export const env = {
  supabaseUrl: () => required('NEXT_PUBLIC_SUPABASE_URL'),
  supabasePublishableKey: () => required('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'),
  supabaseSecretKey: () => required('SUPABASE_SECRET_KEY'),
  defaultOrgSlug: () => process.env.DEFAULT_ORG_SLUG || 'hertsgas',
  wooStoreUrl: () => required('WOO_STORE_URL').replace(/\/+$/, ''),
  wooConsumerKey: () => required('WOO_CONSUMER_KEY'),
  wooConsumerSecret: () => required('WOO_CONSUMER_SECRET'),
  wooWebhookSecret: () => required('WOO_WEBHOOK_SECRET'),
  cronSecret: () => required('CRON_SECRET'),
  wooConfigured: () => Boolean(process.env.WOO_STORE_URL && process.env.WOO_CONSUMER_KEY && process.env.WOO_CONSUMER_SECRET),
}

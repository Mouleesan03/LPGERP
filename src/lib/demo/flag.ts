/**
 * Local demo mode: runs the whole app on an in-memory database with dummy data, no Supabase needed.
 * Turn on with DEMO_MODE=1 in .env.local. It can never switch on in a Vercel production deploy.
 */
export const isDemo = () => process.env.DEMO_MODE === '1' && process.env.VERCEL_ENV !== 'production'
export const DEMO_USER_ID = '00000000-0000-4000-8000-000000000001'

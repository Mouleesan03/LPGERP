/**
 * Local demo mode: runs the whole app on an in-memory database with dummy data, no Supabase needed.
 * Turn on with DEMO_MODE=1 in .env.local. It can never switch on in a Vercel production deploy.
 */
export const isDemo = () => process.env.DEMO_MODE === '1' && process.env.VERCEL_ENV !== 'production'
export const DEMO_USER_ID = '00000000-0000-4000-8000-000000000001'
export const DEMO_DRIVERS = [
  { id: '00000000-0000-4000-8000-00000000d001', name: 'Dan Driver', email: 'dan@hertsgas.local', phone: '07700 900201' },
  { id: '00000000-0000-4000-8000-00000000d002', name: 'Sam Patel', email: 'sam@hertsgas.local', phone: '07700 900202' },
]
/** Demo only: the signed-in team member's user id (set by the demo sign-in or "View as"). No cookie = signed out. */
export const DEMO_AS_COOKIE = 'hg_demo_as'
/** Demo only: one test password for every demo account. Override with DEMO_PASSWORD in .env.local. Not a real secret. */
export const demoPassword = () => process.env.DEMO_PASSWORD || 'hertsgas-test'
/** Demo only: accounts offered as one-tap sign-ins on the login page. */
export const DEMO_LOGINS = [
  { email: 'demo@hertsgas.local', label: 'Office (owner)' },
  ...DEMO_DRIVERS.map((d) => ({ email: d.email, label: `Driver: ${d.name}` })),
]

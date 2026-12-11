import { requireDriver } from '@/lib/auth'
import { signOut } from '@/app/login/actions'
import { Icon, Logo } from '@/components/ui/icon'
import { isDemo } from '@/lib/demo/flag'
import { demoViewAs } from '@/app/(app)/drivers/actions'
import { AutoRefresh } from './auto-refresh'

export const metadata = { title: 'My jobs' }

/** The driver's own screen: phone first, read only, just their jobs. */
export default async function DriverLayout({ children }: { children: React.ReactNode }) {
  const member = await requireDriver()
  return (
    <div className="min-h-dvh max-w-[720px] mx-auto px-4 pb-10" style={{ paddingTop: 'max(12px, env(safe-area-inset-top))' }}>
      <header className="flex items-center gap-2.5 mb-4">
        <Logo />
        <span className="flex-1 min-w-0 leading-tight"><span className="block text-sm font-semibold truncate">{member.org.name}</span><span className="block cap truncate">{member.fullName} · Driver</span></span>
        {isDemo() ? <form action={demoViewAs}><button className="btn2 !h-10 text-sm"><Icon name="back" size={16} />Back to office</button></form> : null}
        <form action={signOut}><button className="btn2 ib !w-10 !h-10" aria-label="Sign out"><Icon name="logout" size={18} /></button></form>
      </header>
      {children}
      <AutoRefresh />
    </div>
  )
}

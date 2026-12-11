import { requireDriver } from '@/lib/auth'
import { signOut } from '@/app/login/actions'
import { Icon, Logo } from '@/components/ui/icon'
import { isDemo } from '@/lib/demo/flag'
import { demoViewAs } from '@/app/(app)/drivers/actions'
import { AutoRefresh } from './auto-refresh'
import { businessDetails } from '@/lib/invoice/business'

export const metadata = { title: 'My jobs' }

/** The driver's own screen: phone first, read only, just their jobs. */
export default async function DriverLayout({ children }: { children: React.ReactNode }) {
  const member = await requireDriver()
  const office = businessDetails(member.org).phone
  return (
    <div className="min-h-dvh max-w-[720px] mx-auto px-4 pb-10" style={{ paddingTop: 'max(12px, env(safe-area-inset-top))' }}>
      <header className="sticky top-0 z-20 -mx-4 px-4 py-2 mb-3 flex items-center gap-2.5 bg-[#F4F4F5]/90 backdrop-blur">
        <Logo />
        <span className="flex-1 min-w-0 leading-tight"><span className="block text-sm font-semibold truncate">{member.org.name}</span><span className="block cap truncate">{member.fullName} · Driver</span></span>
        {isDemo() ? <form action={demoViewAs}><button className="btn2 !h-10 text-sm"><Icon name="back" size={16} />Back to office</button></form> : null}
        {office ? <a href={`tel:${office}`} className="btn2 !h-10 text-sm"><Icon name="phone" size={16} />Office</a> : null}
      </header>
      {children}
      <footer className="mt-8 pt-4 border-t border-[#E5E5E5] flex items-center gap-3">
        <span className="cap flex-1">Signed in as {member.fullName}</span>
        <form action={signOut}><button className="btn2 !h-10 text-sm"><Icon name="logout" size={16} />Sign out</button></form>
      </footer>
      <AutoRefresh />
    </div>
  )
}

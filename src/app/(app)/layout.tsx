import { requireStaff } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { signOut } from '@/app/login/actions'
import { Sidebar, TabBar, TopBar } from '@/components/shell/nav'
import { CommandPalette } from '@/components/shell/command'
import { AlertsProvider, Bell, type Notice } from '@/components/alerts/alerts'
import { isDemo } from '@/lib/demo/flag'

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const member = await requireStaff()
  const supabase = await createClient()
  const [{ data: notices }, { count: newOrders }] = await Promise.all([
    supabase.from('notifications').select('id, type, title, body, link, read_at, created_at').eq('org_id', member.org.id).order('created_at', { ascending: false }).limit(30),
    supabase.from('orders').select('id', { count: 'exact', head: true }).eq('org_id', member.org.id).eq('status', 'received'),
  ])

  return (
    <AlertsProvider orgId={member.org.id} initial={(notices ?? []) as Notice[]} demo={isDemo()}>
      <div className="flex min-h-dvh">
        <Sidebar orgName={member.org.name} userName={member.fullName} role={member.role} newOrders={newOrders ?? 0} signOut={signOut} demo={isDemo()} />
        <main className="flex-1 min-w-0 px-4 pt-0 pb-[112px] md:px-5 desk:px-6 desk:pt-6 desk:pb-12">
          <TopBar orgName={member.org.name} userName={member.fullName} role={member.role} signOut={signOut} bell={<Bell />} demo={isDemo()} />
          {/* Only the bell takes clicks: this row overlaps the page header below it. */}
          <div className="hidden desk:flex justify-end -mb-12 relative z-20 pointer-events-none [&>*]:pointer-events-auto"><Bell /></div>
          <div className="max-w-[1280px] mx-auto">{children}</div>
        </main>
        <TabBar newOrders={newOrders ?? 0} />
        <CommandPalette />
      </div>
    </AlertsProvider>
  )
}

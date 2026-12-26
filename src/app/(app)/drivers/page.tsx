import Link from 'next/link'
import { requireStaff, isManager } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { addDays } from '@/lib/reports'
import { startOfDayUtc, todayIn } from '@/lib/dates'
import { formatPence } from '@/lib/money'
import { teamOf } from '@/lib/team'
import { isDemo } from '@/lib/demo/flag'
import { PageHead } from '@/components/ui/page-head'
import { Icon } from '@/components/ui/icon'
import { Avatar } from '@/components/ui/status'
import { SubmitButton } from '@/components/ui/confirm-button'
import { AddMemberButton, ResetPasswordButton } from './team-forms'
import { demoViewAs, setActive } from './actions'

export const metadata = { title: 'Drivers' }

const ROLE: Record<string, string> = { owner: 'Owner', admin: 'Admin', office: 'Office', driver: 'Driver' }

export default async function DriversPage() {
  const member = await requireStaff()
  const manager = isManager(member.role)
  const tz = member.org.settings.timezone
  const today = todayIn(tz)
  const supabase = await createClient()
  const team = await teamOf(member.org.id)
  const drivers = team.filter((m) => m.role === 'driver')
  const staff = team.filter((m) => m.role !== 'driver')

  const [{ data: jobs }, { data: cash }] = await Promise.all([
    supabase.from('orders').select('driver_id, status').eq('org_id', member.org.id).eq('delivery_date', today).not('driver_id', 'is', null).neq('status', 'cancelled'),
    supabase.from('payments').select('driver_id, amount_pence, method').eq('org_id', member.org.id).gte('received_at', startOfDayUtc(today, tz)).lt('received_at', startOfDayUtc(addDays(today, 1), tz)).not('driver_id', 'is', null),
  ])
  const stat = (id: string) => {
    const mine = (jobs ?? []).filter((j) => j.driver_id === id)
    const money = (cash ?? []).filter((p) => p.driver_id === id)
    return {
      jobs: mine.length,
      done: mine.filter((j) => j.status === 'delivered').length,
      cash: money.filter((p) => p.method === 'cash').reduce((a, p) => a + p.amount_pence, 0),
      card: money.filter((p) => p.method === 'card').reduce((a, p) => a + p.amount_pence, 0),
    }
  }

  return (
    <>
      <PageHead title="Drivers" sub={`${drivers.filter((d) => d.active).length} active · today's jobs and money collected`}>
        {manager ? <AddMemberButton owner={member.role === 'owner'} /> : null}
      </PageHead>

      {drivers.length === 0 ? (
        <div className="card p-8 text-center">
          <span className="mx-auto mb-3 w-12 h-12 rounded-2xl bg-[#FFF1E8] text-[#C2410C] flex items-center justify-center"><Icon name="drivers" size={24} /></span>
          <p className="h2">No drivers yet</p>
          <p className="sub mt-1.5 max-w-md mx-auto">{manager ? 'Add a driver with their email and a password. They sign in on their phone and see only the jobs you give them.' : 'Ask the owner to add drivers.'}</p>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[repeat(auto-fit,minmax(340px,1fr))]">
          {drivers.map((d) => {
            const s = stat(d.user_id)
            return (
              <article key={d.user_id} className={`card p-4 flex flex-col gap-3 ${d.active ? '' : 'opacity-60'}`}>
                <div className="flex items-center gap-3">
                  <Avatar name={d.full_name} size={44} />
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold truncate">{d.full_name}</div>
                    <div className="cap truncate">{d.active ? d.email : 'Switched off: cannot sign in'}</div>
                  </div>
                  {d.phone ? <a href={`tel:${d.phone}`} className="btn2 ib !w-10 !h-10" aria-label={`Call ${d.full_name}`}><Icon name="phone" size={18} /></a> : null}
                </div>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <Link href={`/deliveries?driver=${d.user_id}`} className="rounded-xl bg-[#F7F7F8] p-2 hover:bg-[#F1F1F2]"><span className="block num text-lg font-semibold">{s.done}/{s.jobs}</span><span className="cap">Jobs today</span></Link>
                  <div className="rounded-xl bg-[#F7F7F8] p-2"><span className="block num text-base font-semibold whitespace-nowrap">{formatPence(s.cash)}</span><span className="cap">Cash</span></div>
                  <div className="rounded-xl bg-[#F7F7F8] p-2"><span className="block num text-base font-semibold whitespace-nowrap">{formatPence(s.card)}</span><span className="cap">Card</span></div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Link href={`/deliveries?driver=${d.user_id}`} className="btn2 !h-10 text-sm flex-1"><Icon name="route" size={16} />Their run</Link>
                  {manager ? <ResetPasswordButton userId={d.user_id} name={d.full_name} /> : null}
                  {manager ? (
                    <form action={setActive}>
                      <input type="hidden" name="user_id" value={d.user_id} /><input type="hidden" name="active" value={d.active ? '0' : '1'} />
                      <SubmitButton className="btn2 !h-10 text-sm">{d.active ? 'Switch off' : 'Switch on'}</SubmitButton>
                    </form>
                  ) : null}
                  {isDemo() && d.active ? (
                    <form action={demoViewAs}><input type="hidden" name="user_id" value={d.user_id} /><SubmitButton className="btn2 !h-10 text-sm"><Icon name="eye" size={16} />View as</SubmitButton></form>
                  ) : null}
                </div>
              </article>
            )
          })}
        </div>
      )}

      {manager ? (
        <section className="card mt-5">
          <h2 className="h2 px-4 md:px-5 pt-4 pb-2">Office team</h2>
          <ul className="divide-y divide-[#F1F1F2]">
            {staff.map((m) => (
              <li key={m.user_id} className={`px-4 md:px-5 py-3 flex flex-wrap items-center gap-3 ${m.active ? '' : 'opacity-60'}`}>
                <Avatar name={m.full_name} />
                <div className="flex-1 min-w-0"><div className="font-medium truncate">{m.full_name}{m.user_id === member.userId ? <span className="cap"> · you</span> : null}</div><div className="cap truncate">{m.email || '–'}</div></div>
                <span className="pill" style={{ background: '#F4F4F5', color: '#525252' }}>{ROLE[m.role]}</span>
                {m.role !== 'owner' && m.user_id !== member.userId ? (
                  <span className="flex gap-2 max-sm:w-full max-sm:pl-11">
                    <ResetPasswordButton userId={m.user_id} name={m.full_name} />
                    <form action={setActive}><input type="hidden" name="user_id" value={m.user_id} /><input type="hidden" name="active" value={m.active ? '0' : '1'} /><SubmitButton className="btn2 !h-10 text-sm">{m.active ? 'Switch off' : 'Switch on'}</SubmitButton></form>
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  )
}

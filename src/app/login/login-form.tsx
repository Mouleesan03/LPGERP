'use client'
import { useActionState, useEffect, useRef, useState } from 'react'
import { unstable_rethrow } from 'next/navigation'
import { Icon } from '@/components/ui/icon'
import { signIn, type LoginState } from './actions'

type DemoLogin = { email: string; label: string }

/** demo: local test accounts (DEMO_MODE only). One tap fills the form and signs in. */
export function LoginForm({ next, demo }: { next?: string; demo?: { logins: DemoLogin[]; password: string } }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [state, action, pending] = useActionState<LoginState, FormData>(async (prev, fd) => {
    try { return await signIn(prev, fd) } catch (e) {
      unstable_rethrow(e)
      return { error: 'No connection. Check your signal and try again.' }
    }
  }, {})
  const form = useRef<HTMLFormElement>(null)
  const use = (mail: string) => {
    if (!demo) return
    setEmail(mail); setPassword(demo.password)
    setTimeout(() => form.current?.requestSubmit())
  }
  // A phone can be shared: drop the last driver's saved job list once they have signed out.
  useEffect(() => { if ('caches' in window) caches.keys().then((ks) => ks.filter((k) => k.startsWith('hg-driver')).forEach((k) => caches.delete(k))).catch(() => {}) }, [])

  return (
    <>
      <form ref={form} action={action} className="flex flex-col gap-4">
        <input type="hidden" name="next" value={next ?? ''} />
        <label><span className="lbl">Email</span>
          <input className="inp !h-[52px] !rounded-2xl !px-4" name="email" type="email" inputMode="email" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <div>
          <label className="lbl" htmlFor="password">Password</label>
          <div className="relative">
            <input id="password" className="inp !h-[52px] !rounded-2xl !pl-4 !pr-[76px]" name="password" type={show ? 'text' : 'password'} autoComplete="current-password" autoCapitalize="none" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
            <button type="button" onClick={() => setShow((s) => !s)} aria-pressed={show} aria-label={show ? 'Hide password' : 'Show password'} className="absolute right-1 top-1 h-11 px-3.5 rounded-xl text-sm font-semibold text-[#525252] hover:text-ink">{show ? 'Hide' : 'Show'}</button>
          </div>
        </div>
        {state.error ? <p role="alert" className="flex items-start gap-2 rounded-xl bg-[#FEF3F2] text-[#B42318] text-sm font-medium px-3 py-2.5"><Icon name="alert" size={17} className="flex-none mt-px" />{state.error}</p> : null}
        <button className="btn !h-[52px] !rounded-2xl !text-base w-full mt-1" disabled={pending}>{pending ? 'Signing in…' : 'Sign in'}</button>
      </form>
      <p className="text-sm text-[#737373] mt-5">Forgot your password? The office can set a new one for you under Drivers.</p>
      {demo ? (
        <div className="mt-6 pt-5 border-t border-[#EEEEEF]">
          <p className="text-[13px] text-[#737373] mb-2.5"><b className="font-semibold text-[#404040]">Test accounts</b>, demo data only</p>
          <div className="flex flex-wrap gap-2">
            {demo.logins.map((l) => (
              <button key={l.email} type="button" disabled={pending} onClick={() => use(l.email)} className="btn2" title={l.email}>{l.label.replace(/^Driver: /, '')}</button>
            ))}
          </div>
        </div>
      ) : null}
    </>
  )
}

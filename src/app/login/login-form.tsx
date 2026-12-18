'use client'
import { useActionState, useRef } from 'react'
import { signIn, type LoginState } from './actions'

type DemoLogin = { email: string; label: string }

/** demo: local test accounts (DEMO_MODE only). One tap fills the form and signs in. */
export function LoginForm({ next, demo }: { next?: string; demo?: { logins: DemoLogin[]; password: string } }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(signIn, {})
  const form = useRef<HTMLFormElement>(null)
  const use = (email: string) => {
    const f = form.current
    if (!f || !demo) return
    ;(f.elements.namedItem('email') as HTMLInputElement).value = email
    ;(f.elements.namedItem('password') as HTMLInputElement).value = demo.password
    f.requestSubmit()
  }
  return (
    <>
      <form ref={form} action={action} className="flex flex-col gap-4">
        <input type="hidden" name="next" value={next ?? ''} />
        <label><span className="lbl">Email</span><input className="inp" name="email" type="email" autoComplete="username" required /></label>
        <label><span className="lbl">Password</span><input className="inp" name="password" type="password" autoComplete="current-password" required minLength={8} /></label>
        {state.error ? <p role="alert" className="m-0 rounded-xl bg-[#FEF3F2] text-[#B42318] text-sm font-medium px-3 py-2.5">{state.error}</p> : null}
        <button className="btn !h-12 w-full" disabled={pending}>{pending ? 'Signing in…' : 'Sign in'}</button>
      </form>
      {demo ? (
        <div className="mt-6 pt-5 border-t border-[#F1F1F2]">
          <p className="cap mb-2.5"><b className="font-semibold text-[#404040]">Test accounts</b> · demo data only, tap to sign in</p>
          <div className="flex flex-col gap-2">
            {demo.logins.map((l) => (
              <button key={l.email} type="button" disabled={pending} onClick={() => use(l.email)} className="btn2 !justify-between w-full">
                <span>{l.label}</span><span className="cap font-normal">{l.email}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </>
  )
}

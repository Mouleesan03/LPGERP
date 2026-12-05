'use client'
import { useActionState } from 'react'
import { signIn, type LoginState } from './actions'

export function LoginForm({ next }: { next?: string }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(signIn, {})
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="next" value={next ?? ''} />
      <label><span className="lbl">Email</span><input className="inp" name="email" type="email" autoComplete="username" required /></label>
      <label><span className="lbl">Password</span><input className="inp" name="password" type="password" autoComplete="current-password" required minLength={8} /></label>
      {state.error ? <p role="alert" className="m-0 rounded-xl bg-[#FEF3F2] text-[#B42318] text-sm font-medium px-3 py-2.5">{state.error}</p> : null}
      <button className="btn !h-12 w-full" disabled={pending}>{pending ? 'Signing in…' : 'Sign in'}</button>
    </form>
  )
}

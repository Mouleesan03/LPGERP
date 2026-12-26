'use client'
import { useActionState, useState } from 'react'
import { keepTyped } from '@/lib/keep-typed'
import { Icon } from '@/components/ui/icon'
import { Modal } from '@/components/ui/modal'
import { addMember, resetPassword, type TeamState } from './actions'

/** A readable temporary password the owner can read out or text: e.g. "Gas-4821-Kite". */
function tempPassword() {
  const words = ['Gas', 'Van', 'Kite', 'Oak', 'Fox', 'Sun', 'Hill', 'Lake', 'Bolt', 'Star']
  const r = (n: number) => crypto.getRandomValues(new Uint32Array(1))[0] % n
  return `${words[r(10)]}-${1000 + r(9000)}-${words[r(10)]}`
}

/** Each time the popup opens it starts fresh (new form state and a new password). */
export function AddMemberButton({ owner }: { owner: boolean }) {
  const [round, setRound] = useState(0)
  return (
    <>
      <button type="button" className="btn" onClick={() => setRound((r) => r + 1)}><Icon name="plus" size={18} />Add person</button>
      {round ? <AddMember key={round} owner={owner} /> : null}
    </>
  )
}

function AddMember({ owner }: { owner: boolean }) {
  const [open, setOpen] = useState(true)
  const [pw, setPw] = useState(tempPassword)
  const [role, setRole] = useState<'driver' | 'office' | 'admin'>('driver')
  const [state, action, pending] = useActionState<TeamState, FormData>(addMember, undefined)
  return (
    <>
      <Modal open={open} onClose={() => !pending && setOpen(false)} size="sm" title={state?.ok ? 'Added' : 'Add a driver or staff'}
        footer={state?.ok
          ? <button type="button" className="btn flex-1" onClick={() => setOpen(false)}>Done</button>
          : <><button type="button" className="btn2 flex-1" onClick={() => setOpen(false)} disabled={pending}>Cancel</button><button form="add-member" className="btn flex-1" disabled={pending}>{pending ? 'Adding…' : 'Add'}</button></>}>
        {state?.ok ? (
          <div className="flex flex-col gap-3">
            <p className="flex items-start gap-2 p-3 rounded-2xl bg-[#ECFDF3] text-[#067647] text-sm"><Icon name="check" size={18} className="flex-none mt-px" />{state.message}</p>
            <div className="rounded-2xl border border-[#EBEBEB] p-3 text-sm"><span className="cap block">Password to give them</span><span className="num font-semibold text-lg select-all">{pw}</span></div>
          </div>
        ) : (
          <form id="add-member" onSubmit={keepTyped(action)} className="flex flex-col gap-3">
            <div className="seg w-full [&>*]:flex-1" role="radiogroup" aria-label="Role">
              {(['driver', 'office', ...(owner ? ['admin'] as const : [])] as const).map((r) => <button key={r} type="button" role="radio" aria-checked={role === r} onClick={() => setRole(r)}>{r === 'driver' ? 'Driver' : r === 'office' ? 'Office' : 'Admin'}</button>)}
            </div>
            <input type="hidden" name="role" value={role} />
            <label><span className="lbl">Name</span><input className="inp" name="full_name" required maxLength={80} autoComplete="off" /></label>
            <label><span className="lbl">Email (their sign-in)</span><input className="inp" name="email" type="email" required maxLength={200} autoComplete="off" /></label>
            <label><span className="lbl">Mobile (optional)</span><input className="inp" name="phone" type="tel" maxLength={30} autoComplete="off" /></label>
            <label><span className="lbl flex items-center">Temporary password<button type="button" className="ml-auto text-xs font-semibold text-[#C2410C] normal-case" onClick={() => setPw(tempPassword())}>New one</button></span>
              <input className="inp num" name="password" value={pw} onChange={(e) => setPw(e.target.value)} minLength={8} maxLength={72} required autoComplete="new-password" /></label>
            <p className="cap">{role === 'driver' ? 'Drivers only see the jobs you give them: address, items, phone and map. Nothing else.' : role === 'office' ? 'Office staff take orders and run deliveries. No reports, finance or settings.' : 'Admins can see everything, including finance and settings.'}</p>
            {state?.error ? <p role="alert" className="text-sm text-[#B42318]">{state.error}</p> : null}
          </form>
        )}
      </Modal>
    </>
  )
}

export function ResetPasswordButton({ userId, name }: { userId: string; name: string }) {
  const [round, setRound] = useState(0)
  return (
    <>
      <button type="button" className="btn2 !h-10 text-sm" onClick={() => setRound((r) => r + 1)}>Password</button>
      {round ? <ResetPassword key={round} userId={userId} name={name} /> : null}
    </>
  )
}

function ResetPassword({ userId, name }: { userId: string; name: string }) {
  const [open, setOpen] = useState(true)
  const [pw, setPw] = useState(tempPassword)
  const [state, action, pending] = useActionState<TeamState, FormData>(resetPassword, undefined)
  return (
    <>
      <Modal open={open} onClose={() => !pending && setOpen(false)} size="sm" title={`New password for ${name}`}
        footer={state?.ok
          ? <button type="button" className="btn flex-1" onClick={() => setOpen(false)}>Done</button>
          : <><button type="button" className="btn2 flex-1" onClick={() => setOpen(false)} disabled={pending}>Cancel</button><button form={`pw-${userId}`} className="btn flex-1" disabled={pending}>{pending ? 'Saving…' : 'Set password'}</button></>}>
        <form id={`pw-${userId}`} action={action} className="flex flex-col gap-3">
          <input type="hidden" name="user_id" value={userId} />
          <label><span className="lbl">New password</span><input className="inp num" name="password" value={pw} onChange={(e) => setPw(e.target.value)} minLength={8} maxLength={72} required autoComplete="new-password" readOnly={!!state?.ok} /></label>
          {state?.ok ? <p className="text-sm text-[#067647] flex items-center gap-2"><Icon name="check" size={16} />{state.message}</p> : null}
          {state?.error ? <p role="alert" className="text-sm text-[#B42318]">{state.error}</p> : null}
        </form>
      </Modal>
    </>
  )
}

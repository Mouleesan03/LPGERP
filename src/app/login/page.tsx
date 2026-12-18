import type { Metadata } from 'next'
import { Logo } from '@/components/ui/icon'
import { LoginForm } from './login-form'
import { DEMO_LOGINS, demoPassword, isDemo } from '@/lib/demo/flag'

export const metadata: Metadata = { title: 'Sign in' }

const MESSAGES: Record<string, string> = {
  'no-access': 'Your account is not linked to a business yet. Ask the owner to add you.',
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next, error } = await searchParams
  return (
    <main className="min-h-dvh grid place-items-center p-4" style={{ background: 'radial-gradient(1200px 600px at 50% -10%, #FFEDD5 0%, #F4F4F5 60%)' }}>
      <div className="card w-full max-w-[400px] p-7 !rounded-3xl" style={{ boxShadow: '0 24px 64px rgba(10,10,10,.08)' }}>
        <div className="flex items-center gap-3 mb-6"><Logo size={44} /><div><div className="text-lg font-semibold">HertsGas</div><div className="cap">Operations</div></div></div>
        <h1 className="h1 !text-2xl !leading-8">Sign in</h1>
        <p className="sub mb-6">Orders, deliveries and collections in one place.</p>
        {error && MESSAGES[error] ? <p className="mb-4 rounded-xl bg-[#FFFAEB] text-[#B54708] text-sm px-3 py-2.5">{MESSAGES[error]}</p> : null}
        <LoginForm next={next} demo={isDemo() ? { logins: DEMO_LOGINS, password: demoPassword() } : undefined} />
      </div>
    </main>
  )
}

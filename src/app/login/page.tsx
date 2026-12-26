import type { Metadata } from 'next'
import Image from 'next/image'
import cylinders from '../../../public/login-cylinders.webp'
import { Logo } from '@/components/ui/icon'
import { LoginForm } from './login-form'
import { DEMO_LOGINS, demoPassword, isDemo } from '@/lib/demo/flag'

export const metadata: Metadata = { title: 'Sign in' }

const MESSAGES: Record<string, string> = {
  'no-access': 'Your account is not linked to a business yet. Ask the owner to add you.',
}

/**
 * Sign in. The cylinders are the picture: red propane, yellow butane, green patio gas.
 * Phone: they stand above a sheet with the form. iPad and desktop: they stand beside it.
 */
export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next, error } = await searchParams
  return (
    <main className="min-h-dvh flex flex-col md:grid md:grid-cols-[minmax(0,1.1fr)_minmax(400px,.9fr)] md:p-3 bg-white">
      <section className="login-yard relative overflow-hidden flex flex-col px-6 md:px-10 desk:px-14 md:rounded-[28px]" style={{ paddingTop: 'max(20px, env(safe-area-inset-top))' }}>
        <div className="flex items-center gap-2.5 md:pt-5">
          <Logo size={38} />
          <span className="text-[17px] font-semibold tracking-tight">HertsGas</span>
        </div>
        <p className="hidden md:block mt-[clamp(28px,7vh,72px)] max-w-[13ch] text-[clamp(34px,4.1vw,58px)] font-semibold leading-[1.04] tracking-[-.035em] text-balance">Every order, driver and delivery.</p>
        <div className="mt-auto -mx-3 md:-mx-4 pt-3 md:pt-6">
          <Image src={cylinders} alt="" priority sizes="(min-width: 768px) 55vw, 420px" unoptimized className="mx-auto w-[min(100%,360px)] md:w-[min(100%,calc(92dvh-300px))] md:min-w-[320px] md:max-w-[820px] h-auto -mb-3 md:mb-6" />
        </div>
      </section>

      <section className="relative z-10 flex-1 flex flex-col md:justify-center bg-white rounded-t-[28px] -mt-5 md:mt-0 px-6 md:px-10 pt-7 md:py-10" style={{ paddingBottom: 'max(24px, env(safe-area-inset-bottom))' }}>
        <div className="w-full max-w-[380px] mx-auto">
          <h1 className="text-[28px] md:text-[32px] leading-tight font-semibold tracking-[-.025em]">Sign in</h1>
          <p className="text-[15px] text-[#525252] mt-1 mb-6">Office and drivers use the same page.</p>
          {error && MESSAGES[error] ? <p role="alert" className="mb-4 rounded-xl bg-[#FFFAEB] text-[#B54708] text-sm px-3 py-2.5">{MESSAGES[error]}</p> : null}
          <LoginForm next={next} demo={isDemo() ? { logins: DEMO_LOGINS, password: demoPassword() } : undefined} />
        </div>
      </section>
    </main>
  )
}

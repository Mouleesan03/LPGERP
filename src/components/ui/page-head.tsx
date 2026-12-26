import Link from 'next/link'
import { Icon } from '@/components/ui/icon'

export function PageHead({ title, sub, children }: { title: string; sub?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <header className="flex items-start sm:items-end gap-3 mb-4 md:mb-5">
      <div className="flex-1 min-w-0">
        <h1 className="h1">{title}</h1>
        {sub ? <p className="sub mt-1">{sub}</p> : null}
      </div>
      {children ? <div className="flex gap-2 shrink-0">{children}</div> : null}
    </header>
  )
}

export function Empty({ title, body, children }: { title: string; body?: string; children?: React.ReactNode }) {
  return (
    <div className="card p-10 text-center">
      <p className="h2">{title}</p>
      {body ? <p className="sub mt-1.5 max-w-md mx-auto">{body}</p> : null}
      {children ? <div className="mt-4 flex justify-center gap-2">{children}</div> : null}
    </div>
  )
}

/**
 * Header for a single order or customer: a slim back link with the actions beside it, then the
 * title. Keeps the title on one clear line on phones instead of squeezing it between big buttons.
 */
export function DetailHead({ back, title, badges, sub, lead, actions }: { back: { href: string; label: string }; title: React.ReactNode; badges?: React.ReactNode; sub?: React.ReactNode; lead?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <header className="mb-4 md:mb-5">
      <div className="flex items-center gap-2 min-h-10">
        <Link href={back.href} className="inline-flex items-center gap-1 h-10 pr-2 -ml-1.5 rounded-xl text-sm font-semibold text-[#737373] hover:text-[#0A0A0A]">
          <Icon name="back" size={20} /><span className="max-[389px]:sr-only">{back.label}</span>
        </Link>
        <span className="flex-1" />
        {actions ? <div className="flex items-center gap-2 [&_.btn]:!h-10 [&_.btn2]:!h-10 [&_.ib]:!w-10">{actions}</div> : null}
      </div>
      <div className="flex items-center gap-3 mt-1.5">
        {lead}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-x-2.5 gap-y-1 flex-wrap"><h1 className="h1 min-w-0 break-words">{title}</h1>{badges}</div>
          {sub ? <p className="sub !mt-0.5 truncate">{sub}</p> : null}
        </div>
      </div>
    </header>
  )
}

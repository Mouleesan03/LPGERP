import { Icon, type IconName } from './icon'

/** One calm screen for "something went wrong" and "not found", with a way forward. */
export function Problem({ icon = 'alert', title, body, children }: { icon?: IconName; title: string; body: string; children: React.ReactNode }) {
  return (
    <div className="min-h-[60dvh] grid place-items-center px-4 py-10">
      <div className="text-center max-w-sm">
        <span className="w-14 h-14 rounded-2xl bg-[#FFF1E6] text-[#C2410C] flex items-center justify-center mx-auto"><Icon name={icon} size={26} /></span>
        <h1 className="text-xl font-semibold tracking-tight mt-4">{title}</h1>
        <p className="sub mt-1.5">{body}</p>
        <div className="flex flex-wrap justify-center gap-2 mt-5">{children}</div>
      </div>
    </div>
  )
}

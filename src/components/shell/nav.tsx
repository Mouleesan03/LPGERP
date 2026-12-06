'use client'
import { useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Icon, Logo, type IconName } from '@/components/ui/icon'
import { Modal } from '@/components/ui/modal'

const isActive = (path: string, href: string) => (href === '/' ? path === '/' : path.startsWith(href))

type Item = { href: string; label: string; icon: IconName; soon?: boolean }
const MAIN: Item[] = [
  { href: '/', label: 'Today', icon: 'today' },
  { href: '/orders', label: 'Orders', icon: 'orders' },
  { href: '/customers', label: 'Customers', icon: 'customers' },
  { href: '/products', label: 'Products', icon: 'products' },
]
const LATER: { group: string; items: Item[] }[] = [
  { group: 'Deliveries', items: [{ href: '/deliveries', label: 'Delivery run', icon: 'planning' }, { href: '/drivers', label: 'Drivers', icon: 'drivers', soon: true }] },
]
const isManager = (role: string) => role === 'owner' || role === 'admin'

export function Sidebar({ orgName, userName, role, newOrders, signOut, demo, bell }: { orgName: string; userName: string; role: string; newOrders: number; signOut: () => Promise<void>; demo?: boolean; bell?: React.ReactNode }) {
  const path = usePathname()
  const link = (i: Item, count?: number) =>
    i.soon ? (
      <span key={i.href} className="nl opacity-50" title="Coming in a later phase"><Icon name={i.icon} /><span>{i.label}</span><span className="ml-auto cap">Soon</span></span>
    ) : (
      <Link key={i.href} href={i.href} className="nl" aria-current={isActive(path, i.href) ? 'page' : undefined}>
        <Icon name={i.icon} /><span>{i.label}</span>
        {count ? <span className="ml-auto text-[11px] font-semibold text-[#525252] bg-white border border-black/10 rounded-full px-[7px]">{count}</span> : null}
      </Link>
    )
  return (
    <nav aria-label="Main" className="hidden desk:flex w-64 flex-none flex-col gap-0.5 card !rounded-3xl p-3 m-3 mr-0 sticky top-3 z-40 h-[calc(100vh-24px)]">
      <div className="flex items-center gap-2.5 px-2 h-[52px]">
        <Logo />
        <span className="leading-[18px] flex-1"><span className="block text-sm font-semibold">{orgName}</span><span className="block cap font-medium">Operations</span></span>
        {demo ? <DemoChip /> : null}
      </div>
      <button type="button" onClick={() => window.dispatchEvent(new Event('open-command'))} className="btn2 !h-10 !justify-start w-full !font-medium !text-[#737373] my-2">
        <Icon name="search" size={16} /><span>Search</span><span className="kbd ml-auto">⌘K</span>
      </button>
      {bell}
      {link(MAIN[0])}{link(MAIN[1], newOrders)}{link(MAIN[2])}{link(MAIN[3])}
      {LATER.map((g) => (
        <div key={g.group}><div className="cap font-semibold uppercase tracking-wider px-2.5 pt-[18px] pb-1.5">{g.group}</div>{g.items.map((i) => link(i))}</div>
      ))}
      <div className="cap font-semibold uppercase tracking-wider px-2.5 pt-[18px] pb-1.5">Money</div>
      {isManager(role) ? link({ href: '/reports', label: 'Reports', icon: 'report' }) : null}
      {link({ href: '/finance', label: 'Finance', icon: 'finance', soon: true })}
      <div className="mt-auto flex flex-col gap-2 pt-4">
        <SettingsMenu orgName={orgName} userName={userName} role={role} signOut={signOut} demo={demo}>
          {(open) => <button type="button" onClick={open} className="nl w-full" aria-current={path.startsWith('/settings') ? 'page' : undefined}><Icon name="settings" /><span>Settings</span></button>}
        </SettingsMenu>
        <div className="flex items-center gap-2.5 px-1 py-1.5">
          <span className="av bg-orange-100 text-orange-800">{userName.slice(0, 2).toUpperCase()}</span>
          <span className="leading-[18px] min-w-0 flex-1"><span className="block text-[13px] font-semibold truncate">{userName}</span><span className="cap capitalize">{role}</span></span>
          <form action={signOut}><button className="btn2 ib !w-9 !h-9 !shadow-none !border-transparent text-[#737373]" aria-label="Sign out"><Icon name="logout" size={18} /></button></form>
        </div>
      </div>
    </nav>
  )
}

const DemoChip = () => <span className="src" style={{ background: '#FFFAEB', color: '#B54708' }} title="Dummy data in memory. Nothing is saved; restarting the server resets it.">DEMO</span>

/** Phone and iPad header: stays pinned while scrolling so search and alerts are always one tap away. */
export function TopBar({ orgName, userName, role, signOut, bell, demo }: { orgName: string; userName: string; role: string; signOut: () => Promise<void>; bell: React.ReactNode; demo?: boolean }) {
  return (
    <header className="desk:hidden sticky top-0 z-30 -mx-4 md:-mx-5 px-4 md:px-5 mb-3 flex items-center gap-2 h-[60px] bg-[#F4F4F5]/85 backdrop-blur-xl backdrop-saturate-150"
      style={{ paddingTop: 'env(safe-area-inset-top)', height: 'calc(60px + env(safe-area-inset-top))' }}>
      <Link href="/" className="flex items-center gap-2 flex-1 min-w-0" aria-label={`${orgName} home`}>
        <Logo size={34} />
        <span className="text-base font-semibold truncate">{orgName}</span>
        {demo ? <DemoChip /> : null}
      </Link>
      <button type="button" className="btn2 ib" aria-label="Search" onClick={() => window.dispatchEvent(new Event('open-command'))}><Icon name="search" /></button>
      {bell}
      <SettingsMenu orgName={orgName} userName={userName} role={role} signOut={signOut} demo={demo}>
        {(open) => <button type="button" onClick={open} className="btn2 ib" aria-label="Settings and menu"><Icon name="settings" /></button>}
      </SettingsMenu>
    </header>
  )
}

/** iOS-style floating glass tab bar for iPad and phone (hidden on desktop and in focused flows). */
export function TabBar({ newOrders = 0 }: { newOrders?: number }) {
  const path = usePathname()
  if (path.startsWith('/orders/new') || path.startsWith('/customers/new')) return null
  const t = (href: string, label: string, icon: IconName, badge = 0) => (
    <Link href={href} className="tab relative" aria-current={isActive(path, href) ? 'page' : undefined} aria-label={badge ? `${label}, ${badge} waiting` : undefined}>
      <Icon name={icon} size={22} /><span>{label}</span>
      {badge ? <span className="absolute top-1.5 left-1/2 ml-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#C2410C] text-white text-[10px] font-bold flex items-center justify-center border-2 border-white">{badge > 99 ? '99+' : badge}</span> : null}
    </Link>
  )
  return (
    <nav aria-label="Quick menu" className="desk:hidden glass fixed left-1/2 -translate-x-1/2 z-30 grid grid-cols-5 items-center px-1.5 h-[68px] rounded-[26px] w-[min(520px,calc(100%-24px))]"
      style={{ bottom: 'calc(14px + env(safe-area-inset-bottom))' }}>
      {t('/', 'Today', 'today')}{t('/orders', 'Orders', 'orders', newOrders)}
      <Link href="/orders/new" className="fab" aria-label="New order"><Icon name="plus" size={26} strokeWidth={2.2} /></Link>
      {t('/deliveries', 'Run', 'planning')}{t('/customers', 'Customers', 'customers')}
    </nav>
  )
}

type Tile = { href: string; label: string; sub: string; icon: IconName; tint: string; manager?: boolean }
const TILES: Tile[] = [
  { href: '/reports', label: 'Reports', sub: 'Profit & loss', icon: 'report', tint: '#C2410C', manager: true },
  { href: '/settings/business', label: 'Business', sub: 'Invoice details', icon: 'file', tint: '#0E7490', manager: true },
  { href: '/settings/woocommerce', label: 'Website', sub: 'Order sync', icon: 'globe', tint: '#6941C6', manager: true },
  { href: '/products', label: 'Products', sub: 'Prices & stock', icon: 'products', tint: '#067647' },
]

/** Settings popup: profile, shortcuts to the admin pages, and sign out. Opens from the gear on every screen size. */
export function SettingsMenu({ orgName, userName, role, signOut, demo, children }: { orgName: string; userName: string; role: string; signOut: () => Promise<void>; demo?: boolean; children: (open: () => void) => React.ReactNode }) {
  const [open, setOpen] = useState(false)
  const path = usePathname()
  const tiles = TILES.filter((t) => !t.manager || isManager(role))
  return (
    <>
      {children(() => setOpen(true))}
      <Modal open={open} onClose={() => setOpen(false)} size="sm" title="Settings">
        <div className="flex items-center gap-3 p-3 rounded-2xl bg-[#F7F7F8]">
          <span className="av !w-11 !h-11 !text-sm bg-orange-100 text-orange-800">{userName.slice(0, 2).toUpperCase()}</span>
          <span className="flex-1 min-w-0 leading-tight">
            <span className="block font-semibold truncate">{userName}</span>
            <span className="block cap capitalize truncate">{role} · {orgName}</span>
          </span>
          {demo ? <DemoChip /> : null}
        </div>

        <div className="grid grid-cols-2 gap-2 mt-3">
          {tiles.map((t) => (
            <Link key={t.href} href={t.href} onClick={() => setOpen(false)} aria-current={path.startsWith(t.href) ? 'page' : undefined}
              className="group rounded-2xl border border-[#EBEBEB] p-3 flex flex-col gap-2.5 hover:border-[#D4D4D4] hover:bg-[#FCFCFC] aria-[current=page]:border-[#FDBA74] aria-[current=page]:bg-[#FFF8F3]">
              <span className="w-10 h-10 rounded-xl flex items-center justify-center text-white" style={{ background: t.tint }}><Icon name={t.icon} size={20} /></span>
              <span className="leading-tight"><span className="block text-sm font-semibold">{t.label}</span><span className="block cap truncate">{t.sub}</span></span>
            </Link>
          ))}
        </div>

        <div className="mt-3 rounded-2xl border border-dashed border-[#E5E5E5] px-3 py-2.5 flex items-center gap-3 text-sm text-[#737373]">
          <Icon name="drivers" size={18} /><span className="flex-1">Drivers and Finance</span><span className="src" style={{ background: '#F4F4F5', color: '#737373' }}>NEXT</span>
        </div>

        <form action={signOut} className="mt-3">
          <button className="btn2 w-full !text-[#B42318]"><Icon name="logout" size={18} />Sign out</button>
        </form>
      </Modal>
    </>
  )
}

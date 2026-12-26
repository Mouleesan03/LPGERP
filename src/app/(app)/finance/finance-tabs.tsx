'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef } from 'react'
import { Icon, type IconName } from '@/components/ui/icon'

const TABS: [string, string, IconName][] = [['/finance', 'Payments', 'coins'], ['/finance/cash', 'Driver cash', 'truck'], ['/finance/accounts', 'Accounts', 'file'], ['/finance/vat', 'VAT', 'receipt']]

/** Finance sections, one word each so they fit a phone. */
export function FinanceTabs() {
  const path = usePathname()
  const nav = useRef<HTMLElement>(null)
  // On a narrow phone the row scrolls: keep the open section in view.
  useEffect(() => { const n = nav.current, on = n?.querySelector<HTMLElement>('[aria-current]'); if (n && on) n.scrollLeft = on.offsetLeft - n.offsetLeft - (n.clientWidth - on.clientWidth) / 2 }, [path])
  return (
    <nav ref={nav} className="seg mb-4 max-sm:!flex max-sm:[&>*]:flex-1 max-sm:[&>*]:justify-center max-w-full" aria-label="Finance sections">
      {TABS.map(([href, label, icon]) => (
        <Link key={href} href={href} aria-current={(href === '/finance' ? path === href : path.startsWith(href)) ? 'page' : undefined} className="sm:!px-3.5 max-sm:!px-2 whitespace-nowrap"><Icon name={icon} size={16} className="max-sm:hidden" />{label}</Link>
      ))}
    </nav>
  )
}

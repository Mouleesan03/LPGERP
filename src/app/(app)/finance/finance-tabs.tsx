'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Icon, type IconName } from '@/components/ui/icon'

const TABS: [string, string, IconName][] = [['/finance', 'Payments', 'coins'], ['/finance/cash', 'Driver cash', 'truck'], ['/finance/accounts', 'Accounts', 'file'], ['/finance/vat', 'VAT', 'receipt']]

/** Finance sections, one word each so they fit a phone. */
export function FinanceTabs() {
  const path = usePathname()
  return (
    <nav className="seg mb-4 overflow-x-auto max-w-full" aria-label="Finance sections">
      {TABS.map(([href, label, icon]) => (
        <Link key={href} href={href} aria-current={(href === '/finance' ? path === href : path.startsWith(href)) ? 'page' : undefined} className="!px-3.5 whitespace-nowrap"><Icon name={icon} size={16} />{label}</Link>
      ))}
    </nav>
  )
}

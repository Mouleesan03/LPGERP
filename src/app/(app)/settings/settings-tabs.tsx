'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Icon, type IconName } from '@/components/ui/icon'

const TABS: [string, string, IconName][] = [['/settings/business', 'Business', 'file'], ['/settings/woocommerce', 'Website', 'globe']]

/** Settings sections. Icons + one word so it fits a phone. */
export function SettingsTabs() {
  const path = usePathname()
  return (
    <nav className="seg mb-4" aria-label="Settings sections">
      {TABS.map(([href, label, icon]) => (
        <Link key={href} href={href} aria-current={path.startsWith(href) ? 'page' : undefined} className="!px-4"><Icon name={icon} size={16} />{label}</Link>
      ))}
    </nav>
  )
}

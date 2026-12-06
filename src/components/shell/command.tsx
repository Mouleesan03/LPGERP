'use client'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { Icon, type IconName } from '@/components/ui/icon'

const ACTIONS: { href: string; label: string; icon: IconName; key: string }[] = [
  { href: '/orders/new', label: 'New order', icon: 'plus', key: 'N' },
  { href: '/customers/new', label: 'Add customer', icon: 'customers', key: 'C' },
  { href: '/deliveries', label: "Today's delivery run", icon: 'planning', key: 'D' },
  { href: '/orders?status=received', label: 'Orders not started yet', icon: 'orders', key: 'O' },
  { href: '/reports', label: 'Reports: profit and loss', icon: 'report', key: 'R' },
  { href: '/settings/woocommerce', label: 'Website sync', icon: 'sync', key: 'W' },
  { href: '/settings/business', label: 'Business details', icon: 'file', key: 'B' },
]

/** ⌘K / Ctrl+K: search orders and customers or jump to an action. */
export function CommandPalette() {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen((v) => !v) }
      if (e.key === 'Escape') setOpen(false)
    }
    const onOpen = () => setOpen(true)
    window.addEventListener('keydown', onKey)
    window.addEventListener('open-command', onOpen)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('open-command', onOpen) }
  }, [])
  if (!open) return null
  const go = (href: string) => { setOpen(false); setQ(''); router.push(href) }
  return (
    <div className="scrim fixed inset-0 z-50 flex justify-center items-start px-3 sm:px-4 pt-[10vh]" onClick={() => setOpen(false)}>
      <div role="dialog" aria-modal="true" aria-label="Search and actions" className="glass-rim pop-in w-[600px] max-w-full" onClick={(e) => e.stopPropagation()}>
      <div className="sheet">
        <form onSubmit={(e) => { e.preventDefault(); if (q.trim()) go(`/orders?q=${encodeURIComponent(q.trim())}`) }} className="flex items-center gap-2.5 px-4 border-b border-[#F1F1F2] text-[#737373]">
          <Icon name="search" />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" placeholder="Search orders by number, name, phone or postcode" className="flex-1 h-14 border-0 outline-none text-base text-ink bg-transparent" />
          <span className="kbd">esc</span>
        </form>
        <div className="p-2">
          {q.trim() ? (
            <>
              <button type="button" onClick={() => go(`/orders?q=${encodeURIComponent(q.trim())}`)} className="w-full flex items-center gap-3 p-2.5 rounded-xl bg-[#F4F4F5] text-sm font-medium"><Icon name="orders" size={18} />Orders matching “{q.trim()}”</button>
              <button type="button" onClick={() => go(`/customers?q=${encodeURIComponent(q.trim())}`)} className="w-full flex items-center gap-3 p-2.5 rounded-xl text-sm font-medium hover:bg-[#F4F4F5]"><Icon name="customers" size={18} />Customers matching “{q.trim()}”</button>
            </>
          ) : (
            <>
              <div className="cap font-semibold px-2.5 pt-2 pb-1">Quick actions</div>
              {ACTIONS.map((a) => (
                <Link key={a.href} href={a.href} onClick={() => setOpen(false)} className="flex items-center gap-3 p-2.5 rounded-xl text-sm font-medium hover:bg-[#F4F4F5]"><Icon name={a.icon} size={18} />{a.label}<span className="kbd ml-auto">{a.key}</span></Link>
              ))}
            </>
          )}
        </div>
      </div>
      </div>
    </div>
  )
}

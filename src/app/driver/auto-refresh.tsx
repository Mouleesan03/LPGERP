'use client'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Icon } from '@/components/ui/icon'

/**
 * New jobs from the office show up by themselves (every minute, and on return to the app).
 * Never while a popup is open (it could hold a signature), and only once the server answers:
 * refreshing with no signal would reload the page and lose what is on it.
 */
export function AutoRefresh() {
  const router = useRouter()
  const [offline, setOffline] = useState(false)
  useEffect(() => {
    let stop = false
    const check = async () => {
      if (document.visibilityState !== 'visible' || document.querySelector('[role=dialog]')) return
      const ok = await fetch('/sw.js', { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(8000) }).then((r) => r.ok, () => false)
      if (stop) return
      setOffline(!ok)
      if (ok && !document.querySelector('[role=dialog]')) router.refresh()
    }
    const lost = () => setOffline(true)
    const back = () => void check()
    const t = setInterval(check, 60000)
    document.addEventListener('visibilitychange', back)
    window.addEventListener('online', back)
    window.addEventListener('offline', lost)
    return () => { stop = true; clearInterval(t); document.removeEventListener('visibilitychange', back); window.removeEventListener('online', back); window.removeEventListener('offline', lost) }
  }, [router])
  if (!offline) return null
  return <p role="status" className="mb-3 px-3 py-2.5 rounded-2xl bg-[#FFFAEB] text-[#B54708] text-sm font-medium flex items-center gap-2"><Icon name="alert" size={16} className="flex-none" />No signal. This list may be out of date.</p>
}

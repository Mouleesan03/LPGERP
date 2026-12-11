'use client'
import { useEffect } from 'react'
import { useRouter } from 'next/navigation'

/** New jobs from the office show up without the driver touching anything (every minute, and on return to the app). */
export function AutoRefresh() {
  const router = useRouter()
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') router.refresh() }, 60000)
    const back = () => { if (document.visibilityState === 'visible') router.refresh() }
    document.addEventListener('visibilitychange', back)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', back) }
  }, [router])
  return null
}

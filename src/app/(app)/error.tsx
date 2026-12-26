'use client'
import { useEffect } from 'react'
import { Problem } from '@/components/ui/problem'

export default function ErrorScreen({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => { console.error(error) }, [error])
  return (
    <Problem title="This did not load" body="Check your connection and try again. Anything already saved is safe.">
      <button type="button" className="btn" onClick={() => retry()}>Try again</button>
      {/* A full page load on purpose: it clears whatever went wrong */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a href="/" className="btn2">Go to Today</a>
    </Problem>
  )
}

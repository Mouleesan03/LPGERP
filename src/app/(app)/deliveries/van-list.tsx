'use client'
import { useEffect, useRef } from 'react'

/** Open beside the stops on iPad and desktop; folded on a phone so the first stop is on screen. */
export function VanList({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null)
  useEffect(() => { if (window.matchMedia('(min-width: 768px)').matches && ref.current) ref.current.open = true }, [])
  return <details ref={ref} className="card p-4 md:p-5">{children}</details>
}

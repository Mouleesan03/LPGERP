'use client'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'

/** Pick any delivery day. Looks like a chip; opens the native date picker (great on iPad and phones). */
export function DateFilter({ value }: { value: string }) {
  const router = useRouter(), path = usePathname(), params = useSearchParams()
  const go = (v: string) => {
    const p = new URLSearchParams(params.toString())
    p.delete('when'); p.delete('page')
    if (v) p.set('date', v); else p.delete('date')
    router.push(p.size ? `${path}?${p}` : path)
  }
  const label = value ? new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${value}T12:00:00Z`)) : 'Pick date'
  return (
    <label className={`pill flex-none !py-1.5 relative cursor-pointer ${value ? '!bg-ink !text-white' : '!bg-white border border-[#E5E5E5] !text-[#404040]'}`}>
      {label}
      <input type="date" value={value} onChange={(e) => go(e.target.value)} onClick={(e) => { try { e.currentTarget.showPicker() } catch { /* the browser opens it itself */ } }} aria-label="Delivery date" className="absolute inset-0 opacity-0 cursor-pointer" />
    </label>
  )
}

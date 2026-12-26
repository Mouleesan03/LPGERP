'use client'
import { useEffect, useId, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from '@/components/ui/icon'

type Props = {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: React.ReactNode
  size?: 'sm' | 'md' | 'lg'
  footer?: React.ReactNode
  children: React.ReactNode
}
const WIDTH = { sm: 'md:w-[420px]', md: 'md:w-[560px]', lg: 'md:w-[760px]' }

/**
 * Glass-edged popup. Bottom sheet on phones (thumb reach), centred card on iPad and desktop.
 * Esc and the backdrop close it; focus moves in and returns to the button that opened it.
 */
export function Modal({ open, onClose, title, subtitle, size = 'md', footer, children }: Props) {
  const titleId = useId()
  const panel = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  useEffect(() => { close.current = onClose })

  useEffect(() => {
    if (!open) return
    const opener = document.activeElement as HTMLElement | null
    const scrollY = window.scrollY
    document.body.style.overflow = 'hidden'
    const first = panel.current?.querySelector<HTMLElement>('[data-autofocus]') ?? panel.current?.querySelector<HTMLElement>('input:not([type=hidden]), select, textarea, button')
    first?.focus({ preventScroll: true })
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); close.current() }
      if (e.key === 'Tab' && panel.current) {
        const items = [...panel.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([type=hidden]):not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])')]
        if (!items.length) return
        const [a, z] = [items[0], items[items.length - 1]]
        if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus() }
        else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus() }
      }
    }
    window.addEventListener('keydown', onKey, true)
    // Android back button or gesture closes the popup instead of leaving the page (and losing a signature).
    type Watcher = { onclose: (() => void) | null; destroy: () => void }
    const CW = (window as unknown as { CloseWatcher?: new () => Watcher }).CloseWatcher
    let watcher: Watcher | null = null, gone = false
    const watch = () => {
      if (gone || !CW || !window.matchMedia('(pointer: coarse)').matches) return
      watcher = new CW()
      watcher.onclose = () => { close.current(); setTimeout(watch, 50) } // still open (busy saving)? watch again
    }
    watch()
    return () => {
      gone = true; watcher?.destroy()
      window.removeEventListener('keydown', onKey, true)
      document.body.style.overflow = ''
      window.scrollTo({ top: scrollY })
      opener?.focus?.({ preventScroll: true })
    }
  }, [open])

  if (!open || typeof document === 'undefined') return null
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-end md:items-center justify-center md:p-6 scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby={titleId}
        className={`glass-rim as-sheet w-full ${WIDTH[size]} max-h-[92dvh] md:max-h-[88dvh] flex modal-anim`}>
        <div className="sheet flex flex-col w-full min-h-0">
          <div className="md:hidden flex justify-center pt-2"><span className="w-10 h-1.5 rounded-full bg-black/15" /></div>
          <header className="flex items-start gap-3 px-5 pt-3 md:pt-5 pb-3">
            <div className="flex-1 min-w-0"><h2 id={titleId} className="text-lg font-semibold tracking-tight">{title}</h2>{subtitle ? <div className="sub mt-0.5">{subtitle}</div> : null}</div>
            <button type="button" onClick={onClose} className="btn2 ib !w-10 !h-10 !rounded-full -mr-1" aria-label="Close"><Icon name="x" size={18} /></button>
          </header>
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 pb-5" style={footer ? undefined : { paddingBottom: 'max(20px, env(safe-area-inset-bottom))' }}>{children}</div>
          {footer ? <footer className="flex flex-wrap items-center gap-2 px-5 py-3.5 border-t border-[#F1F1F2] bg-[#FCFCFC]" style={{ paddingBottom: 'max(14px, env(safe-area-inset-bottom))' }}>{footer}</footer> : null}
        </div>
      </div>
    </div>,
    document.body,
  )
}

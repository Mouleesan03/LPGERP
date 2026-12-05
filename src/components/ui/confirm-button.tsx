'use client'
import { useRef, useState } from 'react'
import { useFormStatus } from 'react-dom'
import { Modal } from '@/components/ui/modal'

/** Submit button that shows progress and blocks double taps while the server works. */
export function SubmitButton({ className, children, pendingText = 'Saving…', label }: { className?: string; children: React.ReactNode; pendingText?: string; label?: string }) {
  const { pending } = useFormStatus()
  return <button className={className} disabled={pending} aria-busy={pending} aria-label={label}>{pending ? pendingText : children}</button>
}

/**
 * For actions that are hard to undo (cancel an order, remove an address): opens a glass confirm
 * popup, then submits the surrounding form.
 */
export function ConfirmButton({ message, title = 'Are you sure?', confirmLabel = 'Yes, continue', className, children }: { message: string; title?: string; confirmLabel?: string; className?: string; children: React.ReactNode }) {
  const { pending } = useFormStatus()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLButtonElement>(null)
  return (
    <>
      <button ref={ref} type="button" className={className} disabled={pending} onClick={() => setOpen(true)}>{pending ? 'Saving…' : children}</button>
      <Modal open={open} onClose={() => setOpen(false)} title={title} size="sm"
        footer={<>
          <button type="button" className="btn2 flex-1" onClick={() => setOpen(false)}>Keep it</button>
          <button type="button" data-autofocus className="btn flex-1 !bg-none !bg-[#B42318]" onClick={() => { setOpen(false); ref.current?.form?.requestSubmit() }}>{confirmLabel}</button>
        </>}>
        <p className="text-[15px] text-[#404040] leading-relaxed">{message}</p>
      </Modal>
    </>
  )
}

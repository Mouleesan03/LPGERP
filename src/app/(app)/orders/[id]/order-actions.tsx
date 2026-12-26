'use client'
import { useActionState, useEffect, useRef, useState, useSyncExternalStore, useTransition } from 'react'
import { unstable_rethrow, useRouter } from 'next/navigation'
import { waNumber } from '@/lib/phone'
import { Icon } from '@/components/ui/icon'
import { Modal } from '@/components/ui/modal'
import { keepTyped } from '@/lib/keep-typed'
import { MANUAL_METHODS, PAYMENT_METHODS } from '@/lib/payments'
import { confirmDelivery, failDelivery, markPaid, type DeliveryState } from './actions'
import { driverDelivered, driverFailed } from '@/app/driver/actions'

// Same list as lib/delivery-complete.ts (server checks the value)
const FAIL_REASONS: [string, string][] = [['not_home', 'Customer not home'], ['no_access', 'No access / gate locked'], ['unsafe', 'Unsafe to leave'], ['dog', 'Dog / safety problem'], ['refused', 'Customer refused'], ['wrong_address', 'Wrong address'], ['out_of_stock', 'Ran out of stock on van'], ['other', 'Other']]

const gbp = (p: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(p / 100)

/** No signal at the door must never lose the signature: keep the popup open and say so. */
const offlineSafe = (fn: (prev: DeliveryState, fd: FormData) => Promise<DeliveryState>) => async (prev: DeliveryState, fd: FormData): Promise<DeliveryState> => {
  try { return await fn(prev, fd) } catch (e) {
    unstable_rethrow(e)
    return { error: 'No signal. Nothing is lost: move to a better spot and tap again.' }
  }
}

// ───────────────────────── Signature pad ─────────────────────────

/** Finger / Apple Pencil / mouse signature. Smooth strokes, crisp on Retina, exports a small PNG. */
function SignaturePad({ onChange }: { onChange: (dataUrl: string) => void }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const drawing = useRef(false)
  const last = useRef<{ x: number; y: number } | null>(null)
  const [hasInk, setHasInk] = useState(false)

  useEffect(() => {
    const c = ref.current!
    // Resizing a canvas wipes it. On phones the keyboard opening (typing "Received by") or rotating
    // fires a resize, so keep what was drawn: copy it, resize, draw it back scaled.
    const fit = () => {
      const r = c.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 3)
      const w = Math.round(r.width * dpr), h = Math.round(r.height * dpr)
      if (!w || !h || (w === c.width && h === c.height)) return
      let keep: HTMLCanvasElement | null = null
      if (c.width && c.height) {
        keep = document.createElement('canvas'); keep.width = c.width; keep.height = c.height
        keep.getContext('2d')!.drawImage(c, 0, 0)
      }
      c.width = w; c.height = h
      const ctx = c.getContext('2d')!
      if (keep) ctx.drawImage(keep, 0, 0, w, h)
      ctx.scale(dpr, dpr); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#111827'
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(c)
    return () => ro.disconnect()
  }, [])

  const pos = (e: PointerEvent | React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top } }
  const exportPng = () => {
    // downscale to 600px wide: 10–40 KB, plenty for an invoice
    const c = ref.current!, out = document.createElement('canvas')
    out.width = 600; out.height = Math.round((600 * c.height) / c.width)
    out.getContext('2d')!.drawImage(c, 0, 0, out.width, out.height)
    onChange(out.toDataURL('image/png'))
  }
  const down = (e: React.PointerEvent) => {
    e.preventDefault(); ref.current!.setPointerCapture(e.pointerId)
    drawing.current = true; last.current = pos(e)
    const ctx = ref.current!.getContext('2d')!, p = last.current
    ctx.beginPath(); ctx.arc(p.x, p.y, 1.2, 0, Math.PI * 2); ctx.fillStyle = '#111827'; ctx.fill()
  }
  const move = (e: React.PointerEvent) => {
    if (!drawing.current || !last.current) return
    const ctx = ref.current!.getContext('2d')!
    const co = e.nativeEvent.getCoalescedEvents?.() ?? []
    const events = co.length ? co : [e.nativeEvent]
    for (const ev of events) {
      const p = pos(ev), l = last.current!
      const mid = { x: (l.x + p.x) / 2, y: (l.y + p.y) / 2 }
      ctx.lineWidth = ev.pointerType === 'pen' && ev.pressure ? 1.4 + ev.pressure * 2.4 : 2.6
      ctx.beginPath(); ctx.moveTo(l.x, l.y); ctx.quadraticCurveTo(l.x, l.y, mid.x, mid.y); ctx.lineTo(p.x, p.y); ctx.stroke()
      last.current = p
    }
    if (!hasInk) setHasInk(true)
  }
  const up = () => { if (drawing.current) { drawing.current = false; last.current = null; setHasInk(true); exportPng() } }
  const clear = () => {
    const c = ref.current!, ctx = c.getContext('2d')!
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, c.width, c.height); ctx.restore()
    setHasInk(false); onChange('')
  }

  return (
    <div className="relative rounded-2xl border border-[#E5E5E5] bg-white overflow-hidden">
      <canvas ref={ref} aria-label="Signature pad: sign with your finger or a stylus" role="img"
        className="block w-full h-[190px] md:h-[220px] touch-none cursor-crosshair"
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={up} />
      <div className="pointer-events-none absolute left-5 right-5 bottom-11 border-b border-dashed border-[#D4D4D4]" />
      <span className="pointer-events-none absolute left-5 bottom-4 text-[12px] text-[#A3A3A3]">{hasInk ? '' : '✕  Sign here'}</span>
      {hasInk ? <button type="button" onClick={clear} className="absolute right-2 top-2 btn2 !h-9 !px-3 text-sm">Clear</button> : null}
    </div>
  )
}

// ───────────────────────── Confirm delivery ─────────────────────────

export function DeliverButton({ id, orderNo, customer, signer, address, items, total, collect, empties = 0, as = 'office', secondary = false, label = 'Mark delivered', icon = 'pen', className = '' }: {
  id: string; orderNo: string; customer: string; signer: string; address: string; items: string[]; total: number; collect: boolean; empties?: number; as?: 'office' | 'driver'; secondary?: boolean; label?: string; icon?: 'pen' | 'check'; className?: string
}) {
  const [open, setOpen] = useState(false)
  const [tried, setTried] = useState(false)
  const [note, setNote] = useState('')
  const [sig, setSig] = useState('')
  const [notPresent, setNotPresent] = useState(false)
  const [name, setName] = useState(signer)
  const [collected, setCollected] = useState<string>('')
  const [back, setBack] = useState(empties)
  const [state, action, pending] = useActionState<DeliveryState, FormData>(async (prev, fd) => {
    const r = await offlineSafe(as === 'driver' ? driverDelivered : confirmDelivery)(prev, fd)
    setTried(true)
    if (r?.ok) setOpen(false)
    return r
  }, undefined)
  const [signing, setSigning] = useState(false)
  const router = useRouter()
  // After an error (e.g. the job was moved to another driver) closing the popup reloads the list
  const close = () => { setOpen(false); if (state?.error) router.refresh() }
  const missing = collect && !collected ? 'Choose payment' : ''
  // Every opening starts clean, so one customer's signature or payment can never land on another order.
  const start = () => { setSig(''); setSigning(false); setNotPresent(false); setName(signer); setCollected(''); setBack(empties); setNote(''); setTried(false); setOpen(true) }
  const error = tried ? state?.error : undefined

  return (
    <>
      <button type="button" className={`${secondary ? 'btn2' : 'btn'} w-full ${className}`} onClick={start}><Icon name={icon} size={18} />{label}</button>
      <Modal open={open} onClose={() => !pending && close()} size="md" title="Confirm delivery" subtitle={`${orderNo} · ${customer}`}
        footer={<>
          {error ? <span role="alert" className="text-sm text-[#B42318] w-full md:flex-1">{error}</span> : missing ? <span className="cap w-full md:flex-1">{missing}</span> : <span className="hidden md:block md:flex-1" />}
          <button type="button" className="btn2 flex-1 md:flex-none" onClick={close} disabled={pending}>Cancel</button>
          <button form={`deliver-${id}`} className="btn flex-1 md:flex-none md:min-w-[170px]" disabled={pending || !!missing}><Icon name="check" size={18} />{pending ? 'Saving…' : 'Confirm delivery'}</button>
        </>}>
        <form id={`deliver-${id}`} onSubmit={keepTyped(action)} className="flex flex-col gap-4">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="signature" value={notPresent || !signing ? '' : sig} />
          <input type="hidden" name="collected" value={collected === 'none' ? '' : collected} />
          {empties ? <input type="hidden" name="empties" value={notPresent ? 0 : back} /> : null}

          <div className="rounded-2xl bg-[#FAFAFA] border border-[#F1F1F2] p-3.5 text-sm">
            <div className="flex items-start gap-2.5"><Icon name="pin" size={17} className="text-[#737373] mt-0.5 flex-none" /><span>{address}</span></div>
            <ul className="mt-2 pl-[27px] text-[#525252]">{items.map((i) => <li key={i}>{i}</li>)}</ul>
          </div>

          {collect ? (
            <fieldset>
              <legend className="lbl">Paid {gbp(total)}?</legend>
              <div className="seg w-full !grid grid-cols-3 [&>*]:justify-center" role="radiogroup" aria-label="Payment collected">
                {[['cash', 'Cash'], ['card', 'Card'], ['none', 'Not paid']].map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={collected === v} onClick={() => setCollected(v)}>{l}</button>)}
              </div>
            </fieldset>
          ) : null}

          {empties && !notPresent ? (
            <div className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-[#FAFAFA] border border-[#F1F1F2]">
              <span className="text-sm"><b className="font-semibold">Empties back</b><span className="block cap">{empties} expected (exchange)</span></span>
              <span className="flex items-center gap-2">
                <button type="button" className="btn2 ib !w-11 !h-11" aria-label="One less empty" onClick={() => setBack((n) => Math.max(0, n - 1))}><Icon name="minus" size={18} /></button>
                <span className={`num w-8 text-center text-lg font-semibold ${back < empties ? 'text-[#B54708]' : ''}`} aria-live="polite">{back}</span>
                <button type="button" className="btn2 ib !w-11 !h-11" aria-label="One more empty" onClick={() => setBack((n) => Math.min(200, n + 1))}><Icon name="plus" size={18} /></button>
              </span>
            </div>
          ) : null}

          {/* Signature is optional: only when the customer wants to sign. */}
          {!notPresent ? (signing ? (
            <>
              <div>
                <span className="lbl flex items-center">Signature<button type="button" className="ml-auto text-[13px] font-semibold text-[#737373]" onClick={() => { setSigning(false); setSig('') }}>Remove</button></span>
                <SignaturePad onChange={setSig} />
              </div>
              <label><span className="lbl">Received by (optional)</span><input className="inp" name="signed_name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" placeholder="Name" /></label>
            </>
          ) : (
            <button type="button" onClick={() => setSigning(true)} className="flex items-center justify-center gap-2 h-12 rounded-2xl border border-dashed border-[#D4D4D4] text-sm font-semibold text-[#525252] hover:bg-[#FAFAFA]"><Icon name="pen" size={17} />Add customer signature (optional)</button>
          )) : null}
          <label><span className="lbl">{notPresent ? 'Left where?' : 'Note (optional)'}</span><input className="inp" name="note" value={note} onChange={(e) => setNote(e.target.value)} placeholder={notPresent ? 'e.g. Side gate' : 'e.g. Left with neighbour'} maxLength={300} /></label>
          <label className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-[#FAFAFA] border border-[#F1F1F2] cursor-pointer">
            <span className="text-sm font-semibold">Customer not in</span>
            <input type="checkbox" name="not_present" checked={notPresent} onChange={(e) => setNotPresent(e.target.checked)} className="w-5 h-5 accent-[#C2410C]" />
          </label>
        </form>
      </Modal>
    </>
  )
}

// ───────────────────────── Delivery failed (reason) ─────────────────────────

export function FailButton({ id, orderNo, customer, as = 'office', className = '', label = 'Failed' }: { id: string; orderNo: string; customer: string; as?: 'office' | 'driver'; className?: string; label?: string }) {
  const [open, setOpen] = useState(false)
  const [tried, setTried] = useState(false)
  const [reason, setReason] = useState('')
  const [state, action, pending] = useActionState<DeliveryState, FormData>(async (prev, fd) => {
    const r = await offlineSafe(as === 'driver' ? driverFailed : failDelivery)(prev, fd)
    setTried(true)
    if (r?.ok) setOpen(false)
    return r
  }, undefined)
  const router = useRouter()
  // After an error (e.g. the job was moved to another driver) closing the popup reloads the list
  const close = () => { setOpen(false); if (state?.error) router.refresh() }
  return (
    <>
      <button type="button" className={className} onClick={() => { setReason(''); setTried(false); setOpen(true) }} aria-label="Delivery failed"><Icon name="alert" size={18} />{label}</button>
      <Modal open={open} onClose={() => !pending && close()} size="sm" title="Could not deliver" subtitle={`${orderNo} · ${customer}`}
        footer={<>
          {tried && state?.error ? <span role="alert" className="text-sm text-[#B42318] w-full">{state.error}</span> : null}
          <button type="button" className="btn2 flex-1" onClick={close} disabled={pending}>Back</button>
          <button form={`fail-${id}`} className="btn flex-1 !bg-none !bg-[#B42318]" disabled={pending || !reason}>{pending ? 'Saving…' : 'Save as failed'}</button>
        </>}>
        <form id={`fail-${id}`} onSubmit={keepTyped(action)} className="flex flex-col gap-4">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="reason" value={reason} />
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Reason">
            {FAIL_REASONS.map(([v, l]) => (
              <button key={v} type="button" role="radio" aria-checked={reason === v} onClick={() => setReason(v)}
                className={`min-h-12 px-2 rounded-2xl border text-[13px] font-semibold ${reason === v ? 'border-[#B42318] bg-[#FEF3F2] text-[#B42318] ring-2 ring-[#B42318]/15' : 'border-[#E5E5E5] bg-white'}`}>{l}</button>
            ))}
          </div>
          <label><span className="lbl">Note (optional)</span><input className="inp" name="note" maxLength={300} placeholder="e.g. Called twice, no answer" /></label>
          <p className="cap m-0">The office sees this and can rebook the delivery.</p>
        </form>
      </Modal>
    </>
  )
}

// ───────────────────────── Record payment ─────────────────────────

export function MarkPaidButton({ id, total }: { id: string; total: number }) {
  const [open, setOpen] = useState(false)
  const [method, setMethod] = useState<string>('cash')
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  return (
    <>
      <button type="button" className="btn2 text-sm" onClick={() => { setError(''); setOpen(true) }}>Mark paid</button>
      <Modal open={open} onClose={() => !pending && setOpen(false)} size="sm" title="Record payment" subtitle={gbp(total)}
        footer={<>
          <button type="button" className="btn2 flex-1" onClick={() => setOpen(false)}>Cancel</button>
          <button form={`paid-${id}`} className="btn flex-1" disabled={pending}>{pending ? 'Saving…' : 'Save payment'}</button>
        </>}>
        <form id={`paid-${id}`} onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); start(async () => {
          try { const r = await markPaid(fd); if (r.error) setError(r.error); else setOpen(false) } catch (err) { unstable_rethrow(err); setError('No connection. Try again.') }
        }) }}>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="method" value={method} />
          {error ? <p role="alert" className="text-sm text-[#B42318] mb-3">{error}</p> : null}
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Payment method">
            {MANUAL_METHODS.map((m) => (
              <button key={m} type="button" role="radio" aria-checked={method === m} onClick={() => setMethod(m)}
                className={`h-14 rounded-2xl border text-sm font-semibold flex items-center justify-center gap-2 ${method === m ? 'border-[#C2410C] bg-[#FFF7ED] text-[#9A3412] ring-2 ring-[#C2410C]/15' : 'border-[#E5E5E5] bg-white'}`}>
                {PAYMENT_METHODS[m]}
              </button>
            ))}
          </div>
        </form>
      </Modal>
    </>
  )
}

// ───────────────────────── Invoice: view, share by WhatsApp / email ─────────────────────────

const subscribe = () => () => {}
const canShareFiles = () => typeof navigator !== 'undefined' && !!navigator.canShare && navigator.canShare({ files: [new File([''], 'x.pdf', { type: 'application/pdf' })] })

/** UK numbers → WhatsApp's international format (07700 900101 → 447700900101). */

export function InvoiceShare({ id, orderNo, title, firstName, total, phone, email, publicUrl, business, fixVat }: {
  id: string; orderNo: string; title: string; firstName: string; total: number; phone: string; email: string; publicUrl: string; business: string; fixVat?: boolean
}) {
  const shareFiles = useSyncExternalStore(subscribe, canShareFiles, () => false)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const pdfUrl = `/api/invoices/${id}`
  const doc = title.toLowerCase()
  const msg = `Hi ${firstName || 'there'}, thank you for your order with ${business}. Here is your ${doc} ${orderNo} for ${gbp(total)}:\n${publicUrl}`
  const wa = `https://wa.me/${phone ? waNumber(phone) : ''}?text=${encodeURIComponent(msg)}`
  const mail = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(`${title} ${orderNo} from ${business}`)}&body=${encodeURIComponent(`${msg}\n\nThank you,\n${business}`)}`

  const sharePdf = async () => {
    setBusy(true)
    try {
      const blob = await (await fetch(pdfUrl)).blob()
      const file = new File([blob], `${title.replace(' ', '-')}-${orderNo}.pdf`, { type: 'application/pdf' })
      await navigator.share({ files: [file], title: `${title} ${orderNo}`, text: msg.split('\n')[0] })
    } catch { /* closed the share sheet */ } finally { setBusy(false) }
  }
  const copy = async () => { await navigator.clipboard.writeText(publicUrl); setCopied(true); setTimeout(() => setCopied(false), 1800) }

  const tile = 'flex flex-col items-center justify-center gap-1 h-[62px] min-w-0 rounded-2xl bg-[#F7F7F8] text-[12px] font-semibold text-[#404040] hover:bg-[#F1F1F2] active:scale-[.97] transition'
  return (
    <section className="card p-4 md:p-5" aria-labelledby="invoice">
      <div className="flex items-center gap-2 mb-3">
        <h2 id="invoice" className="h2 flex-1">{title}</h2>
        {fixVat ? <a href="/settings/business" className="w-9 h-9 rounded-full bg-[#FFFAEB] text-[#B54708] flex items-center justify-center" title="Add your VAT number so this is a valid VAT invoice" aria-label="VAT number missing: add it in Settings"><Icon name="alert" size={16} /></a> : null}
        <button type="button" onClick={copy} className="w-9 h-9 rounded-full hover:bg-[#F4F4F5] flex items-center justify-center text-[#525252]" aria-label="Copy link" title={copied ? 'Copied' : 'Copy link'}><Icon name={copied ? 'check' : 'link'} size={17} className={copied ? 'text-[#067647]' : ''} /></button>
      </div>
      <div className="grid grid-cols-4 gap-2">
        <a href={pdfUrl} target="_blank" rel="noopener" className={tile} aria-label={`Open ${doc} PDF`}><Icon name="eye" size={20} />View</a>
        <a href={wa} target="_blank" rel="noopener noreferrer" className={tile} aria-label={`Send ${doc} on WhatsApp`}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="#25D366" aria-hidden><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2m5.3 14.1c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.3-.7-2.8-1.1-4.6-4-4.7-4.2-.1-.2-1.1-1.5-1.1-2.9s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.8 2c.1.2.1.4 0 .5l-.3.5-.4.4c-.1.1-.3.3-.1.6.2.3.7 1.2 1.6 2 1.1 1 2 1.3 2.3 1.4.3.2.5.1.6 0l.9-1.1c.2-.3.4-.2.6-.1l1.9.9c.3.1.5.2.5.3.1.2.1.7-.1 1.3" /></svg>
          WhatsApp
        </a>
        <a href={mail} className={`${tile} ${email ? '' : 'opacity-50'}`} aria-label={email ? `Email ${doc} to ${email}` : `Email ${doc} (no email on file)`}><Icon name="mail" size={20} />Email</a>
        {shareFiles
          ? <button type="button" onClick={sharePdf} disabled={busy} className={tile} aria-label={`Share ${doc} PDF`}><Icon name="share" size={20} />{busy ? '…' : 'Share'}</button>
          : <a href={`${pdfUrl}?download=1`} className={tile} aria-label={`Download ${doc} PDF`}><Icon name="download" size={20} />PDF</a>}
      </div>
    </section>
  )
}

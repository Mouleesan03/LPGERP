'use client'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { createPortal } from 'react-dom'
import { createContext, use, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createClient } from '@/lib/supabase/client'
import { Icon } from '@/components/ui/icon'
import { markAllNotificationsRead, markNotificationRead } from '@/app/(app)/notification-actions'

export type Notice = { id: number; type: string; title: string; body: string; link: string; read_at: string | null; created_at: string }
type Ctx = { items: Notice[]; unread: number; enabled: boolean; enable: () => void; markAll: () => void; open: (n: Notice) => void }
const AlertsContext = createContext<Ctx | null>(null)

const noopSubscribe = () => () => {}
const readAlertsPref = () => { try { return localStorage.getItem('hg-alerts') === 'on' } catch { return false } }

/** Short two-tone chime (no audio file needed). */
function chime(ctx: AudioContext) {
  const now = ctx.currentTime
  ;[[880, 0], [1320, 0.16]].forEach(([freq, at]) => {
    const o = ctx.createOscillator(); const g = ctx.createGain()
    o.type = 'sine'; o.frequency.value = freq
    g.gain.setValueAtTime(0.0001, now + at); g.gain.exponentialRampToValueAtTime(0.25, now + at + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, now + at + 0.45)
    o.connect(g).connect(ctx.destination); o.start(now + at); o.stop(now + at + 0.5)
  })
}

/**
 * Live alerts: listens (Supabase Realtime, RLS-protected) for new notification rows for this
 * business. A new website order shows a toast, plays a chime, raises a system notification
 * when the tab is in the background, bumps the bell badge and refreshes the page data.
 */
export function AlertsProvider({ orgId, initial, demo = false, children }: { orgId: string; initial: Notice[]; demo?: boolean; children: React.ReactNode }) {
  const router = useRouter()
  const [items, setItems] = useState<Notice[]>(initial)
  // Fresh rows from the server (e.g. after the iPad slept) join the list; a tap to read here is kept.
  const [seen, setSeen] = useState(initial)
  if (initial !== seen) {
    setSeen(initial)
    const local = new Map(items.map((n) => [n.id, n]))
    const ids = new Set(initial.map((n) => n.id))
    setItems([...items.filter((n) => !ids.has(n.id)), ...initial.map((n) => ({ ...n, read_at: n.read_at ?? local.get(n.id)?.read_at ?? null }))].sort((a, b) => Number(b.id) - Number(a.id)).slice(0, 30))
  }
  const [toasts, setToasts] = useState<Notice[]>([])
  const stored = useSyncExternalStore(noopSubscribe, readAlertsPref, () => false)
  const [turnedOn, setEnabled] = useState(false)
  const enabled = stored || turnedOn
  const audio = useRef<AudioContext | null>(null)

  const enable = useCallback(() => {
    try {
      audio.current ??= new AudioContext()
      void audio.current.resume()
      chime(audio.current)
      localStorage.setItem('hg-alerts', 'on')
    } catch {}
    if ('Notification' in window && Notification.permission === 'default') void Notification.requestPermission()
    setEnabled(true)
  }, [])

  useEffect(() => {
    // Browsers only allow sound after a tap: unlock audio on the first interaction.
    const unlock = () => { if (localStorage.getItem('hg-alerts') === 'on' && audio.current?.state !== 'running') { audio.current ??= new AudioContext(); void audio.current.resume() } }
    window.addEventListener('click', unlock)
    return () => window.removeEventListener('click', unlock)
  }, [])

  const receive = useCallback((n: Notice) => {
    setItems((prev) => (prev.some((x) => x.id === n.id) ? prev : [n, ...prev].slice(0, 30)))
    setToasts((prev) => [n, ...prev].slice(0, 3))
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== n.id)), 9000)
    if (localStorage.getItem('hg-alerts') === 'on' && audio.current) chime(audio.current)
    if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
      try {
        const sys = new Notification(n.title, { body: n.body, icon: '/icon.svg', tag: `hg-${n.id}` })
        sys.onclick = () => { window.focus(); if (n.link) router.push(n.link) }
      } catch { /* Android Chrome does not allow this: the toast and bell still show */ }
    }
    router.refresh()
  }, [router])

  // Demo mode has no Realtime server: check for new alerts every 4 seconds instead.
  const lastId = useRef(Math.max(0, ...initial.map((n) => Number(n.id))))
  useEffect(() => {
    if (!demo) return
    const t = setInterval(async () => {
      const res = await fetch(`/api/notifications?after=${lastId.current}`, { cache: 'no-store' }).catch(() => null)
      const fresh: Notice[] = res?.ok ? await res.json() : []
      for (const n of fresh) { lastId.current = Math.max(lastId.current, Number(n.id)); receive(n as Notice) }
    }, 4000)
    return () => clearInterval(t)
  }, [demo, receive])

  useEffect(() => {
    if (demo) return
    const supabase = createClient()
    // Any order change (website update, paid, cancelled, another device) refreshes what is on screen; bursts are grouped.
    let timer: ReturnType<typeof setTimeout> | undefined
    const refreshSoon = () => { clearTimeout(timer); timer = setTimeout(() => router.refresh(), 800) }
    const channel = supabase
      .channel(`alerts-${orgId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `org_id=eq.${orgId}` }, (payload) => receive(payload.new as Notice))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', filter: `org_id=eq.${orgId}` }, refreshSoon)
      .subscribe()
    // Back on the tab after a while: catch up straight away.
    const onFocus = () => { if (!document.hidden) refreshSoon() }
    document.addEventListener('visibilitychange', onFocus)
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', onFocus); void supabase.removeChannel(channel) }
  }, [demo, orgId, receive, router])

  const markAll = useCallback(() => {
    setItems((prev) => prev.map((n) => ({ ...n, read_at: n.read_at ?? new Date().toISOString() })))
    void markAllNotificationsRead()
  }, [])
  const open = useCallback((n: Notice) => {
    setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, read_at: new Date().toISOString() } : x)))
    setToasts((prev) => prev.filter((t) => t.id !== n.id))
    if (!n.read_at) void markNotificationRead(n.id)
  }, [])

  const unread = items.filter((n) => !n.read_at).length
  return (
    <AlertsContext value={{ items, unread, enabled, enable, markAll, open }}>
      {children}
      <div aria-live="polite" className="fixed z-50 top-3 right-3 left-3 sm:left-auto sm:w-[380px] flex flex-col gap-2 pointer-events-none" style={{ top: 'calc(12px + env(safe-area-inset-top))' }}>
        {toasts.map((t) => (
          <Link key={t.id} href={t.link || '/orders'} onClick={() => open(t)} className="glass pointer-events-auto rounded-[20px] p-3.5 flex gap-3 items-start" style={{ animation: 'toast-in .25s ease-out' }}>
            <span className="w-10 h-10 rounded-xl flex items-center justify-center flex-none text-white" style={{ background: t.type === 'new_order' ? 'linear-gradient(180deg,#EA580C,#C2410C)' : '#B54708' }}>
              <Icon name={t.type === 'new_order' ? 'orders' : 'alert'} size={20} />
            </span>
            <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{t.title}</span><span className="block text-[13px] text-[#525252] mt-0.5">{t.body}</span></span>
            <span className="cap">now</span>
          </Link>
        ))}
      </div>
    </AlertsContext>
  )
}

const ago = (ts: string) => {
  const s = (Date.now() - new Date(ts).getTime()) / 1000
  return s < 60 ? 'now' : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`
}

/** Bell icon (phone/tablet top bar) or a "Notifications" row in the desktop sidebar. */
export function Bell({ variant = 'icon' }: { variant?: 'icon' | 'center' }) {
  const ctx = use(AlertsContext)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open) return
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [open])
  if (!ctx) return null
  return (
    <div className="relative">
      {variant === 'center' ? (
        <button type="button" className="relative w-10 h-10 rounded-full flex items-center justify-center text-[#404040] hover:bg-[#F4F4F5]" aria-label={`Notifications, ${ctx.unread} unread`} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <Icon name="bell" size={21} />
          {ctx.unread ? <span className="absolute top-0.5 right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#C2410C] text-white text-[10px] font-bold flex items-center justify-center border-2 border-white">{ctx.unread > 9 ? '9+' : ctx.unread}</span> : null}
        </button>
      ) : (
        <button type="button" className="btn2 ib" aria-label={`Notifications, ${ctx.unread} unread`} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <Icon name="bell" />
          {ctx.unread ? <span className="absolute -top-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-[#C2410C] text-white text-[11px] font-bold flex items-center justify-center border-2 border-white">{ctx.unread > 9 ? '9+' : ctx.unread}</span> : null}
        </button>
      )}
      {open ? createPortal(
        <>
          <button type="button" aria-label="Close notifications" className={`fixed inset-0 z-40 cursor-default ${variant === 'center' ? 'bg-black/25 backdrop-blur-[2px]' : ''}`} onClick={() => setOpen(false)} />
          <div role="dialog" aria-label="Notifications" className={variant === 'center'
            ? 'glass-rim rim-sm pop-in fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-50 w-[min(440px,calc(100vw-32px))]'
            : 'glass-rim rim-sm pop-in fixed left-3 right-3 top-[calc(64px+env(safe-area-inset-top))] sm:left-auto sm:right-5 z-50 sm:w-[380px] origin-top-right'}>
           <div className="sheet">
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#F1F1F2]">
              <span className="h2">Notifications</span>
              <span className="flex items-center gap-1">
                <button type="button" className="text-sm font-semibold text-[#C2410C] px-2 h-9" onClick={ctx.markAll}>Mark all read</button>
                <button type="button" aria-label="Close" onClick={() => setOpen(false)} className="w-10 h-10 rounded-full hover:bg-[#F4F4F5] flex items-center justify-center text-[#737373]"><Icon name="x" size={18} /></button>
              </span>
            </div>
            {!ctx.enabled ? (
              <button type="button" onClick={ctx.enable} className="w-full text-left flex gap-3 items-center px-4 py-3 bg-[#FFF8F3] border-b border-[#FED7AA]">
                <Icon name="bell" size={18} className="text-[#C2410C]" />
                <span className="text-[13px]"><b className="font-semibold">Turn on sound and pop-up alerts</b><br /><span className="text-[#525252]">Hear a chime when a website order comes in.</span></span>
              </button>
            ) : null}
            <div className="max-h-[60vh] overflow-y-auto">
              {ctx.items.length === 0 ? <p className="cap px-4 py-6 text-center">No notifications yet.</p> : null}
              {ctx.items.map((n) => (
                <Link key={n.id} href={n.link || '/orders'} onClick={() => { ctx.open(n); setOpen(false) }} className="flex gap-3 px-4 py-3 border-b border-[#F1F1F2] hover:bg-[#FAFAFA]">
                  <span className="dot mt-1.5" style={{ background: n.read_at ? 'transparent' : '#C2410C' }} />
                  <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{n.title}</span><span className="block text-[13px] text-[#525252]">{n.body}</span></span>
                  <span className="cap">{ago(n.created_at)}</span>
                </Link>
              ))}
            </div>
           </div>
          </div>
        </>, document.body) : null}
    </div>
  )
}

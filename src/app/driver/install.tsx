'use client'
import { useEffect, useState } from 'react'
import { Icon } from '@/components/ui/icon'

type Prompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }

/**
 * "Put HertsGas on your home screen": a real button on Android (Chrome), simple steps on iPhone (Safari).
 * Hidden once installed or dismissed. Also registers the offline helper.
 */
export function InstallApp() {
  const [mode, setMode] = useState<'android' | 'ios' | null>(null)
  const [prompt, setPrompt] = useState<Prompt | null>(null)

  useEffect(() => {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {})
    const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone
    if (standalone || localStorage.getItem('hg_install_hide')) return
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent)
    // Showing the iPhone tip after mount (needs the browser to know the device) is intended.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (ios) setMode('ios')
    const onPrompt = (e: Event) => { e.preventDefault(); setPrompt(e as Prompt); setMode('android') }
    window.addEventListener('beforeinstallprompt', onPrompt)
    return () => window.removeEventListener('beforeinstallprompt', onPrompt)
  }, [])

  if (!mode) return null
  const hide = () => { localStorage.setItem('hg_install_hide', '1'); setMode(null) }
  return (
    <div className="card p-3.5 mb-4 flex items-start gap-3 !border-[#FED7AA] !bg-[#FFF7ED]">
      <span className="w-10 h-10 rounded-xl bg-[#C2410C] text-white flex items-center justify-center flex-none"><Icon name="flame" size={20} /></span>
      <div className="flex-1 min-w-0 text-sm">
        <p className="font-semibold">Add HertsGas to your home screen</p>
        {mode === 'ios' ? (
          <p className="text-[#525252] mt-0.5">In Safari tap <b className="font-semibold">Share</b> <ShareIcon /> then <b className="font-semibold">Add to Home Screen</b>.</p>
        ) : (
          <button className="btn !h-10 mt-2 text-sm" onClick={async () => { await prompt?.prompt(); const r = await prompt?.userChoice; if (r?.outcome === 'accepted') hide() }}>Install app</button>
        )}
      </div>
      <button onClick={hide} aria-label="Hide" className="w-8 h-8 -mr-1 -mt-1 rounded-lg flex items-center justify-center text-[#A3A3A3]"><Icon name="x" size={16} /></button>
    </div>
  )
}

const ShareIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="inline -mt-1" aria-label="Share"><path d="M12 3v12M8 7l4-4 4 4M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1" /></svg>
)

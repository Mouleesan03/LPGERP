/* eslint-disable @next/next/no-img-element -- product photos come from Supabase Storage or inline demo data */

type Thumb = { name: string; category: string; size_kg: number | null; image_url?: string | null }

// Industry colour coding: propane red, butane blue, patio green, forklift (FLT) yellow.
const COLOURS: Record<string, [string, string]> = {
  propane: ['#E2462B', '#B42318'],
  butane: ['#3B82F6', '#1D4ED8'],
  bbq_patio: ['#22A55A', '#15803D'],
  forklift: ['#F5B700', '#C98A00'],
}

/** Product photo, or a clean cylinder illustration (colour by gas type) until a photo is added. */
export function ProductThumb({ p, size = 48, rounded = 14 }: { p: Thumb; size?: number; rounded?: number }) {
  const box = { width: size, height: size, borderRadius: rounded }
  if (p.image_url) {
    return <img src={p.image_url} alt="" width={size} height={size} loading="lazy" decoding="async" className="flex-none object-contain bg-white border border-black/5" style={box} />
  }
  const c = COLOURS[p.category]
  if (!c) {
    // accessories and parts
    return (
      <span className="flex-none flex items-center justify-center bg-[#F4F4F5] text-[#737373]" style={box} aria-hidden>
        <svg width={size * 0.5} height={size * 0.5} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3.2" /><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" /></svg>
      </span>
    )
  }
  const [light, dark] = c
  const id = `g-${p.category}`
  const kg = p.size_kg ? `${Number(p.size_kg)}` : ''
  return (
    <span className="flex-none flex items-center justify-center" style={{ ...box, background: `linear-gradient(160deg, ${light}14, ${light}26)` }} aria-hidden>
      <svg width={size * 0.62} height={size * 0.82} viewBox="0 0 40 54">
        <defs>
          <linearGradient id={id} x1="0" x2="1">
            <stop offset="0" stopColor={dark} /><stop offset=".35" stopColor={light} /><stop offset=".6" stopColor={light} /><stop offset="1" stopColor={dark} />
          </linearGradient>
        </defs>
        <rect x="14" y="1" width="12" height="6" rx="2" fill="#9CA3AF" />
        <path d="M10 7h20v4H10z" fill="#6B7280" />
        <rect x="4" y="10" width="32" height="42" rx="11" fill={`url(#${id})`} />
        <rect x="9" y="13" width="3" height="34" rx="1.5" fill="#fff" opacity=".28" />
        {kg ? <text x="20" y={kg.length > 2 ? 35 : 36} textAnchor="middle" fontSize={kg.length > 2 ? 10 : 12} fontWeight="700" fill="#fff" fontFamily="Inter, system-ui, sans-serif">{kg}</text> : null}
      </svg>
    </span>
  )
}

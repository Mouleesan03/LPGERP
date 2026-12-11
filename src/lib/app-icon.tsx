import { ImageResponse } from 'next/og'

/** The HertsGas flame as a PNG, for phone home screens (iOS and Android need PNG, not SVG). */
export function appIcon(size: number, padded = false) {
  const inner = padded ? Math.round(size * 0.8) : size // Android "maskable" icons get cropped to a circle
  return new ImageResponse(
    (
      <div style={{ width: size, height: size, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#C2410C' }}>
        <div style={{ width: inner, height: inner, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'linear-gradient(180deg,#EA580C,#C2410C)' }}>
          <svg width={inner * 0.62} height={inner * 0.62} viewBox="0 0 64 64">
            <path d="M32 6c3.4 13.4 16.6 20 16.6 36.6a16.6 16.6 0 0 1-33.2 0c0-10 6.6-13.2 6.6-23.2 6.6 3.2 10 10 10 16.6" fill="none" stroke="#fff" strokeWidth="5.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
      </div>
    ),
    { width: size, height: size },
  )
}

import type { Metadata, Viewport } from 'next'
import { Inter } from 'next/font/google'
import './globals.css'

const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' })

export const metadata: Metadata = {
  title: { default: 'HertsGas Operations', template: '%s · HertsGas' },
  description: 'Orders, deliveries and collections for HertsGas',
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: 'HertsGas', statusBarStyle: 'default' },
}

export const viewport: Viewport = {
  themeColor: '#F4F4F5',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en-GB" className={inter.variable}>
      <body className="font-sans">{children}</body>
    </html>
  )
}

import type { MetadataRoute } from 'next'

/** Lets the app be installed on Android and iPhone: own icon, opens full screen like a normal app. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'HertsGas',
    short_name: 'HertsGas',
    description: 'HertsGas orders and deliveries',
    id: '/',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#F4F4F5',
    theme_color: '#C2410C',
    lang: 'en-GB',
    icons: [
      { src: '/pwa-icon/192', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/pwa-icon/512', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/pwa-icon/maskable', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}

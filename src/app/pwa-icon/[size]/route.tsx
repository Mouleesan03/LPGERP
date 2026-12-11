import { appIcon } from '@/lib/app-icon'

/** /pwa-icon/192, /pwa-icon/512, /pwa-icon/maskable for the web app manifest. */
export async function GET(_req: Request, { params }: { params: Promise<{ size: string }> }) {
  const { size } = await params
  const res = size === 'maskable' ? appIcon(512, true) : appIcon(size === '192' ? 192 : 512)
  res.headers.set('Cache-Control', 'public, max-age=604800, immutable')
  return res
}

// HertsGas driver app: keeps the last loaded job list so it still opens with no signal.
const CACHE = 'hg-driver-v1'
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))
self.addEventListener('fetch', (e) => {
  const req = e.request
  if (req.method !== 'GET' || req.mode !== 'navigate') return
  const url = new URL(req.url)
  if (url.origin !== location.origin || !['/', '/driver'].includes(url.pathname)) return
  // The home-screen icon opens '/': with no signal, show the driver's saved jobs if there are any.
  if (url.pathname === '/') {
    e.respondWith(fetch(req).catch(async () => (await caches.match('/driver')) || Response.error()))
    return
  }
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok && !res.redirected) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)) }
        return res
      })
      .catch(() => caches.match(req).then((hit) => hit || new Response('<h1 style="font-family:sans-serif;padding:24px">No signal. Your jobs will show when you are back online.</h1>', { headers: { 'Content-Type': 'text/html' } }))),
  )
})

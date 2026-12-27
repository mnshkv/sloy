/* global build */
// Only cache known local application assets. Never cache user documents or requests to other origins.
const base = self.registration.scope
const prefix = 'sloy-' + new URL(base).pathname + '-'
const name = prefix + build.hash
const assets = build.files.map(
  file => new URL(file.split('/').map(encodeURIComponent).join('/'), base).href,
)
const index = new URL('index.html', base).href
self.addEventListener('install', event => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(name)
      try {
        await cache.addAll(assets.map(url => new Request(url, { cache: 'reload' })))
      } catch (err) {
        await caches.delete(name)
        throw err
      }
    })(),
  )
})
self.addEventListener('message', e => {
  if (e.data === 'activate') e.waitUntil(self.skipWaiting())
  if (e.data === 'claim') e.waitUntil(self.clients.claim())
})
self.addEventListener('activate', event => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys()
      await Promise.all(
        keys.filter(key => key.startsWith(prefix) && key !== name).map(key => caches.delete(key)),
      )
      await self.clients.claim()
    })(),
  )
})
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return
  const url = new URL(event.request.url)
  url.search = ''
  url.hash = ''
  const path = url.href === base ? index : url.href
  if (!assets.includes(path)) return
  event.respondWith(
    (async () => {
      const cached = await (await caches.open(name)).match(path)
      return cached || fetch(event.request)
    })(),
  )
})

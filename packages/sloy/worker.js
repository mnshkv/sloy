/* global build, retryModule */
// Only cache known local application assets. Never cache user documents or requests to other origins.
const base = self.registration.scope
const prefix = 'sloy-' + new URL(base).pathname + '-'
const name = prefix + build.hash
const assets = new Map(
  build.files.map((file, i) => [
    new URL(file.split('/').map(encodeURIComponent).join('/'), base).href,
    build.integrity[i],
  ]),
)
// During a rolling deployment a stale copy of app.wasm (or an HTML fallback
// for a missing asset) can return HTTP 200. Never mix two app shells.
const request = url =>
  new Request(url, { cache: 'reload', mode: 'same-origin', integrity: assets.get(url) })
const index = new URL('index.html', base).href
const recoveryScript = new URL('.sloy-retry.js', base).href
// The app's styles and fonts may be unavailable along with index.html.
const recoveryPage = `<!doctype html><html lang="ru"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark"><title>Загрузка приложения</title>
<style>
body{font:1rem/1.5 system-ui,sans-serif;margin:0 auto;padding:12vh 24px 24px;max-width:25rem;overflow-wrap:anywhere}
h1{font-size:1.65rem;line-height:1.2;letter-spacing:-.025em}
a{display:inline-block;font-weight:600;background:CanvasText;color:Canvas;border:1px solid CanvasText;border-radius:2rem;padding:11px 22px;text-decoration:none}
a:focus-visible{outline:3px solid Highlight;outline-offset:4px}
</style><body><main><h1>Не удалось загрузить приложение</h1>
<p>Проверьте соединение и попробуйте ещё раз.</p><a id="retry" href="">Повторить</a>
</main><script type="module" src="./.sloy-retry.js"></script></body></html>`
self.addEventListener('install', event => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(name)
      try {
        await cache.addAll(Array.from(assets.keys(), request))
      } catch (err) {
        await caches.delete(name)
        throw err
      }
    })(),
  )
})
let accepted = false
self.addEventListener('message', e => {
  if (e.data === 'activate') {
    // An update accepted in the guide must also claim that window if the
    // previous version's cache has already been evicted.
    accepted = true
    e.waitUntil(self.skipWaiting())
  }
  if (e.data === 'claim') e.waitUntil(self.clients.claim())
})
self.addEventListener('activate', event => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys()
      // A scope below /-other/ also starts with the root app's "sloy-/-".
      // Only remove this exact scope's old build IDs.
      const previous = keys.filter(
        key => key !== name && key.startsWith(prefix) && /^[a-f0-9]{16}$/.test(key.slice(prefix.length)),
      )
      await Promise.all(previous.map(key => caches.delete(key)))
      // A first install can overlap navigation from the guide to the app.
      // Claiming a provisional WebKit client can leave the committed page
      // without a controller. The mounted app requests its own first claim.
      if (accepted || previous.length) await self.clients.claim()
    })(),
  )
})
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return
  // A first-party module works even with a script-src 'self' policy.
  // The link still reloads the page if scripting is unavailable.
  if (event.request.destination === 'script' && event.request.url === recoveryScript) {
    const bind = `
      const link = document.getElementById('retry')
      link?.addEventListener('click', event => {
        event.preventDefault()
        retryLaunch(link)
      })`
    event.respondWith(
      new Response(retryModule + '\n' + bind, {
        headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' },
      }),
    )
    return
  }
  const url = new URL(event.request.url)
  url.search = ''
  url.hash = ''
  const path = url.href === base ? index : url.href
  if (!assets.has(path)) return
  event.respondWith(
    (async () => {
      // Recover an evicted entry only from the active build. In particular
      // an old tab may still need app.wasm after a new release went live.
      const cache = await caches.open(name).catch(() => null)
      const cached = await cache?.match(path).catch(() => null)
      if (cached) return cached
      let response
      try {
        response = await fetch(request(path))
      } catch {
        // The entry document may itself have been evicted. Allow manual
        // recovery without clearing the origin's saved application data.
        const navigation = path === index && event.request.mode === 'navigate'
        return new Response(navigation ? recoveryPage : 'Sloy build unavailable', {
          status: 503,
          headers: {
            'Content-Type': (navigation ? 'text/html' : 'text/plain') + '; charset=utf-8',
            'Cache-Control': 'no-store',
          },
        })
      }
      if (cache && response.ok) {
        // If the browser denies cache writes, keep serving the verified
        // network response. Do not retain query parameters or user headers.
        await cache.put(path, response.clone()).catch(() => {})
      }
      return response
    })(),
  )
})

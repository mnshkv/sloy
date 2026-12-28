// @ts-check
// Standalone ES module. The worker also serves it when index.html is missing.
// A failed mount has no release watcher. Reloading the old controller
// forever cannot repair an evicted file once the server has moved on.
// Only an explicit retry of this failed window may request activation.
/** @param {HTMLButtonElement | HTMLAnchorElement} button */
export async function retryLaunch(button) {
  if (button.hasAttribute('aria-busy')) return
  if (button instanceof HTMLButtonElement) button.disabled = true
  button.setAttribute('aria-busy', 'true')
  button.textContent = 'Проверяем обновление…'
  const stop = new AbortController()
  const { signal } = stop
  const reload = () => {
    if (signal.aborted) return
    stop.abort()
    clearTimeout(timeout)
    if (button.isConnected) location.reload()
  }
  // An unreachable update server must not block a local retry.
  const timeout = window.setTimeout(reload, 5000)
  try {
    const sw = navigator.serviceWorker
    const url = new URL('./sw.js', document.baseURI)
    if (sw?.controller?.scriptURL !== url.href) return reload()
    const registration = await sw.getRegistration()
    if (!registration || registration.scope !== new URL('./', url).href) return reload()
    if (!registration.waiting && !registration.installing && navigator.onLine) await registration.update()
    const next = registration.waiting ?? registration.installing
    if (signal.aborted || !next || next.scriptURL !== url.href) return reload()
    const activate = () => {
      if (!button.isConnected || next.state === 'redundant') return reload()
      if (next.state === 'installed') next.postMessage('activate')
    }
    sw.addEventListener('controllerchange', reload, { signal })
    next.addEventListener('statechange', activate, { signal })
    activate()
  } catch {
    reload()
  }
}

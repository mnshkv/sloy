/** Only installed, standalone windows may mount an app. Fullscreen tabs and
 * an installed app's ordinary browser tabs still get the installation guide. */
export function standalone() {
  return (
    matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  )
}

export async function requireStandalone(
  app: () => Promise<void>,
  browser: () => Promise<void>,
  signal?: AbortSignal,
) {
  const mode = matchMedia('(display-mode: standalone)')
  const initial = standalone()
  mode.addEventListener(
    'change',
    () => {
      if (standalone() !== initial) location.reload()
    },
    { signal },
  )
  if (initial) await app()
  else await browser()
}

/** The fingerprint is injected by @sloy/ui/offline after a production build. */
export function buildId() {
  return document.querySelector<HTMLMetaElement>('meta[name="sloy-build"]')?.content
}
export type ReleaseOptions = {
  beforeReload?: () => Promise<void> | void
  /** Cache the shell for a future launch without claiming the installer tab. */
  installer?: boolean
  /** By default wait until all modal drafts have closed. Settings can opt in. */
  allowInDialog?: (dialog: HTMLDialogElement) => boolean
  onAvailable: (apply: () => Promise<void>) => void
  onError?: (error: unknown) => void
}

/** Install a scoped, versioned app shell where supported. In a non-secure
 * context the same API can notify a resumed Home Screen app about fresh files.
 * A new build never reloads the app mid-edit without a save barrier. */
export async function watchReleases(options: ReleaseOptions) {
  const current = buildId()
  const stop = new AbortController(),
    { signal } = stop
  const canCache = isSecureContext && 'serviceWorker' in navigator
  let registration: ServiceWorkerRegistration | undefined
  let available = false,
    applying = false,
    reloading = false
  let deferred: HTMLDialogElement | undefined
  const blocker = () =>
    Array.from(document.querySelectorAll<HTMLDialogElement>('dialog[open]')).find(
      dialog => !options.allowInDialog?.(dialog),
    )
  // A dialog can open during an asynchronous save or worker activation.
  // A second press after dismissal must remain possible.
  const postpone = () => {
    const dialog = blocker()
    if (!dialog) return false
    reloading = applying = false
    if (deferred !== dialog) {
      deferred = dialog
      dialog.addEventListener(
        'close',
        () => {
          if (dialog !== deferred) return
          deferred = undefined
          announce()
        },
        { once: true, signal },
      )
    }
    return true
  }
  const reload = async () => {
    if (reloading) return
    reloading = true
    try {
      await options.beforeReload?.()
      if (!signal.aborted && !postpone()) location.reload()
    } catch (error) {
      reloading = false
      applying = false
      throw error
    }
  }
  const apply = async () => {
    if (applying || signal.aborted || postpone()) return
    applying = true
    try {
      const worker = registration?.waiting
      if (worker) {
        await options.beforeReload?.()
        if (!signal.aborted && !postpone()) worker.postMessage('activate')
      } else await reload()
    } catch (error) {
      applying = false
      throw error
    }
  }
  const announce = () => {
    if (signal.aborted || applying) return
    available = true
    if (!postpone()) {
      deferred = undefined
      options.onAvailable(apply)
    }
  }
  const check = async () => {
    if (signal.aborted || !current) return 'unsupported' as const
    if (available) {
      announce()
      return 'available' as const
    }
    if (registration) {
      await registration.update()
      if (registration.waiting && registration.active && !available) announce()
      if (available) return 'available' as const
      return registration.installing ? ('installing' as const) : ('current' as const)
    }
    const res = await fetch('./release.json', { cache: 'no-store', signal })
    if (!res.ok) throw new Error('Unable to check the installed build')
    const { hash } = await res.json()
    if (hash && current !== hash) {
      announce()
      return 'available' as const
    }
    return 'current' as const
  }
  const warn = (error: unknown) => {
    if (!signal.aborted) options.onError?.(error)
  }
  if (current && canCache) {
    const sw = navigator.serviceWorker
    let controller = sw.controller
    sw.addEventListener(
      'controllerchange',
      () => {
        const previous = controller
        controller = sw.controller
        if (!controller || controller === previous) return
        // Another window might have accepted the update. Keep this editor open
        // until its own user has chosen to reload as well.
        if (applying) void reload().catch(warn)
        else if (previous) announce()
      },
      { signal },
    )
    try {
      registration = await sw.register('./sw.js', { updateViaCache: 'none' })
      // Wait for a mounted client to request first control. The installer
      // may disappear while a Home Screen navigation is still committing.
      if (!options.installer && !sw.controller) {
        let claimed: ServiceWorker | null = null
        const claim = (worker: ServiceWorker | null) => {
          if (signal.aborted || sw.controller || !worker || worker === claimed) return
          if (worker.state === 'activated') {
            worker.postMessage('claim')
            claimed = worker
          } else if (worker.state === 'activating') {
            worker.addEventListener('statechange', () => claim(worker), { once: true, signal })
          }
        }
        // A navigation can already have a registration before ready resolves.
        // Wait for activation, not just installation, before messaging it.
        claim(registration.active)
        void sw.ready.then(ready => claim(ready.active)).catch(warn)
      }
      const follow = () => {
        const worker = registration?.installing
        const replaces = !!registration?.active
        worker?.addEventListener(
          'statechange',
          () => {
            if (worker.state === 'installed' && replaces && !available) announce()
            if (worker.state === 'redundant' && !registration?.active)
              warn(new Error('Не удалось сохранить приложение для работы без сети.'))
          },
          { signal },
        )
      }
      if (registration.waiting && registration.active) announce()
      follow()
      registration.addEventListener('updatefound', follow, { signal })
    } catch (error) {
      warn(error)
    }
  }
  let lastCheck = 0
  const resume = () => {
    if (document.hidden || !navigator.onLine || Date.now() - lastCheck < 60000) return
    lastCheck = Date.now()
    // A laptop hosting an HTTP app might be asleep. Background checks are
    // best-effort. Explicit checks report a network error to the caller.
    void check().catch(() => {})
  }
  if (current) {
    document.addEventListener('visibilitychange', resume, { signal })
    window.addEventListener('online', resume, { signal })
    window.addEventListener(
      'pageshow',
      event => {
        if (event.persisted) resume()
      },
      { signal },
    )
  }
  return { check, apply, dispose: () => stop.abort() }
}

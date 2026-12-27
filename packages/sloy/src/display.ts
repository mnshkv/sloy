export type DisplaySettings = Readonly<{
  dark: boolean
  moreContrast: boolean
  reducedMotion: boolean
  saveData: boolean
  meshEnabled: boolean
}>

// Shared by the base runtime and the optional renderer. Importing the runtime
// neither loads WebGL nor installs any media or network listeners.
let meshEnabled = false
let observers: Set<() => void> | undefined
export function setMeshEnabled(value: boolean) {
  if (meshEnabled === value) return
  meshEnabled = value
  observers?.forEach(schedule => schedule())
}

/** Emit a snapshot after the app has committed its current update. A media
 * change can invalidate several queries, but only distinct values reach Wasm. */
export function watchDisplay(send: (settings: DisplaySettings) => void) {
  const dark = matchMedia('(prefers-color-scheme: dark)')
  const contrast = matchMedia('(prefers-contrast: more)')
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  const connection = (navigator as Navigator & { connection?: EventTarget & { saveData?: boolean } })
    .connection
  const controller = new AbortController()
  const { signal } = controller
  let queued = false
  let last: DisplaySettings | undefined
  function deliver() {
    queued = false
    if (signal.aborted) return
    const next: DisplaySettings = {
      dark: dark.matches,
      moreContrast: contrast.matches,
      reducedMotion: motion.matches,
      saveData: !!connection?.saveData,
      meshEnabled,
    }
    if (
      last &&
      last.dark === next.dark &&
      last.moreContrast === next.moreContrast &&
      last.reducedMotion === next.reducedMotion &&
      last.saveData === next.saveData &&
      last.meshEnabled === next.meshEnabled
    )
      return
    last = Object.freeze(next)
    send(last)
  }
  function schedule() {
    if (queued) return
    queued = true
    queueMicrotask(deliver)
  }
  for (const source of [dark, contrast, motion, connection])
    source?.addEventListener('change', schedule, { signal })
  window.addEventListener('pageshow', schedule, { signal })
  observers ??= new Set()
  observers.add(schedule)
  schedule()
  return () => {
    observers?.delete(schedule)
    controller.abort()
  }
}

/** Platform commands have an explicit result. There are no permission
 * prompts on mount and sharing never silently becomes a clipboard write. */
export type ShareContent = { title?: string; text: string; url?: string }
export type PlatformRequest =
  { share: ShareContent } | { copyText: string } | { setBadge: number } | 'keepScreenAwake'
export type PlatformError = 'unavailable' | 'denied' | 'cancelled' | 'invalidData' | 'busy' | 'failed'

// Never reacquire automatically. A late grant after cancellation must be
// released even if the same screen has since been opened again.
function holdScreen(signal: AbortSignal): Promise<PlatformError | null> {
  if (signal.aborted) return Promise.resolve('cancelled')
  if (document.hidden || typeof navigator.wakeLock?.request !== 'function')
    return Promise.resolve('unavailable')
  const events = new AbortController()
  const options = { signal: events.signal }
  let lock: WakeLockSentinel | undefined
  const release = (value: WakeLockSentinel) => {
    if (!value.released) void value.release().catch(() => {})
  }
  return new Promise<PlatformError | null>((resolve, reject) => {
    const end = () => resolve(null)
    const hidden = () => {
      if (document.hidden) end()
    }
    signal.addEventListener('abort', () => resolve('cancelled'), options)
    window.addEventListener('pagehide', end, options)
    document.addEventListener('visibilitychange', hidden, options)
    navigator.wakeLock.request('screen').then(value => {
      if (events.signal.aborted) return release(value)
      lock = value
      if (lock.released) end()
      else lock.addEventListener('release', end, options)
    }, reject)
  }).finally(() => {
    events.abort()
    if (lock) release(lock)
  })
}

/** Call directly from a user action for share and copy. A screen lock
 * requires an AbortSignal and resolves on release, rather than acquisition. */
export async function requestPlatform(
  request: PlatformRequest,
  signal?: AbortSignal,
): Promise<PlatformError | null> {
  if (!globalThis.isSecureContext || typeof navigator === 'undefined') return 'unavailable'
  try {
    if (request === 'keepScreenAwake') return signal ? await holdScreen(signal) : 'invalidData'
    if ('share' in request) {
      if (typeof navigator.share !== 'function') return 'unavailable'
      const { title, text, url } = request.share
      if (!title && !text && !url) return 'invalidData'
      const data: ShareData = { text }
      if (title) data.title = title
      if (url !== undefined) {
        if (!url.trim()) return 'invalidData'
        const target = new URL(url, document.baseURI)
        if (!['https:', 'http:'].includes(target.protocol) || target.username || target.password)
          return 'invalidData'
        data.url = target.href
      }
      if (typeof navigator.canShare === 'function' && !navigator.canShare(data)) return 'invalidData'
      await navigator.share(data)
    } else if ('copyText' in request) {
      if (typeof navigator.clipboard?.writeText !== 'function') return 'unavailable'
      await navigator.clipboard.writeText(request.copyText)
    } else {
      const count = request.setBadge
      if (!Number.isSafeInteger(count) || count < 0 || count > 0xffffffff) return 'invalidData'
      if (count === 0 && typeof navigator.clearAppBadge === 'function') await navigator.clearAppBadge()
      else if (typeof navigator.setAppBadge === 'function') await navigator.setAppBadge(count)
      else return 'unavailable'
    }
    return null
  } catch (error) {
    return platformError(error)
  }
}

export function platformError(error: unknown): PlatformError {
  switch ((error as { name?: string } | null)?.name) {
    case 'AbortError':
      return 'cancelled'
    case 'NotAllowedError':
    case 'SecurityError':
      return 'denied'
    case 'InvalidStateError':
      return 'busy'
    case 'NotSupportedError':
      return 'unavailable'
    case 'TypeError':
    case 'SyntaxError':
      return 'invalidData'
    default:
      return 'failed'
  }
}

import { iframeOrigin } from './frame.js'
import { HOST_MESSAGE_BYTES } from './host-channel.js'
import type { BackResult } from './scene.js'
import { failure, type Route } from './session.js'
import type { Appearance } from './style.js'

/** Host-side options for embedding a Sloy mini app in a browser iframe. */
export type MiniAppHostOptions = {
  iframe: HTMLIFrameElement
  /** Exact origin that serves the mini app. */
  origin: string
  appId: string
  scope: string
  appearance?: Appearance
  route?: Route
  /** Timeout for init/ready and native commands in milliseconds; 0 disables it. Defaults to 15000. */
  timeout?: number
  onNavigation?: (canGoBack: boolean) => void
  onError?: (code: string) => void
}
export type MiniAppHost = {
  readonly ready: Promise<void>
  readonly canGoBack: boolean
  setAppearance(appearance: Appearance): Promise<void>
  back(): Promise<BackResult>
  suspend(): Promise<void>
  resume(): Promise<void>
  flush(): Promise<void>
  retry(): Promise<void>
  close(): Promise<'closed' | 'blocked'>
  dispose(): void
}

const identifier = /^[a-zA-Z0-9_.:-]{1,96}$/
const appearance = (value: unknown): value is Appearance =>
  value === 'system' || value === 'light' || value === 'dark'

function route(value: unknown): value is Route {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const entry = value as Route
  return (
    Object.keys(entry).every(key => key === 'name' || key === 'id') &&
    typeof entry.name === 'string' &&
    identifier.test(entry.name) &&
    (entry.id === undefined || (typeof entry.id === 'string' && identifier.test(entry.id)))
  )
}

/** The parent half of protocol v1 over postMessage for web hosts and iframes. */
export function createMiniAppHost(options: MiniAppHostOptions): MiniAppHost {
  const origin = iframeOrigin(options.origin)
  if (!identifier.test(options.appId) || !identifier.test(options.scope)) throw failure('invalid_message')
  if (options.route !== undefined && !route(options.route)) throw failure('invalid_message')
  const timeout = options.timeout ?? 15000
  if (!Number.isFinite(timeout) || timeout < 0) throw failure('invalid_message')
  let mode: Appearance = options.appearance ?? 'system'
  if (!appearance(mode)) throw failure('invalid_message')
  let sid = ''
  let initialized = false
  let started = false
  let disposed = false
  let failed = false
  let nextId = 0
  let back = false
  let pending:
    | {
        id: number
        resolve: (value: unknown) => void
        reject: (reason: unknown) => void
        timer?: number
      }
    | undefined
  let readyTimer: number | undefined
  let settled = false
  let resolveReady!: () => void
  let rejectReady!: (reason: unknown) => void
  const ready = new Promise<void>((resolve, reject) => {
    resolveReady = resolve
    rejectReady = reject
  })
  const clearReadyTimer = () => {
    if (readyTimer !== undefined) clearTimeout(readyTimer)
    readyTimer = undefined
  }
  const abortError = () => Object.assign(new Error('aborted'), { name: 'AbortError' })
  if (timeout > 0)
    readyTimer = window.setTimeout(() => {
      if (settled || disposed) return
      settled = true
      failed = true
      clearReadyTimer()
      const error = failure('host_timeout')
      options.onError?.('host_timeout')
      rejectReady(error)
    }, timeout)

  const send = (message: Record<string, unknown>) => {
    const target = options.iframe.contentWindow
    if (!target) throw failure('host_timeout')
    target.postMessage(JSON.stringify({ v: 1, sid, ...message }), origin)
  }
  const bytes = (value: string) => new TextEncoder().encode(value).length
  const onMessage = (event: MessageEvent) => {
    if (disposed || event.source !== options.iframe.contentWindow || event.origin !== origin) return
    if (typeof event.data !== 'string') return
    if (bytes(event.data) > HOST_MESSAGE_BYTES) {
      options.onError?.('invalid_message')
      return
    }
    let data: Record<string, unknown>
    try {
      const parsed: unknown = JSON.parse(event.data)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return
      data = parsed as Record<string, unknown>
    } catch {
      return
    }
    if (data.v !== 1) return
    if (failed) return
    if (data.type === 'hello') {
      if (initialized || typeof data.sid !== 'string' || !identifier.test(data.sid)) return
      sid = data.sid
      initialized = true
      try {
        send({
          type: 'init',
          appId: options.appId,
          scope: options.scope,
          appearance: mode,
          ...(options.route ? { route: options.route } : {}),
        })
      } catch (error) {
        failed = true
        options.onError?.((error as { code?: string }).code ?? 'invalid_message')
        if (!settled) {
          settled = true
          clearReadyTimer()
          rejectReady(error)
        }
      }
      return
    }
    if (!initialized || data.sid !== sid) return
    if (data.type === 'ready') {
      if (typeof data.canGoBack !== 'boolean' || started) return
      started = true
      back = data.canGoBack
      if (!settled) {
        settled = true
        clearReadyTimer()
        resolveReady()
      }
      return
    }
    if (data.type === 'navigation') {
      if (typeof data.canGoBack !== 'boolean') return
      if (back !== data.canGoBack) {
        back = data.canGoBack
        options.onNavigation?.(back)
      }
      return
    }
    if (data.type === 'result' || data.type === 'error') {
      const id = typeof data.id === 'number' ? data.id : undefined
      if (data.type === 'error') {
        const code = typeof data.code === 'string' ? data.code : 'invalid_message'
        if (pending && pending.id === id) {
          const ticket = pending
          pending = undefined
          if (ticket.timer !== undefined) clearTimeout(ticket.timer)
          options.onError?.(code)
          ticket.reject(failure(code))
          return
        }
        if (!started && !settled) {
          failed = true
          settled = true
          clearReadyTimer()
          options.onError?.(code)
          rejectReady(failure(code))
        }
        return
      }
      if (!pending || pending.id !== id) return
      const ticket = pending
      pending = undefined
      if (ticket.timer !== undefined) clearTimeout(ticket.timer)
      ticket.resolve(data.value)
    }
  }
  window.addEventListener('message', onMessage)

  const command = <T>(type: string, extra: Record<string, unknown> = {}) => {
    if (disposed) return Promise.reject(abortError())
    if (!started) return Promise.reject(failure('busy'))
    if (pending) return Promise.reject(failure('busy'))
    const id = ++nextId
    return new Promise<T>((resolve, reject) => {
      const ticket = {
        id,
        resolve: resolve as (value: unknown) => void,
        reject,
        timer: undefined as number | undefined,
      }
      if (timeout > 0)
        ticket.timer = window.setTimeout(() => {
          if (pending?.id !== id) return
          pending = undefined
          options.onError?.('host_timeout')
          reject(failure('host_timeout'))
        }, timeout)
      pending = ticket
      try {
        send({ type, id, ...extra })
      } catch (error) {
        pending = undefined
        if (ticket.timer !== undefined) clearTimeout(ticket.timer)
        reject(error)
      }
    })
  }

  return {
    ready,
    get canGoBack() {
      return back
    },
    setAppearance(next) {
      if (!appearance(next)) return Promise.reject(failure('invalid_message'))
      const previous = mode
      mode = next
      return command<void>('setAppearance', { appearance: next }).catch(error => {
        mode = previous
        throw error
      })
    },
    back: () => command<BackResult>('back'),
    suspend: () => command<void>('suspend'),
    resume: () => command<void>('resume'),
    flush: () => command<void>('flush'),
    retry: () => command<void>('retry'),
    close: () => command<'closed' | 'blocked'>('close'),
    dispose() {
      if (disposed) return
      disposed = true
      window.removeEventListener('message', onMessage)
      clearReadyTimer()
      if (!settled) {
        settled = true
        rejectReady(abortError())
      }
      if (pending) {
        const ticket = pending
        pending = undefined
        if (ticket.timer !== undefined) clearTimeout(ticket.timer)
        ticket.reject(abortError())
      }
    },
  }
}

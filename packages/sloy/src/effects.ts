import type { createScene } from './scene.js'
import type { ModuleSource } from './bridge.js'
import type { EditorFactory, EditorOptions } from './editor-model.js'
import type { Records } from './record-db.js'
import { mountRecordHost, type HostDriver, type RecordSceneOptions } from './record-host.js'
import type { requestPlatform, PlatformRequest, PlatformError } from './platform.js'
import { watchDisplay, type DisplaySettings } from './display.js'
import type { PhotoPicker, PhotoResult, PhotoSource } from './photos.js'
import { toast } from './surfaces.js'
import { announcer, type Announcement } from './announcements.js'

type Environment = { online: boolean; visible: boolean }
type HttpRequest = {
  url: string
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  headers?: [string, string][]
  body?: string
  timeout: number
}
type Failure = 'timeout' | 'network' | 'invalidRequest' | 'tooLarge' | { status: number }
type Completion =
  | { photo: PhotoResult }
  | { platform: PlatformError | null }
  | 'elapsed'
  | { text: string }
  | { failed: Failure }
type Event<R> =
  | { display: [number, DisplaySettings] }
  | { launch: [Records<R>, Environment] }
  | { environment: Environment }
  | { resolve: [number, Completion] }
type Command =
  | { platform: [number, PlatformRequest] }
  | { pickPhoto: [number, string, PhotoSource] }
  | { releasePhoto: string }
  | { watchDisplay: number }
  | { fetch: [number, HttpRequest] }
  | { after: [number, number] }
  | { cancel: number }
  | { toast: string }
  | { announce: Announcement }

// Bound decoded bytes too. A compressed or chunked response has no reliable
// Content-Length and the result must also fit into a single Wasm message.
const maxResponseBytes = 4 * 1024 * 1024
async function execute(input: HttpRequest, signal: AbortSignal): Promise<Completion> {
  let request: Request
  try {
    const url = new URL(input.url, document.baseURI)
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password)
      return { failed: 'invalidRequest' }
    request = new Request(url, {
      method: input.method,
      headers: input.headers,
      body: input.body,
      signal,
    })
  } catch {
    return { failed: 'invalidRequest' }
  }
  try {
    const response = await fetch(request)
    if (!response.ok) {
      void response.body?.cancel().catch(() => {})
      return { failed: { status: response.status } }
    }
    if (!response.body) return { text: '' }
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let size = 0
    let text = ''
    for (;;) {
      const { value, done } = await reader.read()
      if (done) return { text: text + decoder.decode() }
      size += value.byteLength
      if (size > maxResponseBytes) {
        void reader.cancel().catch(() => {})
        return { failed: 'tooLarge' }
      }
      text += decoder.decode(value, { stream: true })
    }
  } catch {
    return { failed: 'network' }
  }
}

// Compact hosts share the complete HTTP/IDB lifecycle but have no picker
// or platform integration. Keep these type-only to avoid pulling both in.
type Services = { picker: typeof PhotoPicker; platform: typeof requestPlatform }
export function effects<R>(
  send: (event: Event<R>) => void,
  services?: Services,
  root: HTMLElement = document.body,
): HostDriver<Event<R>, R, Command> {
  const pending = new Map<number, () => void>()
  let photos: PhotoPicker | undefined
  const notices = new AbortController()
  let feedback: ReturnType<typeof announcer> | undefined
  let hidden = false,
    suspended = false
  const environment = () => ({
    online: navigator.onLine,
    visible: !hidden && !document.hidden && !suspended,
  })
  let current = environment()
  const update = () => {
    const next = environment()
    if (current.online === next.online && current.visible === next.visible) return
    current = next
    if (!next.visible) feedback?.clear()
    send({ environment: next })
  }
  const hide = () => {
    hidden = true
    update()
  }
  const show = () => {
    hidden = false
    update()
  }
  const cancel = (id: number) => {
    const stop = pending.get(id)
    pending.delete(id)
    stop?.()
  }
  const resolve = (id: number, result: Completion) => {
    // Some transports complete an already aborted request. Never deliver it.
    if (pending.delete(id)) send({ resolve: [id, result] })
  }
  const unavailable = (id: number, result: Completion) => {
    // As with real completions, a same-turn cancel or dispose wins. Never
    // dispatch synchronously into a Wasm update still applying its commands.
    pending.set(id, () => {})
    queueMicrotask(() => resolve(id, result))
  }
  const start = (id: number, input: HttpRequest) => {
    const controller = new AbortController()
    const timeout = window.setTimeout(() => {
      controller.abort()
      resolve(id, { failed: 'timeout' })
    }, input.timeout)
    pending.set(id, () => {
      clearTimeout(timeout)
      controller.abort()
    })
    void execute(input, controller.signal).then(result => {
      clearTimeout(timeout)
      resolve(id, result)
    })
  }
  return {
    initial({ rows }) {
      window.addEventListener('online', update)
      window.addEventListener('offline', update)
      window.addEventListener('pagehide', hide)
      window.addEventListener('pageshow', show)
      document.addEventListener('visibilitychange', update)
      return { launch: [rows, current] }
    },
    setSuspended(value) {
      suspended = value
      update()
    },
    run(commands) {
      for (const command of commands) {
        if ('cancel' in command) cancel(command.cancel)
        else if ('fetch' in command) start(...command.fetch)
        else if ('releasePhoto' in command) photos?.release(command.releasePhoto)
        else if ('watchDisplay' in command) {
          const id = command.watchDisplay
          pending.set(
            id,
            watchDisplay(value => send({ display: [id, value] })),
          )
        } else if ('pickPhoto' in command) {
          const [id, key, source] = command.pickPhoto
          if (!services) {
            unavailable(id, { photo: { Err: 'unavailable' } })
            continue
          }
          const controller = new AbortController()
          pending.set(id, () => controller.abort())
          photos ??= new services.picker()
          void photos.pick(key, source, controller.signal).then(photo => resolve(id, { photo }))
        } else if ('platform' in command) {
          const [id, input] = command.platform
          if (!services) {
            unavailable(id, { platform: 'unavailable' })
            continue
          }
          // Do not await other work before invoking a gesture-gated API.
          // A system sheet cannot be dismissed by JS. Cancellation discards its result.
          const controller = input === 'keepScreenAwake' ? new AbortController() : undefined
          pending.set(id, () => controller?.abort())
          void services.platform(input, controller?.signal).then(platform => resolve(id, { platform }))
        } else if ('after' in command) {
          const [id, ms] = command.after
          const timer = window.setTimeout(() => resolve(id, 'elapsed'), ms)
          pending.set(id, () => clearTimeout(timer))
        } else if ('announce' in command) {
          if (current.visible && !notices.signal.aborted) {
            feedback ??= announcer(root)
            feedback.send(command.announce)
          }
        } else toast(command.toast, undefined, 3400, notices.signal)
      }
    },
    dispose() {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
      window.removeEventListener('pagehide', hide)
      window.removeEventListener('pageshow', show)
      document.removeEventListener('visibilitychange', update)
      for (const id of pending.keys()) cancel(id)
      photos?.dispose()
      feedback?.clear()
      notices.abort()
    },
  }
}

export function mountDataHost<M, R>(
  root: HTMLElement,
  source: ModuleSource,
  options: RecordSceneOptions,
  create: typeof createScene,
  services?: Services,
  makeEditor?: (options: EditorOptions) => EditorFactory,
) {
  return mountRecordHost<M, R, Event<R>, Command>(
    root,
    source,
    options,
    send => effects<R>(send, services, root),
    create,
    makeEditor,
  )
}

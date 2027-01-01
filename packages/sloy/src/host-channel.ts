import { keyId } from './dom.js'
import { failure, type AppSession, type Channel, type Context, type Route } from './session.js'
import type { Appearance } from './style.js'

export interface Transport {
  send(json: string): void
  subscribe(receive: (json: string) => void): () => void
}
export const HOST_INIT_TIMEOUT = 3000
export const HOST_MESSAGE_BYTES = 8192
type AndroidPort = {
  postMessage: (value: string) => void
  onmessage?: ((event: MessageEvent) => void) | null
}
type PortWindow = Window & {
  sloyHost?: AndroidPort
  webkit?: { messageHandlers?: { sloyHost?: { postMessage: (value: string) => Promise<unknown> } } }
  sloyReceive?: (value: string) => void
}

/** Register only inside the owning main frame. A WebKit reply acknowledges
 * delivery. All commands, including init, use the separate string callback. */
export function webViewTransport(): Transport {
  const port = window as PortWindow
  return {
    send(json) {
      if (port.sloyHost) port.sloyHost.postMessage(json)
      else {
        const apple = port.webkit?.messageHandlers?.sloyHost
        if (!apple) throw failure('host_timeout')
        // A rejected delivery cannot authorize exit. Without init we time out.
        void Promise.resolve(apple.postMessage(json)).catch(() => {})
      }
    },
    subscribe(receive) {
      if (window.top !== window) throw failure('invalid_message')
      const android = port.sloyHost
      if (android) {
        const previous = android.onmessage
        const handler = (event: MessageEvent) => receive(event.data)
        android.onmessage = handler
        return () => {
          if (android.onmessage === handler) android.onmessage = previous ?? null
        }
      }
      if (!port.webkit?.messageHandlers?.sloyHost) throw failure('host_timeout')
      if ('sloyReceive' in port) throw failure('already_active')
      port.sloyReceive = receive
      return () => {
        if (port.sloyReceive === receive) delete port.sloyReceive
      }
    },
  }
}

type Fields = Record<string, unknown>
const object = (value: unknown): value is Fields =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const identifier = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-zA-Z0-9_.:-]{1,96}$/.test(value)
const mode = (value: unknown): value is Appearance =>
  value === 'system' || value === 'light' || value === 'dark'
const only = (data: Fields, ...keys: string[]) => Object.keys(data).every(key => keys.includes(key))
function route(value: unknown): value is Route {
  return (
    object(value) &&
    only(value, 'name', 'id') &&
    identifier(value.name) &&
    (value.id === undefined || identifier(value.id))
  )
}
function context(message: Fields): Context | undefined {
  const { appId, scope, appearance, route: entry } = message
  if (
    only(message, 'v', 'type', 'sid', 'appId', 'scope', 'appearance', 'route') &&
    identifier(appId) &&
    identifier(scope) &&
    mode(appearance) &&
    (entry === undefined || route(entry))
  )
    return { appId, scope, appearance, route: entry }
}
type Control = 'back' | 'close' | 'flush' | 'retry' | 'suspend' | 'resume' | 'setAppearance'
function command(
  message: Fields,
): message is Fields & { type: Control; id: number; appearance: Appearance } {
  const { type } = message
  if (type === 'setAppearance')
    return mode(message.appearance) && only(message, 'v', 'sid', 'type', 'id', 'appearance')
  return (
    (type === 'back' ||
      type === 'close' ||
      type === 'flush' ||
      type === 'retry' ||
      type === 'suspend' ||
      type === 'resume') &&
    only(message, 'v', 'sid', 'type', 'id')
  )
}
type Response = { type: 'result'; value: string } | { type: 'error'; code: string }
type Ticket = { id: number; key: string; reply?: Response }

/** v1 has one in-flight command and a single-entry replay cache. There is no
 * native traffic for a model update unless it changes Back ownership. */
export function nativeChannel(transport: Transport, options: { frames?: boolean } = {}): Channel {
  const sid = keyId()
  let subscribed = false,
    started = false,
    initialized = false,
    back = false
  let unsubscribe: (() => void) | undefined
  let current: Ticket | undefined
  const send = (type: string, data: Fields = {}) => {
    if (subscribed) transport.send(JSON.stringify({ v: 1, sid, type, ...data }))
  }
  const error = (code: string, id?: number) => send('error', { code, id })
  const detach = () => {
    if (!subscribed) return
    subscribed = false
    unsubscribe?.()
    unsubscribe = undefined
  }
  function deliver(ticket: Ticket, reply: Response) {
    if (ticket.reply || !subscribed) return
    ticket.reply = reply
    send(reply.type, { ...reply, id: ticket.id })
  }
  return {
    connect(api: AppSession, setMode, signal) {
      return new Promise<Context>((resolve, reject) => {
        if (!options.frames && window.top !== window) return reject(failure('invalid_message'))
        const abort = () => reject(signal.reason)
        let timer: number | undefined
        signal.addEventListener('abort', abort, { once: true })
        const stop = () => {
          clearTimeout(timer)
          signal.removeEventListener('abort', abort)
        }
        const control = async (ticket: Ticket, type: Control, appearance: Appearance) => {
          let value = 'ok'
          try {
            if (type === 'setAppearance') setMode(appearance)
            else if (type === 'back') value = api.handleBack()
            else if (type === 'close') value = await api.close()
            else await api[type]()
          } catch {
            deliver(ticket, { type: 'error', code: 'storage_failed' })
            return
          }
          deliver(ticket, { type: 'result', value })
        }
        const receive = (json: string) => {
          if (!subscribed || signal.aborted) return
          if (
            typeof json !== 'string' ||
            json.length > HOST_MESSAGE_BYTES ||
            new TextEncoder().encode(json).length > HOST_MESSAGE_BYTES
          )
            return error('invalid_message')
          let data: unknown
          try {
            data = JSON.parse(json)
          } catch {
            return error('invalid_message')
          }
          if (!object(data)) return error('invalid_message')
          if (data.sid !== sid) return
          const id =
            typeof data.id === 'number' && Number.isSafeInteger(data.id) && data.id > 0
              ? data.id
              : undefined
          if (data.v !== 1) return error('unsupported_version', id)
          if (data.type === 'init') {
            const next = context(data)
            if (!next) return error('invalid_message')
            if (initialized) return error('stale_command')
            initialized = true
            stop()
            resolve(next)
            return
          }
          if (!id || !command(data)) return error('invalid_message', id)
          if (!started) return error('busy', id)
          const key = data.type + (data.appearance ?? '')
          if (current) {
            if (id < current.id || (id === current.id && key !== current.key))
              return error('stale_command', id)
            if (id === current.id) {
              if (current.reply) send(current.reply.type, { ...current.reply, id })
              // An identical duplicate in flight shares the outstanding reply.
              return
            }
            if (!current.reply) return error('busy', id)
          }
          current = { id, key }
          void control(current, data.type, data.appearance).catch(detach)
        }
        try {
          unsubscribe = transport.subscribe(receive)
          subscribed = true
          timer = window.setTimeout(() => reject(failure('host_timeout')), HOST_INIT_TIMEOUT)
          send('hello')
        } catch (e) {
          stop()
          reject(e)
        }
        const end = unsubscribe
        unsubscribe = () => {
          stop()
          end?.()
        }
      })
    },
    ready(canGoBack) {
      started = true
      back = canGoBack
      send('ready', { canGoBack })
    },
    navigation(canGoBack) {
      if (started && canGoBack !== back) {
        back = canGoBack
        send('navigation', { canGoBack })
      }
    },
    failure(cause) {
      const code = object(cause) ? cause.code : undefined
      error(code === 'host_timeout' || code === 'invalid_message' ? code : 'mount_failed')
    },
    disconnect(outcome) {
      // Model and storage have settled. Finish a native close now, before
      // unbinding its transport and releasing ownership of the document.
      try {
        if (outcome && current?.key === 'close') {
          deliver(
            current,
            outcome === 'closed'
              ? { type: 'result', value: 'closed' }
              : { type: 'error', code: 'storage_failed' },
          )
        }
      } finally {
        detach()
      }
    },
  }
}

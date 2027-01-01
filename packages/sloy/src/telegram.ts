import {
  failure,
  session,
  type AppSession,
  type Channel,
  type Context,
  type Mount,
  type Route,
  type Start,
} from './session.js'
import type { Appearance } from './style.js'

/** The subset of telegram-web-app.js used by Sloy. All methods are optional so
 * a host or an older Telegram client can omit a capability without breaking
 * the launch. */
export type TelegramButton = {
  isVisible?: boolean
  show?: () => void
  hide?: () => void
  onClick?: (handler: () => void) => void
  offClick?: (handler: () => void) => void
}
export type TelegramInsets = { top?: number; bottom?: number; left?: number; right?: number }
export type TelegramInitData = {
  user?: { id?: number; [key: string]: unknown }
  receiver?: { id?: number; [key: string]: unknown }
  chat?: { id?: number; [key: string]: unknown }
  start_param?: string
  [key: string]: unknown
}
export type TelegramWebAppLike = {
  initData?: string
  initDataUnsafe?: TelegramInitData
  colorScheme?: 'light' | 'dark'
  platform?: string
  version?: string
  isExpanded?: boolean
  isVerticalSwipesEnabled?: boolean
  BackButton?: TelegramButton
  safeAreaInset?: TelegramInsets
  contentSafeAreaInset?: TelegramInsets
  ready?: () => void
  expand?: () => void
  close?: () => void
  onEvent?: (event: string, handler: () => void) => void
  offEvent?: (event: string, handler: () => void) => void
  disableVerticalSwipes?: () => void
  enableVerticalSwipes?: () => void
  [key: string]: unknown
}
export type TelegramOptions = {
  /** Stable application identifier, part of the storage key. */
  appId: string
  /** Opaque account identifier; defaults to an opaque hash of the Telegram user. */
  scope?: string | ((webApp: TelegramWebAppLike) => string | Promise<string>)
  /** Maps Telegram's start_param to a route applied after restoring the model. */
  route?: (startParam: string | undefined, webApp: TelegramWebAppLike) => Route | undefined
  /** Calls expand() before ready; Telegram normally opens in a half-height sheet. */
  expand?: boolean
  /** Maps Telegram safeAreaInset and contentSafeAreaInset to Sloy's safe-area variables. */
  safeArea?: boolean
  /** Keep Telegram's swipe-to-minimize gesture; false disables vertical swipes. */
  verticalSwipes?: boolean
}
export type TelegramLaunch = {
  initData: string
  user?: TelegramInitData['user']
  receiver?: TelegramInitData['receiver']
  chat?: TelegramInitData['chat']
  startParam?: string
  platform?: string
  version?: string
  colorScheme?: string
}

const identifier = /^[a-zA-Z0-9_.:-]{1,96}$/
function hash(value: string) {
  // FNV-1a pairs give a stable opaque storage scope without exposing the user id.
  let a = 0x811c9dc5
  let b = 0x9e3779b1
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    a = Math.imul(a ^ code, 0x01000193) >>> 0
    b = Math.imul(b ^ code, 0x85ebca6b) >>> 0
  }
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0')
}

function parseInitData(webApp: TelegramWebAppLike): TelegramInitData {
  if (webApp.initDataUnsafe) return webApp.initDataUnsafe
  const result: TelegramInitData = {}
  if (!webApp.initData) return result
  const params = new URLSearchParams(webApp.initData)
  for (const key of ['user', 'receiver', 'chat'] as const) {
    const value = params.get(key)
    if (!value) continue
    try {
      result[key] = JSON.parse(value)
    } catch {
      // Malformed launch data is ignored; a missing account becomes a guest scope.
    }
  }
  const start = params.get('start_param')
  if (start) result.start_param = start
  return result
}

/** Returns Telegram's WebApp object when the page runs inside Telegram. */
export function telegramWebApp(): TelegramWebAppLike | undefined {
  if (typeof window === 'undefined') return undefined
  const host = (window as Window & { Telegram?: { WebApp?: TelegramWebAppLike } }).Telegram
  return host?.WebApp
}

/** Returns the launch context Telegram provided to this WebView. */
export function telegramLaunch(webApp = telegramWebApp()): TelegramLaunch | undefined {
  if (!webApp) return undefined
  const data = parseInitData(webApp)
  return {
    initData: webApp.initData ?? '',
    user: data.user,
    receiver: data.receiver,
    chat: data.chat,
    startParam: data.start_param,
    platform: webApp.platform,
    version: webApp.version,
    colorScheme: webApp.colorScheme,
  }
}

/** Opaque per-user storage scope derived from Telegram launch data. The data is
 * not signature-checked here; validate initData on the server for access. */
export function telegramScope(appId: string, webApp: TelegramWebAppLike): string {
  const data = parseInitData(webApp)
  const account = data.user?.id ?? data.receiver?.id ?? 'guest'
  return 'tg-' + hash(appId + ':' + account)
}

function appearanceOf(webApp: TelegramWebAppLike): Appearance {
  return webApp.colorScheme === 'dark' ? 'dark' : webApp.colorScheme === 'light' ? 'light' : 'system'
}

function withAbort<T>(value: T | Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason)
  return new Promise<T>((resolve, reject) => {
    const abort = () => {
      signal.removeEventListener('abort', abort)
      reject(signal.reason)
    }
    signal.addEventListener('abort', abort, { once: true })
    Promise.resolve(value).then(
      result => {
        signal.removeEventListener('abort', abort)
        resolve(result)
      },
      error => {
        signal.removeEventListener('abort', abort)
        reject(error)
      },
    )
  })
}

function safeAreaOf(webApp: TelegramWebAppLike) {
  const safe = webApp.safeAreaInset
  const content = webApp.contentSafeAreaInset
  return {
    top: Math.max(0, (safe?.top ?? 0) + (content?.top ?? 0)),
    bottom: Math.max(0, (safe?.bottom ?? 0) + (content?.bottom ?? 0)),
  }
}

/** Adapts Telegram Mini Apps' WebApp API to Sloy's session channel. */
export function telegramChannel(options: TelegramOptions): Channel {
  let active: TelegramWebAppLike | undefined
  let lastWebApp: TelegramWebAppLike | undefined
  let cleanup: (() => void) | undefined
  let backVisible: boolean | undefined

  const showBack = (value: boolean) => {
    if (!active?.BackButton || value === backVisible) return
    backVisible = value
    if (value) active.BackButton.show?.()
    else active.BackButton.hide?.()
  }

  return {
    async connect(api, change, signal): Promise<Context> {
      const webApp = telegramWebApp()
      if (!webApp) throw failure('host_timeout')
      if (window.top !== window) throw failure('invalid_message')
      if (!identifier.test(options.appId)) throw failure('invalid_message')
      const data = parseInitData(webApp)
      const scope =
        typeof options.scope === 'function'
          ? await withAbort(options.scope(webApp), signal)
          : (options.scope ?? telegramScope(options.appId, webApp))
      if (!identifier.test(scope)) throw failure('invalid_message')
      const route = options.route?.(data.start_param, webApp)
      if (route && (!identifier.test(route.name) || (route.id !== undefined && !identifier.test(route.id))))
        throw failure('invalid_message')
      if (signal.aborted) throw signal.reason
      const appearance = appearanceOf(webApp)
      const root = document.documentElement
      const previous = {
        top: root.style.getPropertyValue('--sl-host-safe-top'),
        bottom: root.style.getPropertyValue('--sl-host-safe-bottom'),
      }
      const applySafeArea = () => {
        if (options.safeArea === false) return
        const { top, bottom } = safeAreaOf(webApp)
        root.style.setProperty('--sl-host-safe-top', top + 'px')
        root.style.setProperty('--sl-host-safe-bottom', bottom + 'px')
      }
      const events: [string, () => void][] = []
      const listen = (name: string, handler: () => void) => {
        webApp.onEvent?.(name, handler)
        events.push([name, handler])
      }
      const onBack = () => {
        if (api.handleBack() === 'unhandled') void api.close().catch(() => {})
      }
      const button = webApp.BackButton
      const initialBackVisible = button?.isVisible === true
      const initialSwipes = webApp.isVerticalSwipesEnabled
      const restore = () => {
        if (cleanup !== restore) return
        cleanup = undefined
        active = undefined
        for (const [name, handler] of events.splice(0)) webApp.offEvent?.(name, handler)
        button?.offClick?.(onBack)
        if (button) {
          if (initialBackVisible) {
            if (backVisible !== true) button.show?.()
          } else if (backVisible !== false) button.hide?.()
        }
        backVisible = undefined
        if (options.verticalSwipes === false && initialSwipes !== false) webApp.enableVerticalSwipes?.()
        if (previous.top) root.style.setProperty('--sl-host-safe-top', previous.top)
        else root.style.removeProperty('--sl-host-safe-top')
        if (previous.bottom) root.style.setProperty('--sl-host-safe-bottom', previous.bottom)
        else root.style.removeProperty('--sl-host-safe-bottom')
      }
      cleanup = restore
      active = webApp
      lastWebApp = webApp
      backVisible = undefined
      signal.addEventListener('abort', restore, { once: true })
      listen('themeChanged', () => change(appearanceOf(webApp)))
      listen('safeAreaChanged', applySafeArea)
      listen('contentSafeAreaChanged', applySafeArea)
      listen('fullscreenChanged', applySafeArea)
      listen('viewportChanged', applySafeArea)
      listen('deactivated', () => void api.suspend().catch(() => {}))
      listen('activated', () => void api.resume().catch(() => {}))
      button?.onClick?.(onBack)
      button?.hide?.()
      backVisible = button ? false : undefined
      if (options.verticalSwipes === false) webApp.disableVerticalSwipes?.()
      if (options.expand !== false) webApp.expand?.()
      applySafeArea()
      return { appId: options.appId, scope, appearance, route }
    },
    ready(value) {
      if (!active) return
      active.ready?.()
      showBack(value)
    },
    navigation(value) {
      showBack(value)
    },
    failure() {
      cleanup?.()
    },
    disconnect(outcome) {
      const webApp = active ?? lastWebApp
      lastWebApp = undefined
      cleanup?.()
      if (outcome === 'closed') webApp?.close?.()
    },
  }
}

/** Starts a Sloy mini app inside Telegram. Add telegram-web-app.js to the page
 * or let the Telegram container provide window.Telegram.WebApp. */
export function startTelegram<M>(
  mount: Mount<M>,
  options: Start<M> & TelegramOptions & { mapRoute?: (route: Route) => M | undefined },
): AppSession {
  return session(mount, options, telegramChannel(options), options.mapRoute)
}

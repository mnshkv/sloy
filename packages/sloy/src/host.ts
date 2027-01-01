import { session, type AppSession, type Mount, type Route, type Start } from './session.js'
import { nativeChannel, webViewTransport, type Transport } from './host-channel.js'
import { iframeTransport, type IframeTransportOptions } from './frame.js'
import { telegramChannel, telegramWebApp, type TelegramOptions } from './telegram.js'
export type { AppSession, Phase, Route, Mount, Start } from './session.js'
export type { BackResult } from './scene.js'
export type { Transport } from './host-channel.js'
export { webViewTransport, HOST_INIT_TIMEOUT, HOST_MESSAGE_BYTES } from './host-channel.js'
export { iframeOrigin, iframeTransport, type IframeTransportOptions } from './frame.js'
export { createMiniAppHost, type MiniAppHost, type MiniAppHostOptions } from './mini-host.js'
export {
  startTelegram,
  telegramChannel,
  telegramLaunch,
  telegramScope,
  telegramWebApp,
  type TelegramButton,
  type TelegramInitData,
  type TelegramInsets,
  type TelegramLaunch,
  type TelegramOptions,
  type TelegramWebAppLike,
} from './telegram.js'

/** Direct browser entry. No install gate, service worker or native channel. */
export function startWeb<M>(mount: Mount<M>, options: Start<M>): AppSession {
  return session(mount, options)
}

/** Wait for the trusted container before touching any account's storage. */
export function startEmbedded<M>(
  mount: Mount<M>,
  options: Start<M> & {
    transport: Transport
    mapRoute?: (route: Route) => M | undefined
  },
): AppSession {
  return session(mount, options, nativeChannel(options.transport), options.mapRoute)
}

/** Start a mini app embedded in a same-origin or cross-origin iframe. The
 * parent origin is explicit; messages from any other window or origin are ignored. */
export function startIframe<M>(
  mount: Mount<M>,
  options: Start<M> &
    IframeTransportOptions & {
      mapRoute?: (route: Route) => M | undefined
    },
): AppSession {
  let transport: Transport
  try {
    transport = iframeTransport({ parentOrigin: options.parentOrigin })
  } catch (error) {
    transport = {
      send() {
        throw error
      },
      subscribe() {
        throw error
      },
    }
  }
  return session(mount, options, nativeChannel(transport, { frames: true }), options.mapRoute)
}

export type MiniAppTarget = 'auto' | 'webview' | 'telegram' | 'iframe' | 'web'
export type MiniAppOptions<M> = Start<M> & {
  /** Select the container explicitly; auto probes Telegram, WebView, iframe and web. */
  host?: MiniAppTarget
  /** Required for Telegram and iframe hosts; part of their storage key. */
  appId?: string
  scope?: TelegramOptions['scope']
  route?: TelegramOptions['route']
  parentOrigin?: string
  mapRoute?: (route: Route) => M | undefined
  expand?: boolean
  safeArea?: boolean
  verticalSwipes?: boolean
}

function hasWebViewBridge() {
  const port = window as Window & {
    sloyHost?: unknown
    webkit?: { messageHandlers?: { sloyHost?: unknown } }
  }
  return !!port.sloyHost || !!port.webkit?.messageHandlers?.sloyHost
}

/** One entrypoint for a mini app that can run in Telegram, a native Sloy
 * WebView, a web iframe or directly as a web page. */
export function startMiniApp<M>(mount: Mount<M>, options: MiniAppOptions<M>): AppSession {
  const target = options.host ?? 'auto'
  if (target === 'web') return startWeb(mount, options)
  if (target === 'telegram' || (target === 'auto' && telegramWebApp())) {
    return session(
      mount,
      options,
      telegramChannel({
        appId: options.appId ?? '',
        scope: options.scope,
        route: options.route,
        expand: options.expand,
        safeArea: options.safeArea,
        verticalSwipes: options.verticalSwipes,
      }),
      options.mapRoute,
    )
  }
  if (target === 'webview' || (target === 'auto' && hasWebViewBridge())) {
    return startEmbedded(mount, {
      ...options,
      transport: webViewTransport(),
      mapRoute: options.mapRoute,
    })
  }
  if (target === 'iframe' || (target === 'auto' && window.parent !== window && options.parentOrigin)) {
    return startIframe(mount, {
      ...options,
      parentOrigin: options.parentOrigin ?? '',
      mapRoute: options.mapRoute,
    })
  }
  return startWeb(mount, options)
}

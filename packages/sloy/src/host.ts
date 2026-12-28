import { session, type AppSession, type Mount, type Route, type Start } from './session.js'
import { nativeChannel, type Transport } from './host-channel.js'
export type { AppSession, Phase, Route, Mount, Start } from './session.js'
export type { BackResult } from './scene.js'
export type { Transport } from './host-channel.js'
export { webViewTransport, HOST_INIT_TIMEOUT, HOST_MESSAGE_BYTES } from './host-channel.js'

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

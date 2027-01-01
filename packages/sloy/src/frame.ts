import type { Transport } from './host-channel.js'
import { failure } from './session.js'

export type IframeTransportOptions = {
  /** Exact origin of the embedding parent document, for example https://host.example. */
  parentOrigin: string
}

/** Normalizes an allowed parent origin; wildcards and opaque origins are not accepted. */
export function iframeOrigin(value: string): string {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw failure('invalid_message')
  }
  if (
    url.origin === 'null' ||
    (url.protocol !== 'https:' &&
      !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))
  )
    throw failure('invalid_message')
  return url.origin
}

/** JSON-string transport for a mini app embedded in an iframe. The parent must
 * use the same protocol v1 messages and the exact configured origin. */
export function iframeTransport(options: IframeTransportOptions): Transport {
  if (window.parent === window) throw failure('invalid_message')
  const origin = iframeOrigin(options.parentOrigin)
  const parent = window.parent
  return {
    send(json) {
      parent.postMessage(json, origin)
    },
    subscribe(receive) {
      if (window.parent !== parent) throw failure('invalid_message')
      const listener = (event: MessageEvent) => {
        if (event.source !== parent || event.origin !== origin || typeof event.data !== 'string') return
        receive(event.data)
      }
      window.addEventListener('message', listener)
      return () => window.removeEventListener('message', listener)
    },
  }
}

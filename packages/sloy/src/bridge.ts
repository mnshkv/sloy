type Instance = {
  memory: WebAssembly.Memory
  reserve: (size: number) => number
  send: () => number
  send_retained?: () => number
  output_len: () => number
}

export type ModuleSource = string | URL | WebAssembly.Module

// A local preload without crossorigin avoids a second download in WebKit.
// Chromium also requires matching credentials to reuse the preload.
function preloaded(url: string | URL) {
  if (typeof document === 'undefined') return
  const hints = document.querySelectorAll<HTMLLinkElement>(
    'link[rel="preload"][as="fetch"][data-sloy-wasm]:not([crossorigin])',
  )
  if (!hints.length) return
  const target = new URL(url, document.baseURI)
  if (target.origin !== location.origin || target.origin === 'null') return
  for (const hint of hints)
    if (hint.href === target.href && (!hint.media || matchMedia(hint.media).matches)) return target
}

async function load(url: string | URL, signal?: AbortSignal) {
  const local = preloaded(url)
  let response = local
    ? await fetch(local, { mode: 'no-cors', credentials: 'include', redirect: 'manual', signal })
    : await fetch(url, { signal })
  // Never forward the credential override to a redirect target. A preload
  // that already followed a redirect can also give us an opaque response.
  if (local && (response.type === 'opaqueredirect' || response.type === 'opaque'))
    response = await fetch(local, { signal })
  if (!response.ok) throw new Error(`Ошибка загрузки ${url} (${response.status})`)
  return response
}

function streamable(response: Response) {
  // A generic static host may add a charset. Streaming requires the bare
  // MIME type. Read the same response as bytes for all other content types.
  return response.headers.get('content-type')?.trim().toLowerCase() === 'application/wasm'
}

/** Start compilation alongside the application bundle. The caller owns
 * the module's lifetime. Compiled code is shared, mutable instances are not. */
export async function compileModule(url: string | URL): Promise<WebAssembly.Module> {
  const response = await load(url)
  if (typeof WebAssembly.compileStreaming === 'function' && streamable(response))
    return WebAssembly.compileStreaming(response)
  return WebAssembly.compile(await response.arrayBuffer())
}

/** One instance per store. Synchronous updates after streaming compilation. */
export async function connect<Event, Frame>(source: ModuleSource) {
  const bridge = await openBridge<Event, Frame>(source)
  return (event: Event) => bridge.send(event)
}

export async function openBridge<Event, Frame>(source: ModuleSource, signal?: AbortSignal) {
  signal?.throwIfAborted()
  let instance: WebAssembly.Instance
  if (source instanceof WebAssembly.Module) instance = await WebAssembly.instantiate(source, {})
  else {
    const response = await load(source, signal)
    const result =
      typeof WebAssembly.instantiateStreaming === 'function' && streamable(response)
        ? await WebAssembly.instantiateStreaming(response, {})
        : await WebAssembly.instantiate(await response.arrayBuffer(), {})
    instance = result.instance
  }
  signal?.throwIfAborted()
  const wasm = instance.exports as unknown as Instance
  if (
    !(wasm.memory instanceof WebAssembly.Memory) ||
    [wasm.reserve, wasm.send, wasm.output_len].some(fn => typeof fn !== 'function')
  )
    throw new TypeError('Expected a Sloy module. Use sloy::export!(AppName) in your Rust entry point.')
  const encoder = new TextEncoder(),
    decoder = new TextDecoder()
  const send = (
    event: Event,
    retained?: {
      views: Record<string, string>
      snapshot?: string
      scene?: boolean
      root?: string
      rowChanges?: boolean
      keyedChanges?: boolean
      compactRows?: boolean
    },
  ): Frame => {
    const dispatch = retained && wasm.send_retained
    const json = JSON.stringify(dispatch ? { event, retained } : event)
    if (json === undefined) throw new TypeError('Events must be JSON serializable')
    const input = encoder.encode(json)
    const start = wasm.reserve(input.byteLength) >>> 0
    // A Wasm call can grow memory, invalidating any borrowed view.
    new Uint8Array(wasm.memory.buffer, start, input.byteLength).set(input)
    const ptr = (dispatch ?? wasm.send)() >>> 0
    const length = wasm.output_len() >>> 0
    const reply = JSON.parse(decoder.decode(new Uint8Array(wasm.memory.buffer, ptr, length)))
    if ('error' in reply) throw new Error(reply.error)
    return reply.ok
  }
  return {
    send,
    retained: typeof wasm.send_retained === 'function',
    // Linear memory high-water mark. Never expose the borrowed buffer.
    memoryBytes: () => wasm.memory.buffer.byteLength,
  }
}

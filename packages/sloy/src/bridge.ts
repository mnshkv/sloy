type Instance = {
  memory: WebAssembly.Memory
  reserve: (size: number) => number
  send: () => number
  send_retained?: () => number
  output_len: () => number
}

export type ModuleSource = string | URL | WebAssembly.Module

/** Start compilation alongside the application bundle. The caller owns
 * the module's lifetime. Compiled code is shared, mutable instances are not. */
export async function compileModule(url: string | URL): Promise<WebAssembly.Module> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Ошибка загрузки ${url} (${response.status})`)
  if (
    typeof WebAssembly.compileStreaming === 'function' &&
    response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() === 'application/wasm'
  )
    return WebAssembly.compileStreaming(response)
  return WebAssembly.compile(await response.arrayBuffer())
}

/** One instance per store. Synchronous updates after streaming compilation. */
export async function connect<Event, Frame>(source: ModuleSource) {
  const bridge = await openBridge<Event, Frame>(source)
  return (event: Event) => bridge.send(event)
}

export async function openBridge<Event, Frame>(source: ModuleSource) {
  const module = source instanceof WebAssembly.Module ? source : await compileModule(source)
  const instance = await WebAssembly.instantiate(module, {})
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
    retained?: { views: Record<string, string>; snapshot?: string; scene?: boolean; rowChanges?: boolean },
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

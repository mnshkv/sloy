import { strict as assert } from 'node:assert'

export async function snapshot(page, { census = false } = {}) {
  const session = await page.context().newCDPSession(page)
  try {
    await session.send('HeapProfiler.collectGarbage')
    // In a prolonged session collect unreachable nodes after another GC and
    // count listeners. Keep the one-shot memory series on its original path.
    if (census) await session.send('HeapProfiler.collectGarbage')
    const counters = census ? await session.send('Memory.getDOMCounters') : undefined
    const { usedSize, embedderHeapUsedSize, backingStorageSize } =
      await session.send('Runtime.getHeapUsage')
    // Look up live Wasm memories *after* sampling the heap. This requires
    // neither a custom Wasm build nor wrappers around instantiateStreaming.
    const objectGroup = 'atlasMemory'
    const { result } = await session.send('Runtime.evaluate', {
      expression: 'WebAssembly.Memory.prototype',
      objectGroup,
    })
    const { objects } = await session.send('Runtime.queryObjects', {
      prototypeObjectId: result.objectId,
      objectGroup,
    })
    const { result: lengths } = await session.send('Runtime.callFunctionOn', {
      objectId: objects.objectId,
      functionDeclaration: 'function(){return this.map(memory=>memory.buffer.byteLength)}',
      returnByValue: true,
    })
    await session.send('Runtime.releaseObjectGroup', { objectGroup })
    assert(Array.isArray(lengths.value))
    return {
      ...counters,
      usedSize,
      embedderHeapUsedSize,
      backingStorageSize,
      linearMemory: lengths.value,
      elements: await page.evaluate(() => document.querySelectorAll('*').length),
    }
  } finally {
    await session.detach()
  }
}

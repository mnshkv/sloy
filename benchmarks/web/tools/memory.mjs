// Run separately. Forced GC and heap inspection would invalidate timings.
// CDP reports parts of the V8/Blink heaps, not resident memory of the process.
import { strict as assert } from 'node:assert'
import { mkdirSync, writeFileSync } from 'node:fs'
import { arch, cpus, platform } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { gzipSync } from 'node:zlib'
import { frames, visit } from './browser.mjs'
import { dist, web } from './config.mjs'
import { inputApps, stackApps } from './input-timing.mjs'
import { checkHardware, launch, verifyGraphics } from './launch.mjs'
import { read } from './provenance.mjs'
import { prepare, serve } from './serve.mjs'
import { inputs } from './workloads.mjs'

const modes = ['lazy', 'eager', 'editor', 'search']
const order = (apps, i) => apps.slice(i).concat(apps.slice(0, i))
const schema = 'atlas-memory-1'
const size = 16 * 1024 ** 2

async function snapshot(page) {
  const session = await page.context().newCDPSession(page)
  try {
    await session.send('HeapProfiler.collectGarbage')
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

async function calibrate(browser) {
  const html = '<!doctype html><title>Calibration</title>'
  const server = await serve(new Map([['/index.html', { body: gzipSync(html), raw: html.length }]]), true)
  const page = await browser.newPage()
  try {
    await page.goto(server.origin)
    const empty = await snapshot(page)
    await page.evaluate(n => {
      globalThis.wasmTest = new WebAssembly.Memory({ initial: n / 65536 })
      new Uint8Array(wasmTest.buffer).fill(1)
    }, size)
    const wasm = await snapshot(page)
    await page.evaluate(n => {
      globalThis.arrayTest = new ArrayBuffer(n)
      new Uint8Array(arrayTest).fill(1)
    }, size)
    const buffer = await snapshot(page)
    return { empty, wasm, buffer }
  } finally {
    await page.close()
    await server.close()
  }
}

async function run(apps) {
  const browser = await launch('chromium-gpu')
  try {
    const calibration = await calibrate(browser)
    const builds = {},
      runs = []
    for (let round = 0; round < apps.length; round++) {
      for (const id of order(apps, round)) {
        const server = await serve(prepare(id), true)
        try {
          for (const mode of modes) {
            const plan = mode === 'search' ? { count: 10000 } : { mode }
            await visit(browser, server, plan, async (page, _, requests) => {
              const files = Object.fromEntries(requests.map(r => [r.path, r.sha256]))
              builds[id] ??= { revision: read(join(dist, id + '.json')).revision, files }
              assert.deepEqual(files, builds[id].files)
              const start = await snapshot(page)
              await inputs(page, mode, { warmup: 0, samples: 6 })
              await frames(page, 3)
              runs.push({ round, id, mode, start, after: await snapshot(page) })
            })
          }
        } finally {
          await server.close()
        }
      }
    }
    return {
      schema,
      platform: platform(),
      arch: arch(),
      cpu: cpus()[0].model,
      browser: browser.version(),
      renderer: await checkHardware(browser),
      builds,
      calibration,
      runs,
    }
  } finally {
    await browser.close()
  }
}

// A future Chromium build may change what the counters include. Check
// the calibration again instead of silently reusing this interpretation.
function summarize(data) {
  assert.equal(data.schema, schema)
  const apps = data.builds['sloy-stack'] ? stackApps : inputApps
  assert.deepEqual(Object.keys(data.builds).sort(), [...apps].sort())
  assert.equal(data.runs.length, apps.length ** 2 * modes.length, 'Incomplete memory sample')
  verifyGraphics(data.renderer)
  const { empty, wasm, buffer } = data.calibration
  assert.deepEqual(empty.linearMemory, [])
  assert.deepEqual(wasm.linearMemory, [size])
  assert.deepEqual(buffer.linearMemory, [size])
  assert(
    Math.abs(wasm.backingStorageSize - empty.backingStorageSize) < size / 100,
    'Recheck accounting for Wasm',
  )
  assert(
    Math.abs(buffer.backingStorageSize - wasm.backingStorageSize - size) < size / 100,
    'Recheck accounting for ArrayBuffer',
  )
  const rows = []
  let offset = 0
  for (let round = 0; round < apps.length; round++) {
    for (const id of order(apps, round)) {
      const build = data.builds[id]
      assert(Object.keys(build.files).length > 0)
      for (const hash of Object.values(build.files)) assert.match(hash, /^[0-9a-f]{64}$/)
      for (const mode of modes) {
        const run = data.runs[offset++]
        assert(run.round === round && run.id === id && run.mode === mode)
        for (const sample of [run.start, run.after]) {
          for (const k of ['usedSize', 'embedderHeapUsedSize', 'backingStorageSize', 'elements']) {
            assert(Number.isSafeInteger(sample[k]) && sample[k] >= 0, k)
          }
          assert.equal(sample.linearMemory.length, id.startsWith('react') ? 0 : 1)
          for (const n of sample.linearMemory) assert(Number.isSafeInteger(n) && n > 0 && n % 65536 === 0)
        }
      }
    }
  }
  assert.equal(offset, data.runs.length)
  for (const mode of modes)
    for (const id of apps)
      for (const stage of ['start', 'after']) {
        const observations = data.runs.filter(r => r.id === id && r.mode === mode).map(r => r[stage])
        const median = key => {
          const values = observations.map(s => s[key]).sort((a, b) => a - b)
          const mid = values.length / 2
          return (values[Math.floor(mid)] + values[Math.ceil(mid) - 1]) / 2
        }
        const capacity = observations.map(s => s.linearMemory[0] ?? 0)
        rows.push({
          mode,
          id,
          stage,
          usedSize: median('usedSize'),
          embedderHeapUsedSize: median('embedderHeapUsedSize'),
          backingStorageSize: median('backingStorageSize'),
          minWasm: Math.min(...capacity),
          maxWasm: Math.max(...capacity),
          elements: median('elements'),
        })
      }
  return rows
}

const { values } = parseArgs({ options: { read: { type: 'string' }, stack: { type: 'boolean' } } })
const data = values.read ? read(values.read) : await run(values.stack ? stackApps : inputApps)
const rows = summarize(data)
if (!values.read) {
  mkdirSync(join(web, 'results'), { recursive: true })
  writeFileSync(join(web, 'results', 'memory.json'), JSON.stringify(data, null, 2) + '\n')
}
console.log('Chromium after GC. Heap counters in bytes (medians) and Wasm capacity range. Not additive.')
console.table(rows)

import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { describe, summarize, compare } from './statistics.mjs'
import { roundOrder } from './config.mjs'
import { runtime } from './browser.mjs'
import { verifyGraphics } from './launch.mjs'

test('nearest rank keeps outliers, per-round percentiles and the strict 25 ms threshold', () => {
  const groups = [Array.from({ length: 10 }, (_, i) => 10 - i), [11, 12, 13, 14, 15, 16, 17, 18, 25, 31]]
  assert.deepEqual(describe(groups, 10), {
    n: 20,
    p50: 10,
    p95: 25,
    max: 31,
    byRound: [
      [5, 10],
      [15, 31],
    ],
    over25: 1,
    over25Pct: 5,
  })
  assert.throws(() => describe([[1, 2], [3]], 2))
  assert.throws(() => describe([[1, NaN]], 2))
})

test('the Flutter Wasm build can actually run in JS, regardless of its directory', () => {
  const log = (...paths) => paths.map(path => ({ path }))
  assert.equal(runtime('flutter-wasm', log('/main.dart.js', '/canvaskit/canvaskit.wasm')), 'JS / CanvasKit')
  assert.equal(
    runtime('flutter-wasm', log('/main.dart.1efaa.wasm', '/canvaskit/skwasm.wasm')),
    'Wasm / skwasm',
  )
  assert.throws(() => runtime('flutter-wasm', log('/canvaskit/skwasm.wasm')))
})

test('reject incomplete runs, duplicate cells, invalid event times or a changed payload', () => {
  const motion = { draws: 0, pixels: 0, submissionMs: [], intervals: [16, 17], elapsed: 33 }
  const events = [
    [10, 2, 7, 1],
    [20, 9, 15, 2],
  ]
  const list = { toggle: events, preview: events, rail: events }
  const row = {
    engine: 'webkit',
    version: '1',
    id: 'sloy',
    backend: 'sloy',
    assets: [
      { path: '/example.js', bytes: 10, raw: 15 },
      { path: '/Bench.ttf', bytes: 100, raw: 120 },
    ],
    startup: { lazy: [[88, 70]], eager: [[110, 95]] },
    input: { lazy: list, eager: list, editor: { editor: events }, search: { search: events } },
    scroll: { lazy: motion, eager: motion },
  }
  const data = {
    schema: 1,
    completedAt: 'done',
    plan: { rounds: 2, apps: ['sloy'], engines: ['webkit'], steps: 2, cold: 1, samples: 2 },
    runs: [
      { ...row, round: 0 },
      { ...structuredClone(row), round: 1 },
    ],
  }
  const [result] = summarize(data).rows
  assert.equal(result.input.lazy.rail.n, 4)
  assert.equal(result.input.lazy.rail.firstCheckPct, 50)
  assert.equal(result.input.lazy.rail.signal.p50, 2)
  assert.equal(result.input.lazy.rail.signal.p95, 9)
  assert.equal(result.input.lazy.rail.p95, 20)
  assert.equal(result.bytes.gzip, 110)
  assert.equal(result.bytes.fonts, 100)
  assert.equal(result.scroll.eager.callbacksPerSecond, 60.606)
  assert.throws(() => compare([data, data]), /Duplicate browser profile/)
  const alternate = structuredClone(data)
  alternate.plan.engines = ['chromium']
  for (const r of alternate.runs) r.engine = 'chromium'
  const joined = compare([data, alternate])
  assert.equal(joined.rows.length, 2)
  assert.equal(joined.rows[1].input.lazy.rail.n, 4)
  assert.deepEqual(data.plan.engines, ['webkit'])
  const gpu = structuredClone(alternate)
  gpu.plan.engines = ['chromium-gpu']
  for (const r of gpu.runs) r.engine = 'chromium-gpu'
  assert.throws(() => compare([alternate, gpu]), /Hardware WebGL/)
  for (const r of gpu.runs) r.renderer = 'ANGLE (Apple, ANGLE Metal Renderer: Apple M3)'
  assert.equal(compare([alternate, gpu]).rows.length, 2)
  for (const r of gpu.runs) r.assets[0].bytes++
  assert.throws(() => compare([alternate, gpu]), /Different downloads/)
  assert.throws(() => compare([gpu, alternate]), /Different downloads/)
  assert.throws(() => compare([data, alternate, gpu]), /Different downloads/)
  const both = structuredClone(alternate)
  both.plan.engines.push('chromium-gpu')
  both.runs.push(...gpu.runs)
  assert.throws(() => compare([both]), /Different downloads/)
  for (const corrupt of [
    t => delete t.completedAt,
    t => t.runs.pop(),
    t => (t.runs[1].round = 0),
    t => t.runs[1].assets[0].bytes++,
    t => (t.runs[0].startup.lazy[0][1] = 89),
    t => (t.runs[0].input.lazy.preview[0][1] = 11),
  ]) {
    const copy = structuredClone(data)
    corrupt(copy)
    assert.throws(() => summarize(copy))
  }
})

test('the accelerated series cannot silently use a software rasterizer', () => {
  for (const value of [
    null,
    'ANGLE (Google, Vulkan 1.3 (SwiftShader Device))',
    'llvmpipe',
    'WebKit WebGL',
  ]) {
    assert.throws(() => verifyGraphics(value), /Hardware WebGL/)
  }
  assert.doesNotThrow(() =>
    verifyGraphics('ANGLE (Apple, ANGLE Metal Renderer: Apple M3, Unspecified Version)'),
  )
})

test('even series balance positions and predecessors for both browser orders', () => {
  const apps = ['a', 'b', 'c', 'd', 'e', 'f']
  const rounds = 2 * apps.length
  const order = Array.from({ length: rounds }, (_, round) => roundOrder({ apps, rounds }, round))
  for (const phase of [0, 1]) {
    const group = order.filter((_, round) => round % 2 === phase)
    for (const row of group) assert.deepEqual([...row].sort(), apps)
    for (const i of apps.keys()) assert.deepEqual(group.map(row => row[i]).sort(), apps)
    const pairs = group.flatMap(row => row.slice(1).map((app, i) => row[i] + app))
    assert.equal(new Set(pairs).size, apps.length * (apps.length - 1))
  }
  assert.deepEqual(roundOrder({ apps, rounds: 2 }, 1), ['b', 'c', 'd', 'e', 'f', 'a'])
})

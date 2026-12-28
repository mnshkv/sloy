import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { roundOrder } from './config.mjs'
import { actions } from './statistics.mjs'
import { planFor, summarize } from './thread-time.mjs'

const clock = (Timestamp, ThreadTime = 0) => ({
  Timestamp,
  ThreadTime,
  TaskDuration: ThreadTime * 0.8,
  ScriptDuration: ThreadTime * 0.2,
  RecalcStyleDuration: ThreadTime * 0.1,
  LayoutDuration: ThreadTime * 0.1,
})
function recording() {
  const plan = planFor(6)
  const source = { revision: 'a'.repeat(40), clean: true }
  const builds = {}
  const runs = []
  for (const id of plan.apps) {
    const files = { '/index.html': 'a'.repeat(64), '/Bench.ttf': 'b'.repeat(64), '/app.js': 'c'.repeat(64) }
    if (id.startsWith('sloy')) files['/atlas.wasm'] = 'd'.repeat(64)
    builds[id] = { ...source, files }
  }
  for (let round = 0; round < plan.rounds; round++)
    for (const id of roundOrder(plan, round))
      for (const mode of round % 2 ? [...plan.modes].reverse() : plan.modes) {
        const events = n => Object.fromEntries(actions[mode].map(k => [k, Array(n).fill([3, 1, 2, 1])]))
        const t = 10 + runs.length * 2
        runs.push({
          round,
          id,
          mode,
          files: { ...builds[id].files },
          initial: clock(t),
          end: clock(t + 1, 0.072 * (round + 1)),
          warmup: events(plan.warmup),
          series: events(plan.samples),
        })
      }
  return {
    schema: 'atlas-thread-time-1',
    plan,
    source,
    builds,
    runs,
    startedAt: '2026-01-01T00:00:00Z',
    completedAt: '2026-01-01T00:10:00Z',
    host: { cpu: 'test', arch: 'test', os: 'test' },
    node: 'test',
    playwright: 'test',
    browser: 'test',
    renderer: 'GPU',
    calibration: { initial: clock(1), idle: clock(1.08, 0.002), busy: clock(1.18, 0.097) },
  }
}

test('compute per-action costs before taking medians and keep the browser clock separate', () => {
  const rows = summarize(recording())
  assert.equal(rows.length, 24)
  for (const row of rows) {
    const list = row.mode === 'lazy' || row.mode === 'eager'
    assert.equal(row.actions, list ? 72 : 24)
    assert.equal(row.rounds, 6)
    assert.equal(row.ThreadTime.toFixed(3), list ? '3.500' : '10.500')
    assert.equal(row.ScriptDuration.toFixed(3), list ? '0.700' : '2.100')
    assert.equal(row.elapsedMs, 1000 / row.actions)
  }
})

test('reject partial, reordered, miscalibrated or inconsistent recordings', () => {
  const data = recording()
  for (const corrupt of [
    d => delete d.completedAt,
    d => d.runs.pop(),
    d => d.runs.reverse(),
    d => (d.runs[1].initial.Timestamp -= 2),
    d => (d.plan.timeDomain = 'timeTicks'),
    d => (d.plan.warmup = 0),
    d => d.runs[0].warmup.preview.pop(),
    d => delete d.runs[0].series.toggle,
    d => (d.runs[0].series.rail[3] = [2, 3, 1, 1]),
    d => (d.runs[0].series.rail[3] = [1500, 3, 1, 1]),
    d => (d.renderer = 'SwiftShader'),
    d => (d.builds.react.revision = 'wrong'),
    d => (d.builds.react.files['/app.js'] = 'bad'),
    d => (d.runs[0].files['/app.js'] = '0'.repeat(64)),
    d => (d.calibration.idle = clock(1.08, 0.08)),
    d => (d.calibration.busy = clock(1.18, 0.004)),
    d => delete d.runs[0].initial.ThreadTime,
    d => (d.runs[0].end.RecalcStyleDuration = -1),
  ]) {
    const sample = structuredClone(data)
    corrupt(sample)
    assert.throws(() => summarize(sample), String(corrupt))
  }
})

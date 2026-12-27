import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { segments, inputSchema, inputApps, includeInputs } from './input-timing.mjs'
import { describe } from './statistics.mjs'
import { status, editStatus } from './verify.mjs'

test('time the trusted click, keep ties, and reject stale or missing status changes', () => {
  const plan = { warmup: 0, samples: 2 }
  const events = [
    [179, status(1000, 1)],
    [179, status()],
    [44, 'Open / ' + status()],
    [44, status()],
    [104, status(1000, 0, 'L')],
    [104, status()],
  ].map(([y, status], i) => ({
    y,
    status,
    pointerdown: i * 10,
    pointerup: i * 10 + 1,
    click: i * 10 + 3,
    dom: i * 10 + 3 + i,
  }))
  for (const mode of ['lazy', 'eager']) {
    assert.deepEqual(segments(mode, events, plan), { toggle: [0, 1], preview: [2, 3], rail: [4, 5] })
    for (const change of [{ y: 104 }, { status: status() }, { click: 4 }, { pointerup: NaN }])
      assert.throws(() => segments(mode, [{ ...events[0], ...change }, ...events.slice(1)], plan))
    assert.throws(() => segments(mode, events.slice(1), plan))
  }
})

test('time input after keydown and check warmups before excluding them from the distribution', () => {
  const plan = { warmup: 2, samples: 4 }
  const events = [3439, 299, 20, 299, 3439, 10000].map((n, i) => ({
    key: '257'[i] ?? 'Backspace',
    status: status(n),
    keydown: i * 100,
    input: i * 100 + 4,
    dom: i * 100 + [90, 80, 5, 5, 6, 74][i],
  }))
  const times = segments('search', events, plan).search
  assert.deepEqual(times, [1, 1, 2, 70])
  assert.deepEqual(describe([times], 4).byRound, [[1, 70]])
  assert.throws(() => segments('editor', events, plan))
  for (const change of [{ input: undefined }, { key: 'x' }, { dom: 1 }, { dom: 110 }])
    assert.throws(() => segments('search', [{ ...events[0], ...change }, ...events.slice(1)], plan))
})

test('keep DOM timings separate and reject different assets, drivers and source revisions', () => {
  const taps = [
    [179, status(1000, 1)],
    [179, status()],
    [44, 'Open / ' + status()],
    [44, status()],
    [104, status(1000, 0, 'L')],
    [104, status()],
  ].map(([y, status], i) => ({
    y,
    status,
    pointerdown: i * 10,
    pointerup: i * 10 + 1,
    click: i * 10 + 2,
    dom: i * 10 + 3,
  }))
  const type = ([key, status], i) => ({ key, status, keydown: i * 10, input: i * 10 + 1, dom: i * 10 + 3 })
  const events = {
    lazy: taps,
    eager: taps,
    editor: [
      ['a', editStatus('a')],
      ['b', editStatus('ab')],
    ].map(type),
    search: [
      ['2', status(3439)],
      ['5', status(299)],
    ].map(type),
  }
  const plan = {
    apps: inputApps,
    engines: ['webkit', 'chromium'],
    isolated: true,
    samples: 2,
    warmup: 0,
    rounds: 1,
  }
  const metadata = {
    source: { clean: true, revision: 'a' },
    builds: {},
    versions: { runner: '1', playwright: '2' },
    host: { cpu: 'test', arch: 'test' },
  }
  const runs = plan.engines.flatMap(engine =>
    plan.apps.map(id => ({
      engine,
      id,
      version: '1',
      round: 0,
      events,
      assets: [{ path: '/app.js', sha256: 'original' }],
    })),
  )
  const diagnostic = { ...metadata, schema: inputSchema, plan, runs, startedAt: '1', completedAt: '2' }
  const raw = structuredClone(diagnostic)
  const summary = {
    rows: runs.map(({ engine, id, version }) => ({ engine, id, version, input: { untouched: true } })),
  }
  for (const change of [
    data => {
      data.source.revision = 'other'
    },
    data => {
      data.versions.playwright = '3'
    },
    data => {
      data.plan.smoke = true
    },
    data => {
      for (const r of data.runs) r.version = '2'
    },
    data => {
      for (const r of data.runs) r.assets[0].sha256 = 'other'
    },
  ]) {
    const sample = structuredClone(diagnostic)
    change(sample)
    assert.throws(() => includeInputs(summary, raw, sample))
    assert(!summary.inputSeries)
  }
  includeInputs(summary, raw, diagnostic)
  for (const row of summary.rows) {
    assert.deepEqual(row.input, { untouched: true })
    assert.equal(row.dom.lazy.toggle.p50, 1)
    assert.equal(row.dom.search.search.p95, 2)
  }
})

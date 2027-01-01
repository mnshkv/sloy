import { test } from 'node:test'
import assert from 'node:assert/strict'
import { quantiles, order } from './bench.mjs'
import { coldRequests } from './measure.mjs'
import { budgetViolations, formatReport, loadBudgets } from './budgets.mjs'

test('B02 · nearest rank uses the original samples including tails and ties', () => {
  const samples = Array.from({ length: 24 }, (_, i) => (i === 23 ? 500 : i)).reverse()
  assert.deepEqual(quantiles(samples), { p50: 11, p95: 22 })
  assert.equal(samples[0], 500)
  assert.deepEqual(quantiles([0, 1, 1, 0, 0, 0, 200]), { p50: 0, p95: 200 })
  assert.throws(() => quantiles([1, NaN]))
  assert.throws(() => quantiles([]))
})
test('B02 · 24 rounds balance the starting position for all 8 variants', () => {
  const ids = Array.from({ length: 8 }, (_, i) => i)
  const schedule = Array.from({ length: 24 }, (_, i) => order(ids, i))
  for (const row of schedule) assert.deepEqual([...row].sort(), ids)
  for (const id of ids) assert.equal(schedule.filter(row => row[0] === id).length, 3)
})
test('B02 · reject duplicate cold fetches and incomplete pages', () => {
  const ok = [
    { path: '/app.wasm', status: 200 },
    { path: '/api/items', status: 200, query: '', offset: 0, limit: 50 },
  ]
  coldRequests(ok)
  for (const part of ok) {
    assert.throws(() => coldRequests([...ok, part]))
    assert.throws(() => coldRequests([part]))
  }
})

const publication = (id, codeGzip) => ({
  id,
  codeGzip,
  total: { raw: codeGzip * 4, gzip: codeGzip + 100 },
  groups: { js: { gzip: 1 }, css: { gzip: 1 }, wasm: { gzip: 1 } },
})
const summary = (p50, p95) => ({ p50, p95 })
const sample = (overrides = {}) => ({
  version: '0.2.0-test',
  sha: 'abc',
  dirty: false,
  created: '2027-01-01T00:00:00.000Z',
  unit: 'ms',
  ranking: 'nearest-rank',
  clock: 'test clock',
  environment: { cpu: 'test cpu', node: 'v22', rust: 'rustc', playwright: '1.64' },
  settings: { launches: 24 },
  ordinary: [
    { id: 'page', jsGzip: 30000, cssGzip: 14000, dependencies: [] },
    { id: 'stack', jsGzip: 41000, cssGzip: 20000, dependencies: [] },
  ],
  publication: [
    publication('full', 270000),
    publication('full-photos', 270100),
    publication('full-embedded', 271000),
    publication('stack', 190000),
    publication('stack-photos', 191000),
    publication('stack-embedded', 191000),
  ],
  browsers: [
    {
      engine: 'chromium',
      results: [
        {
          id: 'full',
          count: 1000,
          summary: {
            ready: summary(80, 100),
            contentReady: summary(100, 120),
            initialCommit: summary(110, 130),
            sync: summary(1, 2),
            frame: summary(16, 18),
            commit: summary(2, 4),
          },
        },
      ],
    },
  ],
  ...overrides,
})
const budgets = loadBudgets()

test('B02 · budgets accept a compliant report and name each violation', () => {
  assert.deepEqual(budgetViolations(sample(), budgets), [])
  const grow = mutate => {
    const report = sample()
    mutate(report)
    return budgetViolations(report, budgets)
  }
  assert.match(
    grow(r => (r.publication[0].codeGzip = 290000)).join('\n'),
    /publication full: code gzip 290000 > 285000/,
  )
  assert.match(
    grow(r => (r.publication[2].codeGzip = 275000)).join('\n'),
    /full-embedded: embedded overhead 5000 > 2000/,
  )
  assert.match(
    grow(r => (r.publication[4].codeGzip = 195000)).join('\n'),
    /stack-photos: photos overhead 5000 > 1500/,
  )
  assert.match(
    grow(r => (r.publication[0].codeGzip = 180000)).join('\n'),
    /stack: 190000 > 0\.95 × full 180000/,
  )
  assert.match(
    grow(r => (r.ordinary[0].cssGzip = 16000)).join('\n'),
    /ordinary page: cssGzip 16000 > 15000/,
  )
  assert.match(
    grow(r => (r.browsers[0].results[0].summary.ready = summary(160, 180))).join('\n'),
    /runtime chromium full 1000: ready p50 160 > 150/,
  )
  assert.match(
    grow(r => (r.publication = r.publication.filter(item => item.id !== 'stack'))).join('\n'),
    /publication stack: missing from the report/,
  )
})

test('B02 · runtime ceilings need a full series and baseline compares one machine', () => {
  const quick = sample({ settings: { launches: 2 } })
  quick.browsers[0].results[0].summary.ready = summary(999, 999)
  assert.deepEqual(budgetViolations(quick, budgets), [])
  const base = sample()
  const slower = sample()
  slower.browsers[0].results[0].summary.ready = summary(95, 130)
  assert.deepEqual(budgetViolations(slower, budgets, base), [])
  const regressed = sample()
  regressed.browsers[0].results[0].summary.ready = summary(110, 140)
  assert.match(
    budgetViolations(regressed, budgets, base).join('\n'),
    /baseline chromium full 1000: ready p50 110 > 100 \(37\.5% over 80\)/,
  )
})

test('B02 · the markdown report lists percentiles and publication bytes', () => {
  const text = formatReport(sample(), budgets)
  assert.match(text, /\| full \| 1000 \| 80 \/ 100 \| 100 \/ 120 \| 110 \/ 130 \|/)
  assert.match(text, /\| full \| 270000 \|/)
  assert.match(text, /\| stack \| 41000 \| 20000 \|/)
  assert.match(text, /## chromium/)
})

import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { roundOrder } from './config.mjs'
import { replay } from './delay.mjs'
import { stackApps as apps } from './input-timing.mjs'

function fixture() {
  const engines = ['webkit', 'chromium-gpu']
  const plan = { apps, engines, rounds: 12, delay: 60, mode: 'lazy', count: 1000, isolated: true }
  const runs = [],
    builds = {}
  for (const id of apps) {
    const paths = ['/index.html', '/Bench.ttf', '/entry.js']
    if (id.startsWith('sloy')) paths.push('/atlas.wasm')
    builds[id] = { files: Object.fromEntries(paths.map(path => [path, 'a'.repeat(64)])) }
  }
  for (let round = 0; round < plan.rounds; round++)
    for (const engine of round % 2 ? [...engines].reverse() : engines) {
      for (const id of roundOrder(plan, round)) {
        const requests = Object.entries(builds[id].files).map(([path, sha256]) => ({ path, sha256 }))
        const resources = requests.map(({ path }) => {
          const startTime = path.endsWith('wasm') && id.endsWith('base') ? 122 : 61
          return { path, startTime, responseEnd: startTime + 60 }
        })
        runs.push({
          round,
          id,
          engine,
          renderer: 'Apple GPU',
          requests,
          resources,
          startup: { first: 200 + round, ready: 205 + round, status: '1000 entries / 0 / R' },
        })
      }
    }
  return { schema: 'atlas-response-delay-1', plan, runs, builds }
}

test('cold starts retain the slowest rounds and distinguish sequential and parallel loads', () => {
  const rows = replay(fixture())
  assert.equal(rows.length, 12)
  for (const row of rows) {
    assert.equal(row.n, 12)
    assert.equal(row.firstP50, 205)
    assert.equal(row.readyP95, 216)
    assert.equal(row.parallel, row.id.startsWith('react') ? null : row.id.endsWith('base') ? 0 : 12)
  }
})

test('replay rejects a repeated download, a missing timing, a different bundle or an unbalanced run', () => {
  const data = fixture(),
    row = data.runs[0]
  row.requests.push(row.requests.at(-1))
  assert.throws(() => replay(data), /Repeated download/)
  row.requests.pop()
  const removed = row.resources.pop()
  assert.throws(() => replay(data))
  row.resources.push(removed)
  row.requests[0].sha256 = 'b'.repeat(64)
  assert.throws(() => replay(data), /Unexpected files/)
  row.requests[0].sha256 = 'a'.repeat(64)
  data.runs.pop()
  assert.throws(() => replay(data))
})

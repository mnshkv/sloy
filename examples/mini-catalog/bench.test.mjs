import { test } from 'node:test'
import assert from 'node:assert/strict'
import { quantiles, order } from './bench.mjs'
import { coldRequests } from './measure.mjs'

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

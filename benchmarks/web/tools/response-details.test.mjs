import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { gunzipSync } from 'node:zlib'
import { checkpoints, control, details, geometry, markdown, paired } from './response-details.mjs'
import { describe } from './statistics.mjs'

test('compare all downloaded files by path and SHA-256 before allowing A/A', () => {
  const a = { path: '/a', sha256: 'a'.repeat(64), bytes: 10, raw: 15 }
  const b = { path: '/b', sha256: 'b'.repeat(64), bytes: 10, raw: 15 }
  const runs = [{ id: 'react', assets: [a, b] }]
  assert(!control(runs).enabled)
  const enabled = assets => control([...runs, { id: 'react-base', assets }]).enabled
  assert(enabled([b, a]))
  assert(!enabled([a]))
  assert(!enabled([a, { ...b, sha256: a.sha256 }]))
  assert(!enabled([a, { ...b, path: '/different' }]))
  delete a.sha256
  assert(!enabled([a, b]))
})

test('pair medians by round, preserve small differences and the pooled tail', () => {
  const react = describe(
    [
      [1, 1],
      [2, 2],
      [3, 3],
    ],
    2,
  )
  const sample = describe(
    [
      [3, 3],
      [2 + Number.EPSILON * 2, 40],
      [2.999, 3],
    ],
    2,
  )
  const result = paired(sample, react)
  assert.deepEqual([result.wins, result.ties, result.losses], [1, 1, 1])
  assert.equal(result.deltaP95, 37)
  assert(Math.abs(result.medianAbsoluteRoundDelta - 0.001) < 1e-6)
  assert.throws(() => paired(describe([[1, 1, 2, 2, 3, 3]], 6), react))
})

test('a successful first check can follow a late signal or a timestamp tie', () => {
  assert.deepEqual(
    checkpoints([
      [3, 1, 2, 1],
      [3, 2, 2, 1],
      [3, 2.5, 2, 1],
      [19, 4, 2, 2],
    ]),
    { n: 4, firstCheck: 3, beforeRaf: 1, sameTimestamp: 1 },
  )
})

test('measure down to geometry per event, exclude warmups and split actual keys', () => {
  const lazy = Array.from({ length: 12 }, (_, i) => ({
    pointerdown: 10,
    click: 12,
    dom: 13,
    layout: 14 + i,
  }))
  const search = ['2', '5', '7', 'Backspace', 'Backspace', 'Backspace'].map((key, i) => ({
    key,
    keydown: i * 10,
    input: i * 10 + 1,
    dom: i * 10 + 2,
    layout: i * 10 + 3 + i,
  }))
  assert.deepEqual(geometry({ lazy, eager: [], editor: [], search }, 2), {
    'lazy.toggle': [10, 11],
    'lazy.preview': [12, 13],
    'lazy.rail': [14, 15],
    'search.search': [5, 6, 7, 8],
    'search.type': [5],
    'search.delete': [6, 7, 8],
  })
})

test('replay alpha-2-layer without treating the previous React release as an identical control', () => {
  const read = name =>
    JSON.parse(
      gunzipSync(readFileSync(new URL('../reports/alpha-2-layer/' + name + '.json.gz', import.meta.url))),
    )
  const result = details(read('raw'), read('inputs'))
  assert(!result.aa.enabled)
  assert(!result.ids.includes('react-base'))
  assert(result.ids.includes('sloy-page-base'))
  assert.match(markdown(result), /Page до изменений/)
  assert.match(markdown(result), /Контроль A\/A пропущен/)
  const page = 'sloy-page'
  const [webkit, chromium] = result.engines
  const pairs = result.engines.flatMap(e => e.response.filter(row => !row.key.startsWith('startup.')))
  assert.equal(pairs.length, 16)
  assert.equal(
    pairs.reduce((n, row) => n + row.values[page].vsReact.wins, 0),
    98,
  )
  for (const entry of result.engines) {
    assert(entry.scroll.every(row => row.n === 1728))
    assert(entry.toGeometry.filter(row => row.key.endsWith('.delete')).every(row => row.n === 144))
    assert.equal(entry.toGeometry.find(row => row.key === 'search.type').n, 144)
  }
  const checks = chromium.checks.find(row => row.key === 'eager.toggle').values
  assert.equal(checks[page].firstCheck, 282)
  assert.equal(checks.react.firstCheck, 279)
  assert.equal(checks.react.n, 288)
  const preview = webkit.toGeometry.find(row => row.key === 'eager.preview')
  assert(preview.values['sloy-page-base'].p50 > 0)
  assert.equal(preview.values[page].vsReact.losses, 12)
  assert.equal(preview.values[page].p50.toFixed(3), '1.040')
})

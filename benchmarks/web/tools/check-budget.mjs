// Deterministic transfer checks, separate from any wall-clock thresholds.
// Include all emitted application files, even ones that a browser could defer.
// Compact Page and Stack compile Wasm at opt-level 2 for event speed, while
// the full host keeps opt-level "s" for size. Raw Wasm therefore orders
// Page < Stack < full, gzip Wasm is compared between the compact profiles,
// and JS plus CSS gzip stays below React.
import { strict as assert } from 'node:assert'
import { parseArgs } from 'node:util'
import { prepare } from './serve.mjs'

const { values } = parseArgs({
  options: { baseline: { type: 'boolean' }, stack: { type: 'boolean' }, json: { type: 'boolean' } },
})
const ids = ['sloy', 'sloy-page', 'react']
if (values.stack) ids.push('sloy-stack')
if (values.baseline) ids.unshift('sloy-base', 'sloy-page-base')
if (values.stack && values.baseline) ids.unshift('react-base')
function sizes(id) {
  const files = [...prepare(id)]
    .map(([path, { body, raw, sha256 }]) => ({ path, raw, bytes: body.length, sha256 }))
    .sort((a, b) => a.path.localeCompare(b.path))
  const raw = files.reduce((sum, file) => sum + file.raw, 0)
  const gzip = files.reduce((sum, file) => sum + file.bytes, 0)
  return { raw, gzip, files }
}
const apps = Object.fromEntries(ids.map(id => [id, sizes(id)]))
function digest(id, path) {
  const file = apps[id].files.find(f => f.path === path)
  assert(file, id + ' missing ' + path)
  return file.sha256
}
for (const id of ids)
  assert.equal(digest(id, '/Bench.ttf'), digest('react', '/Bench.ttf'), 'Different font in ' + id)
const wasm = id => apps[id].files.find(f => f.path === '/atlas.wasm')
assert(wasm('sloy-page').raw < wasm('sloy').raw, 'Page must reduce raw Wasm')
if (values.stack) {
  assert(wasm('sloy-stack').raw < wasm('sloy').raw, 'Stack must reduce raw Wasm')
  assert(wasm('sloy-page').raw < wasm('sloy-stack').raw, 'Page includes unused navigation code')
  assert(
    wasm('sloy-page').bytes < wasm('sloy-stack').bytes,
    'Page includes extra compressed Wasm over Stack',
  )
}
if (values.baseline && wasm('sloy-base').raw === wasm('sloy-page-base').raw)
  assert.equal(digest('sloy-base', '/atlas.wasm'), digest('sloy-page-base', '/atlas.wasm'))
if (values.json) console.log(JSON.stringify(apps, null, 2))
else console.table(ids.map(id => ({ id, raw: apps[id].raw, gzip: apps[id].gzip })))
const scriptGzip = id =>
  apps[id].files.filter(file => !file.path.endsWith('.wasm')).reduce((sum, file) => sum + file.bytes, 0)
for (const [id, name] of [
  ['sloy-page', 'Page'],
  ['sloy-stack', 'Stack'],
]) {
  if (!apps[id]) continue
  assert(scriptGzip(id) < scriptGzip('react'), name + ' JS and CSS exceeded the React gzip budget')
}
assert(apps['sloy-page'].raw < apps.react.raw, 'Page exceeded the React raw budget')
for (const unit of ['raw', 'gzip']) {
  if (values.stack)
    assert(apps['sloy-stack'][unit] < apps.sloy[unit], 'Stack exceeded the full ' + unit + ' budget')
  if (values.baseline)
    for (const id of ['sloy', 'sloy-page'])
      assert(apps[id][unit] < apps[id + '-base'][unit], id + ' grew against the ' + unit + ' baseline')
}

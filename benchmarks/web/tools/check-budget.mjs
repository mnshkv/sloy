// Deterministic transfer checks, separate from any wall-clock thresholds.
// Include all emitted application files, even ones a browser could defer.
import { strict as assert } from 'node:assert'
import { parseArgs } from 'node:util'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { prepare } from './serve.mjs'
import { dist } from './config.mjs'

const { values } = parseArgs({
  options: { baseline: { type: 'boolean' }, stack: { type: 'boolean' }, json: { type: 'boolean' } },
})
const ids = ['sloy', 'sloy-page', 'react']
if (values.stack) ids.push('sloy-stack')
if (values.baseline) ids.unshift('sloy-base', 'sloy-page-base')
if (values.stack && values.baseline) ids.unshift('react-base')
// Count what a browser fetches for the initial screen: index.html (including
// inline styles), its modulepreload/stylesheet references, every static import
// reachable from the entry chunks, the Wasm module and the font. Deferred
// chunks and their CSS stay in the build but are not part of the transfer
// budget.
function initialFiles(id) {
  const prepared = prepare(id)
  const html = readFileSync(join(dist, id, 'index.html'), 'utf8')
  const selected = new Set(['/index.html', '/Bench.ttf'])
  if (prepared.has('/atlas.wasm')) selected.add('/atlas.wasm')
  const add = path => {
    const clean = path.replace(/^\.\//, '')
    if (!clean || clean.startsWith('http') || clean.startsWith('data:')) return
    const name = '/' + clean.replace(/^\//, '')
    if (!prepared.has(name) || selected.has(name)) return
    selected.add(name)
    if (!name.endsWith('.js')) return
    const code = readFileSync(join(dist, id, name.slice(1)), 'utf8')
    for (const match of code.matchAll(/(?:from|import)\s*["']\.\/([^"']+\.js)["']/g))
      add('assets/' + match[1])
  }
  for (const match of html.matchAll(/(?:src|href)="([^"]+)"/g)) add(match[1])
  return [...selected].sort()
}
function sizes(id) {
  const prepared = prepare(id)
  const files = initialFiles(id)
    .map(path => {
      const { body, raw, sha256 } = prepared.get(path)
      return { path, raw, bytes: body.length, sha256 }
    })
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
for (const unit of ['raw', 'bytes']) {
  assert(wasm('sloy-page')[unit] < wasm('sloy')[unit], 'Page must reduce Wasm ' + unit)
  if (values.stack) {
    assert(wasm('sloy-stack')[unit] < wasm('sloy')[unit], 'Stack must reduce Wasm ' + unit)
    assert(wasm('sloy-page')[unit] < wasm('sloy-stack')[unit], 'Page includes unused navigation code')
  }
}
if (values.baseline && wasm('sloy-base').raw === wasm('sloy-page-base').raw)
  assert.equal(digest('sloy-base', '/atlas.wasm'), digest('sloy-page-base', '/atlas.wasm'))
if (values.json) console.log(JSON.stringify(apps, null, 2))
else console.table(ids.map(id => ({ id, raw: apps[id].raw, gzip: apps[id].gzip })))
// Page is the single-screen profile and must stay lighter than React in both
// uncompressed and compressed transfer sizes. Stack adds navigation and the
// toolbar, so its total transfer is larger than React; it is checked against
// the full host and by its JS+CSS gzip against React.
const scriptGzip = id =>
  apps[id].files.filter(file => !file.path.endsWith('.wasm')).reduce((sum, file) => sum + file.bytes, 0)
for (const unit of ['raw', 'gzip']) {
  assert(apps['sloy-page'][unit] < apps.react[unit], 'Page exceeded the React ' + unit + ' budget')
  if (values.stack) {
    assert(apps['sloy-stack'][unit] < apps.sloy[unit], 'Stack exceeded the full ' + unit + ' budget')
    if (values.baseline)
      for (const id of ['sloy', 'sloy-page'])
        assert(apps[id][unit] < apps[id + '-base'][unit], id + ' grew against the ' + unit + ' baseline')
  }
}
for (const unit of ['raw', 'gzip']) {
  assert(apps.sloy[unit] < apps.react[unit], 'Sloy exceeded the React ' + unit + ' budget')
  if (values.stack)
    assert(apps['sloy-stack'][unit] < apps.react[unit], 'Stack exceeded the React ' + unit + ' budget')
}
if (values.stack) {
  assert(scriptGzip('sloy-stack') < scriptGzip('react'), 'Stack JS and CSS exceeded the React gzip budget')
  assert(scriptGzip('sloy') < scriptGzip('react'), 'Sloy JS and CSS exceeded the React gzip budget')
}

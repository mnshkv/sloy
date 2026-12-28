// Separate the cost of upgrading Page from opting into a new stacking context.
// Load the unmodified app's Wasm under the exact JS and CSS of the new Page.
import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { gunzipSync, gzipSync } from 'node:zlib'
import { measureInputs, segments } from './input-timing.mjs'
import { launch } from './launch.mjs'
import { prepare, serve } from './serve.mjs'
import { actions, describe } from './statistics.mjs'

const { values } = parseArgs({
  options: {
    read: { type: 'string' },
    plain: { type: 'string' },
    out: { type: 'string' },
    segment: { type: 'string', default: 'dom' },
  },
})
assert(['dom', 'down', 'layout'].includes(values.segment), 'Choose dom, down or layout')
assert(!values.read || !(values.plain || values.out), 'Choose either --read or --plain and --out')
const apps = ['prior', 'default', 'isolate']
const engines = ['webkit', 'chromium-gpu']
// Each build occupies each position twice, once with each engine order.
const orders = [
  [0, 1, 2],
  [2, 1, 0],
  [1, 2, 0],
  [0, 2, 1],
  [2, 0, 1],
  [1, 0, 2],
]
const plan = { rounds: orders.length, samples: 24, warmup: 12, layout: true, isolated: true }

async function measure() {
  assert(values.plain && values.out, 'Pass --plain=path/to/atlas.wasm --out=results/experiment.json.gz')
  assert(!existsSync(values.out), 'Choose a new --out file')
  const raw = readFileSync(values.plain)
  const files = { prior: prepare('sloy-page-base'), isolate: prepare('sloy-page') }
  files.default = new Map(files.isolate)
  files.default.set('/atlas.wasm', {
    body: gzipSync(raw, { level: 6 }),
    raw: raw.length,
    sha256: createHash('sha256').update(raw).digest('hex'),
  })
  const hashes = apps.map(id => files[id].get('/atlas.wasm').sha256)
  assert.equal(new Set(hashes).size, apps.length, 'Expected three different Wasm builds')
  const data = { start: new Date().toISOString(), plan, runs: [] }
  for (const [round, order] of orders.entries()) {
    for (const engine of round % 2 ? [...engines].reverse() : engines) {
      const browser = await launch(engine)
      try {
        for (const slot of order) {
          const id = apps[slot]
          const server = await serve(files[id], true)
          try {
            const result = await measureInputs(browser, server, plan, round)
            data.runs.push({ id, engine, version: browser.version(), round, ...result })
            console.log('OK', round + 1, engine, id)
          } finally {
            await server.close()
          }
        }
      } finally {
        await browser.close()
      }
    }
  }
  data.end = new Date().toISOString()
  return data
}

const data = values.read ? JSON.parse(gunzipSync(readFileSync(values.read))) : await measure()
assert.deepEqual(data.plan, plan)
assert.equal(data.runs.length, orders.length * apps.length * engines.length)
const assets = new Map()
const samples = new Map()
const versions = new Map()
for (const [i, run] of data.runs.entries()) {
  const { id, engine, round } = run
  const position = Math.floor(i / apps.length)
  assert.equal(round, Math.floor(position / engines.length))
  assert.equal(engine, engines[(position + round) % 2])
  assert.equal(id, apps[orders[round][i % apps.length]])
  assert(run.version, 'Missing browser version')
  if (!versions.has(engine)) versions.set(engine, run.version)
  assert.equal(run.version, versions.get(engine))
  assert.deepEqual(Object.keys(run.events).sort(), Object.keys(actions).sort())
  if (!assets.has(id)) assets.set(id, run.assets)
  assert.deepEqual(run.assets, assets.get(id))
  for (const mode of Object.keys(actions)) {
    const times = segments(mode, run.events[mode], plan, values.segment)
    for (const [action, series] of Object.entries(times)) {
      const key = [engine, mode, action].join(' ')
      if (!samples.has(key)) samples.set(key, { prior: [], default: [], isolate: [] })
      samples.get(key)[id].push(series)
    }
  }
}
const webFiles = id => assets.get(id).filter(f => f.path !== '/atlas.wasm')
assert.deepEqual(webFiles('default'), webFiles('isolate'))
const modules = apps.map(id => assets.get(id).find(f => f.path === '/atlas.wasm').sha256)
assert.equal(new Set(modules).size, apps.length, 'Expected three different Wasm builds')
const rows = []
for (const [scenario, groups] of samples) {
  const row = { scenario }
  for (const id of apps) {
    const { p50, p95 } = describe(groups[id], plan.samples)
    row[id] = p50.toFixed(3) + ' / ' + p95.toFixed(3)
  }
  rows.push(row)
}
if (!values.read) writeFileSync(values.out, gzipSync(JSON.stringify(data), { level: 9 }), { flag: 'wx' })
console.log(values.segment, 'p50 / p95 in ms on the same eight actions')
console.table(rows)

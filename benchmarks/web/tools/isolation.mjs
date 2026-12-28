// Separate an SDK upgrade from changes to the app. Pass a complete Page
// build with the old app sources and the new libraries via --sdk-only.
// --plain replays the earlier isolation experiment, replacing only Wasm.
import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { gunzipSync, gzipSync } from 'node:zlib'
import { measureInputs, segments } from './input-timing.mjs'
import { dist } from './config.mjs'
import { checkHardware, launch, verifyGraphics } from './launch.mjs'
import { geometry, paired } from './response-details.mjs'
import { prepare, serve } from './serve.mjs'
import { actions, describe } from './statistics.mjs'

const { values } = parseArgs({
  options: {
    read: { type: 'string' },
    plain: { type: 'string' },
    'sdk-only': { type: 'string' },
    out: { type: 'string' },
    segment: { type: 'string', default: 'dom' },
  },
})
const toLayout = values.segment === 'press'
assert(toLayout || ['dom', 'down', 'layout'].includes(values.segment), 'Choose dom, down, layout or press')
assert(!values.read || !(values.plain || values['sdk-only'] || values.out), 'Use --read by itself')
const replay = values.read ? JSON.parse(gunzipSync(readFileSync(values.read))) : undefined
const upgrade = replay ? replay.schema === 'atlas-upgrade-1' : !!values['sdk-only']
const current = upgrade ? 'adapted' : 'isolate'
const apps = ['prior', 'default', current]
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
  assert(
    values.out && Boolean(values.plain) !== upgrade,
    'Choose --plain=FILE or --sdk-only=DIR with --out=FILE',
  )
  assert(!existsSync(values.out), 'Choose a new --out file')
  const files = { prior: prepare('sloy-page-base'), [current]: prepare('sloy-page') }
  if (upgrade) {
    files.default = prepare(relative(dist, resolve(values['sdk-only'])))
  } else {
    const raw = readFileSync(values.plain)
    files.default = new Map(files.isolate)
    files.default.set('/atlas.wasm', {
      body: gzipSync(raw, { level: 6 }),
      raw: raw.length,
      sha256: createHash('sha256').update(raw).digest('hex'),
    })
  }
  const hashes = apps.map(id => files[id].get('/atlas.wasm').sha256)
  assert.equal(new Set(hashes).size, apps.length, 'Expected three different Wasm builds')
  const data = {
    schema: upgrade ? 'atlas-upgrade-1' : undefined,
    start: new Date().toISOString(),
    plan,
    runs: [],
  }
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
        if (upgrade && engine === 'chromium-gpu') {
          const renderer = await checkHardware(browser)
          data.renderer ??= renderer
          assert.equal(renderer, data.renderer)
        }
      } finally {
        await browser.close()
      }
    }
  }
  data.end = new Date().toISOString()
  return data
}

const data = replay ?? (await measure())
if (upgrade) verifyGraphics(data.renderer)
else assert.equal(data.schema, undefined)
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
  const press = toLayout && geometry(run.events, plan.warmup)
  for (const mode of Object.keys(actions)) {
    // Validate event order, status and scrollport even when the requested
    // time starts at pointerdown/keydown and ends after the layout read.
    const times = segments(mode, run.events[mode], plan, toLayout ? 'layout' : values.segment)
    for (const [action, series] of Object.entries(times)) {
      const key = [engine, mode, action].join(' ')
      if (!samples.has(key)) samples.set(key, { prior: [], default: [], [current]: [] })
      samples.get(key)[id].push(press ? press[mode + '.' + action] : series)
    }
  }
}
const webFiles = id => assets.get(id).filter(f => f.path !== '/atlas.wasm')
if (upgrade) {
  // Vite rewrites index.html with the current script and stylesheet paths.
  // Both library inputs can affect those files. The font must stay identical.
  const font = id => webFiles(id).find(f => f.path === '/Bench.ttf')
  for (const id of apps) {
    assert(font(id))
    assert.deepEqual(font(id), font('prior'))
    const downloads = assets.get(id)
    assert.equal(downloads.length, 5)
    for (const asset of downloads) assert.match(asset.sha256, /^[a-f0-9]{64}$/)
    for (const suffix of ['.css', '.js', '/atlas.wasm', '/index.html'])
      assert(downloads.some(f => f.path.endsWith(suffix)))
  }
} else assert.deepEqual(webFiles('default'), webFiles('isolate'))
const modules = apps.map(id => assets.get(id).find(f => f.path === '/atlas.wasm').sha256)
assert.equal(new Set(modules).size, apps.length, 'Expected three different Wasm builds')
const rows = []
const comparisons = [
  ['default', 'prior'],
  [current, 'default'],
  [current, 'prior'],
].map(([id, reference]) => ({ id, reference, deltas: [] }))
for (const [scenario, groups] of samples) {
  const row = { scenario }
  const stats = {}
  for (const id of apps) {
    stats[id] = describe(groups[id], plan.samples)
    const { p50, p95 } = stats[id]
    row[id] = p50.toFixed(3) + ' / ' + p95.toFixed(3)
  }
  for (const { id, reference, deltas } of comparisons) deltas.push(paired(stats[id], stats[reference]))
  rows.push(row)
}
if (!values.read) writeFileSync(values.out, gzipSync(JSON.stringify(data), { level: 9 }), { flag: 'wx' })
console.log(values.segment, 'p50 / p95 in ms on the same eight actions')
console.table(rows)
if (upgrade) {
  console.log('Faster / tied / slower across scenarios and paired rounds')
  console.table(
    comparisons.map(({ id, reference, deltas }) => {
      const count = field =>
        [-1, 0, 1].map(sign => deltas.filter(d => Math.sign(d[field]) === sign).length).join(' / ')
      const rounds = ['wins', 'ties', 'losses'].map(field => deltas.reduce((sum, d) => sum + d[field], 0))
      return { id, reference, p50: count('deltaP50'), p95: count('deltaP95'), roundP50: rounds.join(' / ') }
    }),
  )
}

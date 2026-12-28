// Isolate request dependency chains from the usual local timing series.
// Delay each prepared response separately. Parallel fetches can overlap.
// No bandwidth limit, throttled CPU, actual mobile network or service worker.
import { strict as assert } from 'node:assert'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { gunzipSync, gzipSync } from 'node:zlib'
import { visit } from './browser.mjs'
import { dist, repo, roundOrder, web } from './config.mjs'
import { stackApps as apps } from './input-timing.mjs'
import { checkHardware, launch, verifyGraphics } from './launch.mjs'
import { hostInfo, read, source } from './provenance.mjs'
import { prepare, serve } from './serve.mjs'
import { describe } from './statistics.mjs'

const schema = 'atlas-response-delay-1'
const engines = ['webkit', 'chromium-gpu']
const plan = { apps, engines, rounds: 12, delay: 60, mode: 'lazy', count: 1000, isolated: true }

function* schedule() {
  for (let round = 0; round < plan.rounds; round++)
    for (const engine of round % 2 ? [...engines].reverse() : engines)
      for (const id of roundOrder(plan, round)) yield { round, engine, id }
}

// Startup is already recorded. Some browser processes publish resource entries
// after the application reports ready. Wait for the expected entries only and
// keep the last observation intact so replay still rejects incomplete samples.
export async function resourceTimings(paths, timeline = performance, origin = location.origin) {
  let resources
  for (let attempt = 0; attempt < 10; attempt++) {
    if (attempt) await new Promise(resolve => setTimeout(resolve, 20))
    resources = timeline
      .getEntriesByType('resource')
      .filter(e => new URL(e.name).origin === origin)
      .map(({ name, startTime, responseEnd }) => ({
        path: new URL(name).pathname,
        startTime,
        responseEnd,
      }))
    if (
      paths.every(path => {
        const e = resources.find(entry => entry.path === path)
        return (
          e &&
          Number.isFinite(e.startTime) &&
          Number.isFinite(e.responseEnd) &&
          e.startTime >= 0 &&
          e.responseEnd >= e.startTime
        )
      })
    )
      break
  }
  return resources
}

async function run() {
  const files = new Map(apps.map(id => [id, prepare(id)]))
  const builds = Object.fromEntries(
    apps.map(id => [
      id,
      {
        ...read(join(dist, id + '.json')),
        files: Object.fromEntries([...files.get(id)].map(([path, f]) => [path, f.sha256])),
      },
    ]),
  )
  const data = {
    schema,
    plan,
    builds,
    source: source(),
    host: hostInfo(),
    startedAt: new Date().toISOString(),
    node: process.version,
    playwright: read(join(repo, 'node_modules/@playwright/test/package.json')).version,
    runs: [],
  }
  for (const task of schedule()) {
    const { id, engine, round } = task
    const server = await serve(files.get(id), plan.isolated, plan.delay)
    let browser
    try {
      browser = await launch(engine)
      const result = await visit(browser, server, plan, async (page, startup, requests) => {
        const paths = requests.map(r => r.path).filter(path => path !== '/index.html')
        const resources = await page.evaluate(resourceTimings, paths)
        return { startup, requests, resources }
      })
      const renderer = engine === 'chromium-gpu' ? await checkHardware(browser) : undefined
      data.runs.push({ ...task, browser: browser.version(), renderer, ...result })
      console.error(engine, round + 1, '/', plan.rounds, id, result.startup.ready.toFixed(1))
    } finally {
      await browser?.close()
      await server.close()
    }
  }
  data.completedAt = new Date().toISOString()
  return data
}

export function replay(data) {
  assert.equal(data.schema, schema)
  assert.deepEqual(data.plan, plan)
  const steps = [...schedule()]
  assert.equal(data.runs.length, steps.length)
  for (const [i, { round, engine, id, startup, requests, resources, renderer }] of data.runs.entries()) {
    assert.deepEqual({ round, engine, id }, steps[i])
    if (engine === 'chromium-gpu') verifyGraphics(renderer)
    assert.equal(startup.status, '1000 entries / 0 / R')
    assert(startup.ready >= startup.first && startup.first >= plan.delay)
    const manifest = data.builds[id].files
    assert(
      manifest['/index.html'] &&
        manifest['/Bench.ttf'] &&
        Object.keys(manifest).some(p => p.endsWith('.js')),
    )
    const downloads = Object.fromEntries(requests.map(r => [r.path, r.sha256]))
    assert.equal(requests.length, Object.keys(downloads).length, 'Repeated download')
    assert.deepEqual(downloads, manifest, 'Unexpected files for ' + id)
    assert.equal(manifest['/Bench.ttf'], data.builds.react.files['/Bench.ttf'])
    assert.equal(Boolean(manifest['/atlas.wasm']), id.startsWith('sloy'))
    for (const [path, hash] of Object.entries(manifest)) {
      assert.match(hash, /^[a-f0-9]{64}$/)
      if (path === '/index.html') continue
      const resource = resources.find(r => r.path === path)
      assert(
        resource &&
          Number.isFinite(resource.startTime) &&
          Number.isFinite(resource.responseEnd) &&
          resource.startTime >= 0 &&
          resource.responseEnd >= resource.startTime,
        `Invalid resource timing for ${path} in ${engine} ${id} round ${round + 1}: ${JSON.stringify(resource)}`,
      )
    }
  }
  return engines.flatMap(engine =>
    apps.map(id => {
      const rows = data.runs.filter(r => r.id === id && r.engine === engine)
      const measure = key =>
        describe(
          rows.map(r => [r.startup[key]]),
          1,
        )
      const first = measure('first'),
        ready = measure('ready')
      const parallel = id.startsWith('sloy')
        ? rows.filter(({ resources }) => {
            const js = resources.find(r => r.path.endsWith('.js'))
            const wasm = resources.find(r => r.path === '/atlas.wasm')
            return wasm.startTime < js.responseEnd && js.startTime < wasm.responseEnd
          }).length
        : null
      return {
        engine,
        id,
        n: rows.length,
        firstP50: first.p50,
        firstP95: first.p95,
        readyP50: ready.p50,
        readyP95: ready.p95,
        parallel,
      }
    }),
  )
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({
    options: { read: { type: 'string' }, out: { type: 'string' }, json: { type: 'boolean' } },
  })
  assert(!(values.read && values.out))
  const path = values.read ?? values.out ?? join(web, 'results/delay.json.gz')
  if (!values.read) assert(!existsSync(path), 'Output already exists: ' + path)
  const data = values.read ? JSON.parse(gunzipSync(readFileSync(path))) : await run()
  const summary = replay(data)
  if (!values.read) {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, gzipSync(JSON.stringify(data)), { flag: 'wx' })
  }
  if (values.json) console.log(JSON.stringify(summary, null, 2))
  else console.table(summary)
}

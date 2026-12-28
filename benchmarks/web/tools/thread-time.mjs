// Run separately from latency and memory. No browser or dist needed for --read.
// node tools/thread-time.mjs [--rounds 6|12] [--out results/thread-time.json.gz]
import { strict as assert } from 'node:assert'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual, parseArgs } from 'node:util'
import { gunzipSync, gzipSync } from 'node:zlib'
import { frames, visit } from './browser.mjs'
import { dist, repo, roundOrder, web } from './config.mjs'
import { stackApps as apps } from './input-timing.mjs'
import { checkHardware, launch, verifyGraphics } from './launch.mjs'
import { hostInfo, read, source } from './provenance.mjs'
import { prepare, serve } from './serve.mjs'
import { actions } from './statistics.mjs'
import { inputs } from './workloads.mjs'

const schema = 'atlas-thread-time-1'
const modes = Object.keys(actions)
const metrics = [
  'ThreadTime',
  'TaskDuration',
  'ScriptDuration',
  'RecalcStyleDuration',
  'LayoutDuration',
  'Timestamp',
]
const timeDomain = 'threadTicks'
const busyMs = 95
export function planFor(rounds = 12) {
  assert(rounds === 6 || rounds === 12, 'Expected 6 or 12 rounds')
  return {
    apps: [...apps],
    modes: [...modes],
    rounds,
    warmup: 12,
    samples: 24,
    settleFrames: 2,
    engine: 'chromium-gpu',
    isolated: true,
    timeDomain,
  }
}

function* order(plan) {
  for (let round = 0; round < plan.rounds; round++)
    for (const id of roundOrder(plan, round))
      yield { round, id, profiles: round % 2 ? [...modes].reverse() : modes }
}

async function measure(page, work) {
  const session = await page.context().newCDPSession(page)
  try {
    await session.send('Performance.enable', { timeDomain })
    return await work(async () => {
      const result = await session.send('Performance.getMetrics')
      return Object.fromEntries(
        result.metrics.filter(m => metrics.includes(m.name)).map(m => [m.name, m.value]),
      )
    })
  } finally {
    await session.detach()
  }
}

// CDP reports seconds. Timestamp advances even while the thread is asleep.
function delta(start, end) {
  const ms = {}
  for (const k of metrics) {
    assert(Number.isFinite(start[k]) && start[k] >= 0 && Number.isFinite(end[k]) && end[k] >= start[k], k)
    ms[k] = (end[k] - start[k]) * 1000
  }
  assert(ms.Timestamp > 0 && ms.ThreadTime > 0 && ms.ThreadTime <= ms.Timestamp + 2, 'Invalid clocks')
  for (const k of metrics) if (k !== 'Timestamp') assert(ms[k] <= ms.ThreadTime + 2, k)
  return ms
}

export function verifyClocks({ initial, idle, busy }) {
  const wait = delta(initial, idle)
  const work = delta(idle, busy)
  assert(wait.ThreadTime < wait.Timestamp / 2, 'Idle time charged to renderer thread')
  assert(
    work.Timestamp >= busyMs - 1 && work.ThreadTime >= busyMs / 2 && work.TaskDuration >= busyMs / 2,
    'CPU calibration failed',
  )
}

async function calibrate(browser) {
  const page = await browser.newPage()
  try {
    return await measure(page, async snapshot => {
      const initial = await snapshot()
      await page.evaluate(async () => {
        for (let i = 0; i < 6; i++) await new Promise(requestAnimationFrame)
      })
      const idle = await snapshot()
      await page.evaluate(ms => {
        const start = performance.now()
        while (performance.now() - start < ms) {}
      }, busyMs)
      return { initial, idle, busy: await snapshot() }
    })
  } finally {
    await page.close()
  }
}

function validateBuilds(builds) {
  assert.deepEqual(Object.keys(builds).sort(), [...apps].sort())
  for (const id of apps) {
    const { revision, clean, files } = builds[id]
    assert.match(revision, /^[0-9a-f]{40}$/)
    assert.equal(typeof clean, 'boolean')
    assert(files['/index.html'] && files['/Bench.ttf'] && Object.keys(files).some(p => p.endsWith('.js')))
    assert.equal(Boolean(files['/atlas.wasm']), id.startsWith('sloy'))
    assert.equal(files['/Bench.ttf'], builds.react.files['/Bench.ttf'])
    for (const hash of Object.values(files)) assert.match(hash, /^[0-9a-f]{64}$/)
  }
}

async function run(plan) {
  const prepared = new Map(apps.map(id => [id, prepare(id)]))
  const builds = Object.fromEntries(
    apps.map(id => [
      id,
      {
        ...read(join(dist, id + '.json')),
        files: Object.fromEntries([...prepared.get(id)].map(([path, file]) => [path, file.sha256])),
      },
    ]),
  )
  validateBuilds(builds)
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
  const browser = await launch(plan.engine)
  try {
    data.browser = browser.version()
    data.calibration = await calibrate(browser)
    verifyClocks(data.calibration)
    for (const { round, id, profiles } of order(plan)) {
      const server = await serve(prepared.get(id), plan.isolated)
      try {
        for (const mode of profiles) {
          const first = server.requests.length
          const options = mode === 'search' ? { count: 10000 } : { mode }
          const batch = await visit(browser, server, options, page =>
            measure(page, async snapshot => {
              // Both cycles return to the initial state. Keep warmups for replay.
              const cycle = async samples => {
                const series = await inputs(page, mode, { warmup: 0, samples })
                await frames(page, plan.settleFrames)
                return series
              }
              const warmup = await cycle(plan.warmup)
              const initial = await snapshot()
              const series = await cycle(plan.samples)
              return { warmup, initial, series, end: await snapshot() }
            }),
          )
          const requests = server.requests.slice(first)
          const files = Object.fromEntries(requests.map(f => [f.path, f.sha256]))
          assert.equal(requests.length, Object.keys(files).length, 'Repeated download')
          assert.deepEqual(files, builds[id].files, 'Different downloads for ' + id)
          data.runs.push({ round, id, mode, files, ...batch })
        }
        console.error('Chromium', round + 1, '/', plan.rounds, id)
      } finally {
        await server.close()
      }
    }
    data.renderer = await checkHardware(browser)
    data.completedAt = new Date().toISOString()
    return data
  } finally {
    await browser.close()
  }
}

function count(mode, series, expected, elapsedMs = Infinity) {
  assert.deepEqual(Object.keys(series).sort(), [...actions[mode]].sort())
  const events = Object.values(series).flat()
  for (const values of Object.values(series))
    assert.equal(values.length, expected, 'Incomplete input series')
  for (const tuple of events) {
    const [end, report, raf, checks] = tuple
    assert(
      tuple.length === 4 &&
        tuple.every(Number.isFinite) &&
        end >= report &&
        report >= 0 &&
        end >= raf &&
        raf >= 0 &&
        Number.isSafeInteger(checks) &&
        checks >= 1,
      'Invalid input checkpoint',
    )
  }
  // Each action awaits the previous one. probe checkpoints round to 0.001 ms.
  assert(
    events.reduce((total, event) => total + event[0], 0) <= elapsedMs + events.length * 0.001,
    'Actions longer than measurement window',
  )
  return events.length
}

export function summarize(data) {
  const { plan, builds, runs } = data
  assert.equal(data.schema, schema)
  assert.deepEqual(plan, planFor(plan.rounds))
  assert(Date.parse(data.completedAt) > Date.parse(data.startedAt), 'Incomplete measurement')
  assert.match(data.source.revision, /^[0-9a-f]{40}$/)
  assert.equal(typeof data.source.clean, 'boolean')
  for (const value of [
    data.host.cpu,
    data.host.arch,
    data.host.os,
    data.node,
    data.playwright,
    data.browser,
    data.renderer,
  ])
    assert(typeof value === 'string' && value.length)
  verifyGraphics(data.renderer)
  validateBuilds(builds)
  verifyClocks(data.calibration)
  assert.equal(runs.length, plan.rounds * apps.length * modes.length, 'Incomplete rounds')
  const groups = new Map()
  let offset = 0
  let last = data.calibration.busy.Timestamp
  for (const { round, id, profiles } of order(plan))
    for (const mode of profiles) {
      const row = runs[offset++]
      assert(row.round === round && row.id === id && row.mode === mode, 'Unexpected run order')
      assert.deepEqual(row.files, builds[id].files, 'Inconsistent build assets')
      count(mode, row.warmup, plan.warmup)
      const ms = delta(row.initial, row.end)
      assert(row.initial.Timestamp >= last, 'Overlapping measurement windows')
      last = row.end.Timestamp
      const n = count(mode, row.series, plan.samples, ms.Timestamp)
      const key = mode + '/' + id
      if (!groups.has(key)) groups.set(key, { id, mode, n, values: [] })
      groups.get(key).values.push(Object.fromEntries(metrics.map(k => [k, ms[k] / n])))
    }
  return [...groups.values()]
    .map(({ id, mode, n, values }) => {
      assert.equal(values.length, plan.rounds)
      const row = { mode, id, actions: n, rounds: values.length }
      for (const k of metrics) {
        const sorted = values.map(v => v[k]).sort((a, b) => a - b)
        const mid = sorted.length / 2
        row[k === 'Timestamp' ? 'elapsedMs' : k] = (sorted[mid - 1] + sorted[mid]) / 2
      }
      return row
    })
    .sort(
      (a, b) => modes.indexOf(a.mode) - modes.indexOf(b.mode) || apps.indexOf(a.id) - apps.indexOf(b.id),
    )
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({
    options: {
      read: { type: 'string' },
      out: { type: 'string' },
      rounds: { type: 'string' },
      json: { type: 'boolean' },
    },
  })
  const path = values.read ?? values.out ?? join(web, 'results', 'thread-time.json.gz')
  const compressed = path.endsWith('.gz')
  let data
  if (values.read) {
    assert(!values.out && !values.rounds, '--read only accepts --json')
    const bytes = readFileSync(path)
    data = JSON.parse(compressed ? gunzipSync(bytes) : bytes)
  } else {
    assert(!existsSync(path), 'Output already exists: ' + path)
    mkdirSync(dirname(path), { recursive: true })
    data = await run(planFor(Number(values.rounds ?? 12)))
  }
  const rows = summarize(data)
  if (!values.read) {
    const text = JSON.stringify(data) + '\n'
    writeFileSync(path, compressed ? gzipSync(text) : text, { flag: 'wx' })
  }
  if (values.json) console.log(JSON.stringify(rows, null, 2))
  else {
    console.log('Chromium', data.browser, '·', data.renderer)
    console.log(
      'Медианы по раундам, мс на действие. Счётчики потока рендерера пересекаются. Складывать их нельзя.',
    )
    console.log(
      'В списках учтены выбор, карточка и перенос панели. В полях касание для фокуса входит во время серии, число действий равно числу нажатий клавиш.',
    )
    console.log(
      'Включена работа измерительного скрипта. elapsedMs учитывает также паузы между действиями и ожидание rAF. Прогрев исключён.',
    )
    if (isDeepStrictEqual(data.builds.react.files, data.builds['react-base'].files))
      console.log('Файлы React и react-base совпадают по SHA-256. Это контроль A/A.')
    console.table(
      rows.map(row =>
        Object.fromEntries(
          Object.entries(row).map(([k, v]) => [k, typeof v === 'number' ? +v.toFixed(3) : v]),
        ),
      ),
    )
  }
}

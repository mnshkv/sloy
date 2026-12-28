// Cross-check Atlas publication inputs without loading Playwright, dist or git.
// node tools/check-series.mjs DIR [--revision SHA] [--previous PREVIOUS_REPORT_DIR]
// Complements the individual replays, which check the actual events and counters.
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { gunzipSync } from 'node:zlib'

// This is an independent specification of the 12-round publication plan.
// A shortened local run remains useful but must not pass as the full comparison.
const apps = ['sloy-page-base', 'react-base', 'sloy', 'sloy-page', 'sloy-stack', 'react']
const engines = ['webkit', 'chromium-gpu']
const modes = ['lazy', 'eager', 'editor', 'search']
const listActions = ['toggle', 'preview', 'rail']
const tasks = { lazy: listActions, eager: listActions, editor: ['editor'], search: ['search'] }
const timing = { apps, rounds: 12, isolated: true }
const actions = { warmup: 12, samples: 24 }
const plans = {
  raw: { ...timing, ...actions, engines, cold: 4, steps: 144, effects: false },
  inputs: { ...timing, ...actions, engines, fromDown: true, layout: true, smoke: false },
  thread: { ...timing, ...actions, engine: engines[1], modes, settleFrames: 2, timeDomain: 'threadTicks' },
  delay: { ...timing, engines, mode: 'lazy', count: 1000, delay: 60 },
}
const equal = assert.deepEqual
const keys = (obj, names, label) => equal(Object.keys(obj).sort(), [...names].sort(), label)
const ordered = files => [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
const text = (value, label) => assert(typeof value === 'string' && value.trim(), label)

function load(dir, file) {
  const bytes = readFileSync(join(dir, file))
  return JSON.parse(file.endsWith('.gz') ? gunzipSync(bytes) : bytes)
}

export function readReport(dir) {
  return {
    budget: load(dir, 'budget.json'),
    raw: load(dir, 'raw.json.gz'),
    inputs: load(dir, 'inputs.json.gz'),
    memory: load(dir, 'memory.json'),
    thread: load(dir, 'thread-time.json.gz'),
    delay: load(dir, 'delay.json.gz'),
  }
}

function manifests(budget) {
  // The full baseline is sometimes included for size checks only.
  keys(budget, budget['sloy-base'] ? [...apps, 'sloy-base'] : apps, 'Budget applications')
  const files = {}
  for (const [id, entry] of Object.entries(budget)) {
    let raw = 0,
      gzip = 0
    const hashes = {}
    for (const file of entry.files) {
      const { path, sha256, bytes } = file
      assert.match(path, /^\/.+/, id)
      assert(!Object.hasOwn(hashes, path), id + ' duplicate path ' + path)
      assert.match(sha256, /^[a-f0-9]{64}$/, id + path)
      assert(
        Number.isSafeInteger(file.raw) && file.raw > 0 && Number.isSafeInteger(bytes) && bytes > 0,
        id + path,
      )
      hashes[path] = sha256
      raw += file.raw
      gzip += bytes
    }
    equal([entry.raw, entry.gzip], [raw, gzip], id + ' budget totals')
    assert(
      hashes['/index.html'] && hashes['/Bench.ttf'] && Object.keys(hashes).some(p => p.endsWith('.js')),
      id,
    )
    equal(Boolean(hashes['/atlas.wasm']), id.startsWith('sloy'), id + ' Wasm')
    files[id] = hashes
  }
  for (const [id, hashes] of Object.entries(files))
    equal(hashes['/Bench.ttf'], files.react['/Bench.ttf'], id + ' font')
  equal(
    ordered(budget['react-base'].files),
    ordered(budget.react.files),
    'React A/A requires identical bytes, hashes and paths',
  )
  return files
}

function verifyBuilds({ raw, inputs, thread, delay, memory, budget }, revision, previous) {
  const current = raw.builds.sloy
  const prior = raw.builds['sloy-page-base']
  const files = manifests(budget)
  for (const build of [current, prior]) {
    assert.match(build.revision, /^[a-f0-9]{40}$/)
    equal(build.clean, true, 'Dirty build ' + build.revision)
    for (const field of ['node', 'vite', 'typescript', 'sloy', 'rust', 'react', 'react-dom'])
      text(build[field], build.revision + ' missing ' + field)
  }
  assert.notEqual(prior.revision, current.revision, 'Expected a preceding baseline')
  for (const name of ['react', 'react-dom']) equal(current[name], prior[name], name + ' A/A version')
  if (revision !== undefined) equal(current.revision, revision, 'Unexpected measured revision')
  if (previous !== undefined) {
    const old = load(previous, 'raw.json.gz')
    const sizes = load(previous, 'budget.json')
    equal(old.source, { revision: prior.revision, clean: true }, 'Previous report revision')
    for (const id of ['sloy-page', 'react', 'sloy']) {
      if (!budget[id + '-base']) continue
      equal(old.builds[id], prior, id + ' previous build')
      equal(budget[id + '-base'], sizes[id], id + ' previous budget')
    }
  }
  for (const [name, item] of Object.entries({ raw, inputs, memory, thread, delay }))
    keys(item.builds, apps, name + ' applications')
  for (const id of apps) {
    const build = id.endsWith('-base') ? prior : current
    equal(raw.builds[id], build, 'raw ' + id)
    equal(inputs.builds[id], build, 'inputs ' + id)
    equal(memory.builds[id], { revision: build.revision, files: files[id] }, 'memory ' + id)
    for (const [name, item] of Object.entries({ thread, delay }))
      equal(item.builds[id], { ...build, files: files[id] }, name + ' ' + id)
  }
  return files
}

// Six variants, two complete counterbalanced blocks. Each browser is launched
// once per variant and round in raw, inputs and delay. Thread time reuses one.
function schedule() {
  const dual = [],
    cpu = [],
    heap = []
  for (let round = 0; round < timing.rounds; round++) {
    const start = round + Math.floor(round / apps.length)
    const order = [0, 1, -1, 2, -2, 3].map(d => apps[(start + d + apps.length) % apps.length])
    for (const engine of round % 2 ? [...engines].reverse() : engines)
      for (const id of order) dual.push({ round, id, engine })
    for (const id of order)
      for (const mode of round % 2 ? [...modes].reverse() : modes) cpu.push({ round, id, mode })
    if (round < apps.length)
      for (const id of [...apps.slice(round), ...apps.slice(0, round)])
        for (const mode of modes) heap.push({ round, id, mode })
  }
  return { raw: dual, inputs: dual, delay: dual, thread: cpu, memory: heap }
}

// Check actual sample counts as well as the plans. The DOM trace retains
// warmups inline. The CPU trace stores them separately. Raw excludes them.
function verifyCounts(name, row, label) {
  function series(mode, events, count) {
    keys(events, tasks[mode], label + ' ' + mode + ' actions')
    for (const key of tasks[mode]) equal(events[key].length, count, label + ' ' + mode + ' ' + key)
  }
  if (name === 'raw') {
    equal(row.backend, row.id, label + ' backend')
    keys(row.input, modes, label + ' modes')
    for (const mode of modes) series(mode, row.input[mode], actions.samples)
    for (const mode of ['lazy', 'eager']) {
      equal(row.startup[mode].length, plans.raw.cold, label + ' ' + mode + ' starts')
      equal(row.scroll[mode].intervals.length, plans.raw.steps, label + ' ' + mode + ' scroll')
    }
  } else if (name === 'inputs') {
    keys(row.events, modes, label + ' modes')
    for (const mode of modes)
      equal(
        row.events[mode].length,
        tasks[mode].length * (actions.warmup + actions.samples),
        label + ' ' + mode,
      )
  } else if (name === 'thread') {
    series(row.mode, row.warmup, actions.warmup)
    series(row.mode, row.series, actions.samples)
  } else if (name === 'delay') {
    const { first, ready, status } = row.startup
    equal(status, plans.delay.count + ' entries / 0 / R', label + ' startup state')
    assert(
      Number.isFinite(ready) && Number.isFinite(first) && ready >= first && first >= plans.delay.delay,
      label + ' startup',
    )
  }
}

export function verifyCombined(data, { revision, previous } = {}) {
  const { raw, inputs, thread, memory, budget } = data
  const schemas = {
    raw: 1,
    inputs: 'atlas-input-dom-v1',
    thread: 'atlas-thread-time-1',
    memory: 'atlas-memory-1',
    delay: 'atlas-response-delay-1',
  }
  for (const [name, schema] of Object.entries(schemas)) equal(data[name].schema, schema, name + ' schema')
  const files = verifyBuilds(data, revision, previous)
  const { runner, playwright } = raw.versions
  const { cpu, arch, os } = raw.host
  for (const [key, value] of Object.entries({ runner, playwright, cpu, arch, os })) text(value, key)
  equal(raw.versions, { ...raw.builds.sloy, runner, playwright }, 'Suite versions')
  equal(inputs.versions, { runner, playwright }, 'Input runner')
  const windows = []
  for (const [name, plan] of Object.entries(plans)) {
    const item = data[name]
    equal(item.plan, plan, name + ' measurement plan')
    equal(item.source, { revision: raw.builds.sloy.revision, clean: true }, name + ' source')
    equal(item.host, raw.host, name + ' host')
    if (name === 'thread' || name === 'delay')
      equal([item.node, item.playwright], [runner, playwright], name + ' runner')
    const start = Date.parse(item.startedAt),
      end = Date.parse(item.completedAt)
    assert(start < end, name + ' timestamps')
    windows.push({ name, start, end })
  }
  windows.sort((a, b) => a.start - b.start)
  for (let i = 1; i < windows.length; i++)
    assert(windows[i - 1].end <= windows[i].start, windows[i - 1].name + ' overlaps ' + windows[i].name)
  equal(
    [memory.cpu, memory.arch, memory.platform],
    [cpu, arch, os.startsWith('macOS ') ? 'darwin' : os.split(' ')[0]],
    'Memory host',
  )
  const versions = Object.fromEntries(
    engines.map(engine => [engine, raw.runs.find(r => r.engine === engine)?.version]),
  )
  const { renderer } = thread
  for (const engine of engines) text(versions[engine], engine + ' version')
  text(renderer, 'GPU')
  assert.doesNotMatch(
    renderer,
    /SwiftShader|llvmpipe|Software Rasterizer|Basic Render Driver|softpipe|^WebKit WebGL$/i,
  )
  for (const item of [memory, thread])
    equal([item.browser, item.renderer], [versions['chromium-gpu'], renderer], item.schema + ' browser')
  for (const [name, slots] of Object.entries(schedule())) {
    const { runs } = data[name]
    equal(runs.length, slots.length, name + ' run count')
    for (const [i, slot] of slots.entries()) {
      const row = runs[i],
        label = name + ' run ' + i + ' ' + slot.id
      for (const [key, value] of Object.entries(slot)) equal(row[key], value, label + ' ' + key)
      if (slot.engine) {
        equal(name === 'delay' ? row.browser : row.version, versions[slot.engine], label + ' version')
        if (slot.engine === 'chromium-gpu') equal(row.renderer, renderer, label + ' renderer')
        const downloads = name === 'delay' ? row.requests : row.assets
        equal(ordered(downloads), ordered(budget[slot.id].files), label + ' downloads')
      }
      if (name === 'thread') equal(row.files, files[slot.id], label + ' files')
      verifyCounts(name, row, label)
    }
  }
  return {
    revision: raw.source.revision,
    baseline: raw.builds['sloy-page-base'].revision,
    versions,
    renderer,
    apps: apps.length,
    rounds: timing.rounds,
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { revision: { type: 'string' }, previous: { type: 'string' } },
  })
  assert.equal(positionals.length, 1, 'Expected a staged report directory')
  console.log('Verified Atlas series and React A/A', verifyCombined(readReport(positionals[0]), values))
}

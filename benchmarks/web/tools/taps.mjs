// Diagnostic only. Extra listeners are installed in a separate series so they
// do not change the normal Atlas timings. Both modes use real input on DOM builds.
import { strict as assert } from 'node:assert'
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { gzipSync, gunzipSync } from 'node:zlib'
import { parseArgs } from 'node:util'
import { visit } from './browser.mjs'
import { dist, web, roundOrder } from './config.mjs'
import { inputApps, inputSchema, measureInputs, reportInputs, stackApps } from './input-timing.mjs'
import { launch, checkHardware } from './launch.mjs'
import { read, source, hostInfo } from './provenance.mjs'
import { prepare, serve } from './serve.mjs'
import { inputs } from './workloads.mjs'
import { describe } from './statistics.mjs'

function collect() {
  const label = document.querySelector('[data-sl-style="status"], .atlas .head p')
  if (!label) throw Error('No Atlas status label')
  const events = []
  let current
  for (const type of ['pointerdown', 'pointerup', 'click']) {
    addEventListener(
      type,
      e => {
        const now = performance.now()
        if (!e.isTrusted) return
        if (type === 'pointerdown') {
          current = { y: Math.round(e.clientY) }
          events.push(current)
          const tap = current
          requestAnimationFrame(() => {
            tap.frame = performance.now()
          })
        }
        if (current) current[type] = now
      },
      true,
    )
  }
  new MutationObserver(() => {
    if (current) current.dom ??= performance.now()
  }).observe(label, { characterData: true, childList: true, subtree: true })
  window.readTaps = () => events
}

async function measure(page, plan) {
  await page.evaluate(collect)
  const input = await inputs(page, 'lazy', plan)
  const events = await page.evaluate(() => window.readTaps())
  const actions = { toggle: 179, preview: 44, rail: 104 }
  const total = plan.samples + plan.warmup
  assert.equal(events.length, 3 * total)
  const result = {}
  for (const [name, y] of Object.entries(actions)) {
    const taps = events.filter(e => e.y === y)
    assert.equal(taps.length, total)
    result[name] = taps.slice(plan.warmup).map(({ pointerdown, pointerup, click, dom, frame }, i) => {
      assert(
        pointerdown <= pointerup && pointerup <= click && click <= dom && frame >= pointerdown,
        'Missing or reordered tap events',
      )
      const [end, , , checks] = input[name][i]
      const ms = t => +(t - pointerdown).toFixed(3)
      return { up: ms(pointerup), click: ms(click), dom: ms(dom), raf: ms(frame), end, checks }
    })
  }
  return result
}

function report({ plan, runs, completedAt }) {
  assert(completedAt && runs.length === plan.rounds * plan.engines.length * plan.apps.length)
  const summary = []
  for (const engine of plan.engines) {
    for (const id of plan.apps) {
      const batches = runs.filter(r => r.engine === engine && r.id === id)
      assert.deepEqual(
        batches.map(r => r.round),
        Array.from({ length: plan.rounds }, (_, i) => i),
      )
      for (const action of ['toggle', 'preview', 'rail']) {
        const groups = batches.map(r => r.events[action])
        const p95 = fn =>
          +describe(
            groups.map(group => group.map(fn)),
            plan.samples,
          ).p95.toFixed(3)
        for (const t of groups.flat())
          assert(
            t.up <= t.click &&
              t.click <= t.dom &&
              t.raf <= t.end &&
              Number.isInteger(t.checks) &&
              t.checks >= 1,
          )
        const late = groups.flat().filter(t => t.checks > 1)
        summary.push({
          engine,
          id,
          action,
          n: plan.samples * plan.rounds,
          downToUp: p95(t => t.up),
          downToClick: p95(t => t.click),
          clickToDOM: p95(t => t.dom - t.click),
          downToCheck: p95(t => t.end),
          late: late.length,
          lateClickAfterRAF: late.filter(t => t.click > t.raf).length,
        })
      }
    }
  }
  console.log('p95 in ms per segment. Late counts taps that needed more than one check.')
  console.table(summary)
}

const { values } = parseArgs({
  options: {
    smoke: { type: 'boolean' },
    software: { type: 'boolean' },
    extended: { type: 'boolean' },
    stack: { type: 'boolean' },
    read: { type: 'string' },
  },
})
if (values.read) {
  const data = JSON.parse(gunzipSync(readFileSync(values.read)))
  if (data.schema === inputSchema) reportInputs(data)
  else report(data)
} else {
  if (values.stack && !values.extended) throw Error('Use --stack with --extended')
  const apps = values.stack
    ? stackApps
    : values.extended
      ? inputApps
      : ['sloy-base', 'sloy', 'sloy-page', 'react']
  const plan = {
    apps,
    engines: ['webkit', values.software ? 'chromium' : 'chromium-gpu'],
    warmup: values.smoke ? 2 : 12,
    samples: values.smoke ? 4 : 24,
    rounds: values.smoke ? 1 : values.stack ? 2 * apps.length : apps.length,
  }
  const builds = Object.fromEntries(plan.apps.map(id => [id, read(join(dist, id + '.json'))]))
  const assets = new Map(plan.apps.map(id => [id, prepare(id)]))
  const data = { plan, builds, source: source(), startedAt: new Date().toISOString(), runs: [] }
  if (values.extended) {
    plan.isolated = true
    plan.fromDown = true
    if (values.stack) plan.layout = true
    plan.smoke = !!values.smoke
    data.schema = inputSchema
    data.host = hostInfo()
    data.versions = {
      runner: process.version,
      playwright: createRequire(import.meta.url)('@playwright/test/package.json').version,
    }
  }
  for (let round = 0; round < plan.rounds; round++) {
    const engines = round % 2 ? [...plan.engines].reverse() : plan.engines
    for (const engine of engines) {
      for (const id of roundOrder(plan, round)) {
        const server = await serve(assets.get(id), true)
        let browser
        try {
          browser = await launch(engine)
          const result = values.extended
            ? await measureInputs(browser, server, plan, round)
            : { events: await visit(browser, server, {}, page => measure(page, plan)) }
          const renderer = engine === 'chromium-gpu' ? await checkHardware(browser) : undefined
          data.runs.push({ engine, version: browser.version(), renderer, id, round, ...result })
          console.log('OK', round + 1, engine, id)
        } finally {
          await browser?.close()
          await server.close()
        }
      }
    }
  }
  data.completedAt = new Date().toISOString()
  if (values.extended) reportInputs(data)
  const name = values.extended ? (values.software ? 'inputs-software' : 'inputs') : 'taps'
  const path = join(
    web,
    'results',
    name + (values.stack ? '-stack' : '') + (values.smoke ? '-smoke' : '') + '.json.gz',
  )
  mkdirSync(join(web, 'results'), { recursive: true })
  writeFileSync(path, gzipSync(JSON.stringify(data) + '\n', { level: 9 }))
  console.log('Wrote', path)
  if (!values.extended) report(data)
}

import { strict as assert } from 'node:assert'
import { visit } from './browser.mjs'
import { verifyGraphics } from './launch.mjs'
import { actions, describe } from './statistics.mjs'
import { editStatus, status } from './verify.mjs'
import { inputs } from './workloads.mjs'

export const inputApps = ['sloy-base', 'sloy-page-base', 'sloy', 'sloy-page', 'react']
// Both DOM apps changed their layout rules. Keep both preceding builds.
export const stackApps = ['sloy-page-base', 'react-base', 'sloy', 'sloy-page', 'sloy-stack', 'react']
export const inputSchema = 'atlas-input-dom-v1'

// The editor and search workloads tap the field to focus it. Only a trusted
// keydown starts a keyboard sample, and the timed segment starts at input.
function observe({ typing, initial, layout }) {
  const labels = document.querySelectorAll('[data-sl-style="status"], .atlas .head p')
  const label = labels[0]
  if (labels.length !== 1 || label.textContent !== initial) throw Error('Unexpected Atlas status')
  const list = layout && document.querySelector('#atlas .sl-page-scroll, .atlas .list')
  if (layout && !list) throw Error('Missing Atlas scroll container')
  const types = typing ? ['keydown', 'input'] : ['pointerdown', 'pointerup', 'click']
  const events = []
  let current
  for (const type of types) {
    addEventListener(
      type,
      e => {
        const now = performance.now()
        if (!e.isTrusted) return
        if (type === types[0]) {
          if (current && current.dom === undefined) throw Error('Missing status mutation')
          current = typing ? { key: e.key } : { y: Math.round(e.clientY) }
          events.push(current)
        }
        if (!current || current[type] !== undefined) throw Error('Unexpected ' + type)
        current[type] = now
      },
      true,
    )
  }
  // Timestamp before any text reads. The observer target, options and callback
  // are identical for both frameworks, independent of their atlasReport hooks.
  new MutationObserver(() => {
    const now = performance.now()
    if (current && current.dom === undefined) {
      current.dom = now
      if (list) {
        // Deliberately flush the same scrollport *after* timing the mutation.
        // Never do this in the primary, uninstrumented frame series.
        const rect = list.getBoundingClientRect()
        current.layout = performance.now()
        current.box = [rect.x, rect.y, rect.width, rect.height]
      }
      current.status = label.textContent
    }
  }).observe(label, { characterData: true, childList: true, subtree: true })
  window.readInputs = () => events
}

export async function measureInputs(browser, server, plan, round) {
  const events = {}
  let assets
  const modes = round % 2 ? ['eager', 'lazy'] : ['lazy', 'eager']
  for (const mode of [...modes, 'editor', 'search']) {
    const options = mode === 'search' ? { mode: 'lazy', count: 10000 } : { mode }
    await visit(browser, server, options, async (page, info, requests) => {
      const files = requests.slice().sort((a, b) => a.path.localeCompare(b.path))
      assets ??= files
      assert.deepEqual(files, assets, 'Different assets across input modes')
      await page.evaluate(observe, {
        typing: mode === 'editor' || mode === 'search',
        initial: info.status,
        layout: plan.layout,
      })
      await inputs(page, mode, plan)
      events[mode] = await page.evaluate(() => window.readInputs())
      segments(mode, events[mode], plan)
    })
  }
  return { events, assets }
}

// Independently check the observable results of inputs(), including warmups.
// Keeping chronological records catches missing, duplicate and mispaired events.
const taps = [
  ['toggle', 179, status(1000, 1)],
  ['toggle', 179, status()],
  ['preview', 44, 'Open / ' + status()],
  ['preview', 44, status()],
  ['rail', 104, status(1000, 0, 'L')],
  ['rail', 104, status()],
]
const cycles = {
  lazy: taps,
  eager: taps,
  editor: ['a', 'ab', 'abc', 'ab', 'a', ''].map((s, i) => [
    'editor',
    'abc'[i] ?? 'Backspace',
    editStatus(s),
  ]),
  search: [3439, 299, 20, 299, 3439, 10000].map((n, i) => ['search', '257'[i] ?? 'Backspace', status(n)]),
}

export function segments(mode, events, { warmup, samples, layout }, segment = 'dom') {
  const typing = mode === 'editor' || mode === 'search'
  const names = actions[mode]
  const result = Object.fromEntries(names.map(name => [name, []]))
  assert.equal(events.length, names.length * (warmup + samples), 'Wrong event count in ' + mode)
  let previous = 0
  for (const [i, e] of events.entries()) {
    const [action, target, expected] = cycles[mode][i % cycles[mode].length]
    const times = typing ? [e.keydown, e.input, e.dom] : [e.pointerdown, e.pointerup, e.click, e.dom]
    if (layout) {
      times.push(e.layout)
      const x = expected.endsWith(' / L') ? 88 : 16
      assert.deepEqual(e.box, [x, 154, 365, 515], 'Wrong scrollport in ' + mode + ' at ' + i)
    }
    for (const time of times) {
      assert(Number.isFinite(time) && time >= previous, 'Missing or reordered ' + mode + ' event at ' + i)
      previous = time
    }
    assert.equal(typing ? e.key : e.y, target, 'Unexpected input in ' + mode + ' at ' + i)
    assert.equal(e.status, expected, 'Unexpected status in ' + mode + ' at ' + i)
    if (i >= names.length * warmup) {
      const start = segment === 'down' ? times[0] : typing ? e.input : e.click
      const end = segment === 'layout' ? e.layout : e.dom
      result[action].push(end - start)
    }
  }
  return result
}

export function summarizeInputs({ schema, plan, completedAt, runs }) {
  assert(schema === inputSchema && completedAt && plan.isolated, 'Incomplete input diagnostic')
  assert.deepEqual(plan.apps, plan.apps.includes('sloy-stack') ? stackApps : inputApps)
  assert.equal(plan.engines.length, 2)
  assert.equal(plan.engines[0], 'webkit')
  assert(['chromium', 'chromium-gpu'].includes(plan.engines[1]))
  assert(Number.isInteger(plan.rounds) && plan.rounds > 0)
  assert(Number.isInteger(plan.warmup) && plan.warmup >= 0 && plan.warmup % 2 === 0)
  assert(Number.isInteger(plan.samples) && plan.samples > 0 && plan.samples % 2 === 0)
  assert.equal(runs.length, plan.rounds * plan.engines.length * plan.apps.length)
  const rows = []
  const assets = new Map()
  for (const engine of plan.engines) {
    const version = runs.find(r => r.engine === engine)?.version
    assert(version, 'Missing browser version')
    for (const id of plan.apps) {
      const batches = runs.filter(r => r.engine === engine && r.id === id)
      assert.equal(batches.length, plan.rounds)
      for (const [round, batch] of batches.entries()) {
        assert.equal(batch.round, round)
        assert.equal(batch.version, version)
        if (engine === 'chromium-gpu') verifyGraphics(batch.renderer)
        assert.deepEqual(Object.keys(batch.events).sort(), Object.keys(actions).sort())
        assert(batch.assets?.length > 0)
        if (!assets.has(id)) assets.set(id, batch.assets)
        assert.deepEqual(batch.assets, assets.get(id), 'Payload changed between runs for ' + id)
      }
      for (const [mode, names] of Object.entries(actions)) {
        const collect = segment => batches.map(batch => segments(mode, batch.events[mode], plan, segment))
        const groups = collect('dom')
        const early = plan.fromDown ? collect('down') : null
        const geometry = plan.layout ? collect('layout') : null
        for (const name of names) {
          const stats = records => {
            const series = records.map(group => group[name])
            const zeros = series.flat().filter(t => t === 0).length
            return { zeros, ...describe(series, plan.samples) }
          }
          const timing = stats(groups)
          if (early) timing.down = stats(early)
          if (geometry) timing.layout = stats(geometry)
          rows.push({ engine, id, mode, name, ...timing })
        }
      }
    }
  }
  return rows
}

export function reportInputs(data) {
  const rows = summarizeInputs(data)
  if (data.plan.smoke) console.log('Smoke check only. Too few samples for performance comparisons.')
  console.log('Milliseconds from click (lists) or input (fields) to the status observer. Excludes paint.')
  console.log(
    'Pooled nearest ranks, no trimming. Ranges show min–max across rounds. Zeros include timer ties.',
  )
  const ms = t => +t.toFixed(3)
  const span = values => ms(Math.min(...values)) + '–' + ms(Math.max(...values))
  console.table(
    rows.map(({ engine, id, mode, name, n, p50, p95, max, byRound, zeros }) => ({
      engine,
      id,
      action: name === mode ? mode : mode + '.' + name,
      n,
      p50: ms(p50),
      p95: ms(p95),
      roundP50: span(byRound.map(t => t[0])),
      roundP95: span(byRound.map(t => t[1])),
      max: ms(max),
      zeros,
    })),
  )
}

// This is a separate series. Never pool it with pointerdown-to-frame data
// or join recordings with different browser versions or application bytes.
export function includeInputs(summary, raw, diagnostic) {
  const { plan, runs, startedAt, completedAt } = diagnostic
  const timings = summarizeInputs(diagnostic)
  assert.deepEqual(plan.apps, raw.plan.apps, 'Different application selection')
  assert.deepEqual(plan.engines, raw.plan.engines, 'Different browser selection')
  assert.equal(plan.isolated, raw.plan.isolated, 'Different browser isolation')
  assert.equal(
    Boolean(plan.smoke),
    raw.plan.samples === 6 && raw.plan.cold === 1,
    'Mixed smoke and full runs',
  )
  assert.deepEqual(diagnostic.builds, raw.builds, 'Different builds')
  assert.deepEqual(diagnostic.source, raw.source, 'Different measurement sources')
  for (const key of ['cpu', 'arch']) assert.equal(diagnostic.host[key], raw.host[key], 'Different host')
  // Legacy input records used a kernel identifier on macOS.
  if (plan.fromDown) {
    assert.equal(diagnostic.host.os, raw.host.os, 'Different operating systems')
    if (plan.engines.includes('chromium-gpu') && !raw.plan.effects) {
      const gpu = raw.runs.find(r => r.engine === 'chromium-gpu').renderer
      verifyGraphics(gpu)
      for (const row of [...raw.runs, ...runs])
        if (row.engine === 'chromium-gpu') assert.equal(row.renderer, gpu, 'Different graphics devices')
    }
  }
  for (const key of ['runner', 'playwright'])
    assert.equal(diagnostic.versions[key], raw.versions[key], 'Different driver')
  for (const { id, engine, version } of summary.rows) {
    const same = r => r.id === id && r.engine === engine
    const check = runs.find(same)
    assert.equal(check.version, version, 'Different browser version')
    const sorted = files => files.slice().sort((a, b) => a.path.localeCompare(b.path))
    assert.deepEqual(
      sorted(check.assets),
      sorted(raw.runs.find(same).assets),
      'Different input assets for ' + id,
    )
  }
  summary.inputSeries = { plan, startedAt, completedAt }
  for (const { id, engine, mode, name, ...stats } of timings) {
    const row = summary.rows.find(r => r.id === id && r.engine === engine)
    const dom = (row.dom ??= {})
    const group = (dom[mode] ??= {})
    group[name] = stats
  }
}

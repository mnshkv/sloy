import { strict as assert } from 'node:assert'
import { verifyGraphics } from './launch.mjs'

export const actions = {
  lazy: ['toggle', 'preview', 'rail'],
  eager: ['toggle', 'preview', 'rail'],
  editor: ['editor'],
  search: ['search'],
}
const modes = ['lazy', 'eager']
const profiles = ['static', 'default', 'low', 'full']
const round = n => +n.toFixed(3)
const sum = values => values.reduce((a, b) => a + b, 0)
const entries = (keys, fn) => Object.fromEntries(keys.map(k => [k, fn(k)]))
const at = (sorted, p) => sorted[Math.ceil(sorted.length * p) - 1]

// Pool equal-size rounds. Preserve the per-round percentiles to make run-to-run
// noise visible. All quantiles use nearest rank and include slow observations.
export function describe(groups, expected) {
  const sorted = groups.map(group => {
    assert(group.length === expected && group.length > 0, 'Wrong number of observations')
    assert(
      group.every(v => Number.isFinite(v) && v >= 0),
      'Invalid time',
    )
    return group.slice().sort((a, b) => a - b)
  })
  const all = sorted.flat().sort((a, b) => a - b)
  const slow = all.filter(v => v > 25).length
  return {
    n: all.length,
    p50: at(all, 0.5),
    p95: at(all, 0.95),
    max: all.at(-1),
    byRound: sorted.map(v => [at(v, 0.5), at(v, 0.95)]),
    over25: slow,
    over25Pct: round((100 * slow) / all.length),
  }
}

function frameStats(groups, steps) {
  const timing = describe(
    groups.map(v => v.intervals),
    steps,
  )
  const time = sum(groups.map(v => v.elapsed))
  const calls = sum(groups.map(v => v.draws))
  const pixels = groups[0].pixels
  for (const g of groups) {
    assert.equal(g.pixels, pixels)
    assert.equal(g.submissionMs.length, g.draws)
    assert(Math.abs(sum(g.intervals) - g.elapsed) < steps * 0.001, 'Inconsistent rAF timestamps')
    assert(g.elapsed > 0 && (pixels === 0 ? g.draws === 0 : g.draws > 0))
  }
  return {
    ...timing,
    pixels,
    draws: calls,
    drawsPerSecond: round((calls * 1000) / time),
    mpixPerSecond: round((calls * pixels) / time / 1000),
    callbacksPerSecond: round((timing.n * 1000) / time),
  }
}

function payload(assets) {
  const bytes = { gzip: 0, raw: 0, js: 0, wasm: 0, css: 0, fonts: 0, other: 0 }
  for (const a of assets) {
    assert(a.bytes > 0 && a.raw > 0)
    const key = /\.m?js$/.test(a.path)
      ? 'js'
      : a.path.endsWith('.wasm')
        ? 'wasm'
        : a.path.endsWith('.css')
          ? 'css'
          : /\.(ttf|otf|woff2?)$/.test(a.path)
            ? 'fonts'
            : 'other'
    bytes[key] += a.bytes
    bytes.gzip += a.bytes
    bytes.raw += a.raw
  }
  return bytes
}

export function summarize(raw) {
  const { plan, host, source, versions, startedAt, completedAt, runs } = raw
  assert(
    raw.schema === 1 && completedAt && runs.length === plan.rounds * plan.apps.length * plan.engines.length,
    'Incomplete run. Do not publish partial timings.',
  )
  const rows = []
  for (const engine of plan.engines)
    for (const id of plan.apps) {
      const batch = runs.filter(r => r.engine === engine && r.id === id).sort((a, b) => a.round - b.round)
      assert.equal(batch.length, plan.rounds)
      const { assets, backend, version } = batch[0]
      for (const [i, row] of batch.entries()) {
        assert.equal(row.round, i)
        assert.equal(row.version, version)
        assert.equal(row.backend, backend)
        assert.deepEqual(row.assets, assets)
        if (engine === 'chromium-gpu') {
          if (!plan.effects) verifyGraphics(row.renderer)
          else for (const p of profiles) if (p !== 'static') verifyGraphics(row.effects[p].graphics)
        }
      }
      const startup = entries(modes, mode =>
        describe(
          batch.map(r =>
            r.startup[mode].map(([ready, first]) => {
              assert(first >= 0 && ready >= first, 'Invalid startup checkpoints')
              return ready
            }),
          ),
          plan.cold,
        ),
      )
      const input = entries(Object.keys(actions), mode =>
        entries(actions[mode], name => {
          const groups = batch.map(r => r.input[mode][name])
          for (const [end, report, raf, n] of groups.flat()) {
            assert(
              report >= 0 && end >= report && raf >= 0 && end >= raf && Number.isInteger(n) && n >= 1,
              'Invalid checkpoint sequence',
            )
          }
          const times = describe(
            groups.map(g => g.map(x => x[0])),
            plan.samples,
          )
          const first = groups.flat().filter(x => x[3] === 1).length
          return {
            ...times,
            firstCheckPct: round((100 * first) / times.n),
            signal: describe(
              groups.map(g => g.map(x => x[1])),
              plan.samples,
            ),
            firstRafP50: describe(
              groups.map(g => g.map(x => x[2])),
              plan.samples,
            ).p50,
          }
        }),
      )
      const scroll = entries(modes, mode =>
        frameStats(
          batch.map(r => r.scroll[mode]),
          plan.steps,
        ),
      )
      const effects = plan.effects
        ? entries(profiles, p =>
            frameStats(
              batch.map(r => r.effects[p]),
              plan.steps,
            ),
          )
        : null
      const graphics = plan.effects
        ? [
            ...new Set(
              batch.flatMap(r =>
                Object.values(r.effects)
                  .map(p => p.graphics)
                  .filter(Boolean),
              ),
            ),
          ]
        : [...new Set(batch.map(r => r.renderer).filter(Boolean))]
      rows.push({
        engine,
        version,
        id,
        backend,
        bytes: payload(assets),
        startup,
        input,
        scroll,
        effects,
        graphics,
      })
    }
  return { schema: 1, host, versions, source, builds: raw.builds, plan, startedAt, completedAt, rows }
}

// Optional separate browser configurations are separate rows, never added
// to another configuration's sample count. Check build identity before joining.
export function compare(sets) {
  const [first, ...others] = sets
  const out = summarize(first)
  out.sources = [out.source]
  const samePlan = plan => {
    const rest = { ...plan }
    delete rest.engines
    return rest
  }
  for (const item of others) {
    const extra = summarize(item)
    assert.deepEqual(extra.host, out.host, 'Different machines')
    assert.deepEqual(extra.builds, out.builds, 'Different builds')
    assert.deepEqual(extra.versions, out.versions, 'Different compiler or browser driver versions')
    assert.deepEqual(samePlan(extra.plan), samePlan(out.plan), 'Different measurement plans')
    assert(
      extra.plan.engines.every(k => !out.plan.engines.includes(k)),
      'Duplicate browser profile',
    )
    out.plan = { ...out.plan, engines: [...out.plan.engines, ...extra.plan.engines] }
    out.rows.push(...extra.rows)
    out.sources.push(extra.source)
    if (extra.startedAt < out.startedAt) out.startedAt = extra.startedAt
    if (extra.completedAt > out.completedAt) out.completedAt = extra.completedAt
  }
  // Also handle reversed files, a third profile and single-file runs with both
  // Chromium modes. summarize has checked all rounds within each profile.
  if (out.plan.engines.includes('chromium') && out.plan.engines.includes('chromium-gpu')) {
    const runs = sets.flatMap(set => set.runs)
    for (const id of out.plan.apps) {
      const find = engine => runs.find(r => r.engine === engine && r.id === id)
      const base = find('chromium')
      const gpu = find('chromium-gpu')
      assert.equal(gpu.version, base.version)
      assert.equal(gpu.backend, base.backend)
      assert.deepEqual(gpu.assets, base.assets, 'Different downloads in GPU comparison')
    }
  }
  return out
}

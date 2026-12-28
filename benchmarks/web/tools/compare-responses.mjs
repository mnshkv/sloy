// node tools/compare-responses.mjs reports/alpha-2-runtime [--reference=react] [--json]
// Rebuild the counts from events. Never infer rankings from rounded cells.
import { strict as assert } from 'node:assert'
import { parseArgs } from 'node:util'
import { readReport, verifyCombined } from './check-series.mjs'
import { includeInputs } from './input-timing.mjs'
import { geometry, paired } from './response-details.mjs'
import { actions, describe, summarize } from './statistics.mjs'

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { reference: { type: 'string', default: 'react' }, json: { type: 'boolean' } },
})
assert.equal(positionals.length, 1, 'Expected a report directory')
const data = readReport(positionals[0])
const { revision, baseline } = verifyCombined(data)
const { raw, inputs } = data
const summary = summarize(raw)
includeInputs(summary, raw, inputs)

const { apps, engines, samples, warmup } = inputs.plan
const baselineId = values.reference
assert(apps.includes(baselineId), 'Unknown reference ' + baselineId)
const others = apps.filter(id => id !== baselineId)
const stages = ['event-dom', 'event-layout', 'press-dom', 'press-layout', 'press-frame']
const cases = []
for (const engine of engines) {
  const groups = new Map()
  for (const id of apps) {
    const row = summary.rows.find(r => r.engine === engine && r.id === id)
    const layout = inputs.runs
      .filter(r => r.engine === engine && r.id === id)
      .map(r => geometry(r.events, warmup))
    groups.set(id, (mode, task) => {
      const dom = row.dom[mode][task]
      return {
        'event-dom': dom,
        'event-layout': dom.layout,
        'press-dom': dom.down,
        'press-layout': describe(
          layout.map(g => g[mode + '.' + task]),
          samples,
        ),
        'press-frame': row.input[mode][task],
      }
    })
  }
  for (const [mode, tasks] of Object.entries(actions))
    for (const task of tasks) {
      const reference = groups.get(baselineId)(mode, task)
      for (const id of others) {
        const candidate = groups.get(id)(mode, task)
        for (const stage of stages) {
          const delta = paired(candidate[stage], reference[stage])
          cases.push({ engine, mode, task, id, stage, ...delta })
        }
      }
    }
}

const counts = []
for (const stage of stages)
  for (const quantile of ['P50', 'P95']) {
    const row = { stage, quantile }
    for (const id of others) {
      const observed = cases.filter(c => c.id === id && c.stage === stage)
      const signs = observed.map(c => Math.sign(c['delta' + quantile]))
      row[id] = [-1, 0, 1].map(sign => signs.filter(s => s === sign).length)
      assert.equal(
        row[id].reduce((a, b) => a + b),
        16,
      )
    }
    counts.push(row)
  }
if (values.json)
  console.log(JSON.stringify({ revision, baseline, reference: baselineId, counts, cases }, null, 2))
else {
  console.log('Faster / tied / slower vs ' + baselineId + ' across eight actions and two engines')
  console.table(
    counts.map(row =>
      Object.fromEntries(
        Object.entries(row).map(([key, value]) => [key, Array.isArray(value) ? value.join(' / ') : value]),
      ),
    ),
  )
}

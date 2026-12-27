import { strict as assert } from 'node:assert'
import { includeInputs } from './input-timing.mjs'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { gzipSync, gunzipSync } from 'node:zlib'
import { card } from './card.mjs'
import { compare } from './statistics.mjs'
import { markdown, csv } from './tables.mjs'
import { web } from './config.mjs'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { out: { type: 'string' }, inputs: { type: 'string' } },
})
if (!positionals.length) positionals.push('results/run/raw.json')
const paths = positionals.map(path => resolve(web, path))
const directory = values.out ? resolve(web, values.out) : dirname(paths[0])
const series = paths.flatMap(path => {
  const input = readFileSync(path)
  const data = JSON.parse(path.endsWith('.gz') ? gunzipSync(input) : input)
  return Array.isArray(data) ? data : [data]
})
const summary = compare(series)
let events
if (values.inputs) {
  assert.equal(series.length, 1, 'Expected one main run for --inputs')
  const path = resolve(web, values.inputs)
  events = readFileSync(path)
  includeInputs(summary, series[0], JSON.parse(gunzipSync(events)))
}
const template = readFileSync(join(web, 'tools/chart.html'), 'utf8')
const json = JSON.stringify(summary).replaceAll('<', '\\u003c')
const html = template.replace('"ATLAS_RESULTS"', () => json)
const archive = gzipSync(JSON.stringify(series.length > 1 ? series : series[0]) + '\n', { level: 9 })
mkdirSync(directory, { recursive: true })
const write = (name, contents) => writeFileSync(join(directory, name), contents)
if (!paths.includes(join(directory, 'raw.json.gz'))) write('raw.json.gz', archive)
if (events && resolve(web, values.inputs) !== join(directory, 'inputs.json.gz'))
  write('inputs.json.gz', events)
write('summary.json', JSON.stringify(summary, null, 2) + '\n')
write('report.html', html)
write('README.md', markdown(summary))
write('summary.csv', csv(summary))
for (const engine of summary.plan.engines) write(engine + '.png', card(summary, engine))
console.log('Report:', directory)

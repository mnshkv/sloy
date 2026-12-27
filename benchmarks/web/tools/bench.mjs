import { launch, verifyGraphics, checkHardware } from './launch.mjs'
import { source, version, read } from './provenance.mjs'
import { writeFileSync, mkdirSync, renameSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { cpus, arch, platform, release } from 'node:os'
import { parseArgs } from 'node:util'
import { apps, dist, engines, measurable, repo, web } from './config.mjs'
import { prepare, serve } from './serve.mjs'
import { workloads } from './workloads.mjs'

const { values: args } = parseArgs({
  options: {
    smoke: { type: 'boolean' },
    'no-effects': { type: 'boolean' },
    'no-isolation': { type: 'boolean' },
    apps: { type: 'string' },
    engines: { type: 'string' },
    out: { type: 'string' },
    rounds: { type: 'string' },
  },
})
const choose = (text, defaults) => {
  if (!text) return defaults
  const values = text.split(',')
  if (!values.every(v => defaults.includes(v)) || new Set(values).size !== values.length)
    throw Error('Choose distinct values from ' + defaults.join(', '))
  return values
}
const plan = {
  apps: args.apps ? choose(args.apps, measurable) : apps,
  engines: args.engines ? choose(args.engines, [...engines, 'chromium-gpu']) : engines,
  isolated: !args['no-isolation'],
  effects: !args['no-effects'],
  rounds: Number(args.rounds ?? (args.smoke ? 1 : 5)),
  cold: args.smoke ? 1 : 4,
  warmup: args.smoke ? 6 : 12,
  samples: args.smoke ? 6 : 24,
  steps: args.smoke ? 24 : 144,
}
if (!Number.isInteger(plan.rounds) || plan.rounds < 1 || plan.rounds > 100)
  throw Error('Expected 1..100 rounds')
const folder = resolve(web, args.out ?? (args.smoke ? 'results/smoke' : 'results/run'))
const file = join(folder, 'raw.json')
mkdirSync(folder, { recursive: true })
const builds = Object.fromEntries(plan.apps.map(id => [id, read(join(dist, id + '.json'))]))
// Keep the baseline's own provenance without overwriting the current version.
const compilerInfo = Object.assign({}, ...Object.values(builds), builds.sloy ?? builds['sloy-page'])
const data = {
  schema: 1,
  startedAt: new Date().toISOString(),
  plan,
  host: {
    cpu: cpus()[0]?.model,
    arch: arch(),
    os:
      platform() === 'darwin'
        ? 'macOS ' + version('sw_vers', '-productVersion')
        : platform() + ' ' + release(),
  },
  versions: {
    ...compilerInfo,
    runner: process.version,
    playwright: read(join(repo, 'node_modules/@playwright/test/package.json')).version,
  },
  source: source(),
  builds,
  runs: [],
}
function checkpoint() {
  writeFileSync(file + '.tmp', JSON.stringify(data) + '\n')
  renameSync(file + '.tmp', file)
}

console.log('Preparing static assets for', plan.apps.join(', '), folder)
const prepared = new Map(plan.apps.map(id => [id, prepare(id)]))
for (let round = 0; round < plan.rounds; round++) {
  const ordered = round % 2 ? [...plan.engines].reverse() : plan.engines
  for (const engine of ordered) {
    // One fresh browser process per application and round. Rotate the starting
    // app; never contend with another measured browser for the same GPU/CPU.
    for (let slot = 0; slot < plan.apps.length; slot++) {
      const id = plan.apps[(slot + round) % plan.apps.length]
      const server = await serve(prepared.get(id), plan.isolated)
      console.log('Measuring', round + 1, engine, id)
      let browser
      try {
        browser = await launch(engine)
        const run = await workloads(browser, server, id, plan, round)
        if (engine === 'chromium-gpu') {
          if (run.effects)
            for (const [profile, entry] of Object.entries(run.effects)) {
              if (profile !== 'static') verifyGraphics(entry.graphics)
            }
          else run.renderer = await checkHardware(browser)
        }
        const bytes = run.assets.reduce((total, r) => total + r.bytes, 0)
        data.runs.push({ round, engine, version: browser.version(), id, ...run })
        checkpoint()
        console.log('OK', engine, id, run.backend, bytes, 'gzip bytes')
      } finally {
        await browser?.close()
        await server.close()
      }
    }
  }
}
data.completedAt = new Date().toISOString()
checkpoint()
console.log('Wrote', file)

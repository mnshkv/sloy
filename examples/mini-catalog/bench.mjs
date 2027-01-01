// Repeatable local acceptance run. CI uses --checks (no time thresholds).
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { cpus, release, arch, platform } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { parseArgs } from 'node:util'
import { webkit, chromium } from 'playwright'
import { publicationSize } from '../../templates/app/size.mjs'
import { buildAll, variants, rustEnv, variant } from './build.mjs'
import { serve } from './api.mjs'
import { diagnoseEmbedded, diagnoseWeb } from './diagnostics.mjs'
import { phone, runCold } from './measure.mjs'
import { plainProfile, checkProfiles } from './profiles.mjs'
import { loadBudgets, budgetViolations, assertBudgets, formatReport } from './budgets.mjs'

const root = import.meta.dirname
const repo = resolve(root, '../..')
const toJSON = file => JSON.parse(readFileSync(file, 'utf8'))
const command = (cmd, ...args) => {
  try {
    return execFileSync(cmd, args, {
      encoding: 'utf8',
      cwd: repo,
      env: rustEnv,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    return null
  }
}
const directory = config => join(root, 'dist', variant(config))

// Resident bytes from ps. This is the Playwright browser plus descendants
// visible under its PID, not an app heap or a per-origin attribution.
function rss(pid) {
  if (!pid || process.platform === 'win32') return null
  const result = command('ps', '-axo', 'pid=,ppid=,rss=')
  if (!result) return null
  const all = result.split('\n').map(line => line.trim().split(/\s+/).map(Number))
  const seen = new Set([pid])
  let n
  do {
    n = seen.size
    for (const [id, ppid] of all) if (seen.has(ppid)) seen.add(id)
  } while (seen.size > n)
  const rows = all.filter(([id]) => seen.has(id))
  const parent = rows.find(([id]) => id === pid)
  if (!parent) return null
  return {
    mainRss: parent[2] * 1024,
    treeRss: rows.reduce((s, row) => s + row[2] * 1024, 0),
    processes: rows.length,
  }
}

export function quantiles(values) {
  assert(values.length > 0 && values.every(v => Number.isFinite(v) && v >= 0))
  const sorted = [...values].sort((a, b) => a - b)
  const nearest = f => sorted[Math.ceil(f * sorted.length) - 1]
  return { p50: nearest(0.5), p95: nearest(0.95) }
}
function summarize({ cold, actions }) {
  const stats = {}
  for (const [entries, metrics] of [
    [cold, ['ready', 'contentReady', 'initialCommit']],
    [actions, ['sync', 'frame', 'commit']],
  ]) {
    for (const name of metrics) stats[name] = quantiles(entries.map(item => item[name]))
  }
  return stats
}
export function order(items, round) {
  // Rotate the starting point and alternate direction on complete blocks.
  const n = items.length
  const start = round % n
  const direction = Math.floor(round / n) % 2 ? -1 : 1
  return items.map((_, i) => items[(start + i * direction + n) % n])
}
async function publication(config) {
  const id = variant(config)
  const path = directory(config)
  const result = await publicationSize(path)
  const code = ['js', 'css', 'wasm'].reduce((n, key) => n + result.groups[key].gzip, 0)
  const digest = createHash('sha256')
  for (const file of result.files)
    digest
      .update(file.path)
      .update('\0')
      .update(readFileSync(join(path, file.path)))
  const dependencies = toJSON(join(root, 'dist', 'reports', id + '.json'))
  assert(dependencies.length > 0)
  return { id, sha256: digest.digest('hex'), codeGzip: code, ...result, dependencies }
}

async function runEngine(engine, configs, settings) {
  const owner = await engine.launchServer()
  const active = []
  try {
    const browser = await engine.connect(owner.wsEndpoint())
    const results = []
    for (const config of configs)
      for (const count of [1000, 10000]) {
        const server = await serve({ directory: directory(config), count })
        active.push(server)
        const hostPath = directory({ ...config, embedded: true })
        const host = await serve({ directory: hostPath, count })
        const id = variant(config)
        try {
          const web = await diagnoseWeb(browser, server)
          const embedded = await diagnoseEmbedded(browser, host, hostPath, count, {
            photos: config.photos,
            cycles: count === 10000 ? settings.cycles : 0,
            snapshot: () => rss(owner.process().pid),
          })
          assert.equal(
            web.detail.files.some(x => x.type === 'image/svg+xml' || x.path.endsWith('.svg')),
            config.photos,
          )
          const entry = { id, count, web, embedded, cold: [], actions: [] }
          results.push(entry)
          console.error(
            engine.name(),
            id,
            count,
            embedded.rows +
              ' rows, ' +
              embedded.changes[0].output +
              ' bytes, ' +
              embedded.changes[0].transactions.length +
              ' IDB write',
          )
        } finally {
          await host.close()
        }
      }
    for (const config of configs) {
      const pair = results.filter(r => r.id === variant(config))
      const delta = pair[1].embedded.changes[0].output - pair[0].embedded.changes[0].output
      assert(delta < 1024, 'Unexpected output growth on 10× more products')
    }
    // Use fresh contexts for each cold observation. Four evenly spaced
    // launches also measure warm interactions, after independent warm-ups.
    const schedule = []
    for (let i = 0; i < settings.launches; i++) {
      const rounds = order(
        results.map((_, idx) => idx),
        i,
      )
      schedule.push(rounds)
      for (const idx of rounds) {
        const timed = i % settings.every === 0
        const { mark, toggles } = await runCold(
          browser,
          active[idx],
          timed ? settings.actions : 0,
          timed ? settings.warmup : 0,
        )
        results[idx].cold.push(mark)
        results[idx].actions.push(...toggles)
      }
      if ((i + 1) % 4 === 0) console.error(engine.name() + ' · ' + (i + 1) + '/' + settings.launches)
    }
    if (settings.launches)
      for (const result of results) {
        assert.equal(result.actions.length, (settings.actions * settings.launches) / settings.every)
        result.summary = summarize(result)
        console.error(
          engine.name(),
          result.id,
          result.count,
          ...Object.entries(result.summary).map(
            ([key, q]) => key + ' ' + q.p50.toFixed(2) + '/' + q.p95.toFixed(2),
          ),
        )
      }
    const fresh = await browser.newPage(phone)
    const ua = await fresh.evaluate(() => navigator.userAgent)
    await fresh.close()
    return { engine: engine.name(), version: browser.version(), ua, results, schedule }
  } finally {
    await Promise.allSettled(active.map(s => s.close()))
    await owner.close()
  }
}
export async function main() {
  const { values } = parseArgs({
    options: {
      build: { type: 'boolean' },
      quick: { type: 'boolean' },
      checks: { type: 'boolean' },
      built: { type: 'boolean' },
      out: { type: 'string', default: 'artifacts/miniapps/results.json' },
      json: { type: 'boolean' },
      budget: { type: 'boolean' },
      baseline: { type: 'string' },
      report: { type: 'string' },
    },
  })
  assert(
    !(values.checks && (values.budget || values.report || values.baseline)),
    'Choose --checks without --budget, --baseline or --report',
  )
  assert(!(values.quick && values.checks), 'Choose --checks or --quick')
  assert(!(values.baseline && !values.budget), 'Use --baseline with --budget')
  const baseline = values.baseline ? toJSON(resolve(values.baseline)) : undefined
  const settings = values.checks
    ? { launches: 0, cycles: 20 }
    : values.quick
      ? { launches: 2, every: 1, actions: 4, warmup: 2, cycles: 2 }
      : { launches: 24, every: 6, actions: 20, warmup: 6, cycles: 20 }
  if (!values.built) await buildAll(variants)
  if (values.build) return
  const sha = command('git', 'rev-parse', 'HEAD')
  const report = {
    format: 1,
    version: toJSON(join(repo, 'package.json')).version,
    sha,
    dirty: sha ? Boolean(command('git', 'status', '--porcelain', '--untracked-files=normal')) : null,
    created: new Date().toISOString(),
    environment: {
      system: platform(),
      release: release(),
      arch: arch(),
      cpu: cpus()[0]?.model,
      node: process.version,
      rust: command('rustc', '--version'),
      playwright: toJSON(join(repo, 'node_modules/playwright/package.json')).version,
      phone,
      device: 'headless desktop browsers with mobile emulation',
    },
    settings,
    unit: 'ms',
    ranking: 'nearest-rank, ceil(p * n), no exclusions',
    clock:
      'Performance.now() from navigation; commits are IndexedDB complete events. Frame is a requestAnimationFrame callback, not pixels.',
    ordinary: [await plainProfile('page'), await plainProfile('stack')],
    publication: [],
    browsers: [],
  }
  for (const config of variants)
    for (const embedded of [false, true])
      report.publication.push(await publication({ ...config, embedded }))
  checkProfiles(report.publication)
  const budgets = loadBudgets()
  assertBudgets(report, budgets)
  for (const engine of [chromium, webkit]) report.browsers.push(await runEngine(engine, variants, settings))
  if (values.checks) return
  const output = JSON.stringify(report, null, 2) + '\n'
  const file = resolve(
    values.quick && !process.argv.some(arg => arg === '--out' || arg.startsWith('--out='))
      ? 'artifacts/miniapps/quick.json'
      : values.out,
  )
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file + '.tmp', output)
  renameSync(file + '.tmp', file)
  if (values.budget) {
    const problems = budgetViolations(report, budgets, baseline)
    if (problems.length) throw new assert.AssertionError({ message: problems.join('\n') })
  }
  if (values.report) {
    const target = resolve(values.report)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target + '.tmp', formatReport(report, budgets))
    renameSync(target + '.tmp', target)
    console.error('Sloy · report · ' + target)
  }
  if (values.json) process.stdout.write(output)
  else console.log('Sloy · JSON · ' + file)
}
if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) await main()

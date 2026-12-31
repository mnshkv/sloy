import { mkdtempSync, readFileSync, readdirSync, rmSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { tmpdir } from 'node:os'
import { parseArgs } from 'node:util'
import assert from 'node:assert/strict'
import { upgradeConfigurations } from './distribution.mjs'
import { assertSdkPair, compareApi } from './check-api.mjs'
import { compareAgent } from './check-agent-contract.mjs'
// Only use a verified, unpacked previous SDK. Both generators run locally.
const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { template: { type: 'string' }, target: { type: 'string' }, theme: { type: 'string' } },
})
if (positionals.length < 1 || positionals.length > 2)
  throw new Error(
    'node scripts/check-upgrade.mjs <previous-sdk> [current-sdk] [--template name] [--target mode] [--theme name]',
  )
const previous = resolve(positionals[0])
const candidate = positionals[1] ? resolve(positionals[1]) : resolve(import.meta.dirname, '..')
assertSdkPair(previous, candidate)
const sdk = await import(pathToFileURL(join(previous, 'scripts/new.mjs')).href)
const { createApp: old, version: from } = sdk
const configurations = [...upgradeConfigurations(sdk, values)]
const { createApp, version } = await import(pathToFileURL(join(candidate, 'scripts/new.mjs')).href)
const { upgradeProject } = await import(pathToFileURL(join(candidate, 'scripts/upgrade.mjs')).href)
if (Object.keys(values).length) {
  console.log('Selected migrations only (API and CLI checks skipped)', JSON.stringify(values))
} else {
  const api = await compareApi(previous, candidate)
  assert.equal(from, api.fromVersion)
  assert.equal(version, api.toVersion)
  assert.deepEqual(api.missing, [], 'Public API removed or changed: ' + JSON.stringify(api.missing))
  assert.deepEqual(api.types.errors, [], 'Incompatible TypeScript API: ' + JSON.stringify(api.types.errors))
  if (api.variants.added.length)
    console.log('Review exhaustive Rust matches for', api.variants.added.map(v => v.name).join(', '))
  console.log('verified', api.fromVersion, 'API', JSON.stringify(api.profiles), JSON.stringify(api.web))
  // Alpha 7 is the first baseline for the complete SDK and project CLI contract.
  if (!/^0\.2\.0-alpha\.[1-6]$/.test(from)) {
    const agent = await compareAgent(previous, candidate)
    assert.deepEqual(agent.errors, [], 'Incompatible CLI responses: ' + JSON.stringify(agent.errors))
    console.log('verified', from, 'agent responses', agent.checked, 'including errors', agent.errorCases)
  }
}
const tree = p =>
  new Map(
    readdirSync(p, { recursive: true, withFileTypes: true })
      .filter(f => f.isFile())
      .map(f => [join(f.parentPath, f.name).slice(p.length + 1), readFileSync(join(f.parentPath, f.name))]),
  )
const cmp = (a, b) => {
  for (const [path, bytes] of b) assert(a.get(path)?.equals(bytes), path + ' mismatch')
  assert.equal(a.size, b.size)
}
const temp = mkdtempSync(join(tmpdir(), 'Sloy-upgrade-'))
let count = 0,
  rollbacks = 0
try {
  for (const opts of configurations) {
    try {
      const v = {
        ...opts,
        name: 'Тест — ' + opts.template + ' (<x> & ☀︎)',
      }
      const app = old(join(temp, 'My project'), v)
      const before = tree(app)
      const folder = join(temp, 'expected')
      mkdirSync(folder)
      const expected = tree(createApp(join(folder, 'My project'), v))
      const plan = upgradeProject(app, { dryRun: true })
      assert(plan.ok, plan.conflicts.join(', '))
      assert.equal(plan.migrationChain[0], from)
      assert.equal(plan.migrationChain.at(-1), plan.toVersion)
      const oldEntry = before.get('main.ts').toString()
      const meshOnly = oldEntry.includes('enableMeshGradients()')
      const differences = meshOnly ? ['main.ts'] : []
      // Compare generated modules independently of the upgrade scanner.
      // Changes to starter code must be reported and never applied silently.
      for (const [path, bytes] of expected)
        if (path.startsWith('src/') && path.endsWith('.rs') && !before.get(path)?.equals(bytes))
          differences.push(path)
      assert.deepEqual(
        plan.userDiffs.map(d => d.path),
        differences.sort(),
      )
      if (meshOnly) assert.match(plan.userDiffs[0].hint, /enableShaders/)
      assert.equal(plan.toVersion, version)
      assert.deepEqual(plan.preserved, [])
      if (from !== version) assert(plan.files.length > 0, 'Expected a previous version')
      assert.equal(plan.operation, from !== version ? 'upgrade' : plan.files.length ? 'refresh' : 'current')
      cmp(tree(app), before)
      const migrate = upgradeProject(app)
      assert(migrate.ok, migrate.conflicts.join(', '))
      assert.deepEqual(migrate.files, plan.files)
      const current = tree(app)
      assert.equal(migrate.applied, plan.files.length > 0)
      if (migrate.applied) assert(current.delete(migrate.backup))
      const again = upgradeProject(app)
      assert(again.ok, again.conflicts.join(', '))
      assert.equal(again.files.length, 0)
      if (meshOnly) {
        assert.equal(
          expected.get('main.ts').toString(),
          oldEntry.replaceAll('enableMeshGradients', 'enableShaders'),
        )
        expected.set('main.ts', before.get('main.ts'))
      }
      // App-owned code always keeps the original tests and comments,
      // including for starters whose examples changed between releases.
      for (const [path, bytes] of before) if (path.startsWith('src/')) expected.set(path, bytes)
      const replay = 'docs/replay.json'
      if (!before.has(replay) && expected.has(replay)) {
        const starter = JSON.parse(expected.get(replay))
        const seeded = JSON.parse(current.get(replay))
        assert.deepEqual(seeded, {
          ...starter,
          steps: starter.steps.map((step, i) => (i === 0 || step.defer ? step : { event: step.event })),
        })
        expected.set(replay, current.get(replay))
      }
      cmp(current, expected)
      if (migrate.applied) {
        const preview = upgradeProject(app, { rollback: true, dryRun: true })
        assert(preview.ok, preview.conflicts.join(', '))
        assert.deepEqual(preview.migrationChain, plan.migrationChain.toReversed())
        const rollback = upgradeProject(app, { rollback: true })
        assert(rollback.applied, rollback.conflicts.join(', '))
        assert.deepEqual(rollback.files, preview.files)
        rollbacks++
      }
      cmp(tree(app), before)
      rmSync(app, { recursive: true })
      rmSync(folder, { recursive: true })
      count++
    } catch (error) {
      console.error('Failed to upgrade', from, opts)
      throw error
    }
  }
  assert(count > 0)
  console.log('verified', from, '→', version, count, 'configurations,', rollbacks, 'rollbacks')
} finally {
  rmSync(temp, { recursive: true, force: true })
}

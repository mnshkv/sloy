import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { starters } from './distribution.mjs'
import { upgradeProject } from './upgrade.mjs'
import { createApp, targets, themes } from './new.mjs'
import { scan } from '../templates/app/agent-api.mjs'
import { lookupUi } from '../templates/app/agent-ui.mjs'
// Only use a verified, unpacked previous SDK. Both generators run locally.
if (process.argv.length !== 3) throw new Error('node scripts/check-upgrade.mjs <unpacked-sloy-sdk>')
const previous = resolve(process.argv[2])
const load = path => import(pathToFileURL(join(previous, path)).href)
const { createApp: old, version: from } = await load('scripts/new.mjs')
// Alpha 3 predates the UI index and kept its API scanner private.
const { scan: oldScan = scan } = await load('templates/app/agent-api.mjs')
const oldUi = existsSync(join(previous, 'templates/app/agent-ui.mjs'))
  ? (await load('templates/app/agent-ui.mjs')).lookupUi
  : undefined
// Check the API an agent could discover in each shipped profile. This does
// not cover exhaustive matches or struct literals, documented separately.
const src = 'crates/sloy/src'
const oldRoot = join(previous, src),
  root = resolve(import.meta.dirname, '..', src)
for (const profile of ['full', 'page', 'stack', 'stack-images']) {
  const saved = oldScan(oldRoot, profile)
  const current = scan(root, profile)
  assert(saved.length > 0)
  const key = item => item.symbol + ' ' + item.signature
  const available = new Set(current.map(key))
  const missing = saved.map(key).filter(item => !available.has(item))
  assert.deepEqual(missing, [], profile + ' lost API signatures: ' + missing.join(', '))
  const before = oldUi?.({ root: oldRoot, profile }) ?? { views: [], modifiers: [] }
  const after = lookupUi({ root, profile })
  for (const category of ['views', 'modifiers']) {
    const hidden = before[category].filter(item => !after[category].includes(item))
    assert.deepEqual(hidden, [], profile + ' lost UI entries: ' + hidden.join(', '))
  }
  console.log(
    'verified',
    profile,
    saved.length,
    'prior API signatures and',
    before.views.length + before.modifiers.length,
    'UI entries',
  )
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
let count = 0
try {
  for (const [name, opts] of starters) {
    for (const theme of themes)
      for (const target of targets) {
        const v = {
          ...opts,
          theme,
          target,
          name: 'Тест — ' + name + ' (<x> & ☀︎)',
          shaders: !opts.compact && target === 'embedded',
        }
        const app = old(join(temp, 'My project'), v)
        const before = tree(app)
        const plan = upgradeProject(app, { dryRun: true })
        assert(plan.ok, plan.conflicts.join(', '))
        assert.equal(plan.migrationChain[0], from)
        assert.equal(plan.migrationChain.at(-1), plan.toVersion)
        const oldEntry = before.get('main.ts').toString()
        const meshOnly = oldEntry.includes('enableMeshGradients()')
        const differences = meshOnly ? ['main.ts'] : []
        if (from === '0.2.0-alpha.3' && opts.template === 'app') differences.push('src/lib.rs')
        assert.deepEqual(
          plan.userDiffs.map(d => d.path),
          differences,
        )
        if (meshOnly) assert.match(plan.userDiffs[0].hint, /enableShaders/)
        assert(plan.files.length > 0, 'Expected a previous version')
        cmp(tree(app), before)
        const migrate = upgradeProject(app)
        assert(migrate.ok, migrate.conflicts.join(', '))
        assert.deepEqual(migrate.files, plan.files)
        const current = tree(app)
        assert(current.delete(migrate.backup))
        const again = upgradeProject(app)
        assert(again.ok, again.conflicts.join(', '))
        assert.equal(again.files.length, 0)
        const folder = join(temp, 'expected')
        mkdirSync(folder)
        const fresh = createApp(join(folder, 'My project'), v)
        const expected = tree(fresh)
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
        cmp(current, expected)
        const rollback = upgradeProject(app, { rollback: true })
        assert(rollback.ok, rollback.conflicts.join(', '))
        assert.deepEqual(rollback.migrationChain, plan.migrationChain.toReversed())
        cmp(tree(app), before)
        rmSync(app, { recursive: true })
        rmSync(folder, { recursive: true })
        count++
      }
    console.log('verified', name, count)
  }
} finally {
  rmSync(temp, { recursive: true, force: true })
}

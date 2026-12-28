import { mkdtempSync, readFileSync, readdirSync, rmSync, mkdirSync } from 'node:fs'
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
const { createApp: old } = await load('scripts/new.mjs')
const { scan: oldScan } = await load('templates/app/agent-api.mjs')
const { lookupUi: oldUi } = await load('templates/app/agent-ui.mjs')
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
  const before = oldUi({ root: oldRoot, profile })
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
        cmp(current, tree(fresh))
        const rollback = upgradeProject(app, { rollback: true })
        assert(rollback.ok, rollback.conflicts.join(', '))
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

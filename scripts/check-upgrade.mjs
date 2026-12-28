import { mkdtempSync, readFileSync, readdirSync, rmSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { starters } from './distribution.mjs'
import { upgradeProject } from './upgrade.mjs'
import { createApp, targets, themes } from './new.mjs'
// Only use a verified, unpacked previous SDK. Both generators run locally.
if (process.argv.length !== 3) throw new Error('node scripts/check-upgrade.mjs <unpacked-sloy-sdk>')
const { createApp: old } = await import(pathToFileURL(resolve(process.argv[2], 'scripts/new.mjs')).href)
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

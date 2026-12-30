import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import test from 'node:test'
import { createApp, targets, templates, themes, version } from './new.mjs'
import { upgradeConfigurations } from './distribution.mjs'
import { hash, runtimeFiles, releaseHistory } from './upgrade-files.mjs'
import { upgradeProject } from './upgrade.mjs'

const previous = '0.2.0-alpha.5'
const added = ['vendor/ui/actions.js', 'vendor/sloy/src/actions.rs', 'docs/actions.md', 'docs/replay.json']
const cli = resolve('scripts/sloy.mjs')
const read = (root, path) => readFileSync(join(root, path), 'utf8')

test('upgrade coverage follows the SDK even for templates without their own ZIP', () => {
  const configurations = [...upgradeConfigurations({ targets, templates, themes })]
  const unique = new Set(configurations.map(opts => JSON.stringify(opts)))
  assert.equal(configurations.length, unique.size)
  for (const template of templates) {
    for (const theme of themes) {
      for (const target of targets) {
        const matching = configurations.filter(
          v => v.template === template && v.theme === theme && v.target === target,
        )
        const modes = matching.map(v => (v.compact ? 'compact' : v.shaders ? 'shaders' : 'default'))
        assert.deepEqual(
          modes,
          ['minimal', 'stack'].includes(template)
            ? ['default', 'shaders', 'compact']
            : ['default', 'shaders'],
        )
        assert(!matching.some(v => v.compact && v.shaders))
      }
    }
  }
  const earlier = [...upgradeConfigurations({ targets, templates: ['app'], themes })]
  assert(earlier.every(v => v.template === 'app'))
})

test('a focused migration selects only the requested source SDK combinations', () => {
  const sdk = { targets, templates, themes }
  const slice = { template: 'minimal', target: 'web', theme: 'hig' }
  assert.deepEqual(
    [...upgradeConfigurations(sdk, slice)],
    [slice, { ...slice, shaders: true }, { ...slice, compact: true }],
  )
  const subset = [...upgradeConfigurations(sdk, { theme: 'material3', target: 'pwa' })]
  assert.deepEqual(new Set(subset.map(v => v.template)), new Set(templates))
  assert(subset.every(v => v.theme === 'material3' && v.target === 'pwa'))
  for (const filter of [{ template: 'unknown' }, { target: '' }, { theme: 'HIG' }])
    assert.throws(() => [...upgradeConfigurations(sdk, filter)], /--(template|target|theme)/)
  assert.throws(
    () => [...upgradeConfigurations({ ...sdk, templates: ['app'] }, { template: 'conversation' })],
    /--template/,
  )
})

function tree(dir) {
  return Object.fromEntries(
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter(f => f.isFile())
      .map(f => {
        const file = join(f.parentPath, f.name)
        return [relative(dir, file), hash(readFileSync(file))]
      }),
  )
}
function fixture(t, template = 'app') {
  const parent = mkdtempSync(join(tmpdir(), 'Sloy upgrade '))
  t.after(() => rmSync(parent, { recursive: true, force: true }))
  const options = { template, theme: 'material3', target: 'pwa' }
  const root = createApp(join(parent, 'Путь с пробелами'), options)
  const file = name => join(root, name)
  const update = (name, edit) => writeFileSync(file(name), edit(read(root, name)))
  // Use a tiny synthetic release to exercise the full transaction in offline CI.
  // scripts/check-upgrade.mjs additionally covers all actual published starters.
  const older = () => {
    for (const name of [
      'vendor/ui/package.json',
      'vendor/sloy/Cargo.toml',
      'Cargo.lock',
      'package.json',
      'package-lock.json',
      'AGENTS.md',
      'README.md',
    ])
      update(name, s => s.replaceAll(version, previous))
    update('agent-ui.mjs', s => '// Previous SDK\n' + s)
    for (const name of added) rmSync(file(name), { force: template !== 'app' })
    const files = {}
    for (const path of runtimeFiles(createApp, options).keys()) {
      if (existsSync(file(path))) files[path] = [hash(readFileSync(file(path)))]
    }
    const base = { version: previous, files }
    return flags => upgradeProject(root, flags, base)
  }
  return { file, root, parent, update, older }
}

test('an upgrade seeds replay for the retained app model without imposing new template regions', t => {
  for (const template of ['minimal', 'tabs']) {
    const { root, file, older } = fixture(t, template)
    const path = 'docs/replay.json'
    const original = read(root, path)
    const fresh = JSON.parse(original)
    assert(fresh.steps.some(step => Array.isArray(step.expect)))
    const run = older()
    const before = tree(root)
    const preview = run({ dryRun: true })
    assert(preview.ok && preview.files.includes(path))
    assert.deepEqual(tree(root), before)
    assert(run().applied)
    const sample = JSON.parse(read(root, path))
    assert.deepEqual(
      sample.steps.map(step => step.event),
      fresh.steps.map(step => step.event),
    )
    assert.deepEqual(sample.steps[0], fresh.steps[0])
    assert.deepEqual(
      sample.steps.filter(s => s.defer),
      fresh.steps.filter(s => s.defer),
    )
    for (const step of sample.steps.slice(1)) if (!step.defer) assert(!Object.hasOwn(step, 'expect'))
    const again = run()
    assert.deepEqual(again.files, [])
    assert(!again.preserved.includes(path))
    // Nobody should lose a scenario they edited after the migration.
    writeFileSync(file(path), original)
    assert.deepEqual(run({ rollback: true, dryRun: true }).conflicts, [path])
    writeFileSync(file(path), JSON.stringify(sample, null, 2) + '\n')
    assert(run({ rollback: true }).applied)
    assert.deepEqual(tree(root), before)
  }
})

test('only a stock mesh bootstrap gets a glass hint, and it stays app-owned', t => {
  const { file, update, older } = fixture(t)
  const run = older()
  update('main.ts', text =>
    text.replaceAll('enableShaders', 'enableMeshGradients').replaceAll('\n', '\r\n'),
  )
  const previous = readFileSync(file('main.ts'))
  const preview = run({ dryRun: true })
  assert(preview.ok)
  assert.match(preview.userDiffs.find(diff => diff.path === 'main.ts').hint, /enableShaders/)
  assert(!preview.files.includes('main.ts'))
  appendFileSync(file('main.ts'), '// custom-renderer-key')
  const custom = run({ dryRun: true })
  assert.equal(custom.userDiffs.find(diff => diff.path === 'main.ts').hint, undefined)
  assert(!JSON.stringify(custom).includes('custom-renderer-key'))
  writeFileSync(file('main.ts'), previous)
  assert(run({}).ok)
  assert.deepEqual(readFileSync(file('main.ts')), previous)
})

test('preview, apply and rollback preserve app code, storage, custom dependencies and guides', t => {
  const { file, root, update, older } = fixture(t)
  const run = older()
  const secret = 'user-only-marker'
  for (const path of [
    'AGENTS.md',
    'README.md',
    'docs/forms.md',
    'theme.css',
    'src/lib.rs',
    'main.ts',
    'vite.config.mjs',
    'public/manifest.webmanifest',
  ])
    appendFileSync(file(path), secret)
  writeFileSync(file('docs/actions.md'), secret)
  writeFileSync(file('docs/replay.json'), JSON.stringify({ custom: secret }))
  writeFileSync(file('public/app.wasm'), secret)
  update('package.json', s => {
    const value = JSON.parse(s)
    value.version = previous
    value.scripts.postinstall = secret
    value.scripts.check = secret
    value.devDependencies.extra = secret
    return JSON.stringify(value, null, '\t') + '\r\n'
  })
  update('package-lock.json', s =>
    s.replace('"packages": {', '"packages": {"my-package":{"version":"' + previous + '"},'),
  )
  update('Cargo.lock', s => s.replaceAll('\n', '\r\n') + '# ' + secret + '\r\n')
  const before = tree(root)
  const plan = run({ dryRun: true })
  assert.equal(plan.ok, true)
  assert.equal(plan.applied, false)
  assert.deepEqual(plan.migrationChain, [previous, version])
  assert.equal(plan.operation, 'upgrade')
  assert.deepEqual(
    plan.userDiffs.map(x => x.path),
    [
      'main.ts',
      'package.json',
      'public/manifest.webmanifest',
      'src/lib.rs',
      'theme.css',
      'vite.config.mjs',
    ],
  )
  assert.deepEqual(
    plan.userDiffs.find(x => x.path === 'package.json'),
    {
      path: 'package.json',
      status: 'modified',
      scripts: ['check', 'postinstall'],
      devDependencies: ['extra'],
    },
  )
  const entry = plan.userDiffs.find(x => x.path === 'main.ts')
  assert(entry.line > 1 && entry.projectLines === 1)
  assert.deepEqual(plan.preserved, [
    'AGENTS.md',
    'README.md',
    'docs/actions.md',
    'docs/forms.md',
    'docs/replay.json',
  ])
  assert.deepEqual(tree(root), before)
  assert(!JSON.stringify(plan).includes(secret))
  const done = run()
  assert(done.ok && done.applied)
  assert.deepEqual(done.files, plan.files)
  assert(!Object.hasOwn(done, 'userDiffs'))
  assert.equal(JSON.parse(read(root, 'package.json')).version, previous)
  assert.equal(JSON.parse(read(root, 'package.json')).sloy.version, version)
  assert(!read(root, done.backup).includes(secret))
  const after = tree(root)
  for (const path of Object.keys(before))
    if (!plan.files.includes(path)) assert.equal(after[path], before[path], path)
  assert.deepEqual(run().files, [])
  assert(run({ rollback: true, dryRun: true }).ok)
  assert.deepEqual(tree(root), after)
  appendFileSync(file('src/lib.rs'), '\n// new work')
  before['src/lib.rs'] = hash(readFileSync(file('src/lib.rs')))
  assert(run({ rollback: true }).applied)
  assert.deepEqual(tree(root), before)
})

test('the release chain retains distinct trusted manifests and omits app-owned config', t => {
  const { root, update } = fixture(t)
  const releases = releaseHistory()
  assert.deepEqual(
    releases.slice(0, 5).map(x => x.version),
    [3, 4, 5, 6, 7].map(n => '0.2.0-alpha.' + n),
  )
  assert.equal(new Set(releases.map(x => x.files['vendor/sloy/Cargo.toml'][0])).size, releases.length)
  for (const { files } of releases) assert(!Object.hasOwn(files, 'vite.config.mjs'))
  update('package.json', s => s.replace(version, releases[0].version))
  const before = tree(root)
  const plan = upgradeProject(root, { dryRun: true })
  assert.deepEqual(
    plan.migrationChain.slice(0, 5),
    releases.slice(0, 5).map(x => x.version),
  )
  assert(plan.conflicts.includes('vendor/ui/index.js'))
  assert.deepEqual(tree(root), before)
})

test('a same-version SDK refresh requires a released entry, is reversible and cannot overwrite a journal', t => {
  const { root, file, update } = fixture(t)
  update('vendor/ui/index.js', s => '// public build\n' + s)
  const options = { template: 'app', theme: 'material3', target: 'pwa' }
  const files = {}
  for (const path of runtimeFiles(createApp, options).keys()) files[path] = [hash(readFileSync(file(path)))]
  const run = flags => upgradeProject(root, flags, { version, files })
  const before = tree(root)
  const plan = run({ dryRun: true })
  assert.equal(plan.operation, 'refresh')
  assert.deepEqual(plan.migrationChain, [version])
  assert.deepEqual(plan.files, ['vendor/ui/index.js'])
  writeFileSync(file('upgrade.sloy.json'), '{}')
  assert.throws(() => run(), { code: 'BACKUP_EXISTS' })
  rmSync(file('upgrade.sloy.json'))
  assert(run().applied)
  assert.deepEqual(run().files, [])
  assert(run({ rollback: true }).applied)
  assert.deepEqual(tree(root), before)
  update('vendor/ui/index.js', s => s + '// local')
  assert.deepEqual(run().conflicts, ['vendor/ui/index.js'])
})

test('same-version refresh verifies an agent-only change and rejects mixed or modified runtimes', t => {
  const { root, file, update } = fixture(t)
  const options = { template: 'app', theme: 'material3', target: 'pwa' }
  const current = runtimeFiles(createApp, options)
  update('agent.mjs', s => '// Previous agent\n' + s)
  const files = Object.fromEntries(
    [...current.keys()].map(path => [path, [hash(readFileSync(file(path)))]]),
  )
  const run = flags => upgradeProject(root, flags, { version, files })
  appendFileSync(file('README.md'), 'personal notes')
  const before = tree(root)
  const preview = run({ dryRun: true })
  assert.equal(preview.operation, 'refresh')
  assert.deepEqual(preview.files, ['agent.mjs'])
  assert.deepEqual(preview.preserved, ['README.md'])
  assert.deepEqual(tree(root), before)
  assert(run().applied)
  assert.deepEqual(readFileSync(file('agent.mjs')), current.get('agent.mjs'))
  assert.equal(run().operation, 'current')
  assert(run({ rollback: true }).applied)
  assert.deepEqual(tree(root), before)
  // A partially copied local SDK cannot be the trusted source of a refresh.
  files['vendor/ui/base.css'] = [hash('other CSS')]
  assert.deepEqual(run().conflicts, ['vendor/ui/base.css'])
  assert.deepEqual(tree(root), before)
  appendFileSync(file('vendor/ui/index.js'), '// local edit')
  const edited = tree(root)
  assert.deepEqual(run().conflicts, ['agent.mjs', 'vendor/ui/index.js'])
  assert.deepEqual(tree(root), edited)
})

test('preview lists generated screen and test changes without copying app contents into reports', t => {
  const { parent } = fixture(t)
  const root = createApp(join(parent, 'Chat'), { template: 'conversation', target: 'web' })
  const local = 'a private draft'
  for (const path of ['direct.css', 'src/screens.rs', 'src/tests.rs', 'src/extra.rs'])
    appendFileSync(join(root, path), local)
  const before = tree(root)
  const plan = upgradeProject(root, { dryRun: true })
  assert(plan.ok)
  assert.deepEqual(plan.files, [])
  assert.deepEqual(
    plan.userDiffs.map(d => d.path),
    ['direct.css', 'src/screens.rs', 'src/tests.rs'],
  )
  assert(!JSON.stringify(plan).includes(local))
  assert.deepEqual(tree(root), before)
})

test('review does not follow an app symlink, read oversized files or execute local checks', t => {
  const { root, parent, file } = fixture(t)
  renameSync(file('main.ts'), join(parent, 'private.ts'))
  symlinkSync(join(parent, 'private.ts'), file('main.ts'), 'file')
  writeFileSync(file('vite.config.mjs'), 'a'.repeat(1024 * 1024 + 1))
  rmSync(file('theme.css'))
  const plan = upgradeProject(root, { dryRun: true })
  assert(plan.ok)
  assert.deepEqual(plan.userDiffs, [
    { path: 'main.ts', status: 'skipped', reason: 'UNSAFE_PROJECT_PATH' },
    { path: 'theme.css', status: 'missing' },
    { path: 'vite.config.mjs', status: 'skipped', reason: 'PREVIEW_LIMIT' },
  ])
  assert.deepEqual(plan.files, [])
})

test('changed vendors, new filename collisions, and mixed lock files all block the first write', t => {
  const { file, root, update, older } = fixture(t)
  const run = older()
  appendFileSync(file('vendor/ui/index.js'), '// user patch')
  writeFileSync(file(added[0]), 'my implementation')
  update('Cargo.lock', text => text.replace(previous, '0.0.1'))
  const before = tree(root)
  const report = run()
  assert.equal(report.ok, false)
  assert.equal(report.applied, false)
  assert.equal(report.error.code, 'UPGRADE_CONFLICT')
  assert.deepEqual(report.conflicts, ['Cargo.lock', added[0], 'vendor/ui/index.js'])
  assert.deepEqual(tree(root), before)
})

test('refuses symlinked files and directories, even if they lead to an identical checkout', t => {
  const { file, root, parent, older } = fixture(t)
  const run = older()
  const vendor = join(parent, 'ui')
  renameSync(file('vendor/ui'), vendor)
  symlinkSync(vendor, file('vendor/ui'), 'junction')
  assert.throws(() => run(), { code: 'UNSAFE_PROJECT_PATH' })
  assert(!existsSync(file('upgrade.sloy.json')))
  assert(!existsSync(join(vendor, 'actions.js')))
  assert.throws(() => upgradeProject(join(root, 'vendor/ui')), { code: 'INVALID_PROJECT' })
})

test('an I/O interruption rolls back successful writes and releases the project', async t => {
  const { root, older } = fixture(t)
  const run = older()
  const before = tree(root)
  const { default: fs } = await import('node:fs')
  const { syncBuiltinESMExports } = await import('node:module')
  const rename = fs.renameSync
  let left = 3
  const stub = t.mock.method(fs, 'renameSync', (...args) => {
    if (--left === 0) throw new Error('Interrupted write')
    return rename(...args)
  })
  syncBuiltinESMExports()
  try {
    assert.throws(() => run(), /Interrupted write/)
  } finally {
    stub.mock.restore()
    syncBuiltinESMExports()
  }
  assert.deepEqual(tree(root), before)
  assert(run().applied)
})

test('rollback rejects an edited runtime and a tampered journal without leaving a partial upgrade', t => {
  const { file, root, update, older } = fixture(t)
  const run = older()
  const done = run()
  const original = read(root, added[0])
  appendFileSync(file(added[0]), '\n// user patch')
  const after = tree(root)
  const result = run({ rollback: true })
  assert.equal(result.ok, false)
  assert.deepEqual(result.conflicts, [added[0]])
  assert.deepEqual(tree(root), after)
  writeFileSync(file(added[0]), original)
  update(done.backup, text => {
    const bad = JSON.parse(text)
    bad.files['agent-ui.mjs'] = Buffer.from('invalid bytes').toString('base64')
    return JSON.stringify(bad)
  })
  const edited = tree(root)
  assert.throws(() => run({ rollback: true }), { code: 'INVALID_BACKUP' })
  assert.deepEqual(tree(root), edited)
})

test('recovery can restore a mix of checked old and new files after an interrupted update', t => {
  const { file, root, older } = fixture(t)
  const run = older()
  const before = tree(root)
  const oldPackage = read(root, 'package.json')
  const oldVendor = read(root, 'vendor/sloy/Cargo.toml')
  const result = run()
  writeFileSync(file('package.json'), oldPackage)
  writeFileSync(file('vendor/sloy/Cargo.toml'), oldVendor)
  rmSync(file(added[1]))
  assert.throws(() => run(), { code: 'BACKUP_EXISTS' })
  assert(existsSync(file(result.backup)))
  assert(run({ rollback: true }).ok)
  assert.deepEqual(tree(root), before)
})

test('an SDK upgrade command returns one JSON record, never running project scripts or installing modules', t => {
  const { root, file, update } = fixture(t)
  function cliRun(code, ...args) {
    const res = spawnSync(process.execPath, [cli, 'upgrade', root, ...args, '--json'], { encoding: 'utf8' })
    assert.equal(res.status, code, res.stdout + res.stderr)
    assert.equal(res.stderr, '')
    assert.equal(res.stdout.trim().split('\n').length, 1)
    const data = JSON.parse(res.stdout)
    assert.equal(data.command, 'upgrade')
    assert.equal(data.schemaVersion, 1)
    return data
  }
  assert.deepEqual(cliRun(0, '--dry-run').files, [])
  assert(!existsSync(file('node_modules')))
  assert.equal(cliRun(1, '--rollback').error.code, 'INVALID_BACKUP')
  mkdirSync(file('.sloy-upgrading'))
  assert.equal(cliRun(1, '--dry-run').error.code, 'UPGRADE_BUSY')
  assert(existsSync(file('.sloy-upgrading')))
  rmSync(file('.sloy-upgrading'), { recursive: true })
  update('build.mjs', () => {
    return "throw new Error('Do not run this')"
  })
  assert.deepEqual(cliRun(1).conflicts, ['build.mjs'])
  update('package.json', s => s.replace(version, '0.2.0-alpha.1'))
  assert.equal(cliRun(1).error.code, 'UNSUPPORTED_VERSION')
  update('package.json', () => '{broken')
  assert.equal(cliRun(1).error.code, 'INVALID_MANIFEST')
})

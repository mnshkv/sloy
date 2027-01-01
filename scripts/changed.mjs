// Local checks never schedule a full suite or dispatch a GitHub Actions job.
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { posix } from 'node:path'

export function changedFiles(base, cwd = process.cwd()) {
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' })
  let from = 'HEAD'
  if (base !== undefined) {
    const ref = git('rev-parse', '--verify', '--end-of-options', base + '^{commit}').trim()
    from = git('merge-base', 'HEAD', ref).trim()
  }
  // A rename can affect the tests for both its old and its new module.
  const tracked = git('diff', '--name-only', '-z', '--no-renames', from, '--')
  const untracked = git('ls-files', '--others', '--exclude-standard', '-z')
  return [...new Set((tracked + untracked).split('\0').filter(Boolean))].sort()
}

// Names that differ between a source file and its nearest regression test.
const related = new Map([
  ['playwright.config.ts', 'scripts/ci.test.mjs'],
  ['scripts/build-examples.mjs', 'scripts/changed.test.mjs'],
  ['scripts/rust.mjs', 'scripts/changed.test.mjs'],
  ['scripts/check-api.mjs', 'scripts/agent-api.test.mjs'],
  ['scripts/check-agent-contract.mjs', 'scripts/agent.test.mjs'],
  ['scripts/check-upgrade.mjs', 'scripts/upgrade.test.mjs'],
  ['scripts/api-types.mjs', 'scripts/agent-api.test.mjs'],
  ['scripts/check-links.mjs', 'scripts/changed.test.mjs'],
  ['scripts/distribution.mjs', 'scripts/changed.test.mjs'],
  ['scripts/new.mjs', 'scripts/agent.test.mjs'],
  ['scripts/sloy.mjs', 'scripts/agent.test.mjs'],
  ['scripts/upgrade-files.mjs', 'scripts/upgrade.test.mjs'],
  ['scripts/upgrade-releases.json', 'scripts/upgrade.test.mjs'],
  ['templates/app/agent.mjs', 'scripts/agent.test.mjs'],
  ['templates/app/agent-api.mjs', 'scripts/agent-api.test.mjs'],
  ['templates/app/agent-ui.mjs', 'scripts/agent-api.test.mjs'],
  ['templates/app/agent-check.mjs', 'scripts/agent-check.test.mjs'],
  ['templates/app/agent-replay.mjs', 'scripts/agent-check.test.mjs'],
  ['templates/app/replays.json', 'scripts/agent.test.mjs'],
  ['packages/sloy/src/retained.ts', 'tests/reactivity.spec.ts'],
  ['packages/sloy/src/effects.ts', 'tests/announcements.spec.ts'],
  ['packages/sloy/src/editor.ts', 'tests/document.spec.ts'],
  ['packages/sloy/src/model-json.ts', 'tests/reactivity.spec.ts'],
  ['packages/sloy/src/tabs.ts', 'tests/adaptive-tabs.spec.ts'],
  ['packages/sloy/src/tabs.css', 'tests/adaptive-tabs.spec.ts'],
  [
    'packages/sloy/src/foundation.css',
    ['tests/page-themes.spec.ts', 'tests/host-frame.spec.ts', 'tests/host-telegram.spec.ts'],
  ],
  [
    'packages/sloy/src/themes.css',
    [
      'tests/page-themes.spec.ts',
      'tests/native-buttons.spec.ts',
      'tests/material-surfaces.spec.ts',
      'tests/adaptive-tabs.spec.ts',
      'tests/hig-type.spec.ts',
    ],
  ],
  [
    'packages/sloy/src/stack-themes.css',
    ['tests/material-surfaces.spec.ts', 'tests/compact-themes.spec.ts', 'tests/hig-type.spec.ts'],
  ],
  [
    'packages/sloy/src/page-themes.css',
    [
      'tests/page-themes.spec.ts',
      'tests/compact-themes.spec.ts',
      'tests/native-controls.spec.ts',
      'tests/native-menus.spec.ts',
      'tests/native-buttons.spec.ts',
      'tests/hig-type.spec.ts',
    ],
  ],
  [
    'packages/sloy/src/actions.css',
    ['tests/actions.spec.ts', 'tests/native-menus.spec.ts', 'tests/hig-geometry.spec.ts'],
  ],
  ['packages/sloy/src/controls.ts', 'tests/native-controls.spec.ts'],
  ['packages/sloy/src/controls.css', 'tests/native-controls.spec.ts'],
  ['packages/sloy/src/dialogs.css', ['tests/native-prompts.spec.ts', 'tests/native-sheets.spec.ts']],
  [
    'packages/sloy/src/sheet-themes.css',
    [
      'tests/native-sheets.spec.ts',
      'tests/material-surfaces.spec.ts',
      'tests/native-prompts.spec.ts',
      'tests/hig-geometry.spec.ts',
    ],
  ],
  ['packages/sloy/src/bridge.ts', 'tests/reactivity.spec.ts'],
  ['packages/sloy/src/view.ts', 'tests/runtime.spec.ts'],
  ['packages/sloy/src/record-db.ts', ['tests/storage-failure.spec.ts', 'tests/record-recovery.spec.ts']],
  ['packages/sloy/src/record-host.ts', 'tests/storage-failure.spec.ts'],
  ['packages/sloy/src/storage-notice.ts', ['tests/storage-failure.spec.ts', 'tests/notices.spec.ts']],
  ['packages/sloy/src/storage-failure.ts', 'tests/storage-failure.spec.ts'],
  ['packages/sloy/src/local-lock.ts', 'tests/storage-failure.spec.ts'],
  ['packages/sloy/src/menu-content.ts', 'tests/material-surfaces.spec.ts'],
  ['packages/sloy/src/search.ts', 'tests/accessory.spec.ts'],
  ['packages/sloy/src/scene.ts', 'tests/sidebar-split.spec.ts'],
  ['packages/sloy/src/visible-viewport.ts', 'tests/popover.spec.ts'],
  ['packages/sloy/src/surfaces.ts', 'tests/popover.spec.ts'],
  [
    'packages/sloy/src/viewport.ts',
    ['tests/scene-lifetime.spec.ts', 'tests/host-frame.spec.ts', 'tests/host-telegram.spec.ts'],
  ],
  [
    'packages/sloy/src/host.ts',
    [
      'tests/host.spec.ts',
      'tests/host-back.spec.ts',
      'tests/host-frame.spec.ts',
      'tests/host-telegram.spec.ts',
    ],
  ],
  ['packages/sloy/src/host-channel.ts', ['tests/host.spec.ts', 'tests/host-back.spec.ts']],
  ['packages/sloy/src/telegram.ts', ['tests/host-telegram.spec.ts']],
  ['packages/sloy/src/frame.ts', ['tests/host-frame.spec.ts', 'tests/host.spec.ts']],
  ['packages/sloy/src/mini-host.ts', ['tests/host-frame.spec.ts']],
])

// Most specs intercept /runtime/ and read the UI library directly. Only a
// few navigate to an example origin or load its Wasm into their own page.
const served = new Map([
  ['scripts/check-keyboard.mjs', ['tabs']],
  ['tests/application.spec.ts', ['tabs']],
  ['tests/catalog.spec.ts', ['catalog']],
  ['tests/conversation.spec.ts', ['conversation']],
  ['tests/framework.spec.ts', ['counter', 'packing']],
  ['tests/notebook.spec.ts', ['notebook']],
])
const imported = new Map([
  ['tests/host-back.spec.ts', ['packing']],
  ['tests/host.spec.ts', ['packing', 'tabs']],
  ['tests/notices.spec.ts', ['packing']],
  ['tests/reactivity.spec.ts', ['conversation']],
  ['tests/runtime.spec.ts', ['counter', 'notebook', 'packing']],
  ['tests/storage-failure.spec.ts', ['packing']],
  ['scripts/check-application.mjs', ['tabs']],
  ['scripts/check-reactivity.mjs', ['catalog', 'conversation']],
])
const specPath = path => path.split(':', 1)[0]
const localTemplates = new Map([
  ['templates/app/src/', 'stack'],
  ['templates/minimal/', 'minimal'],
  ['templates/project/', 'app'],
  ['templates/split/', 'split'],
])
export function browserServers(specs) {
  return [...new Set(specs.flatMap(spec => served.get(specPath(spec)) ?? []))].sort()
}

function fixtureBuilds(checks, paths, exists) {
  const servers = new Set(browserServers(checks))
  const wasm = checks.flatMap(test => imported.get(specPath(test)) ?? [])
  const examples = new Set([...servers, ...wasm])
  const changed = prefix => paths.some(path => path.startsWith(prefix))
  const ui = changed('packages/sloy/')
  const generated = new Set(['notebook', 'tabs', 'conversation'])
  const needed = [...examples].sort().filter(name => {
    const dist = 'examples/' + name + '/dist/'
    const template = generated.has(name)
    return (
      !exists(dist + (template ? 'app' : name) + '.wasm') ||
      (servers.has(name) && (ui || !exists(dist + 'index.html'))) ||
      (name === 'catalog' &&
        servers.has(name) &&
        (!exists(dist + 'catalog.html') || !exists(dist + 'themes.html'))) ||
      changed('crates/sloy/') ||
      changed('examples/' + name + '/') ||
      (template && (changed('templates/' + name + '/') || changed('templates/app/'))) ||
      changed('scripts/build-examples.mjs') ||
      changed('scripts/rust.mjs')
    )
  })
  const builds = []
  if (ui || needed.length || !exists('packages/sloy/lib/index.js')) builds.push(['npm', 'run', 'build:ui'])
  if (needed.length) {
    builds.push(
      [
        'node',
        'scripts/rust.mjs',
        'build',
        '--locked',
        '--release',
        '--target',
        'wasm32-unknown-unknown',
        ...needed.flatMap(name => ['-p', name]),
      ],
      ['node', 'scripts/build-examples.mjs', ...needed],
    )
  }
  return builds
}

export function changedChecks(files, exists = existsSync) {
  const commands = []
  const unmatched = []
  const docs = []
  const modules = new Set()
  const models = new Set()
  const starters = new Set()
  const specs = new Set()
  const node = new Set()
  const scripts = new Set()
  const paths = [...new Set(files.map(file => posix.normalize(file)))].sort()
  for (const file of paths) {
    if (/^(?:AGENTS|README|docs\/[\w-]+)\.md$/.test(file) && exists(file)) {
      docs.push(file)
      continue
    }
    const rust = /^crates\/sloy\/src\/(\w+)(?:\/.*)?\.rs$/.exec(file)
    if (rust && rust[1] !== 'lib') {
      modules.add(rust[1] + '::')
      continue
    }
    const model =
      /^(?:templates\/(tabs|conversation|notebook)|examples\/(counter|catalog|packing))\/.*\.rs$/.exec(file)
    if (model) {
      models.add(model[1] || model[2])
      continue
    }
    const starter = file.endsWith('.rs') && [...localTemplates].find(([prefix]) => file.startsWith(prefix))
    if (starter) {
      starters.add(starter[1])
      continue
    }
    if (file === 'scripts/check-local.mjs' && exists(file)) {
      for (const name of localTemplates.values()) starters.add(name)
      continue
    }
    if (file.startsWith('scripts/') && (imported.has(file) || served.has(file)) && exists(file)) {
      scripts.add(file)
      continue
    }
    if (file === 'scripts/check-runner.mjs' && exists(file)) {
      commands.push(['node', file])
      continue
    }
    const source = /^packages\/sloy\/src\/([\w-]+)\.(ts|css)$/.exec(file)
    const mapped = related.get(file)
    const tests =
      mapped === undefined
        ? [source ? 'tests/' + source[1] + '.spec.ts' : file.replace(/(?:\.test)?\.mjs$/, '.test.mjs')]
        : Array.isArray(mapped)
          ? mapped
          : [mapped]
    let matched = false
    for (const test of tests) {
      if (/^tests\/[\w-]+\.spec\.ts(?::[1-9]\d*){0,2}$/.test(test) && exists(specPath(test))) {
        specs.add(test)
        matched = true
      } else if (/^scripts\/(?!bench)[\w-]+\.test\.mjs$/.test(test) && exists(test)) {
        node.add(test)
        matched = true
      }
    }
    if (!matched) unmatched.push(file)
  }

  if (docs.length) commands.push(['node', 'scripts/check-links.mjs', ...docs])
  if (modules.size)
    commands.push(['node', 'scripts/rust.mjs', 'test', '--locked', '-p', 'sloy', '--lib', '--', ...modules])
  for (const name of models)
    commands.push(['node', 'scripts/rust.mjs', 'test', '--locked', '-p', name, '--lib'])

  // An explicit line narrows a spec even if a changed source also selected it.
  for (const spec of specs) if (specPath(spec) !== spec) specs.delete(specPath(spec))
  if (node.has('scripts/create-sloy.test.mjs')) commands.push(['npm', 'run', 'bundle'])
  else {
    const builds =
      scripts.size || specs.size || starters.size
        ? fixtureBuilds([...specs, ...scripts], paths, exists)
        : []
    if (!builds.length && (node.has('scripts/agent.test.mjs') || node.has('scripts/upgrade.test.mjs')))
      builds.push(['npm', 'run', 'build:ui'])
    commands.push(...builds)
  }

  if (node.size) commands.push(['node', '--test', ...node])
  if (starters.size) commands.push(['node', 'scripts/check-local.mjs', ...[...starters].sort()])
  for (const file of scripts) commands.push(['node', file, ...(imported.has(file) ? ['--functional'] : [])])
  if (specs.size) commands.push(['npm', 'run', 'test:e2e', '--', ...specs])
  return { commands, unmatched }
}

import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { browserServers, changedChecks, changedFiles } from './changed.mjs'
import { sourceTests } from './distribution.mjs'
import { checkDocument } from './check-links.mjs'

test('changed includes staged, unstaged, renamed and new files, with an optional base', t => {
  const dir = mkdtempSync(join(tmpdir(), 'sloy diff-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const git = (...args) =>
    execFileSync(
      'git',
      [
        '-c',
        'core.hooksPath=/dev/null',
        '-c',
        'commit.gpgSign=false',
        '-c',
        'user.email=test@example.org',
        '-c',
        'user.name=Test',
        ...args,
      ],
      { cwd: dir },
    )
  const put = (name, value = name) => writeFileSync(join(dir, name), value)
  git('init', '-q')
  for (const file of ['old', 'tracked', 'staged', 'previous']) put(file)
  git('add', '.')
  git('commit', '-qm', 'base')
  put('previous', 'committed')
  git('commit', '-qam', 'next')
  assert.deepEqual(changedFiles(undefined, dir), [])
  git('mv', 'old', 'new')
  put('staged', 'staged change')
  git('add', 'staged')
  put('tracked', 'unstaged change')
  put('два слова')
  const diff = ['new', 'old', 'staged', 'tracked', 'два слова']
  assert.deepEqual(changedFiles(undefined, dir), diff)
  assert.deepEqual(changedFiles('HEAD~1', dir), [...diff, 'previous'].sort())
})

test('changing the upgrade selector runs local migration tests without a prior SDK', () => {
  assert.deepEqual(changedChecks(['scripts/check-upgrade.mjs', 'scripts/upgrade.mjs']), {
    commands: [
      ['npm', 'run', 'build:ui'],
      ['node', '--test', 'scripts/upgrade.test.mjs'],
    ],
    unmatched: [],
  })
})

test('module filters and adjacent tests are deduplicated without widening to the workspace', () => {
  const { commands, unmatched } = changedChecks([
    'crates/sloy/src/state/root/tests.rs',
    'crates/sloy/src/state.rs',
    'crates/sloy/src/application.rs',
    'templates/conversation/src/screens.rs',
    'scripts/ci.mjs',
    './scripts/ci.test.mjs',
    'playwright.config.ts',
    'scripts/changed.mjs',
  ])
  assert.deepEqual(unmatched, [])
  assert.deepEqual(commands, [
    [
      'node',
      'scripts/rust.mjs',
      'test',
      '--locked',
      '-p',
      'sloy',
      '--lib',
      '--',
      'application::',
      'state::',
    ],
    ['node', 'scripts/rust.mjs', 'test', '--locked', '-p', 'conversation', '--lib'],
    ['node', '--test', 'scripts/ci.test.mjs', 'scripts/changed.test.mjs'],
  ])
})

const ui = ['npm', 'run', 'build:ui']
const browser = (...specs) => ['npm', 'run', 'test:e2e', '--', ...specs]
const fixtures = (...names) => [
  ui,
  [
    'node',
    'scripts/rust.mjs',
    'build',
    '--locked',
    '--release',
    '--target',
    'wasm32-unknown-unknown',
    ...names.flatMap(name => ['-p', name]),
  ],
  ['node', 'scripts/build-examples.mjs', ...names],
]

test('runtime-only specs need no example on a fresh checkout and accept explicit lines', () => {
  const spec = 'tests/growing-editor.spec.ts'
  const first = spec + ':432'
  const second = spec + ':538:1'
  const source = 'packages/sloy/src/growing-editor.ts'
  assert.deepEqual(changedChecks([spec], path => path === spec).commands, [ui, browser(spec)])
  assert.deepEqual(changedChecks([source, first, second], () => true).commands, [
    ui,
    browser(first, second),
  ])
  assert.deepEqual(browserServers([first, second]), [])
  for (const bad of [spec + ':0', spec + ':-1', spec + ':5:1:2', spec + ':foo']) {
    assert.deepEqual(
      changedChecks([bad], () => true),
      { commands: [], unmatched: [bad] },
    )
  }
  assert.deepEqual(changedChecks(['packages/sloy/src/viewport.ts'], () => true).commands, [
    ui,
    browser('tests/scene-lifetime.spec.ts', 'tests/host-frame.spec.ts', 'tests/host-telegram.spec.ts'),
  ])
  assert.deepEqual(changedChecks(['packages/sloy/src/foundation.css']).commands, [
    ui,
    browser('tests/page-themes.spec.ts', 'tests/host-frame.spec.ts', 'tests/host-telegram.spec.ts'),
  ])
  assert.deepEqual(changedChecks(['packages/sloy/src/scene.ts'], () => true).commands, [
    ui,
    browser('tests/sidebar-split.spec.ts'),
  ])
})

test('theme sources select their nearest component regressions once across real files', () => {
  const cases = [
    ['actions.css', ['actions', 'native-menus', 'hig-geometry']],
    ['controls.css', ['native-controls']],
    ['controls.ts', ['native-controls']],
    ['dialogs.css', ['native-prompts', 'native-sheets']],
    [
      'page-themes.css',
      ['page-themes', 'compact-themes', 'native-controls', 'native-menus', 'native-buttons', 'hig-type'],
    ],
    ['sheet-themes.css', ['native-sheets', 'material-surfaces', 'native-prompts', 'hig-geometry']],
    ['stack-themes.css', ['material-surfaces', 'compact-themes', 'hig-type']],
    ['themes.css', ['page-themes', 'native-buttons', 'material-surfaces', 'adaptive-tabs', 'hig-type']],
  ]
  const source = file => 'packages/sloy/src/' + file
  const spec = name => 'tests/' + name + '.spec.ts'
  for (const [file, specs] of cases)
    assert.deepEqual(changedChecks([source(file)]), {
      commands: [ui, browser(...specs.map(spec))],
      unmatched: [],
    })
  assert.deepEqual(changedChecks(cases.map(([file]) => source(file))), {
    commands: [
      ui,
      browser(
        ...[
          'actions',
          'native-menus',
          'hig-geometry',
          'native-controls',
          'native-prompts',
          'native-sheets',
          'page-themes',
          'compact-themes',
          'native-buttons',
          'hig-type',
          'material-surfaces',
          'adaptive-tabs',
        ].map(spec),
      ),
    ],
    unmatched: [],
  })
  assert.deepEqual(
    changedChecks([
      source('page-themes.css'),
      spec('native-controls') + ':107',
      spec('native-controls') + ':107',
    ]),
    {
      commands: [
        ui,
        browser(
          spec('page-themes'),
          spec('compact-themes'),
          spec('native-menus'),
          spec('native-buttons'),
          spec('hig-type'),
          spec('native-controls') + ':107',
        ),
      ],
      unmatched: [],
    },
  )
  assert.deepEqual(
    changedChecks([source('themes.css'), source('sheet-themes.css'), spec('hig-type') + ':9']),
    {
      commands: [
        ui,
        browser(
          spec('native-sheets'),
          spec('material-surfaces'),
          spec('native-prompts'),
          spec('hig-geometry'),
          spec('page-themes'),
          spec('native-buttons'),
          spec('adaptive-tabs'),
          spec('hig-type') + ':9',
        ),
      ],
      unmatched: [],
    },
  )
})

test('storage modules select their profile specs and explicit lines narrow with deduplication', () => {
  const spec = 'tests/storage-failure.spec.ts'
  const recovery = 'tests/record-recovery.spec.ts'
  const notices = 'tests/notices.spec.ts'
  const recordDb = 'packages/sloy/src/record-db.ts'
  const recordHost = 'packages/sloy/src/record-host.ts'
  const storageNotice = 'packages/sloy/src/storage-notice.ts'
  const storageFailure = 'packages/sloy/src/storage-failure.ts'
  const localLock = 'packages/sloy/src/local-lock.ts'
  const modules = new Map([
    [recordDb, [spec, recovery]],
    [recordHost, [spec]],
    [storageNotice, [spec, notices]],
    [storageFailure, [spec]],
    [localLock, [spec]],
  ])
  for (const [module, specs] of modules)
    assert.deepEqual(
      changedChecks([module], () => true),
      {
        commands: [ui, browser(...specs)],
        unmatched: [],
      },
    )
  const storageModules = [...modules.keys()]
  assert.deepEqual(
    changedChecks(storageModules, () => true),
    {
      commands: [ui, browser(spec, recovery, notices)],
      unmatched: [],
    },
  )
  assert.deepEqual(
    changedChecks([...storageModules, spec + ':432', spec + ':432', spec + ':538'], () => true),
    {
      commands: [ui, browser(recovery, notices, spec + ':432', spec + ':538')],
      unmatched: [],
    },
  )
  assert.deepEqual(
    changedChecks([recordDb, recovery + ':24', recovery + ':24', spec + ':0'], () => true),
    {
      commands: [ui, browser(spec, recovery + ':24')],
      unmatched: [spec + ':0'],
    },
  )
  assert.deepEqual(
    changedChecks([recordDb, storageNotice], path => path !== recovery && path !== notices),
    { commands: [ui, browser(spec)], unmatched: [] },
  )
  assert.deepEqual(
    changedChecks([recordHost, spec + ':0'], () => true),
    {
      commands: [ui, browser(spec)],
      unmatched: [spec + ':0'],
    },
  )
  assert.deepEqual(changedChecks([spec], path => !path.includes('/dist/')).commands, [
    ...fixtures('packing'),
    browser(spec),
  ])
  assert.deepEqual(browserServers([spec]), [])
})

test('notices uses packing Wasm without a served example', () => {
  const spec = 'tests/notices.spec.ts'
  assert.deepEqual(changedChecks([spec], path => !path.includes('/dist/')).commands, [
    ...fixtures('packing'),
    browser(spec),
  ])
  assert.deepEqual(changedChecks([spec], () => true).commands, [browser(spec)])
  assert.deepEqual(browserServers([spec]), [])
})

test('keyboard checks use the built tabs application and launch their own origin', () => {
  const script = 'scripts/check-keyboard.mjs'
  const verify = ['node', script]
  assert.deepEqual(changedChecks([script], () => true).commands, [verify])
  assert.deepEqual(changedChecks([script], path => !path.endsWith('index.html')).commands, [
    ...fixtures('tabs'),
    verify,
  ])
  const spec = 'tests/adaptive-tabs.spec.ts'
  assert.deepEqual(changedChecks([script, 'packages/sloy/src/tabs.ts'], () => true).commands, [
    ...fixtures('tabs'),
    verify,
    browser(spec),
  ])
  assert.deepEqual(browserServers([spec]), [])
})

test('local starters check just the affected generated projects and share one UI build', () => {
  const check = (...names) => ['node', 'scripts/check-local.mjs', ...names]
  const ready = () => true
  const paths = ['templates/split/lib.rs', 'templates/project/screens/home.rs', 'templates/project/lib.rs']
  assert.deepEqual(changedChecks(paths, ready), { commands: [check('app', 'split')], unmatched: [] })
  assert.deepEqual(changedChecks(['templates/app/src/lib.rs'], () => false).commands, [ui, check('stack')])
  assert.deepEqual(
    changedChecks(['templates/minimal/lib.rs', 'packages/sloy/src/retained.ts'], ready).commands,
    [ui, check('minimal'), browser('tests/reactivity.spec.ts')],
  )
  assert.deepEqual(changedChecks(['scripts/check-local.mjs', ...paths], ready).commands, [
    check('app', 'minimal', 'split', 'stack'),
  ])
  assert.deepEqual(changedChecks(['templates/minimal/lib.rs', 'scripts/agent.test.mjs'], ready).commands, [
    ui,
    ['node', '--test', 'scripts/agent.test.mjs'],
    check('minimal'),
  ])
})

test('only selected Wasm and served examples are rebuilt, with no unrelated servers', () => {
  const spec = 'tests/reactivity.spec.ts'
  const app = 'tests/application.spec.ts'
  assert.deepEqual(changedChecks([spec], () => true).commands, [browser(spec)])
  assert.deepEqual(changedChecks([spec], path => path === spec).commands, [
    ...fixtures('conversation'),
    browser(spec),
  ])
  const plan = changedChecks(
    ['packages/sloy/src/retained.ts', spec, 'scripts/check-reactivity.mjs'],
    () => true,
  )
  assert.deepEqual(plan.commands, [
    ui,
    ['node', 'scripts/check-reactivity.mjs', '--functional'],
    browser(spec),
  ])
  const model = changedChecks(['templates/conversation/src/lib.rs', spec], () => true)
  assert.deepEqual(model.commands.slice(1), [...fixtures('conversation'), browser(spec)])
  const empty = changedChecks(
    [spec, app, 'scripts/check-application.mjs'],
    path => !path.includes('/dist/'),
  )
  assert.deepEqual(empty.commands, [
    ...fixtures('conversation', 'tabs'),
    ['node', 'scripts/check-application.mjs', '--functional'],
    browser(app, spec),
  ])
  assert.deepEqual(browserServers([spec, app + ':15', app]), ['tabs'])
  assert.deepEqual(changedChecks(['packages/sloy/src/tabs.css', app], () => true).commands, [
    ...fixtures('tabs'),
    browser('tests/adaptive-tabs.spec.ts', app),
  ])
  assert.deepEqual(
    changedChecks(['tests/framework.spec.ts'], path => !path.includes('counter/dist')).commands,
    [...fixtures('counter'), browser('tests/framework.spec.ts')],
  )
})

test('local fixture plans include every example requested by a shipped browser spec', () => {
  const ports = ['counter', 'packing', 'catalog', 'notebook', 'tabs', 'conversation']
  for (const file of sourceTests.filter(name => name.endsWith('.spec.ts'))) {
    const spec = 'tests/' + file
    const source = readFileSync(spec, 'utf8')
    const { commands, unmatched } = changedChecks([spec], path => !path.includes('/dist/'))
    assert.deepEqual(unmatched, [])
    const built = commands.find(cmd => cmd[1] === 'scripts/build-examples.mjs')?.slice(2) ?? []
    const servers = browserServers([spec])
    for (const [, port] of source.matchAll(/127\.0\.0\.1:(1497[4-9])/g))
      assert(servers.includes(ports[Number(port) - 14974]), 'Missing server for ' + spec)
    if (source.includes("page.goto('./')")) assert(servers.includes('catalog'), spec)
    for (const [, name] of source.matchAll(/examples\/(\w+)\/dist\//g))
      assert(built.includes(name), 'Missing Wasm for ' + spec)
    for (const name of servers) assert(built.includes(name), 'Missing build for ' + spec)
  }
})

test('a repository guide is not available to the source README just because it exists locally', t => {
  const dir = mkdtempSync(join(tmpdir(), 'sloy links-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  mkdirSync(join(dir, 'docs'))
  writeFileSync(join(dir, 'docs/CHECKS.md'), '[README](../README.md#tests)')
  writeFileSync(join(dir, 'README.md'), '[Checks](docs/CHECKS.md)')
  assert.throws(() => checkDocument(dir, 'README.md', true), /missing from the source ZIP/)
  checkDocument(dir, 'docs/CHECKS.md', true)
  assert.deepEqual(changedChecks(['README.md']).commands, [
    ['node', 'scripts/check-links.mjs', 'README.md'],
  ])
})

test('an empty diff, missing tests and benchmarks never fall back to all tests', () => {
  assert.deepEqual(changedChecks([]), { commands: [], unmatched: [] })
  const files = ['LICENSE', 'scripts/benchmark.test.mjs', 'tests/removed.spec.ts']
  assert.deepEqual(
    changedChecks(files, file => !file.includes('removed')),
    { commands: [], unmatched: files },
  )
})

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { responseChanges } from './check-agent-contract.mjs'
import { targets, templates, themes, version } from './new.mjs'

const cli = resolve('scripts/sloy.mjs')
const folder = t => {
  const dir = mkdtempSync(join(tmpdir(), 'Sloy agent '))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
function run(cwd, args, error) {
  const result = spawnSync(process.execPath, [...args, '--json'], {
    cwd,
    encoding: 'utf8',
    timeout: 10000,
    env: { ...process.env, CI: '1' },
  })
  if (result.error) throw result.error
  assert.equal(result.status, error ? 1 : 0, result.stderr + result.stdout)
  assert.equal(result.stderr, '')
  assert.equal(result.stdout.trim().split('\n').length, 1)
  const answer = JSON.parse(result.stdout)
  assert.equal(answer.schemaVersion, 1)
  assert.equal(answer.ok, !error)
  if (error) assert.equal(answer.error.code, error)
  return answer
}

test('agent contract admits additions and moved methods while retaining old commands and symbols', () => {
  const context = {
    version: '0.2.0-alpha.7',
    templates: [{ template: 'app', model: 'Application', purpose: 'Приложение' }],
    commands: { ui: ['node', 'agent.mjs', 'ui', '--json'] },
    themes: ['hig', 'material3'],
  }
  const next = {
    ...context,
    version: '0.2.0-beta.1',
    templates: [{ template: 'new' }, { ...context.templates[0], purpose: 'Другой текст' }],
    commands: { ...context.commands, build: ['npm', 'run', 'build'] },
    themes: ['material3', 'hig', 'custom'],
  }
  assert.deepEqual(responseChanges(context, next), [])
  next.templates[1].model = 'UiApp'
  next.commands.ui = next.commands.ui.slice(0, -1)
  next.themes.shift()
  assert.deepEqual(
    responseChanges(context, next).map(x => x.path),
    ['templates[app].model', 'commands.ui', 'themes'],
  )
  const button = { symbol: 'View::button', line: 1, file: 'view.rs', signature: 'pub fn button()' }
  const result = { items: [button], total: 1 }
  const moved = { items: [{ ...button, file: 'button.rs', line: 3 }], total: 4 }
  assert.deepEqual(responseChanges(result, moved), [])
  moved.items[0].symbol = 'View::label'
  assert.equal(responseChanges(result, moved)[0].path, 'items[View::button]')
})

test('agent contract identifies changed fields, bad counts and machine-readable errors', () => {
  const query = { scope: 'sdk', profile: 'page', total: 1, items: [{ symbol: 'View::row', line: 6 }] }
  const next = { profile: 'stack', total: 0, items: [{ symbol: 'View::row', line: '6' }] }
  assert.deepEqual(
    responseChanges(query, next).map(x => x.path),
    ['scope', 'profile', 'total', 'items[View::row].line'],
  )
  const failure = { schemaVersion: 1, ok: false, error: { code: 'INVALID_ARGUMENTS', message: 'Ошибка' } }
  const changed = { schemaVersion: 2, ok: true, error: { code: 'NOT_SLOY_PROJECT', message: 'Описание' } }
  assert.deepEqual(
    responseChanges(failure, changed).map(x => x.path),
    ['schemaVersion', 'ok', 'error.code'],
  )
})

test('SDK discovery and CLI dry runs work without installing a project', t => {
  const dir = folder(t)
  const sdk = run(dir, [cli, 'agent'])
  assert.equal(sdk.scope, 'sdk')
  assert.equal(sdk.version, version)
  assert.deepEqual(
    sdk.templates.map(x => x.template),
    templates,
  )
  assert.deepEqual(Object.keys(sdk.targets).sort(), [...targets].sort())
  assert.deepEqual(sdk.themes, themes)
  const releases = JSON.parse(readFileSync(resolve('scripts/upgrade-releases.json'), 'utf8')).map(
    r => r.version,
  )
  assert.deepEqual(sdk.upgrade, {
    from: releases.filter(v => v !== version),
    sameVersion: releases.includes(version),
  })
  assert.deepEqual(sdk.commands.upgrade, [
    'node',
    'scripts/sloy.mjs',
    'upgrade',
    '<directory>',
    '--dry-run',
    '--json',
  ])
  for (const [verb, template] of [
    ['new', 'app'],
    ['create', 'stack'],
  ]) {
    const result = run(dir, [cli, verb, 'Dry', '--dry-run'])
    assert.equal(result.dryRun, true)
    assert.equal(result.project.template, template)
    assert.equal(result.project.target, 'pwa')
    assert(!existsSync(join(dir, 'Dry')))
  }
  const api = run(dir, [cli, 'agent', 'api', 'Page::new', '--limit', '1'])
  assert.equal(api.items[0].symbol, 'Page::new')
  assert.equal(api.items.length, 1)
  assert.match(api.items[0].file, /^crates\/sloy\/src\//)
  assert.equal(run(dir, [cli, 'agent', 'api', 'View::image', '--profile', 'page']).total, 0)
  const ui = run(dir, [cli, 'agent', 'ui', 'ScrollView', '--profile', 'page', '--limit', '1'])
  assert.equal(ui.items[0].symbol, 'View::scroll')
  assert.match(ui.items[0].file, /^crates\/sloy\/src\//)
  assert.match(ui.items[0].example, /Axis::Vertical/)
  assert.equal(ui.exampleContext.type, 'View<String>')
  for (const args of [
    ['ui', '--kind', 'event'],
    ['api', 'View', '--kind', 'view'],
    ['ui', 'a', 'b'],
    ['ui', '--limit', '2'],
    ['ui', 'a', '--limit', '0'],
    ['ui', 'a', '--profile', 'missing'],
    ['verify', 'filter'],
    ['verify', '--profile', 'page'],
  ])
    run(dir, [cli, 'agent', ...args], 'INVALID_ARGUMENTS')
  run(dir, [cli, 'agent', 'check'], 'NOT_SLOY_PROJECT')
  run(dir, [cli, 'agent', 'test'], 'NOT_SLOY_PROJECT')
  run(dir, [cli, 'agent', 'verify'], 'NOT_SLOY_PROJECT')
  run(dir, [cli, 'new', 'Dry', '--compact', '--tabs', '--dry-run'], 'INVALID_ARGUMENTS')
  run(dir, [cli, 'new', 'Dry', '--target', 'bad'], 'INVALID_ARGUMENTS')
  run(dir, [cli, 'new', 'Dry', '--target', 'web', '--target', 'web'], 'INVALID_ARGUMENTS')
  run(dir, [cli, 'new', 'Dry', '--json'], 'INVALID_ARGUMENTS')
  run(dir, [cli, 'new', 'missing/Dry', '--dry-run'], 'PARENT_MISSING')
  assert(!existsSync(join(dir, 'Dry')))
})

test('agent bootstrap and API reflect the actual project, not SDK defaults', t => {
  const dir = folder(t)
  for (const [template, target, profile, mount] of [
    ['app', 'web', 'full', 'mountApplication'],
    ['tabs', 'embedded', 'full', 'mountApplication'],
    ['conversation', 'web', 'full', 'mountApplication'],
    ['notes', 'pwa', 'full', 'mountRecords'],
    ['minimal', 'pwa', 'page', 'mountLocal'],
    ['stack', 'web', 'stack', 'mountLocal'],
    ['split', 'embedded', 'full', 'mountLocal'],
    ['minimal', 'web', 'full', 'mountLocal'],
    ['stack', 'pwa', 'full', 'mountLocal'],
  ]) {
    const name = template + '-' + profile
    const args = [
      cli,
      'create',
      name,
      '--template',
      template,
      '--target',
      target,
      '--theme',
      'material3',
      '--name',
      '{{target}} $(echo untrusted)',
    ]
    if (profile !== 'full') args.push('--compact')
    const plan = run(dir, [...args, '--dry-run'])
    const created = run(dir, args)
    assert.deepEqual(created.project, plan.project)
    const app = join(dir, name)
    const guide = readFileSync(join(app, 'AGENTS.md'), 'utf8')
    assert.doesNotMatch(guide, /untrusted|\{\{/)
    assert.equal(guide.includes('dev:mock'), target === 'embedded')
    const readme = readFileSync(join(app, 'README.md'), 'utf8')
    assert.equal(readme.includes('dev:mock'), target === 'embedded')
    assert.equal(readme.includes('launchApp'), target === 'pwa')
    assert.equal(readme.includes('startWeb'), target === 'web')
    assert.equal(readme.includes('startEmbedded'), target === 'embedded')
    assert.equal(readme.includes('docs/records.md'), mount === 'mountApplication')
    assert.equal(existsSync(join(app, 'docs/records.md')), mount === 'mountApplication')
    const local = mount !== 'mountApplication'
    assert.equal(guide.includes('docs/local-state.md'), local)
    assert.equal(existsSync(join(app, 'docs/local-state.md')), local)
    if (local) {
      for (const term of [
        'State::invalidate',
        'UiApp::region',
        'UiApp::search_region',
        'UiApp::TRACK_VIEW',
        'UiApp::select_region',
        'UiApp::select_value',
      ]) {
        assert.equal(run(app, ['agent.mjs', 'api', term]).example, 'docs/local-state.md', term)
      }
    }
    for (const name of [
      'forms',
      'actions',
      'refresh',
      'selection',
      'reactivity',
      'conversation',
      'glass',
      'migration',
    ]) {
      const file = 'docs/' + name + '.md'
      assert.equal(guide.includes(file), mount === 'mountApplication', file)
      assert.equal(existsSync(join(app, file)), mount === 'mountApplication', file)
    }
    for (const query of ['StorageSnapshot::put', 'StorageSnapshot::open', 'app.snapshot']) {
      const { total, example } = run(app, ['agent.mjs', 'api', query])
      assert.equal(total > 0, profile !== 'page', query)
      assert.equal(example, mount === 'mountApplication' ? 'docs/migration.md' : undefined, query)
    }
    const field = run(app, ['agent.mjs', 'api', 'FormField::new'])
    assert.equal(field.total > 0, profile === 'full')
    assert.equal(field.example, mount === 'mountApplication' ? 'docs/forms.md' : undefined)
    if (mount === 'mountApplication') {
      assert.equal(run(app, ['agent.mjs', 'api', 'app.tap']).example, 'docs/forms.md')
      assert.equal(run(app, ['agent.mjs', 'api', 'ActionItem::new']).example, 'docs/actions.md')
      assert.equal(run(app, ['agent.mjs', 'api', 'Target::action_in']).example, 'docs/actions.md')
      assert.equal(run(app, ['agent.mjs', 'api', 'Target::toolbar_action']).example, 'docs/actions.md')
      assert.equal(run(app, ['agent.mjs', 'ui', 'жидкое стекло']).example, 'docs/glass.md')
      assert.equal(run(app, ['agent.mjs', 'api', 'Glass::clear']).example, 'docs/glass.md')
      assert.equal(run(app, ['agent.mjs', 'ui', 'swipeActions']).example, 'docs/actions.md')
      assert.equal(run(app, ['agent.mjs', 'api', 'Context::request_json']).example, 'docs/refresh.md')
      assert.equal(run(app, ['agent.mjs', 'api', 'TestApp::reply_json']).example, 'docs/refresh.md')
      assert.equal(run(app, ['agent.mjs', 'ui', 'RefreshIndicator']).example, 'docs/refresh.md')
      assert.equal(run(app, ['agent.mjs', 'ui', 'CheckboxListTile']).example, 'docs/selection.md')
      assert.equal(run(app, ['agent.mjs', 'api', 'MultiSelection::set_all']).example, 'docs/selection.md')
      for (const [command, term] of [
        ['ui', 'точечное обновление'],
        ['ui', 'View::select'],
        ['ui', 'View::component'],
        ['api', 'View::select'],
        ['api', 'State::update'],
        ['api', 'State::invalidate'],
        ['api', 'Application::TRACK_VIEW'],
        ['api', 'Application::region'],
        ['api', 'Application::search_region'],
        ['api', 'Application::select_value'],
        ['api', 'TestApp::track_updates'],
        ['api', 'app.view_update'],
        ['api', 'testing::ViewUpdate'],
        ['api', 'Application::select_region'],
        ['api', 'Context::invalidate_view'],
        ['api', 'Context::announce'],
        ['api', 'Context::announce_urgent'],
        ['api', 'Announcement::Polite'],
        ['api', 'app.announcements'],
      ]) {
        assert.equal(run(app, ['agent.mjs', command, term]).example, 'docs/reactivity.md', term)
      }
      for (const [command, term] of [
        ['ui', 'место чтения'],
        ['ui', 'GrowingEditor::submit'],
        ['ui', 'меню с превью'],
        ['api', 'TextReplacement::parse'],
        ['api', 'ListRange::anchored'],
      ]) {
        assert.equal(run(app, ['agent.mjs', command, term]).example, 'docs/conversation.md', term)
      }
    }
    assert.doesNotMatch(readme, /\{\{|alpha\.2|untrusted/)
    const context = run(app, ['agent.mjs', 'context'])
    assert.deepEqual(context, run(app, [cli, 'agent', 'context']))
    assert.deepEqual(context.commands.testJson, ['node', 'agent.mjs', 'test', '--json'])
    assert.deepEqual(context.commands.verify, ['node', 'agent.mjs', 'verify', '--json'])
    assert.deepEqual(context.commands.replay, ['node', 'agent.mjs', 'replay', 'docs/replay.json', '--json'])
    assert.deepEqual(context.commands.wasm, ['node', 'build.mjs', 'wasm'])
    assert.deepEqual(context.commands.replayWasm, [
      'node',
      'agent.mjs',
      'replay',
      'docs/replay.json',
      '--public',
      '--json',
    ])
    assert(context.files['docs/replay.md'] && context.files['docs/replay.json'])
    const scenario = JSON.parse(readFileSync(join(app, 'docs/replay.json'), 'utf8'))
    assert.equal(scenario.schemaVersion, 1)
    assert(scenario.steps.length >= 2)
    assert(existsSync(join(app, 'agent-npm.mjs')))
    assert.equal(context.version, version)
    assert.equal(context.scope, 'project')
    assert.deepEqual(
      [context.project.template, context.project.target, context.project.profile, context.project.mount],
      [template, target, profile, mount],
    )
    assert.equal(context.project.theme, 'material3')
    assert.equal(context.project.storage, mount === 'mountLocal' ? 'localStorage' : 'IndexedDB')
    assert.equal(Boolean(context.commands.screen), template === 'app')
    assert.deepEqual(context.commands.dev, ['npm', 'run', target === 'embedded' ? 'dev:mock' : 'dev'])
    for (const file of Object.keys(context.files)) assert(existsSync(join(app, file)), file)
    assert(!existsSync(join(app, 'node_modules')))
    const ui = run(app, context.commands.ui.slice(1, -1))
    assert.equal(ui.profile, profile)
    assert(ui.views.includes('View::scroll'))
    assert(ui.modifiers.includes('View::foreground'))
    assert.equal(ui.modifiers.includes('FormField::submit_label'), profile === 'full')
    assert.equal(ui.modifiers.includes('View::swipe_actions'), profile === 'full')
    assert.equal(ui.modifiers.includes('View::refreshable'), profile === 'full')
    assert.equal(ui.views.includes('View::anchored_list'), profile === 'full')
    assert.equal(ui.modifiers.includes('Page::bottom_bar'), profile === 'full')
    if (template === 'conversation') {
      assert(context.files['src/screens.rs'])
      assert(context.files['src/tests.rs'])
      assert(context.guidance.some(text => text.includes('в памяти') && text.includes('docs/records.md')))
    }
    if (profile === 'full') {
      const command = run(app, ['agent.mjs', 'ui', 'contextMenu']).items[0]
      assert.equal(command.symbol, 'View::context_menu')
      assert.equal(!!command.test, mount === 'mountApplication')
      const toolbar = run(app, ['agent.mjs', 'ui', 'toolbar'])
      assert.equal(toolbar.exampleContext.type, 'Page<String>')
      assert.equal(toolbar.items[0].exampleType, toolbar.exampleContext.type)
      const field = run(app, ['agent.mjs', 'ui', 'maxLength', '--kind', 'modifier']).items[0]
      assert.equal(field.symbol, 'FormField::max_length')
      assert.match(field.file, /^vendor\/sloy\/src\/form\.rs$/)
      assert.match(field.example, /\.max_length\(64\)/)
      assert.equal(!!field.test, mount === 'mountApplication')
    }
    assert.equal(ui.views.includes('View::radio_group'), profile === 'full')
    const choices = run(app, ['agent.mjs', 'ui', 'RadioButton'])
    const recipe = choices.alternative ?? choices.items[0]
    assert.equal(!!recipe.test, mount === 'mountApplication')
    if (recipe.test) {
      assert.equal(recipe.test.symbol, 'testing::TestApp::choose')
      assert.match(recipe.test.example, /app\.choose\(/)
      assert.match(choices.exampleContext.test, /TestApp::<Model>/)
    }
    if (profile === 'full') {
      assert.deepEqual(choices.items[0].events, ['Input'])
      assert.match(choices.items[0].example, /RadioOption::new/)
    } else {
      assert.equal(choices.alternative.symbol, 'View::picker')
      assert.match(choices.alternative.file, /^vendor\/sloy\/src\//)
      run(app, ['agent.mjs', 'ui', 'RadioButton', '--profile', 'full'], 'PROFILE_MISMATCH')
    }
    const modifiers = run(app, ['agent.mjs', 'ui', '--kind', 'modifier'])
    assert.deepEqual(modifiers.views, [])
    assert.deepEqual(modifiers.modifiers, ui.modifiers)
    const lookup = run(app, context.commands.api.slice(1, -1))
    assert.equal(lookup.items[0].symbol, 'View::button')
    assert.match(lookup.items[0].file, /^vendor\/sloy\/src\//)
    const src = readFileSync(join(app, lookup.items[0].file), 'utf8')
    assert.match(src.split('\n')[lookup.items[0].line - 1], /fn button\(/)
    if (profile !== 'full') {
      run(app, ['agent.mjs', 'api', 'View::image', '--profile', 'full'], 'PROFILE_MISMATCH')
      assert.equal(run(app, ['agent.mjs', 'api', 'View::image']).total, 0)
    }
  }
})

test('screen, component and modifier dry runs predict the write set, refuse collisions and keep edits', t => {
  const dir = folder(t)
  run(dir, [cli, 'new', 'App', '--target', 'web'])
  const root = join(dir, 'App')
  run(dir, [cli, 'new', 'App', '--dry-run'], 'PATH_EXISTS')
  const initial = run(root, ['agent.mjs'])
  for (const kind of ['screen', 'component', 'modifier']) {
    const args = initial.commands[kind].slice(1, -2)
    const [, , name] = args
    const base = kind === 'screen' ? 'src/screens/' : 'src/components/'
    const index = base + 'mod.rs'
    const path = base + name + '.rs'
    const file = join(root, index)
    const before = readFileSync(file, 'utf8')
    const dry = run(root, [...args, '--dry-run'])
    assert.deepEqual(dry.changes, [
      { operation: 'create', path },
      { operation: 'update', path: index },
    ])
    assert.equal(readFileSync(file, 'utf8'), before)
    assert(!existsSync(join(root, path)))
    const result = run(root, [cli, 'add', ...args.slice(1)])
    assert.deepEqual(result, { ...dry, dryRun: false })
    const updated = readFileSync(file, 'utf8')
    assert.notEqual(updated, before)
    if (kind === 'modifier') {
      assert.match(result.example, /components::subtitle::Subtitle/)
      assert.match(readFileSync(join(root, path), 'utf8'), /sloy::ViewModifier<M> for Subtitle/)
      run(root, ['add.mjs', 'component', name], 'MODULE_EXISTS')
    }
    writeFileSync(join(root, path), '// developer edit\n')
    run(root, [...args, '--dry-run'], 'MODULE_EXISTS')
    run(root, args, 'MODULE_EXISTS')
    assert.equal(readFileSync(join(root, path), 'utf8'), '// developer edit\n')
    assert.equal(readFileSync(file, 'utf8'), updated)
    assert(run(root, ['agent.mjs']).modules.includes(path))
  }
  run(root, ['agent.mjs', 'api', 'View', '--limit', '0'], 'INVALID_ARGUMENTS')
  run(root, ['agent.mjs', 'api', 'View', '--limit', '21'], 'INVALID_ARGUMENTS')
  run(root, ['agent.mjs', 'check', 'extra'], 'INVALID_ARGUMENTS')
  for (const args of [
    ['a', 'b'],
    ['--profile', 'full'],
    ['   '],
    [' --ignored'],
    ['a\nb'],
    ['x'.repeat(161)],
  ])
    run(root, ['agent.mjs', 'test', ...args], 'INVALID_ARGUMENTS')
  run(root, ['agent.mjs', 'context', '--profile', 'stack'], 'INVALID_ARGUMENTS')
  writeFileSync(join(root, 'package.json'), '{')
  run(root, ['agent.mjs', 'context'], 'INVALID_MANIFEST')
})

test('a customized Stack is identified by its mount and never by a commented example', t => {
  const dir = folder(t)
  run(dir, [cli, 'new', 'Reader', '--stack', '--compact', '--target', 'web'])
  const root = join(dir, 'Reader')
  const path = join(root, 'main.ts')
  const entry = readFileSync(path, 'utf8')
    .replaceAll('mountLocal', 'mountApplication')
    .replaceAll("@sloy/ui/stack'", "@sloy/ui/stack-images'")
  writeFileSync(
    path,
    "// import { mountRecords } from '@sloy/ui'\nimport { other } from '@sloy/ui'\n" + entry,
  )
  const { project } = run(root, ['agent.mjs', 'context'])
  assert.equal(project.model, 'Application')
  assert.equal(project.mount, 'mountApplication')
  assert.equal(project.storage, 'IndexedDB')
  assert.equal(project.profile, 'stack-images')
  assert.equal(run(root, ['agent.mjs', 'api', 'View::image']).items[0].symbol, 'View::image')
})

test('agent replay needs a project, one scenario and a built module', t => {
  const dir = folder(t)
  run(dir, [cli, 'agent', 'replay', 'case.json'], 'NOT_SLOY_PROJECT')
  run(dir, [cli, 'new', 'App'])
  const root = join(dir, 'App')
  run(root, ['agent.mjs', 'context', '--public'], 'INVALID_ARGUMENTS')
  for (const args of [[], [''], ['a', 'b'], ['one', '--profile', 'full'], ['one', '--limit', '2']])
    run(root, ['agent.mjs', 'replay', ...args], 'INVALID_ARGUMENTS')
  writeFileSync(join(root, 'case.json'), '{"schemaVersion":1,"steps":[{"event":{"action":"Start"}}]}')
  const check = spawnSync(process.execPath, ['agent.mjs', 'replay', 'case.json', '--json'], {
    cwd: root,
    encoding: 'utf8',
  })
  assert.equal(check.status, 1)
  assert.equal(check.stderr, '')
  const result = JSON.parse(check.stdout)
  assert.deepEqual(result.checks, [{ name: 'replay', ok: false }])
  assert.equal(result.diagnostics[0].code, 'SLOY_REPLAY_WASM')
  // A valid, empty Wasm module has no Sloy exports. The external CLI
  // must not try to execute local JS to open it, or use it as a fallback.
  writeFileSync(join(root, 'public/app.wasm'), Buffer.from([0, 97, 115, 109, 1, 0, 0, 0]))
  writeFileSync(
    join(root, 'vendor/ui/bridge.js'),
    'import { writeFileSync } from "node:fs"; writeFileSync("loaded", "")',
  )
  for (const [args, code] of [
    [[], 'SLOY_REPLAY_WASM'],
    [['--public'], 'SLOY_REPLAY_HOST'],
  ]) {
    const proc = spawnSync(process.execPath, [cli, 'agent', 'replay', 'case.json', ...args, '--json'], {
      cwd: root,
      encoding: 'utf8',
    })
    assert.equal(proc.status, 1)
    assert.equal(proc.stderr, '')
    assert.equal(JSON.parse(proc.stdout).diagnostics[0].code, code)
    assert(!existsSync(join(root, 'loaded')))
  }
})

test('the SDK can guide an existing app without writing tools into the project', t => {
  const dir = folder(t)
  run(dir, [cli, 'new', 'Existing'])
  const root = join(dir, 'Existing')
  rmSync(join(root, 'agent-test.mjs'))
  rmSync(join(root, 'agent-ui.mjs'))
  rmSync(join(root, 'agent-verify.mjs'))
  rmSync(join(root, 'agent-replay.mjs'))
  const older = run(root, [cli, 'agent', 'context']).commands
  assert.equal(older.verify, undefined)
  assert.equal(older.replay, undefined)
  run(root, [cli, 'agent', 'replay', 'case.json'], 'SLOY_REPLAY_UNAVAILABLE')
  run(root, [cli, 'agent', 'verify'], 'SLOY_VERIFY_UNAVAILABLE')
  assert.deepEqual(older.ui, ['node', cli, 'agent', 'ui', '--json'])
  assert(run(root, older.ui.slice(1, -1)).views.includes('View::card'))
  assert.deepEqual(older.testJson, ['node', cli, 'agent', 'test', '--json'])
  assert.deepEqual(older.check, ['node', 'agent.mjs', 'check', '--json'])
  for (const name of ['agent.mjs', 'agent-api.mjs', 'agent-check.mjs', 'AGENTS.md'])
    rmSync(join(root, name))
  const { commands } = run(root, [cli, 'agent', 'context'])
  assert.equal(commands.api[1], cli)
  assert.deepEqual(commands.testJson, ['node', cli, 'agent', 'test', '--json'])
  assert.equal(run(root, commands.api.slice(1, -1)).items[0].symbol, 'View::button')
  assert(run(root, commands.screen.slice(1, -1)).dryRun)
  assert(!existsSync(join(root, 'src/screens/profile.rs')))
  assert(!existsSync(join(root, 'agent.mjs')))
})

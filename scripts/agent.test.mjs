import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { lookupApi } from '../templates/app/agent-api.mjs'
import { lookupUi } from '../templates/app/agent-ui.mjs'
import { compareAgent, compareUiPair, responseChanges } from './check-agent-contract.mjs'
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

test('agent contract accepts a previous UI item on a later page and rejects loss or changes', () => {
  const item = (symbol, extra = {}) => ({
    symbol,
    signature: 'pub fn ' + symbol,
    file: 'view.rs',
    line: 1,
    kind: 'view',
    example: symbol,
    ...extra,
  })
  const old = item('View::previous')
  const before1 = item('View::before1')
  const before2 = item('View::before2')
  const previousItems = [old, before1, before2]
  const newer = item('View::newer')
  const another = item('View::another')
  const more = item('View::more')
  const last = item('View::last')
  const previousCalls = []
  const previousLookup = options => {
    previousCalls.push(options)
    return { total: previousItems.length, items: previousItems.slice(0, options.limit) }
  }
  const candidate =
    (all, calls = []) =>
    ({ limit = 8, offset = 0 }) => {
      calls.push(offset)
      return { total: all.length, items: all.slice(offset, offset + limit) }
    }
  const scenario = 'sdk agent ui stack --profile full'
  const pair = (candidateLookup, extra = {}) => ({
    scenario,
    previousLookup,
    candidateLookup,
    previousRoot: 'old',
    candidateRoot: 'new',
    query: 'stack',
    pageSize: 2,
    ...extra,
  })
  // Moving an item off the first page keeps it valid when a later page has it.
  const pages = []
  const moves = candidate([newer, another, old, before1, before2, more, last], pages)
  assert.deepEqual(compareUiPair(pair(moves)), [])
  assert.deepEqual(pages, [0, 2, 4, 6])
  assert.deepEqual(
    previousCalls.map(x => x.limit),
    [2, 3],
  )
  assert(previousCalls.every(x => !Object.hasOwn(x, 'offset')))

  // A complete set of pages that no longer contains the old item is an error.
  const gone = candidate([newer, another, before1, before2, more, last])
  assert.deepEqual(compareUiPair(pair(gone)), [
    { scenario, path: 'items[View::previous]', expected: 'object', actual: 'undefined' },
  ])

  // The same symbol must keep its old kind and fields.
  const incompatible = candidate([
    newer,
    another,
    { ...old, kind: 'modifier' },
    before1,
    before2,
    more,
    last,
  ])
  assert.deepEqual(compareUiPair(pair(incompatible)), [
    { scenario, path: 'items[View::previous].kind', expected: 'view', actual: 'modifier' },
  ])
  const withoutSignature = { ...old }
  delete withoutSignature.signature
  const removed = candidate([newer, another, withoutSignature, before1, before2, more, last])
  assert.deepEqual(compareUiPair(pair(removed)), [
    { scenario, path: 'items[View::previous].signature', expected: 'string', actual: 'undefined' },
  ])

  // An old candidate without --offset keeps the old first-page comparison.
  const legacyCalls = []
  function oldCandidate({ limit = 8 } = {}) {
    legacyCalls.push(limit)
    return { total: 3, items: [old, before1, newer].slice(0, limit) }
  }
  assert.deepEqual(compareUiPair(pair(oldCandidate, { paged: false })), [])
  assert.deepEqual(legacyCalls, [2])
  assert.equal(previousCalls.at(-1).limit, 2)
  function oldCandidateMissing({ limit = 8 } = {}) {
    legacyCalls.push(limit)
    return { total: 3, items: [newer, another, before2].slice(0, limit) }
  }
  assert.deepEqual(compareUiPair(pair(oldCandidateMissing, { paged: false })), [
    { scenario, path: 'items[View::previous]', expected: 'object', actual: 'undefined' },
    { scenario, path: 'items[View::before1]', expected: 'object', actual: 'undefined' },
  ])
  assert.deepEqual(legacyCalls, [2, 2])
})

test('agent contract UI paging reports skipped, duplicated and looping pages', () => {
  const item = symbol => ({ symbol, kind: 'view', file: 'view.rs', line: 1, example: symbol })
  const previousLookup = () => ({ total: 0, items: [] })
  const base = {
    scenario: 'ui paging',
    previousLookup,
    previousRoot: 'old',
    candidateRoot: 'new',
    query: 'stack',
    pageSize: 2,
  }
  const repeated = []
  function duplicates({ limit = 2, offset = 0 } = {}) {
    repeated.push(offset)
    return { total: 4, items: [item('A'), item('B')].slice(0, limit) }
  }
  assert.deepEqual(compareUiPair({ ...base, candidateLookup: duplicates }), [
    { scenario: 'ui paging', path: 'items[A]', expected: 'unique item', actual: 'duplicate' },
    { scenario: 'ui paging', path: 'items[B]', expected: 'unique item', actual: 'duplicate' },
  ])
  assert.deepEqual(repeated, [0, 2])

  const blank = []
  function skips({ limit = 2, offset = 0 } = {}) {
    blank.push(offset)
    return { total: 4, items: offset === 0 ? [item('A'), item('B')].slice(0, limit) : [] }
  }
  assert.deepEqual(compareUiPair({ ...base, candidateLookup: skips }), [
    { scenario: 'ui paging', path: 'total', expected: 4, actual: 2 },
  ])
  assert.deepEqual(blank, [0, 2])

  const growing = []
  function unstable({ limit = 2, offset = 0 } = {}) {
    growing.push(offset)
    return { total: offset ? 5 : 4, items: [item('A'), item('B')].slice(offset, offset + limit) }
  }
  assert.deepEqual(compareUiPair({ ...base, candidateLookup: unstable }), [
    { scenario: 'ui paging', path: 'total', expected: 4, actual: 5 },
  ])
  assert.deepEqual(growing, [0, 2])

  let endlessCalls = 0
  function endless({ limit = 2, offset = 0 } = {}) {
    endlessCalls++
    return {
      total: 1000000000,
      items: [item('S' + offset), item('S' + (offset + 1))].slice(0, limit),
    }
  }
  assert.deepEqual(compareUiPair({ ...base, candidateLookup: endless, pageSize: 1 }), [
    { scenario: 'ui paging', path: 'pages', expected: '<= 1000', actual: 'more pages' },
  ])
  assert.equal(endlessCalls, 1000)
})

test('agent contract loads UI lookup only from a verified SDK', async t => {
  const dir = folder(t)
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'untrusted', version: '1.0.0' }))
  await assert.rejects(compareAgent(dir), /Expected an unpacked SDK/)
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
  for (const [command, query, symbol] of [
    ['api', 'vstack!', 'vstack!'],
    ['api', 'ui::vstack!', 'vstack!'],
    ['api', 'sloy::ui::vstack!', 'vstack!'],
    ['api', 'children!', 'children!'],
    ['api', 'bindings!', 'bindings!'],
    ['api', 'ui::bindings!', 'bindings!'],
    ['api', 'sloy::ui::bindings!', 'bindings!'],
    ['api', 'ui::text', 'ui::text'],
    ['api', 'ui::button', 'ui::button'],
    ['api', 'ui::text_field', 'ui::text_field'],
    ['api', 'ui::submit_field', 'ui::submit_field'],
    ['ui', 'ui::submit_field', 'ui::submit_field'],
    ['api', 'ui::text_editor', 'ui::text_editor'],
    ['api', 'ui::toggle', 'ui::toggle'],
    ['api', 'ui::switch', 'ui::switch'],
    ['api', 'ui::search_field', 'ui::search_field'],
    ['api', 'ui::picker', 'ui::picker'],
    ['api', 'ui::stepper', 'ui::stepper'],
    ['api', 'ui::slider', 'ui::slider'],
    ['api', 'ui::date_picker', 'ui::date_picker'],
    ['api', 'ui::time_picker', 'ui::time_picker'],
    ['ui', 'ui::search_field', 'ui::search_field'],
    ['ui', 'ui::picker', 'ui::picker'],
    ['ui', 'ui::stepper', 'ui::stepper'],
    ['ui', 'ui::slider', 'ui::slider'],
    ['ui', 'ui::date_picker', 'ui::date_picker'],
    ['ui', 'ui::time_picker', 'ui::time_picker'],
    ['ui', 'Picker', 'View::picker'],
    ['ui', 'Slider', 'View::slider'],
    ['ui', 'Stepper', 'View::stepper'],
    ['ui', 'SearchField', 'View::search_field'],
    ['api', 'State::binding', 'State::binding'],
    ['api', 'Binding::into_parts', 'Binding::into_parts'],
    ['api', 'navigation_stack!', 'navigation_stack!'],
    ['api', 'ui::navigation_stack!', 'navigation_stack!'],
    ['api', 'sloy::ui::navigation_stack!', 'navigation_stack!'],
    ['api', 'ui::navigation_link', 'ui::navigation_link'],
    ['api', 'View::navigation_link', 'View::navigation_link'],
    ['api', 'View::navigation_title', 'View::navigation_title'],
    ['api', 'Page::navigation_title', 'Page::navigation_title'],
    ['api', 'Page::when', 'Page::when'],
    ['api', 'Scene::when', 'Scene::when'],
    ['api', 'Page::sheet_if', 'Page::sheet_if'],
    ['ui', 'ui::navigation_stack!', 'navigation_stack!'],
    ['ui', 'sloy::ui::navigation_stack!', 'navigation_stack!'],
    ['ui', 'sloy::ui::navigation_link', 'ui::navigation_link'],
    ['ui', 'View::navigation_link', 'View::navigation_link'],
    ['ui', 'NavigationLink', 'ui::navigation_link'],
    ['ui', 'Navigation::stack', 'Navigation::stack'],
    ['ui', 'Page::when', 'Page::when'],
    ['ui', 'Scene::when', 'Scene::when'],
    ['ui', 'Scene::sheet', 'Scene::sheet'],
    ['ui', 'Page::new', 'Page::new'],
    ['ui', 'hstack!', 'hstack!'],
    ['ui', 'zstack!', 'zstack!'],
    ['ui', 'Binding', 'Binding'],
    ['ui', 'ui::spacer', 'ui::spacer'],
    ['ui', 'ui::image', 'ui::image'],
    ['ui', 'HStack', 'View::row'],
    ['ui', 'VStack', 'View::column'],
    ['ui', 'ZStack', 'View::zstack'],
    ['ui', 'TextField', 'FormField::new'],
    ['ui', 'Toggle', 'View::toggle'],
  ]) {
    const result = run(dir, [cli, 'agent', command, query, '--limit', '1'])
    assert.equal(result.items[0].symbol, symbol, command + ' ' + query)
    assert.match(result.items[0].file, /^crates\/sloy\/src\//)
    if (query === 'Binding') assert.match(result.items[0].example, /UiEvent::Input/)
    if (query.endsWith('bindings!')) {
      assert.match(result.hint, /bindings! \{ update; Action::Name => name, \}/)
      assert.match(result.hint, /impl UiApp/)
      assert.match(result.hint, /handle => on_event;/)
      assert.match(result.hint, /on_event.*отдельном impl модели/)
    }
    if (command === 'ui' && query === 'ui::submit_field')
      assert.deepEqual(result.items[0].events, ['Input', 'Action'])
  }
  assert.equal(run(dir, [cli, 'agent', 'ui', 'bindings!']).total, 0)
  for (const [query, type] of [
    ['SwiftUI.NavigationStack', 'Stack<String>'],
    ['navigationTitle', 'Page<String>'],
    ['sheet(isPresented:)', 'Scene<String>'],
  ]) {
    const result = run(dir, [cli, 'agent', 'ui', query])
    assert.equal(result.exampleContext.type, type, query)
    assert(result.items.length > 1, query)
    assert(
      result.items.every(item => (item.exampleType ?? 'View<String>') === type),
      query,
    )
  }
  assert.equal(run(dir, [cli, 'agent', 'ui', 'when']).exampleContext.type, 'View<String>')
  const stackUi = run(dir, [cli, 'agent', 'ui', 'navigation_stack!', '--limit', '1'])
  assert.equal(stackUi.items[0].symbol, 'navigation_stack!')
  assert.equal(stackUi.items[0].kind, 'view')
  assert.equal(stackUi.items[0].exampleType, 'Stack<String>')
  assert.equal(stackUi.exampleContext.type, 'Stack<String>')
  assert.deepEqual(stackUi.items[0].events, ['Action'])
  assert.match(stackUi.items[0].example, /navigation\.push\(Route::Detail\(7\)\); navigation_stack! \{/)
  assert.match(stackUi.items[0].example, /text\("Список"\)\.navigation_title\("Домой"\)/)
  const titled = run(dir, [cli, 'agent', 'ui', 'View::navigation_title', '--limit', '1'])
  assert.equal(titled.items[0].symbol, 'View::navigation_title')
  assert.equal(titled.items[0].kind, 'modifier')
  assert.equal(titled.items[0].exampleType, 'Page<String>')
  assert.equal(titled.exampleContext.type, 'Page<String>')
  assert.equal(
    titled.items[0].signature,
    'pub fn navigation_title(self, title: impl Into<String>) -> Page<M>',
  )
  const pageTitle = run(dir, [cli, 'agent', 'ui', 'Page::navigation_title', '--limit', '1'])
  assert.equal(pageTitle.items[0].kind, 'modifier')
  assert.equal(pageTitle.exampleContext.type, 'Page<String>')
  assert.equal(
    pageTitle.items[0].example,
    'Page::new("Документы", View::text("Содержимое")).navigation_title("Архив")',
  )
  const sheetIf = run(dir, [cli, 'agent', 'ui', 'Page::sheet_if', '--limit', '1'])
  assert.equal(sheetIf.items[0].symbol, 'Page::sheet_if')
  assert.equal(sheetIf.items[0].kind, 'modifier')
  assert.equal(sheetIf.items[0].exampleType, 'Scene<String>')
  assert.equal(sheetIf.exampleContext.type, 'Scene<String>')
  assert.deepEqual(sheetIf.items[0].events, ['Action'])
  const uiLink = run(dir, [cli, 'agent', 'ui', 'ui::navigation_link', '--limit', '1'])
  assert.equal(uiLink.items[0].symbol, 'ui::navigation_link')
  assert.equal(uiLink.items[0].kind, 'view')
  assert.equal(uiLink.items[0].example, 'sloy::ui::navigation_link("Настройки", "settings".into())')
  assert.equal(uiLink.exampleContext.type, 'View<String>')
  assert.deepEqual(uiLink.items[0].events, ['Action'])
  const compactStack = run(dir, [cli, 'agent', 'ui', 'navigation_stack!', '--profile', 'page'])
  assert.equal(compactStack.total, 0)
  assert.deepEqual(compactStack.unavailable, {
    symbol: 'navigation_stack!',
    profiles: ['full', 'stack', 'stack-images'],
  })
  assert.match(compactStack.hint, /navigation_stack! доступен в профилях full, stack, stack-images\./)
  const compactSheet = run(dir, [cli, 'agent', 'ui', 'Page::sheet_if', '--profile', 'stack'])
  assert.equal(compactSheet.total, 0)
  assert.deepEqual(compactSheet.unavailable, { symbol: 'Page::sheet_if', profiles: ['full'] })
  assert.equal(run(dir, [cli, 'agent', 'api', 'navigation_stack!', '--profile', 'page']).total, 0)
  assert.equal(run(dir, [cli, 'agent', 'api', 'Page::sheet_if', '--profile', 'stack']).total, 0)
  assert.equal(
    run(dir, [cli, 'agent', 'api', 'Scene::when', '--profile', 'page', '--limit', '1']).items[0].symbol,
    'Scene::when',
  )
  const compactBindings = run(dir, [cli, 'agent', 'api', 'bindings!', '--profile', 'page'])
  assert.match(compactBindings.hint, /bindings! \{ handle; Action::Name => name, \}/)
  assert.match(compactBindings.hint, /handle => on_event;/)
  for (const query of ['vstack!', 'hstack!']) {
    const result = run(dir, [cli, 'agent', 'ui', query, '--limit', '1'])
    assert.deepEqual(result.items[0].events, ['Action'])
    assert.equal(result.exampleContext.type, 'View<String>')
    assert.match(
      result.items[0].example,
      /vstack! \{ spacing: 12;|hstack! \{ alignment: Align::Center, spacing: 8;/,
    )
  }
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
    ['ui', '--offset', '0'],
    ['api', '--offset', '0'],
    ['ui', 'a', '--offset', '-1'],
    ['ui', 'a', '--offset=-1'],
    ['ui', 'a', '--offset', '1.5'],
    ['ui', 'a', '--offset', 'x'],
    ['ui', 'a', '--offset', '9007199254740992'],
    ['api', 'View', '--offset', '01'],
    ['context', '--offset', '0'],
    ['check', '--offset', '0'],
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
        'State::binding',
        'Binding',
        'bindings!',
        'Binding::into_parts',
        'UiApp::region',
        'UiApp::search_region',
        'UiApp::TRACK_VIEW',
        'UiApp::select_region',
        'UiApp::select_value',
      ]) {
        const result = run(app, ['agent.mjs', 'api', term])
        assert.equal(result.example, 'docs/local-state.md', term)
        if (term === 'bindings!') {
          assert.match(result.hint, /bindings! \{ handle; Action::Name => name, \}/)
          assert.match(result.hint, /handle => on_event;/)
        }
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
        ['ui', 'selectWith'],
        ['ui', 'View::component'],
        ['api', 'View::select'],
        ['api', 'State::binding'],
        ['api', 'Binding'],
        ['api', 'bindings!'],
        ['api', 'Binding::into_parts'],
        ['api', 'View::select_with'],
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
        const result = run(app, ['agent.mjs', command, term])
        assert.equal(result.example, 'docs/reactivity.md', term)
        if (term === 'bindings!') {
          assert.match(result.hint, /bindings! \{ update; Action::Name => name, \}/)
          assert.match(result.hint, /update => on_event;/)
        }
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

test('agent ui and api paginate with --offset in the SDK and generated project', t => {
  const dir = folder(t)
  const sdkRoot = resolve('crates/sloy/src')
  const paged = (cwd, args, lookup, limit) => {
    const symbols = []
    const expectedPages = Math.ceil(lookup.total / limit)
    let offset = 0
    let pages = 0
    for (;;) {
      const result = run(cwd, [
        ...args,
        '--limit',
        String(limit),
        ...(offset ? ['--offset', String(offset)] : []),
      ])
      assert.equal(result.total, lookup.total)
      assert.equal(result.items.length, Math.min(limit, lookup.total - offset))
      assert(result.items.length > 0, 'empty page at ' + offset)
      const next = offset + result.items.length
      if (next < lookup.total) {
        assert(Number.isSafeInteger(result.nextOffset))
        assert.equal(result.nextOffset, next)
        assert(result.nextOffset > offset)
        offset = result.nextOffset
      } else {
        assert.equal(next, lookup.total)
        assert.equal(Object.hasOwn(result, 'nextOffset'), false)
      }
      symbols.push(...result.items.map(item => item.symbol))
      pages++
      if (result.nextOffset === undefined) break
    }
    assert.equal(pages, expectedPages)
    assert(pages > 1)
    assert.deepEqual(
      symbols,
      lookup.items.map(item => item.symbol),
    )
    assert.equal(new Set(symbols).size, symbols.length)
    return symbols
  }
  const api = lookupApi({ root: sdkRoot, query: 'button', limit: 1000 })
  paged(dir, [cli, 'agent', 'api', 'button'], api, 20)
  const first = run(dir, [cli, 'agent', 'api', 'button', '--limit', '20'])
  assert.equal(first.schemaVersion, 1)
  assert.equal(first.command, 'api')
  assert.equal(first.query, 'button')
  assert.equal(first.profile, 'full')
  assert.equal(first.nextOffset, 20)
  assert.deepEqual(run(dir, [cli, 'agent', 'api', 'button', '--limit', '20', '--offset', '0']), first)
  const beyond = run(dir, [cli, 'agent', 'api', 'View', '--limit', '20', '--offset', '1000'])
  assert.equal(beyond.total, lookupApi({ root: sdkRoot, query: 'View', limit: 1 }).total)
  assert.deepEqual(beyond.items, [])
  assert.equal(Object.hasOwn(beyond, 'nextOffset'), false)
  assert.equal(beyond.hint, undefined)
  const human = spawnSync(process.execPath, [cli, 'agent', 'api', 'button', '--limit', '20'], {
    cwd: dir,
    encoding: 'utf8',
  })
  assert.equal(human.status, 0)
  assert.match(human.stdout, /^Продолжение · --offset 20$/m)
  const humanEnd = spawnSync(
    process.execPath,
    [
      cli,
      'agent',
      'api',
      'button',
      '--limit',
      '20',
      '--offset',
      String(Math.floor((api.total - 1) / 20) * 20),
    ],
    { cwd: dir, encoding: 'utf8' },
  )
  assert.equal(humanEnd.status, 0)
  assert.doesNotMatch(humanEnd.stdout, /Продолжение/)
  const text = lookupUi({ root: sdkRoot, query: 'text', limit: 1000 })
  paged(dir, [cli, 'agent', 'ui', 'text'], text, 20)
  const compact = lookupUi({ root: sdkRoot, profile: 'page', query: 'stack', limit: 1000 })
  paged(dir, [cli, 'agent', 'ui', 'stack', '--profile', 'page'], compact, 4)
  const uiBeyond = run(dir, [
    cli,
    'agent',
    'ui',
    'stack',
    '--profile',
    'page',
    '--limit',
    '4',
    '--offset',
    '1000',
  ])
  assert.equal(uiBeyond.total, compact.total)
  assert.deepEqual(uiBeyond.items, [])
  assert.equal(Object.hasOwn(uiBeyond, 'nextOffset'), false)
  assert.equal(uiBeyond.hint, undefined)
  assert.equal(uiBeyond.alternative, undefined)
  const uiHuman = spawnSync(process.execPath, [cli, 'agent', 'ui', 'text', '--limit', '20'], {
    cwd: dir,
    encoding: 'utf8',
  })
  assert.equal(uiHuman.status, 0)
  assert.match(uiHuman.stdout, /^Продолжение · --offset 20$/m)
  run(dir, [cli, 'new', 'Paged'])
  const app = join(dir, 'Paged')
  const vendor = join(app, 'vendor/sloy/src')
  run(app, ['agent.mjs', 'ui', '--offset', '0'], 'INVALID_ARGUMENTS')
  run(app, ['agent.mjs', 'api', 'View', '--offset=-1'], 'INVALID_ARGUMENTS')
  const page = lookupApi({ root: vendor, query: 'Page', limit: 1000 })
  paged(app, ['agent.mjs', 'api', 'Page'], page, 20)
  const navigation = lookupUi({ root: vendor, query: 'navigation', limit: 1000 })
  const navigationSymbols = paged(app, ['agent.mjs', 'ui', 'navigation'], navigation, 8)
  for (const symbol of [
    'Page::subtitle',
    'SidebarSplit::new',
    'TabBar::new',
    'AccessoryBar::form',
    'Sheet::navigation',
  ])
    assert(navigationSymbols.includes(symbol), symbol)
})

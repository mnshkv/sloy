import { test } from 'node:test'
import { execFileSync, spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { lookupApi } from '../templates/app/agent-api.mjs'
import { lookupUi, suggestUi } from '../templates/app/agent-ui.mjs'

const root = resolve(import.meta.dirname, '../crates/sloy/src')
const find = (query, options) => lookupApi({ root, query, ...options })
const symbols = (query, options) => find(query, options).items.map(item => item.symbol)

function variantSdk(tmp, name, edit = source => source, version = '0.2.0-beta.1') {
  const sdkRoot = join(tmp, name)
  const src = join(sdkRoot, 'crates/sloy/src')
  const ui = join(sdkRoot, 'packages/sloy/lib')
  const agent = join(sdkRoot, 'templates/app')
  cpSync(root, src, { recursive: true })
  mkdirSync(agent, { recursive: true })
  cpSync(resolve('templates/app/agent-api.mjs'), join(agent, 'agent-api.mjs'))
  mkdirSync(ui, { recursive: true })
  writeFileSync(join(sdkRoot, 'package.json'), JSON.stringify({ name: 'sloy-sdk', version }))
  writeFileSync(join(ui, 'package.json'), JSON.stringify({ name: '@sloy/ui', version, exports: {} }))
  const path = join(src, 'view.rs')
  writeFileSync(path, edit(readFileSync(path, 'utf8')))
  return sdkRoot
}

test('API check reports lost Rust signatures, UI names and package exports per entry point', t => {
  const sdk = mkdtempSync(join(tmpdir(), 'Sloy prior SDK '))
  t.after(() => rmSync(sdk, { recursive: true, force: true }))
  const ui = join(sdk, 'packages/sloy/lib')
  const agent = join(sdk, 'templates/app')
  mkdirSync(ui, { recursive: true })
  mkdirSync(agent, { recursive: true })
  const version = '0.2.0-alpha.3'
  writeFileSync(join(sdk, 'package.json'), JSON.stringify({ name: 'sloy-sdk', version }))
  writeFileSync(
    join(agent, 'agent-api.mjs'),
    'export function scan() { return [{symbol: "View::button", signature: "pub fn button()"}] }',
  )
  writeFileSync(
    join(agent, 'agent-ui.mjs'),
    'export function lookupUi() { return {views: ["View::button", "View::former"], modifiers: []} }',
  )
  writeFileSync(
    join(ui, 'package.json'),
    JSON.stringify({
      name: '@sloy/ui',
      version,
      type: 'module',
      exports: { './host': { types: './host.d.ts', import: './host.js' }, './former.css': './former.css' },
    }),
  )
  writeFileSync(join(ui, 'former.css'), '')
  writeFileSync(join(ui, 'host.js'), 'export { render } from "./old.js"')
  writeFileSync(join(ui, 'old.js'), 'export const render = () => {}')
  writeFileSync(
    join(ui, 'old.d.ts'),
    'export declare function render(): void\nexport declare class OldPage {}',
  )
  writeFileSync(
    join(ui, 'host.d.ts'),
    'export { render, type OldPage } from "./old.js"\nexport type Route = string',
  )
  const result = spawnSync(process.execPath, ['scripts/check-api.mjs', sdk, '--json'], { encoding: 'utf8' })
  assert.equal(result.status, 1, result.stdout + result.stderr)
  assert.equal(result.stderr, '')
  const report = JSON.parse(result.stdout)
  assert.equal(report.ok, false)
  assert.equal(report.fromVersion, version)
  assert.deepEqual(
    report.missing.filter(x => x.scope.startsWith('full.')),
    [
      { scope: 'full.signatures', name: 'View::button pub fn button()' },
      { scope: 'full.views', name: 'View::former' },
    ],
  )
  // render exists at the package root. That does not repair an import from /host.
  assert.deepEqual(
    report.missing.filter(x => x.scope === 'web').map(x => x.name),
    ['runtime ./host render', 'style ./former.css', 'type ./host OldPage', 'value ./host render'],
  )
})

test('API check distinguishes hidden Rust match arms from public constructors and new enums', async t => {
  const { compareApi } = await import('./check-api.mjs')
  const tmp = mkdtempSync(join(tmpdir(), 'Sloy enum review '))
  t.after(() => rmSync(tmp, { recursive: true, force: true }))
  const before = variantSdk(tmp, 'before', source => source, '0.2.0-alpha.7')
  const after = variantSdk(
    tmp,
    'after',
    source =>
      source.replace(
        'pub enum View<M> {',
        `pub enum BrandNew {
    One,
}
pub enum View<M> {
    #[doc(hidden)]
    WireSlot {
        inner: Box<Self>,
    },
    #[cfg(feature = "stack")]
    #[doc(hidden)]
    StackOnly(Box<Self>),`,
      ),
    '0.2.0-alpha.7',
  )
  const report = await compareApi(before, after)
  assert(report.ok)
  assert.deepEqual(
    report.variants.added.map(({ name, profiles }) => [name, profiles]),
    [
      ['View::StackOnly', ['full', 'stack', 'stack-images']],
      ['View::WireSlot', ['full', 'page', 'stack', 'stack-images']],
    ],
  )
  assert(report.variants.added.every(v => v.file === 'view.rs' && v.line > 0))
  assert(report.variants.checked.full > report.variants.checked.page)
  const removed = await compareApi(after, before)
  assert.equal(removed.ok, false)
  assert.deepEqual(
    removed.missing.filter(x => x.scope === 'page.variants'),
    [{ scope: 'page.variants', name: 'View::WireSlot' }],
  )
})

test('API check compares enum fields without rejecting formatting or cfg-specific declarations', async t => {
  const { compareApi } = await import('./check-api.mjs')
  const tmp = mkdtempSync(join(tmpdir(), 'Sloy variant fields '))
  t.after(() => rmSync(tmp, { recursive: true, force: true }))
  const before = variantSdk(tmp, 'before')
  const compatible = variantSdk(tmp, 'compatible', source =>
    source
      .replace(
        `    Overlay {
        anchor: crate::Anchor,
        body: Box<Self>,
        #[serde(skip_serializing_if = "Option::is_none")]
        layer: Option<Box<Self>>,
    },`,
        `    Overlay {
        // Named field order and formatting do not change compatibility.
        layer: Option<
            Box<Self>
        >,
        #[serde(
            rename = "body",
            skip_serializing_if = "Option::is_none"
        )]
        body: Box<Self>,
        anchor: crate::Anchor,
    },`,
      )
      .replace(
        '        options: Vec<(String, String)>,',
        `        options: Vec<
            (
                String,
                String,
            ),
        >,`,
      ),
  )
  const same = await compareApi(before, compatible)
  assert(same.ok, JSON.stringify(same.variants.errors))
  assert.deepEqual(same.missing, [])
  assert.deepEqual(same.variants.errors, [])

  const all = ['full', 'page', 'stack', 'stack-images']
  const cases = [
    {
      name: 'removed',
      variant: 'View::Column',
      edit: source => source.replace('        children: Vec<Self>,\n', ''),
      reason: 'field children was removed',
    },
    {
      name: 'renamed',
      variant: 'View::Column',
      edit: source => source.replace('Column {\n        children:', 'Column {\n        items:'),
      reason: 'field items was added',
    },
    {
      name: 'added',
      variant: 'View::Column',
      edit: source =>
        source.replace(
          'Column {\n        children: Vec<Self>,',
          'Column {\n        children: Vec<Self>,\n        extra: bool,',
        ),
      reason: 'field extra was added',
    },
    {
      name: 'retyped',
      variant: 'View::Column',
      edit: source =>
        source.replace('Column {\n        children: Vec<Self>,', 'Column {\n        children: Box<Self>,'),
      reason: 'Vec<Self> to Box<Self>',
    },
    {
      name: 'tuple',
      variant: 'View::SearchField',
      edit: source => source.replace('SearchField(Box<Search<M>>)', 'SearchField(Search<M>)'),
      reason: 'Box<Search<M>> to Search<M>',
    },
    {
      name: 'unit',
      variant: 'View::Spacer',
      edit: source => source.replace('    Spacer,', '    Spacer(u8),'),
      reason: 'kind changed from unit to tuple',
    },
    {
      name: 'hidden',
      variant: 'View::PageSearch',
      edit: source =>
        source.replace(
          '    PageSearch {\n        search: Box<Self>,\n        body: Box<Self>,',
          '    PageSearch {\n        search: Box<Self>,\n        body: Vec<Self>,',
        ),
      reason: 'Box<Self> to Vec<Self>',
    },
    {
      name: 'cfg',
      variant: 'View::LazyList',
      profiles: ['full'],
      edit: source =>
        source.replace(
          'scroll_anchor: Option<Box<crate::ListAnchor>>',
          'scroll_anchor: Option<crate::ListAnchor>',
        ),
      reason: 'Option<Box<crate::ListAnchor>> to Option<crate::ListAnchor>',
    },
    {
      name: 'nested',
      variant: 'View::Picker',
      edit: source => source.replace('options: Vec<(String, String)>', 'options: Vec<(String, usize)>'),
      reason: 'Vec<(String,String)> to Vec<(String,usize)>',
    },
  ]
  for (const item of cases) {
    const report = await compareApi(before, variantSdk(tmp, item.name, item.edit))
    const profiles = item.profiles ?? all
    assert.equal(report.ok, false, item.name)
    assert.deepEqual(
      report.missing,
      profiles.map(profile => ({ scope: profile + '.variants', name: item.variant })),
      item.name,
    )
    assert.equal(report.variants.errors.length, 1, item.name)
    const [error] = report.variants.errors
    assert.equal(error.name, item.variant, item.name)
    assert.deepEqual(error.profiles, profiles, item.name)
    assert(
      error.reasons.some(reason => reason.includes(item.reason)),
      item.name + ': ' + error.reasons.join('; '),
    )
    assert(error.previous.file === 'view.rs' && error.previous.line > 0, item.name)
    assert(error.current.file === 'view.rs' && error.current.line > 0, item.name)
    assert.deepEqual(report.types.errors, [], item.name)
  }

  const parenthesized = source => source.replace('options: Vec<(String, String)>', 'options: Vec<(String)>')
  const scalar = variantSdk(tmp, 'scalar-tuple', parenthesized)
  const oneTuple = variantSdk(tmp, 'one-tuple', source =>
    parenthesized(source).replace('options: Vec<(String)>', 'options: Vec<(String,)>'),
  )
  const tupleReport = await compareApi(scalar, oneTuple)
  assert.equal(tupleReport.ok, false)
  assert(
    tupleReport.variants.errors[0].reasons.some(reason =>
      reason.includes('Vec<(String)> to Vec<(String,)>'),
    ),
  )
})

test('API check compiles the old TypeScript consumer even when all export names survive', async t => {
  const { compareApi } = await import('./check-api.mjs')
  const dir = mkdtempSync(join(tmpdir(), 'Sloy typed consumer '))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  function sdk(name, declarations) {
    const root = join(dir, name)
    const ui = join(root, 'packages/sloy/lib')
    const agent = join(root, 'templates/app')
    mkdirSync(ui, { recursive: true })
    mkdirSync(agent, { recursive: true })
    const version = '0.2.0-alpha.7'
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'sloy-sdk', version }))
    writeFileSync(
      join(agent, 'agent-api.mjs'),
      'export function scan() { return [{symbol:"View::button", signature:"pub fn button()"}] }',
    )
    writeFileSync(
      join(ui, 'package.json'),
      JSON.stringify({
        name: '@sloy/ui',
        version,
        type: 'module',
        exports: { './host': { types: './host.d.ts', import: './host.js' } },
      }),
    )
    writeFileSync(join(ui, 'host.js'), 'export class Queue {}\nexport function render() {}')
    writeFileSync(join(ui, 'host.d.ts'), 'export * from "./shape.js"')
    writeFileSync(
      join(ui, 'shape.d.ts'),
      declarations +
        `
      export type Mode = "light" | "dark"
      export interface Appearance<T extends Mode> { mode: T }
    `,
    )
    return root
  }
  const previous = sdk(
    'old',
    `
    export type Card<T, K = T> = { value: T; key?: K }
    export type Button = { label: string; hint?: string }
    export interface Options { title: string }
    export declare class Queue { private tail; flush(): void }
    export declare function render(title: string): Queue
  `,
  )
  const candidate = sdk(
    'next',
    `
    export type Card<Value, Key> = { value: Value; key?: Key }
    export type Button = { label: string }
    export interface Options { title: string; required: boolean }
    export declare class Queue { private pending; flush(): void }
    export declare function render(title: string, width: number): Queue
  `,
  )
  const changed = await compareApi(previous, candidate)
  assert.deepEqual(changed.missing, [])
  assert.equal(changed.ok, false)
  assert.deepEqual([...new Set(changed.types.errors.map(e => e.name))].sort(), [
    'type ./host Button',
    'type ./host Card',
    'type ./host Options',
    'value ./host render',
  ])
  assert(changed.types.errors.some(e => e.rule === 'keys' && e.message.includes('hint')))
  const compatible = sdk(
    'safe',
    `
    export type Card<Value, Key = Value> = { key?: Key; value: Value }
    export type Button = { hint?: string; label: string; icon?: string }
    export interface Options { title: string; extra?: boolean }
    export declare class Queue { private pending; flush(): void; clear(): void }
    export declare function render(name: string, width?: number): Queue
  `,
  )
  const safe = await compareApi(previous, compatible)
  assert.deepEqual(safe.types.errors, [])
  assert(safe.types.checked > 0)
  assert(safe.ok)
})

test('UI suggestions respect method receivers, the renderer and exact aliases', () => {
  const issues = [
    'no method named `maxLines` found for enum `sloy::View<M>` in the current scope',
    'no variant or associated item named `RadioButton` found for enum `View<M>` in the current scope',
    'no method named `padding` found for struct `String` in the current scope',
    'no method named `vstack` found for enum `View<M>` in the current scope',
    'no method named `fore` found for enum `View<M>` in the current scope',
  ].map(message => ({ tool: 'cargo', code: 'E0599', message }))
  suggestUi(root, 'stack', issues)
  assert.equal(issues[0].ui.symbol, 'View::line_limit')
  assert.equal(issues[1].ui.unavailable, 'View::radio_group')
  assert.equal(issues[1].ui.symbol, 'View::picker')
  assert(issues.slice(2).every(issue => !issue.ui))
})

test('typed builder aliases are offered only on the corresponding Rust receiver', () => {
  const issues = ['FormField<String>', 'View<M>', 'RowLabel', 'SomethingElse'].map(owner => ({
    tool: 'cargo',
    code: 'E0599',
    message: 'no method named `maxLength` found for struct `' + owner + '` in the current scope',
  }))
  suggestUi(root, 'full', issues)
  assert.equal(issues[0].ui.symbol, 'FormField::max_length')
  assert(issues.slice(1).every(issue => !issue.ui))
  const compact = lookupUi({ root, query: 'maxLength', profile: 'stack' })
  assert.equal(compact.total, 0)
  assert.equal(compact.unavailable.symbol, 'FormField::max_length')
  assert(!compact.alternative)
  assert.equal(lookupUi({ root, query: 'View::disabled' }).items[0].symbol, 'View::disabled')
})

test('UI discovery uses real declarations, distinct views and modifiers, and profile-safe alternatives', t => {
  for (const [query, symbol] of [
    ['SwiftUI.HStack', 'View::row'],
    ['Compose.LazyColumn', 'View::lazy_list'],
    ['Flutter.SingleChildScrollView', 'View::scroll'],
    ['Flutter.LayoutBuilder', 'View::adaptive_stack'],
    ['Compose.BoxWithConstraints', 'View::adaptive_stack'],
    ['SwiftUI.monospacedDigit', 'View::monospaced_digits'],
    ['SwiftUI.accessibilityIdentifier', 'View::test_id'],
    ['Compose.testTag', 'View::test_id'],
    ['Flutter.SwitchListTile', 'View::switch_row'],
    ['Flutter.CheckboxListTile', 'View::check_row'],
    ['Compose.TriStateCheckbox', 'View::check_row'],
    ['выбрать все', 'View::check_row'],
    ['строка настроек', 'View::navigation_row'],
    ['.lineLimit()', 'View::line_limit'],
    ['.aspectRatio()', 'View::aspect_ratio'],
    ['.background()', 'View::background'],
    ['.overlay()', 'View::overlay'],
    ['карточка', 'View::card'],
    ['радиокнопки', 'View::radio_group'],
    ['FormField::new', 'FormField::new'],
    ['SwiftUI.SecureField', 'FormField::purpose'],
    ['Compose.imeAction', 'FormField::submit_label'],
    ['Flutter.maxLength', 'FormField::max_length'],
    ['SwiftUI.textInputAutocapitalization', 'FormField::capitalization'],
    ['Compose.supportingContent', 'RowLabel::subtitle'],
    ['RadioOption::disabled', 'RadioOption::disabled'],
    ['SwiftUI.onSubmit', 'View::on_submit'],
    ['SwiftUI.contextMenu', 'View::context_menu'],
    ['SwiftUI.swipeActions', 'View::swipe_actions'],
    ['Compose.SwipeToDismissBox', 'View::swipe_actions'],
    ['Flutter.Dismissible', 'View::swipe_actions'],
    ['долгое нажатие', 'View::context_menu'],
    ['SwiftUI.keyboardShortcut', 'ActionItem::shortcut'],
    ['панель действий', 'ActionItem::toolbar'],
    ['Compose.DropdownMenuItem', 'ActionItem::menu_item'],
    ['Flutter.SnackBarAction', 'View::snackbar'],
    ['SwiftUI.refreshable', 'View::refreshable'],
    ['Compose.PullToRefreshBox', 'View::refreshable'],
    ['Flutter.RefreshIndicator', 'View::refreshable'],
    ['обновить список', 'View::refreshable'],
    ['кнопка команды', 'ActionItem::button'],
    ['Shortcut::alt', 'Shortcut::alt'],
    ['SwiftUI.scrollPosition', 'View::anchored_list'],
    ['место чтения', 'View::anchored_list'],
    ['SwiftUI.safeAreaInset', 'Page::bottom_bar'],
    ['растущее поле', 'GrowingEditor::new'],
    ['вставка файлов', 'GrowingEditor::on_paste_files'],
    ['Compose.AnnotatedString', 'View::rich_text'],
    ['Flutter.TextSpan', 'TextRun::new'],
    ['строка с аватаром', 'View::content_row'],
    ['локальная иконка', 'Symbol::asset'],
    ['Flutter.BottomNavigationBar', 'Tabs::bottom_bar'],
    ['меню с превью', 'View::anchored_menu'],
    ['SwiftUI.glassEffect', 'View::glass_effect'],
    ['жидкое стекло', 'View::glass_effect'],
    ['Liquid Glass', 'View::glass_effect'],
    ['преломление', 'Glass::refraction'],
    ['стеклянный индикатор', 'TabBar::selection_glass'],
    ['UIPageControl', 'View::page_control'],
    ['presentationDetents', 'Sheet::presentation_detent'],
    ['clearButtonMode', 'FormField::clear_button'],
  ])
    assert.equal(lookupUi({ root, query }).items[0].symbol, symbol, query)
  const page = lookupUi({ root, query: 'RadioButton', profile: 'page' })
  assert.equal(page.total, 0)
  assert.equal(page.alternative.symbol, 'View::picker')
  assert.equal(
    lookupUi({ root, query: 'SwitchListTile', profile: 'page' }).alternative.symbol,
    'View::switch',
  )
  assert.deepEqual(page.unavailable.profiles, ['full'])
  for (const profile of ['page', 'stack', 'stack-images']) {
    const refresh = lookupUi({ root, profile, query: 'refreshable' })
    const glass = lookupUi({ root, profile, query: 'жидкое стекло' })
    assert.equal(glass.total, 0)
    assert.equal(glass.alternative.symbol, 'View::surface')
    assert.deepEqual(glass.unavailable.profiles, ['full'])
    assert.equal(refresh.total, 0)
    assert.deepEqual(refresh.unavailable.profiles, ['full'])
    const check = lookupUi({ root, profile, query: 'CheckboxListTile' })
    assert.equal(check.total, 0)
    assert.equal(check.alternative.symbol, 'View::toggle')
    assert.equal(find('MultiSelection::state', { profile }).total, 0)
    for (const query of [
      'ListRange::anchored',
      'TabBar::new',
      'SheetDetent::Medium',
      'Sheet::presentation_detent',
      'TextRun::new',
      'MenuPanel::accessory',
      'GrowingEditor::new',
    ])
      assert.equal(find(query, { profile }).total, 0, query)
    assert.equal(lookupUi({ root, profile, query: 'размеченный текст' }).alternative.symbol, 'View::text')
  }
  assert.deepEqual(lookupUi({ root, profile: 'stack', query: 'image' }).unavailable.profiles, [
    'full',
    'stack-images',
  ])
  assert.equal(lookupUi({ root, query: 'divider', kind: 'modifier' }).total, 0)
  assert.equal(lookupUi({ root, query: 'does_not_exist' }).items.length, 0)
  const tmp = mkdtempSync(join(tmpdir(), 'sloy available ui '))
  t.after(() => rmSync(tmp, { recursive: true, force: true }))
  cpSync(root, tmp, { recursive: true })
  const file = join(tmp, 'layout.rs')
  writeFileSync(file, readFileSync(file, 'utf8').replace('pub fn card(', 'pub fn custom_card('))
  const current = lookupUi({ root: tmp })
  assert(!current.views.includes('View::card'))
  assert(current.views.includes('View::custom_card'))
  assert.equal(lookupUi({ root: tmp, query: 'карточка' }).total, 0)
  const form = join(tmp, 'form.rs')
  writeFileSync(form, readFileSync(form, 'utf8').replace('pub fn max_length(', 'pub fn previous_limit('))
  assert.equal(lookupUi({ root: tmp, query: 'maxLength' }).total, 0)
  const controls = join(tmp, 'application/testing.rs')
  writeFileSync(controls, readFileSync(controls, 'utf8').replace('pub fn choose<', 'pub fn previous<'))
  assert(!lookupUi({ root: tmp, query: 'RadioGroup' }).items[0].test)
  assert(lookupUi({ root: tmp, query: 'button' }).items[0].test)
  writeFileSync(
    controls,
    readFileSync(controls, 'utf8').replace('pub fn action_in(', 'pub fn previous_target('),
  )
  assert(!lookupUi({ root: tmp, query: 'contextMenu' }).items[0].test)
  rmSync(join(tmp, 'actions.rs'))
  assert.equal(lookupUi({ root: tmp, query: 'swipeActions' }).total, 0)
  assert.equal(lookupUi({ root: tmp, query: 'keyboardShortcut' }).total, 0)
  for (const [file, query] of [
    ['lazy/anchor', 'место чтения'],
    ['growing_editor', 'вставка файлов'],
    ['glass', 'жидкое стекло'],
    ['rich_text', 'размеченный текст'],
    ['tab_bar', 'цвета вкладок'],
  ]) {
    rmSync(join(tmp, file + '.rs'))
    assert.equal(lookupUi({ root: tmp, query }).total, 0, query)
  }
})

test('UIKit and Apple Assets resolve to the actual profile and preserve Sloy layout names', () => {
  for (const [query, symbol] of [
    ['UIKit.UIButton', 'View::button'],
    ['UIButton', 'View::button'],
    ['Figma.Button - Content Area', 'View::button'],
    ['Figma.Button - Liquid Glass - Symbol', 'Glass::prominent'],
    ['iOS and iPadOS 27/Toggle - Switch', 'View::switch'],
    ['UISegmentedControl', 'View::segmented'],
    ['UICalendarView', 'Calendar::new'],
    ['Figma.Date and time - Pickers', 'Calendar::new'],
    ['UIColorWell', 'View::color_well'],
    ['UIColorPickerViewController', 'ColorPanel::new'],
    ['Figma.Color Picker - iPhone', 'ColorPanel::new'],
    ['Figma.Color Picker - iPad', 'ColorPanel::new'],
    ['Figma.Popup Button', 'View::picker'],
    ['Figma.Empty States', 'View::empty_state_style'],
    ['Figma.Window with Sidebar', 'SidebarSplit::new'],
    ['UISplitViewController', 'SidebarSplit::new'],
    ['Figma.Sidebar Row', 'SidebarRow::new'],
    ['Figma.Sidebar', 'Page::sidebar_style'],
    ['Figma.Quick Action', 'ActionItem::quick_action'],
    ['Figma.Edit Menu', 'View::edit_menu'],
    ['UIEditMenuInteraction', 'View::edit_menu'],
    ['Figma.Section Header', 'View::sidebar_section'],
    ['Figma.Index Bar', 'View::section_index'],
    ['Figma.Menu Items - Submenus', 'MenuStyle::submenu'],
    ['Figma.Menu Items - Submenus - iPad', 'MenuStyle::submenu'],
    ['Figma.Menu Items - iPad', 'ActionItem::menu_item'],
    ['Figma.Separator - iPad', 'MenuStyle::separator'],
    ['Figma.Separator', 'MenuStyle::separator'],
    ['Figma.Section Title', 'MenuStyle::section'],
    ['Figma.Section Title · List', 'View::section'],
    ['Figma.Text Field · List', 'FormField::new'],
    ['Figma.Row', 'View::info_row'],
    ['Figma.Header', 'FormSection::header_action'],
    ['Grouped Table Footer', 'FormSection::footer'],
    ['Figma.Row with Swipe Actions', 'View::swipe_actions'],
    ['Figma.Progress Bar - Indeterminate Circular ("Spinner")', 'View::activity_indicator'],
    ['UIKit.UITextField', 'FormField::new'],
    ['UIKit.UISearchBar', 'View::search_field'],
    ['UIAlertController', 'Alert::new'],
    ['UIAlertController.Style.actionSheet', 'Alert::actions'],
    ['Action Sheet', 'Alert::actions'],
    ['Figma.Tab Bar - iPhone Duo', 'Tabs::new'],
    ['Figma.Tab Bar - iPad', 'Tabs::top_bar_on_wide'],
    ['Figma.Sheet - iPad', 'Sheet::presentation_detent'],
    ['Figma.Popovers (iPad Only)', 'Sheet::popover'],
    ['Figma.Scroll Edge Effect - Hard', 'Page::scroll_edge_effect'],
    ['Figma.iPhone Duo/Sheets/Inner - Landscape - Folded', 'Sheet::presentation_side'],
    ['Figma.Toolbar - Bottom - iPhone', 'BottomToolbar::new'],
    ['Figma.Toolbar - Bottom - iPad', 'BottomToolbar::new'],
    ['Figma.Accessory Bar - iPhone/Toolbar', 'AccessoryBar::toolbar'],
    ['Figma.Accessory Bar - iPhone/Find', 'AccessoryBar::find'],
    ['Figma.Accessory Bar - iPhone/Find and Replace', 'AccessoryBar::replacement'],
    ['Figma.Accessory Bar - iPhone/Web Form', 'AccessoryBar::form'],
    ['Figma.Accessory Bar - iPhone/Search', 'AccessoryBar::search'],
    ['Figma.Accessory Bar - iPhone/URL', 'AccessoryBar::url'],
    ['Toolbar - Top - iPhone Duo', 'ActionItem::toolbar'],
    ['iOS and iPadOS 27/Toolbar - Top - iPad', 'Page::toolbar'],
    ['Figma.Liquid Glass - Regular - Medium', 'Glass::regular'],
  ]) {
    const item = lookupUi({ root, query }).items[0]
    assert.equal(item?.symbol, symbol, query)
    assert.equal(item.design.library, 'iOS and iPadOS 27')
    assert(item.example && item.design.components.length)
    for (const asset of item.design.components)
      assert.equal(lookupUi({ root, query: 'Figma.' + asset }).items[0]?.symbol, symbol)
  }
  assert.equal(lookupUi({ root, query: 'Row' }).items[0].symbol, 'View::row')
  assert.equal(lookupUi({ root, query: 'Figma.Row' }).items[0].design.uikit, 'UITableViewCell')
  assert.equal(lookupUi({ root, query: 'Figma.UIButton' }).total, 0)
  for (const asset of ['Context Menu - Dimming Overlay', 'Text Selection', 'Overlay', 'Overlay - Alerts'])
    assert.equal(lookupUi({ root, query: 'Figma.' + asset }).total, 0, asset)
  assert.equal(lookupUi({ root, query: 'overlay' }).items[0].symbol, 'View::overlay')
  for (const profile of ['full', 'stack', 'stack-images']) {
    const [bar] = lookupUi({ root, profile, query: 'Figma.Toolbar - Top - iPad' }).items
    assert.equal(bar.exampleType, 'Page<String>')
    assert.match(
      bar.example,
      /\.toolbar\(\[ToolbarItem::new\(.*\.searchable\(Search::new\(.*\.toolbar_on_wide\(true\)/,
    )
    assert.deepEqual(bar.events, ['Action', 'Input'])
    const [search] = lookupUi({ root, profile, query: 'Search::toolbar_on_wide' }).items
    assert.equal(search.example, bar.example)
    assert.match(search.test.example, /app.fill\("Поиск"/)
  }
  const [compactSearch] = lookupUi({ root, profile: 'page', query: 'Search::toolbar_on_wide' }).items
  assert.match(compactSearch.example, /\.toolbar_on_wide\(true\).*нет панели команд/)
  assert(!compactSearch.example.includes('.toolbar('))
  assert.deepEqual(compactSearch.events, ['Input'])
  assert.deepEqual(lookupUi({ root, profile: 'page', query: 'Figma.Toolbar - Top - iPad' }).unavailable, {
    symbol: 'Page::toolbar',
    profiles: ['full', 'stack', 'stack-images'],
  })
  const compact = lookupUi({ root, query: 'UIKit.UITextField', profile: 'page' })
  assert.equal(compact.unavailable.symbol, 'FormField::new')
  assert.equal(compact.alternative.symbol, 'View::field')
  assert.equal(
    lookupUi({ root, query: 'Figma.Header', profile: 'page' }).alternative.symbol,
    'View::section',
  )
})

const materialExamples = [
  ['Button', 'View::button'],
  ['Button - outline', 'View::button_style', 'ButtonStyle::Bordered'],
  ['Button - elevated', 'View::button_style', 'ButtonStyle::Elevated'],
  ['Button - text', 'View::button_style', 'ButtonStyle::Plain'],
  ['Button - tonal', 'View::button_style', 'ButtonStyle::Tinted'],
  ['Toggle button', 'View::toggle_button'],
  ['Toggle button - outline', 'View::toggle_button', 'ButtonStyle::Bordered'],
  ['Toggle button - elevated', 'View::toggle_button', 'ButtonStyle::Elevated'],
  ['Icon button - standard', 'View::icon_button'],
  ['Icon button - outline', 'View::icon_button', 'ButtonStyle::Bordered'],
  ['Icon button togglable - outline', 'View::toggle_icon_button', 'ButtonStyle::Bordered'],
  ['Text field', 'FormField::new'],
  ['Search bar', 'View::search_field'],
  ['Switch', 'View::switch'],
  ['Checkboxes', 'View::toggle'],
  ['Segmented button', 'View::segmented'],
  ['Standard slider', 'View::slider'],
  ['Linear-determinate progress indicator', 'View::progress'],
  ['List', 'View::list'],
  ['List item', 'View::info_row'],
  ['Building Blocks / Section header', 'View::section'],
  ['Building blocks/Leading element', 'ControlLabel::leading'],
  ['Building blocks/Trailing element', 'ControlLabel::trailing'],
  ['Horizontal/Full-width', 'View::divider'],
  ['Stacked card', 'View::card'],
  ['Horizontal card', 'View::card'],
  ['Chip groups', 'View::filter_chips'],
  ['Filter chip', 'View::filter_chips'],
  ['Badges', 'View::badge'],
  ['Menu', 'View::menu'],
  ['Menu item', 'ActionItem::menu_item'],
  ['Basic dialog', 'Alert::new'],
  ['Bottom sheet', 'Sheet::presentation_detent'],
  ['Snackbar', 'View::snackbar'],
  ['Toolbar', 'BottomToolbar::new'],
  ['App bar', 'Page::toolbar'],
  ['Bottom app bar', 'BottomToolbar::new'],
  ['Tabs', 'Tabs::new'],
  ['Navigation Bar: Vertical items', 'Tabs::new'],
  ['Navigation Bar: Horizontal items', 'Tabs::new'],
  ['Navigation Rail', 'Tabs::new'],
  ['Navigation Drawer', 'SidebarSplit::new'],
  ['Building Blocks/Navigation bars/Vertical nav item', 'Tab::new'],
  ['Building Blocks/Navigation bars/Horizontal nav item', 'Tab::new'],
]

test('Material 3 Assets resolve exact published names, owners and button variants', () => {
  for (const [asset, symbol, style] of materialExamples) {
    const query = 'Material 3 Design Kit/' + asset
    const { total, items } = lookupUi({ root, query })
    assert.equal(total, 1, query)
    const [item] = items
    assert.equal(item.symbol, symbol, query)
    assert.deepEqual(item.design, { library: 'Material 3 Design Kit', components: [asset] })
    assert.equal(item.signature, find(symbol).items[0].signature)
    assert(item.example, query)
    if (style) assert(item.example.endsWith('.button_style(' + style + ')'), item.example)
    if (asset === 'Horizontal card') {
      assert.match(item.example, /^View::card\(\[View::row\(\[View::column\(\[View::heading\(/)
      assert.match(item.example, /View::text\("В пути"\)\]\), View::button\("Открыть"/)
      assert.match(item.example, /\.card_style\(CardStyle::Elevated\)$/)
      assert.deepEqual(item.events, ['Action'])
      assert.match(item.test.example, /app.tap\("Открыть"\)/)
    }
    if (asset === 'Navigation Drawer') {
      assert.equal(item.exampleType, 'SidebarSplit<String>')
      assert.match(item.example, /SidebarRow::new\(.*\.selected\(true\)/)
      assert.match(item.example, /\.sidebar_style\(SidebarStyle::Standard\)/)
      assert.deepEqual(item.events, ['Action'])
    }
    if (asset === 'App bar') assert(!item.example.includes('toolbar_on_wide'))
    if (asset === 'Bottom app bar') {
      assert.equal(item.exampleType, 'Page<String>')
      assert.match(item.example, /\.bottom_bar\(BottomToolbar::new\(/)
    }
    if (asset === 'Toolbar') assert.match(item.example, /^BottomToolbar::new\(/)
  }
  for (const [query, symbol] of [
    ['Standard slider', 'View::slider'],
    ['Figma.Filter chip', 'View::filter_chips'],
    ['Figma.Menu item', 'ActionItem::menu_item'],
    ['Figma/Button - tonal', 'View::button_style'],
    ['Figma.Material 3 Design Kit/Text field', 'FormField::new'],
    ['Figma: Material 3 Design Kit: Menu', 'View::menu'],
    ['M3.Navigation Bar: Horizontal items', 'Tabs::new'],
    ['material3/Search bar', 'View::search_field'],
  ]) {
    const [item] = lookupUi({ root, query }).items
    assert.equal(item?.symbol, symbol, query)
    assert.equal(item.design.library, 'Material 3 Design Kit')
  }
})

test('Material lookup keeps native names and Apple collisions separate from unsupported assets', () => {
  for (const [query, symbol] of [
    ['Figma.Text Field', 'FormField::new'],
    ['Figma.Menu', 'View::menu'],
    ['Figma.Menu Items', 'ActionItem::menu_item'],
    ['Figma.Row', 'View::info_row'],
    ['Figma.Section Header', 'View::sidebar_section'],
    ['Figma.iOS and iPadOS 27/Button - Content Area', 'View::button'],
    ['UIKit.UISwitch', 'View::switch'],
    ['View::button', 'View::button'],
    ['ActionItem::toolbar', 'ActionItem::toolbar'],
  ]) {
    const [item] = lookupUi({ root, query }).items
    assert.equal(item?.symbol, symbol, query)
    assert.equal(item.design.library, 'iOS and iPadOS 27')
  }
  for (const query of [
    'Figma.Range slider',
    'Figma.Input chip',
    'Figma.Button - outlined',
    'Material 3 Design Kit/Centered slider',
    'Material 3 Design Kit/Navigation Rail: Expanded',
    'Material 3 Design Kit/Modal navigation drawer',
    'Material 3 Design Kit/Expanded navigation rail',
    'Material 3 Design Kit/Split button',
    'Material 3 Design Kit/Row',
    'Material 3 Design Kit/UISwitch',
    'Material 3 Design Kit/Button - Content Area',
    'Material 3 Design Kit/Search',
    'iOS and iPadOS 27/Standard slider',
  ]) {
    assert.deepEqual(lookupUi({ root, query }), { total: 0, items: [] }, query)
  }
  assert.equal(lookupUi({ root, query: 'Figma.Button - text', kind: 'view' }).total, 0)
  assert.equal(lookupUi({ root, query: 'M3.List item', kind: 'modifier' }).total, 0)
  const diagnostic = {
    tool: 'cargo',
    code: 'E0599',
    message: 'no variant or associated item named `StandardSlider` found for enum `View<M>`',
  }
  suggestUi(root, 'full', [diagnostic])
  assert(!diagnostic.ui)
})

test('Material Assets respect compact hosts and vendored methods and enum variants', t => {
  for (const profile of ['page', 'stack', 'stack-images']) {
    for (const [asset, symbol, alternative] of [
      ['Text field', 'FormField::new', 'View::field'],
      ['List item', 'View::info_row', 'View::labeled'],
      ['Segmented button', 'View::segmented', 'View::picker'],
      ['Filter chip', 'View::filter_chips'],
      ['Menu', 'View::menu'],
      ['Menu item', 'ActionItem::menu_item'],
      ['Basic dialog', 'Alert::new'],
      ['Bottom sheet', 'Sheet::presentation_detent'],
      ['Navigation Rail', 'Tabs::new'],
      ['Navigation Drawer', 'SidebarSplit::new'],
    ]) {
      const result = lookupUi({ root, query: 'Material 3 Design Kit/' + asset, profile })
      assert.deepEqual(result.items, [], profile + ' ' + asset)
      assert.deepEqual(result.unavailable, { symbol, profiles: ['full'] })
      assert.equal(result.alternative?.symbol, alternative, asset)
      assert(!result.alternative?.design)
    }
    const appBar = lookupUi({ root, query: 'Figma.App bar', profile })
    if (profile === 'page') assert.deepEqual(appBar.unavailable.profiles, ['full', 'stack', 'stack-images'])
    else assert.equal(appBar.items[0].symbol, 'Page::toolbar')
    assert(!lookupUi({ root, query: 'Figma.Standard slider', profile, application: false }).items[0].test)
  }
  const vendor = mkdtempSync(join(tmpdir(), 'sloy-material-'))
  t.after(() => rmSync(vendor, { recursive: true, force: true }))
  cpSync(root, vendor, { recursive: true })
  const style = join(vendor, 'style.rs')
  const lines = readFileSync(style, 'utf8').split('\n')
  for (const symbol of ['ButtonStyle::Elevated', 'ListStyle::FullWidth']) {
    const { line } = find(symbol).items[0]
    lines[line - 1] = ''
  }
  writeFileSync(style, lines.join('\n'))
  for (const query of [
    'Figma.Button - elevated',
    'M3.Toggle button - elevated',
    'ElevatedButton',
    'ListStyle::FullWidth',
  ])
    assert.deepEqual(lookupUi({ root: vendor, query }), { total: 0, items: [] }, query)
  assert.equal(lookupUi({ root: vendor, query: 'CardStyle::Elevated' }).items[0].symbol, 'View::card_style')
  writeFileSync(style, readFileSync(style, 'utf8').replace('pub fn button_style(', 'pub fn previous('))
  for (const query of ['Figma.Button - text', 'Figma.Icon button - outline', 'TextButton'])
    assert.deepEqual(lookupUi({ root: vendor, query }), { total: 0, items: [] }, query)
  const view = join(vendor, 'view.rs')
  writeFileSync(
    view,
    readFileSync(view, 'utf8')
      .replace('pub fn row(', 'pub fn previous_row(')
      .replace('pub fn toolbar_on_wide(', 'pub fn previous_wide(')
      .replace('pub fn sidebar_style(', 'pub fn previous_sidebar(')
      .replace('pub fn bottom_bar(', 'pub fn previous_bar('),
  )
  for (const query of ['Figma.Horizontal card', 'Figma.Bottom app bar', 'Figma.Navigation Drawer'])
    assert.deepEqual(lookupUi({ root: vendor, query }), { total: 0, items: [] }, query)
  const [bar] = lookupUi({ root: vendor, query: 'Figma.Toolbar - Top - iPad' }).items
  assert.equal(bar.symbol, 'Page::toolbar')
  assert(!bar.example.includes('toolbar_on_wide'))
  assert.deepEqual(bar.events, ['Action'])
  assert.equal(lookupUi({ root: vendor, query: 'Figma.Stacked card' }).items[0].symbol, 'View::card')
  assert.equal(lookupUi({ root: vendor, query: 'Figma.Toolbar' }).items[0].symbol, 'BottomToolbar::new')
})

const styleExamples = [
  ['ListStyle::InsetGrouped', 'View::list_style'],
  ['ListStyle::FullWidth', 'View::list_style'],
  ['ButtonStyle::Elevated', 'View::button_style'],
  ['ButtonStyle::Bordered', 'View::button_style'],
  ['ButtonStyle::Plain', 'View::button_style'],
  ['ButtonStyle::Prominent', 'View::button_style'],
  ['CardStyle::Outlined', 'View::card_style'],
  ['CardStyle::Filled', 'View::card_style'],
  ['CardStyle::Elevated', 'View::card_style'],
  ['ControlSize::ExtraSmall', 'View::control_size'],
  ['ControlSize::ExtraLarge', 'View::control_size'],
  ['FieldStyle::Filled', 'FormField::field_style'],
  ['FieldStyle::Outlined', 'FormField::field_style'],
]

test('framework style aliases resolve once and preserve receiver, variant and profile', () => {
  for (const [alias, variant] of [
    ['ElevatedButton', 'ButtonStyle::Elevated'],
    ['OutlinedButton', 'ButtonStyle::Bordered'],
    ['TextButton', 'ButtonStyle::Plain'],
    ['FilledButton', 'ButtonStyle::Prominent'],
    ['FilledTextField', 'FieldStyle::Filled'],
    ['OutlinedTextField', 'FieldStyle::Outlined'],
  ]) {
    const field = variant.startsWith('FieldStyle::')
    for (const profile of ['full', 'page', 'stack', 'stack-images']) {
      const result = lookupUi({ root, profile, query: alias })
      if (field && profile !== 'full') {
        assert.equal(result.total, 0)
        assert.deepEqual(result.unavailable, { symbol: 'FormField::field_style', profiles: ['full'] })
        assert.equal(result.alternative.symbol, 'View::field')
        assert(!result.alternative.example.includes('FieldStyle'))
      } else {
        assert.equal(result.total, 1, alias)
        const [item] = result.items
        assert.equal(item.symbol, field ? 'FormField::field_style' : 'View::button_style')
        assert(item.example.includes(variant))
        assert(!item.design)
        assert.equal(!!item.test, profile !== 'page')
        assert.deepEqual(item.events, [field ? 'Input' : 'Action'])
      }
    }
    for (const prefix of ['Flutter.', 'Compose.', 'Jetpack Compose '])
      assert.deepEqual(lookupUi({ root, query: prefix + alias }), lookupUi({ root, query: variant }))
    assert.equal(lookupUi({ root, query: 'Figma.' + alias }).total, 0)
    const owner = field ? 'FormField' : 'View'
    const issues = [
      'no method named `' + alias + '` found for struct `' + owner + '<M>`',
      'no function or associated item named `' + alias + '` found for struct `' + owner + '<M>`',
      'no method named `' + alias + '` found for struct `Other`',
    ].map(message => ({ tool: 'cargo', code: 'E0599', message }))
    suggestUi(root, 'full', issues)
    assert.equal(issues[0].ui.symbol, field ? 'FormField::field_style' : 'View::button_style')
    assert.equal(issues[1].ui.symbol, field ? 'FormField::new' : 'View::button')
    assert(issues[0].ui.example.includes(variant) && issues[1].ui.example.includes(variant))
    assert(!issues[2].ui)
  }
})

test('UI and API agree on style variants, row insets, numeric value labels and search actions', () => {
  for (const profile of ['full', 'page', 'stack', 'stack-images']) {
    for (const query of ['list_row_insets', 'value_label_hidden']) {
      const [item] = lookupUi({ root, profile, query }).items
      assert.equal(item.symbol, 'View::' + query)
      assert.equal(item.kind, 'modifier')
      assert.equal(item.signature, find(query, { profile }).items[0].signature)
      if (query === 'value_label_hidden') assert.deepEqual(item.events, ['Input'])
    }
    for (const [query, symbol] of styleExamples) {
      const result = lookupUi({ root, profile, query })
      if (profile !== 'full' && symbol === 'FormField::field_style') {
        assert.equal(find(query, { profile }).total, 0)
        assert.equal(result.total, 0)
        assert.deepEqual(result.unavailable, { symbol, profiles: ['full'] })
      } else {
        assert.equal(find(query, { profile }).items[0].symbol, query)
        assert.equal(result.items[0].symbol, symbol)
        assert(result.items[0].example.includes(query))
        if (symbol === 'View::control_size' || symbol === 'View::list_style') {
          const short = query.split('::')[1]
          assert.equal(lookupUi({ root, profile, query: short }).items[0].example, result.items[0].example)
        }
      }
    }
    const [search] = lookupUi({ root, profile, query: 'leadingAction' }).items
    assert.equal(search.symbol, 'Search::leading_action')
    assert.equal(search.signature, find(search.symbol, { profile }).items[0].signature)
    assert.deepEqual(search.events, ['Input', 'Action'])
    assert.equal(!!search.test, profile !== 'page')
  }
})

test('actions are full-profile commands with typed receivers and stable TestApp selectors', () => {
  const group = lookupUi({ root, query: 'contextMenu' }).items[0]
  assert.equal(group.kind, 'modifier')
  assert.match(group.test.example, /Target::action_in\("trip", "pin"\)/)
  const toolbar = lookupUi({ root, query: 'toolbar' })
  assert.equal(toolbar.total, 1)
  assert.equal(toolbar.items[0].exampleType, 'Page<String>')
  assert.match(toolbar.items[0].test.example, /Target::toolbar_action/)
  for (const profile of ['stack', 'stack-images']) {
    const bar = lookupUi({ root, profile, query: 'toolbar' })
    assert.equal(bar.total, 1)
    assert.equal(bar.items[0].symbol, 'Page::toolbar')
    assert.equal(bar.items[0].exampleType, 'Page<String>')
    assert(!bar.unavailable)
  }
  const page = lookupUi({ root, profile: 'page', query: 'toolbar' })
  assert.equal(page.total, 0)
  assert.deepEqual(page.unavailable, {
    symbol: 'Page::toolbar',
    profiles: ['full', 'stack', 'stack-images'],
  })
  for (const profile of ['page', 'stack', 'stack-images']) {
    const compact = lookupUi({ root, profile, query: 'swipeActions' })
    assert.deepEqual(compact.unavailable, { symbol: 'View::swipe_actions', profiles: ['full'] })
    assert.equal(compact.total, 0)
    assert.equal(find('ActionItem', { profile }).total, 0)
  }
  const issues = ['ActionItem<String>', 'View<M>'].map(owner => ({
    tool: 'cargo',
    code: 'E0599',
    message: 'no method named `keyboardShortcut` found for struct `' + owner + '` in the current scope',
  }))
  suggestUi(root, 'full', issues)
  assert.equal(issues[0].ui.symbol, 'ActionItem::shortcut')
  assert(!issues[1].ui)
})

// Construct the precise View from the adjacent example, then exercise the
// suggested TestApp call. Compilation alone would miss stale labels and keys.
function exercise(items) {
  return `
#[derive(Default)]
struct Model {
    name: String,
    events: Vec<UiEvent<String>>,
}
impl Application for Model {
    type Action = String;
    type Record = String;
    fn start(&mut self, rows: Records<String>, _: &mut Context<Self>) -> AppResult {
        self.name = rows.into_iter().next().unwrap().1;
        Ok(())
    }
    fn update(&mut self, event: UiEvent<String>, _: &mut Context<Self>) -> AppResult {
        self.events.push(event);
        Ok(())
    }
    fn view(&self) -> Scene<String> {
        match self.name.as_str() {
            ${items
              .map(item => {
                if (item.exampleType === 'Alert<String>')
                  return `"${item.symbol}" => Scene::from(Page::<String>::new("Test", View::text(""))).alert(${item.example}),`
                if (item.exampleType === 'Sheet<String>')
                  return `"${item.symbol}" => Scene::from(Page::<String>::new("Test", View::text(""))).sheet(${item.example}),`
                const page =
                  item.exampleType === 'Page<String>' || item.exampleType === 'SidebarSplit<String>'
                    ? item.example
                    : `Page::<String>::new("Test", ${item.example})`
                return `"${item.symbol}" => (${page}).into(),`
              })
              .join('\n')}
            _ => unreachable!(),
        }
    }
}
${items
  .map(({ symbol, test, events }) => {
    const method = test.symbol.split('::').at(-1)
    const event = {
      tap: 'Action',
      submit: 'Action',
      choose: 'Input',
      fill: 'Input',
      increment: 'Input',
      decrement: 'Input',
      set_slider: 'Input',
      set_color: 'Input',
      set_date: 'Input',
      set_checked: 'Toggle',
    }[method]
    if (method !== 'control') assert(events.includes(event), symbol)
    return `
#[test]
fn exercise_${symbol.replaceAll('::', '_').toLowerCase()}() -> AppResult {
    let ${event ? 'mut ' : ''}app = sloy::testing::TestApp::<Model>::launch(
        vec![("example".into(), "${symbol}".into())], Environment::default(),
    )?;
    ${test.example}
    assert!(matches!(app.model().events.as_slice(), [${event ? 'UiEvent::' + event + '(..)' : ''}]));
    Ok(())
}`
  })
  .join('\n')}`
}

test('all agent UI expressions and TestApp examples run with only the selected Cargo features', t => {
  const dir = mkdtempSync(join(tmpdir(), 'Sloy UI examples '))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const template = resolve(root, '../../../templates/app')
  const manifest = readFileSync(join(template, 'Cargo.toml'), 'utf8')
  cpSync(join(template, 'Cargo.lock'), join(dir, 'Cargo.lock'))
  const source = join(dir, 'src')
  cpSync(root, join(dir, 'vendor/sloy/src'), { recursive: true })
  cpSync(resolve(root, '../Cargo.toml'), join(dir, 'vendor/sloy/Cargo.toml'))
  cpSync(resolve(root, '../../../LICENSE'), join(dir, 'LICENSE'))
  for (const profile of ['full', 'page', 'stack', 'stack-images']) {
    const features =
      profile === 'full'
        ? ''
        : ', default-features = false, features = ' + JSON.stringify(profile === 'page' ? [] : [profile])
    writeFileSync(
      join(dir, 'Cargo.toml'),
      manifest.replace('path = "vendor/sloy"', 'path = "vendor/sloy"' + features),
    )
    const { views, modifiers } = lookupUi({ root, profile })
    assert(views.includes('View::card') && modifiers.includes('View::modifier'))
    assert(views.includes('View::select'))
    assert(views.includes('View::select_with'))
    assert.equal(lookupUi({ root, profile, query: 'derivedStateOf' }).items[0]?.symbol, 'View::select')
    assert.equal(lookupUi({ root, profile, query: 'selectWith' }).items[0]?.symbol, 'View::select_with')
    assert(views.includes('vstack!') && views.includes('hstack!') && views.includes('children!'))
    assert(views.includes('ui::text_field') && views.includes('ui::toggle') && views.includes('ui::switch'))
    for (const query of ['ui::search_field', 'ui::picker', 'ui::stepper', 'ui::slider'])
      assert(views.includes(query), profile + ' ' + query)
    for (const query of ['vstack!', 'hstack!']) {
      const [item] = lookupUi({ root, profile, query }).items
      assert.match(item.example, /vstack! \{ spacing: 12;|hstack! \{ alignment: Align::Center, spacing: 8;/)
      assert.deepEqual(item.events, ['Action'])
      assert.equal(item.exampleType, undefined)
    }
    const examples = ['use sloy::prelude::*;', 'pub fn check() {']
    const cases = []
    for (const symbol of [...views, ...modifiers]) {
      const item = lookupUi({ root, profile, query: symbol }).items[0]
      assert.equal(item?.symbol, symbol)
      assert.equal(item.kind, views.includes(symbol) ? 'view' : 'modifier')
      assert(item.example, symbol + ' has no example')
      if (item.test) cases.push(item)
      examples.push(
        '// ' + symbol,
        'let _: ' + (item.exampleType ?? 'View<String>') + ' = ' + item.example + ';',
      )
    }
    // Asset-specific variants can use a different expression than the
    // generic symbol, even when both share the same Rust receiver.
    for (const [asset, symbol] of materialExamples) {
      if (!(views.includes(symbol) || modifiers.includes(symbol))) continue
      const [item] = lookupUi({ root, profile, query: 'Material 3 Design Kit/' + asset }).items
      examples.push('let _: ' + (item.exampleType ?? 'View<String>') + ' = ' + item.example + ';')
      if (item.test && !cases.some(other => other.example === item.example))
        cases.push({ ...item, symbol: 'Material_' + asset.replace(/\W+/g, '_') })
    }
    for (const [query, symbol] of styleExamples) {
      if (!modifiers.includes(symbol)) continue
      const [item] = lookupUi({ root, profile, query }).items
      examples.push('let _: View<String> = ' + item.example + ';')
    }
    examples.push('}')
    if (profile === 'page') assert.equal(cases.length, 0)
    else {
      assert(cases.length >= (profile === 'full' ? 20 : 9))
      examples.push(exercise(cases))
    }
    if (profile === 'full') {
      for (const [name, minimum] of [
        ['COMPONENTS', 6],
        ['THEMING', 4],
      ]) {
        const guide = readFileSync(resolve(root, '../../../docs/' + name + '.md'), 'utf8')
        const snippets = [...guide.matchAll(/\x60{3}rust\n(use sloy[^]*?)\n\x60{3}/g)]
        assert(snippets.length >= minimum, name)
        for (const [index, snippet] of snippets.entries()) {
          const module = name.toLowerCase() + '_' + index
          examples.push('#[allow(dead_code)] mod ' + module + ' {', snippet[1], '}')
        }
      }
    }
    mkdirSync(source, { recursive: true })
    writeFileSync(join(source, 'lib.rs'), examples.join('\n'))
    execFileSync(
      process.execPath,
      [
        resolve(root, '../../../scripts/rust.mjs'),
        'test',
        '--lib',
        '--locked',
        '--manifest-path',
        join(dir, 'Cargo.toml'),
      ],
      { stdio: 'inherit' },
    )
  }
})

test('SwiftUI navigation aliases prefer real new declarations with Page, Navigation and Scene examples', () => {
  for (const profile of ['full', 'page', 'stack', 'stack-images']) {
    for (const query of ['navigationTitle', 'SwiftUI.navigationTitle']) {
      const result = lookupUi({ root, profile, query })
      const [item] = result.items
      assert.equal(item?.symbol, 'View::navigation_title', profile + ' ' + query)
      assert.equal(item.kind, 'modifier')
      assert.equal(item.exampleType, 'Page<String>')
      assert.match(item.example, /^View::text\("Список"\)\.navigation_title\("Домой"\)$/)
      assert.equal(item.signature, find('View::navigation_title', { profile }).items[0].signature)
      assert.equal(result.items[1]?.symbol, 'Page::navigation_title')
      assert(result.items.some(entry => entry.symbol === 'Page::new'))
    }

    const navigation = lookupUi({ root, profile, query: 'NavigationStack' })
    assert.equal(navigation.total > 0, profile !== 'page', profile + ' NavigationStack')
    if (profile !== 'page') {
      const [item] = navigation.items
      assert.equal(item.symbol, 'navigation_stack!')
      assert.equal(item.kind, 'view')
      assert.equal(item.exampleType, 'Stack<String>')
      assert.deepEqual(item.events, ['Action'])
      assert.match(
        item.example,
        /use sloy::ui::\*;.*navigation\.push\(Route::Detail\(7\)\); navigation_stack! \{ path: &navigation, back:/,
      )
      assert.match(item.example, /Route::Home => \("home", text\("Список"\)\.navigation_title\("Домой"\)\)/)
      assert.ok(navigation.items.some(entry => entry.symbol === 'Navigation::stack'))
    } else {
      assert.deepEqual(navigation.unavailable, {
        symbol: 'navigation_stack!',
        profiles: ['full', 'stack', 'stack-images'],
      })
    }

    const sheet = lookupUi({ root, profile, query: 'sheet(isPresented:)' })
    assert.equal(sheet.total > 0, profile === 'full', profile + ' sheet')
    if (profile === 'full') {
      const [item] = sheet.items
      assert.equal(item.symbol, 'Page::sheet_if')
      assert.equal(item.kind, 'modifier')
      assert.equal(item.exampleType, 'Scene<String>')
      assert.deepEqual(item.events, ['Action'])
      assert.match(
        item.example,
        /^Page::new\("Документы", View::text\("Черновик"\)\)\.sheet_if\(true, \|\| Sheet::new\(/,
      )
      assert.ok(sheet.items.some(entry => entry.symbol === 'Scene::sheet_if'))
      assert.ok(sheet.items.some(entry => entry.symbol === 'Scene::sheet'))
    } else {
      assert.deepEqual(sheet.unavailable, { symbol: 'Page::sheet_if', profiles: ['full'] })
    }
  }
  const item = lookupUi({ root, query: 'sheet(item:)' })
  assert.equal(item.items[0]?.symbol, 'Page::sheet_item')
  assert.equal(item.items[0]?.exampleType, 'Scene<String>')
  assert.match(item.items[0].example, /sheet_item\(Some\("edit"\), \|id\| Sheet::new\(id,/)
  assert.equal(
    lookupUi({ root, query: 'Figma.Sheet - iPhone' }).items[0]?.symbol,
    'Sheet::presentation_detent',
  )
  assert.equal(lookupUi({ root, query: 'TextField' }).items[0]?.symbol, 'FormField::new')
})

test('exact Rust names and kinds stay distinct for old and new navigation APIs', () => {
  for (const profile of ['full', 'page', 'stack', 'stack-images']) {
    const title = lookupUi({ root, profile, query: 'View::navigation_title' })
    assert.equal(title.items[0]?.symbol, 'View::navigation_title')
    assert.equal(title.items[0]?.kind, 'modifier')
    assert.equal(
      lookupUi({ root, profile, query: 'navigationTitle', kind: 'modifier' }).items[0]?.symbol,
      'View::navigation_title',
    )
    assert.equal(
      lookupUi({ root, profile, query: 'navigationTitle', kind: 'view' }).items[0]?.symbol,
      'Page::new',
    )
    const pageTitle = lookupUi({ root, profile, query: 'Page::navigation_title' })
    assert.equal(pageTitle.items[0]?.symbol, 'Page::navigation_title')
    assert.match(
      pageTitle.items[0].example,
      /^Page::new\("Документы", View::text\("Содержимое"\)\)\.navigation_title\("Архив"\)$/,
    )
    assert.equal(
      lookupUi({ root, profile, query: 'ui::navigation_link' }).items[0]?.symbol,
      'ui::navigation_link',
    )
    assert.equal(
      lookupUi({ root, profile, query: 'sloy::ui::navigation_link' }).items[0]?.symbol,
      'ui::navigation_link',
    )
    assert.equal(lookupUi({ root, profile, query: 'ui::navigation_link' }).total, 1)
    const link = lookupUi({ root, profile, query: 'View::navigation_link' })
    assert.equal(link.items[0]?.symbol, 'View::navigation_link')
    assert.equal(link.items[0]?.example, 'View::navigation_link("Настройки", false, "settings".into())')
    const uiLink = lookupUi({ root, profile, query: 'ui::navigation_link' }).items[0]
    assert.equal(uiLink.kind, 'view')
    assert.equal(uiLink.example, 'sloy::ui::navigation_link("Настройки", "settings".into())')
    assert.deepEqual(uiLink.events, ['Action'])
    assert.equal(uiLink.signature, find('ui::navigation_link', { profile }).items[0].signature)
    assert.equal(
      lookupUi({ root, profile, query: 'NavigationLink' }).items[0]?.symbol,
      'ui::navigation_link',
    )
    assert.equal(
      lookupUi({ root, profile, query: 'NavigationLink' }).items[1]?.symbol,
      'View::navigation_link',
    )
    for (const [query, symbol] of [
      ['Page::when', 'Page::when'],
      ['Page::when_some', 'Page::when_some'],
      ['Page::modifier', 'Page::modifier'],
      ['Scene::when', 'Scene::when'],
      ['Scene::when_some', 'Scene::when_some'],
      ['Scene::modifier', 'Scene::modifier'],
    ]) {
      const [entry] = lookupUi({ root, profile, query }).items
      assert.equal(entry?.symbol, symbol, profile + ' ' + query)
      assert.equal(entry?.kind, 'modifier')
      assert.equal(entry?.exampleType, symbol.startsWith('Page') ? 'Page<String>' : 'Scene<String>')
      assert.equal(entry?.events, undefined)
    }
    assert.equal(lookupUi({ root, profile, query: 'Page::when', kind: 'view' }).total, 0)
    assert.equal(
      lookupUi({ root, profile, query: 'when', kind: 'modifier' }).items[0]?.symbol,
      'View::when',
    )
    for (const query of [
      'Page::sheet_if',
      'Page::sheet_item',
      'Stack::sheet_if',
      'Stack::sheet_item',
      'Scene::sheet_if',
      'Scene::sheet_item',
    ]) {
      const result = lookupUi({ root, profile, query })
      if (profile === 'full') {
        assert.equal(result.items[0]?.symbol, query)
        assert.equal(result.items[0]?.kind, 'modifier')
        assert.equal(result.items[0]?.exampleType, 'Scene<String>')
        assert.deepEqual(result.items[0]?.events, ['Action'])
        assert.equal(find(query, { profile }).items[0]?.signature, result.items[0]?.signature)
      } else {
        assert.equal(result.total, 0, profile + ' ' + query)
        assert.equal(find(query, { profile }).total, 0, profile + ' ' + query)
      }
    }
    if (profile !== 'full')
      assert.equal(lookupUi({ root, profile, query: 'Page::sheet_if', kind: 'modifier' }).total, 0)
  }
  for (const profile of ['full', 'stack', 'stack-images']) {
    const exact = lookupUi({ root, profile, query: 'Navigation::stack' })
    assert.equal(exact.items[0]?.symbol, 'Navigation::stack')
    assert.match(exact.items[0].example, /Navigation::new\("inbox"\).*\.stack\(/)
    const stack = lookupUi({ root, profile, query: 'navigation_stack!' })
    assert.equal(stack.items[0]?.symbol, 'navigation_stack!')
    assert.equal(
      lookupUi({ root, profile, query: 'ui::navigation_stack!' }).items[0]?.symbol,
      'navigation_stack!',
    )
    assert.equal(
      lookupUi({ root, profile, query: 'sloy::ui::navigation_stack!' }).items[0]?.symbol,
      'navigation_stack!',
    )
    assert.equal(lookupUi({ root, profile, query: 'navigation_stack!', kind: 'modifier' }).total, 0)
  }
  assert.equal(lookupUi({ root, profile: 'page', query: 'navigation_stack!' }).total, 0)
  assert.equal(lookupUi({ root, query: 'Scene::sheet' }).items[0]?.symbol, 'Scene::sheet')
  assert.equal(lookupUi({ root, query: 'Page::new' }).items[0]?.symbol, 'Page::new')
  // Unrelated partial queries are not promoted by the new aliases.
  assert.equal(lookupUi({ root, query: 'Link' }).items[0]?.symbol, 'TextRun::link')
  assert.equal(lookupUi({ root, query: 'Page' }).items[0]?.symbol, 'Page::background')
  assert.equal(lookupUi({ root, query: 'заголовок' }).items[0]?.symbol, 'View::heading')
})

test('navigation_stack! reports only public typed branches and hides the macro helper', () => {
  const signature =
    'navigation_stack!(path: $path:expr, back: $back:expr, depth: $depth:ident, $($branches:tt)*) | ' +
    'navigation_stack!(path: $path:expr, back: $back:expr, $($branches:tt)*)'
  for (const profile of ['full', 'stack', 'stack-images']) {
    for (const query of ['navigation_stack!', 'ui::navigation_stack!', 'sloy::ui::navigation_stack!']) {
      const result = find(query, { profile })
      assert.equal(result.total, 1, profile + ' ' + query)
      const [item] = result.items
      assert.equal(item.symbol, 'navigation_stack!')
      assert.equal(item.file, 'ui.rs')
      assert.equal(item.signature, signature)
      assert.match(
        readFileSync(join(root, item.file), 'utf8').split('\n')[item.line - 1],
        /^macro_rules! navigation_stack \{/,
      )
      assert.doesNotMatch(item.signature, /@branches|\$\(\$tokens|compile_error/)
    }
    assert.equal(find('__sloy_stack_indexed', { profile }).total, 0)
    assert.equal(find('Navigation::__sloy_stack_indexed', { profile }).total, 0)
  }
  assert.equal(find('navigation_stack!', { profile: 'page' }).total, 0)
  assert.equal(find('ui::navigation_stack!', { profile: 'page' }).total, 0)
  for (const [query, source] of [
    ['View::navigation_title', 'pub fn navigation_title(self, title: impl Into<String>) -> Page<M>'],
    ['Page::navigation_title', 'pub fn navigation_title(mut self, title: impl Into<String>) -> Self'],
  ]) {
    const [item] = find(query).items
    assert.equal(item.symbol, query)
    assert.equal(item.file, 'view.rs')
    assert.equal(item.signature, source)
  }
  for (const [query, source] of [
    ['Page::when', 'pub fn when(self, condition: bool, transform: impl FnOnce(Self) -> Self) -> Self'],
    [
      'Page::when_some',
      'pub fn when_some<T>(self, value: Option<T>, transform: impl FnOnce(Self, T) -> Self) -> Self',
    ],
    ['Page::modifier', 'pub fn modifier(self, modifier: impl FnOnce(Self) -> Self) -> Self'],
    ['Scene::when', 'pub fn when(self, condition: bool, transform: impl FnOnce(Self) -> Self) -> Self'],
    [
      'Scene::when_some',
      'pub fn when_some<T>(self, value: Option<T>, transform: impl FnOnce(Self, T) -> Self) -> Self',
    ],
    ['Scene::modifier', 'pub fn modifier(self, modifier: impl FnOnce(Self) -> Self) -> Self'],
    [
      'Page::sheet_if',
      'pub fn sheet_if(self, presented: bool, build: impl FnOnce() -> Sheet<M>) -> Scene<M>',
    ],
    [
      'Stack::sheet_if',
      'pub fn sheet_if(self, presented: bool, build: impl FnOnce() -> Sheet<M>) -> Scene<M>',
    ],
    ['Scene::sheet_if', 'pub fn sheet_if(self, presented: bool, build: impl FnOnce() -> Sheet<M>) -> Self'],
    [
      'Page::sheet_item',
      'pub fn sheet_item<T>(self, item: Option<T>, build: impl FnOnce(T) -> Sheet<M>) -> Scene<M>',
    ],
    [
      'Stack::sheet_item',
      'pub fn sheet_item<T>(self, item: Option<T>, build: impl FnOnce(T) -> Sheet<M>) -> Scene<M>',
    ],
    [
      'Scene::sheet_item',
      'pub fn sheet_item<T>(self, item: Option<T>, build: impl FnOnce(T) -> Sheet<M>) -> Self',
    ],
  ]) {
    const [item] = find(query).items
    assert.equal(item?.symbol, query, query)
    assert.equal(item.file, 'view.rs', query)
    assert.equal(item.signature, source, query)
    assert.match(
      readFileSync(join(root, item.file), 'utf8').split('\n')[item.line - 1],
      new RegExp('^    ' + source.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
    )
    assert.equal(find(query, { profile: 'page' }).total > 0, !query.includes('sheet_'), query)
  }
  const [link] = find('ui::navigation_link').items
  assert.equal(link?.symbol, 'ui::navigation_link')
  assert.equal(link.file, 'ui.rs')
  assert.equal(link.signature, 'pub fn navigation_link<M>(label: impl Into<String>, on: M) -> View<M>')
  assert.equal(find('ui::navigation_link', { profile: 'page' }).total, 1)
  for (const profile of ['full', 'stack', 'stack-images']) {
    for (const [query, signature] of [
      ['Stack::when', 'pub fn when(self, condition: bool, transform: impl FnOnce(Self) -> Self) -> Self'],
      [
        'Stack::when_some',
        'pub fn when_some<T>(self, value: Option<T>, transform: impl FnOnce(Self, T) -> Self) -> Self',
      ],
      ['Stack::modifier', 'pub fn modifier(self, modifier: impl FnOnce(Self) -> Self) -> Self'],
      ['Stack::back_label', 'pub fn back_label(mut self, label: impl Into<String>) -> Self'],
    ]) {
      const [item] = find(query, { profile }).items
      assert.equal(item?.symbol, query, profile + ' ' + query)
      assert.equal(item.file, 'view.rs', query)
      assert.equal(item.signature, signature, query)
      const [entry] = lookupUi({ root, profile, query }).items
      assert.equal(entry?.symbol, query, profile + ' ' + query)
      assert.equal(entry.kind, 'modifier', query)
      assert.equal(entry.exampleType, 'Stack<String>', query)
      assert.match(
        entry.example,
        /^Stack::new\("inbox", Page::new\("Входящие", View::text\("Письмо"\)\), "back"\.into\(\)\)\.push\("detail", Page::new\("Письмо", View::text\("Текст"\)\)\)/,
        query,
      )
      if (query === 'Stack::when_some') {
        assert.doesNotMatch(entry.example, /\.back_label\("К списку"\)/, query)
        assert.match(
          entry.example,
          /\.when_some\(Some\("К списку"\), \|stack, label\| stack\.back_label\(label\)\)/,
        )
      } else {
        assert.match(entry.example, /\.back_label\("К списку"\)/, query)
      }
      assert.equal(entry.signature, item.signature, query)
      assert.equal(entry.events, undefined, query)
    }
  }
  for (const query of ['Stack::when', 'Stack::when_some', 'Stack::modifier', 'Stack::back_label']) {
    assert.equal(find(query, { profile: 'page' }).total, 0, 'page api ' + query)
    assert.equal(lookupUi({ root, profile: 'page', query }).total, 0, 'page ui ' + query)
  }
})

// Rename the new declarations so the installed tree resembles an older or
// partially upgraded vendored SDK. The helpers run against real source text.
function legacySource(tmp, name, revert = { view: true, ui: true }) {
  const vendor = join(tmp, name)
  cpSync(root, vendor, { recursive: true })
  if (revert.view) {
    const file = join(vendor, 'view.rs')
    writeFileSync(
      file,
      readFileSync(file, 'utf8')
        .replaceAll('pub fn navigation_title', 'fn navigation_title')
        .replaceAll('pub fn sheet_if', 'fn sheet_if')
        .replaceAll('pub fn sheet_item', 'fn sheet_item')
        .replaceAll('pub fn when(', 'fn when(')
        .replaceAll('pub fn when_some', 'fn when_some')
        .replaceAll('pub fn modifier(', 'fn modifier('),
    )
  }
  if (revert.ui) {
    const file = join(vendor, 'ui.rs')
    if (existsSync(file))
      writeFileSync(
        file,
        readFileSync(file, 'utf8')
          .replace('macro_rules! navigation_stack {', 'macro_rules! old_stack {')
          .replace('pub fn navigation_link', 'fn navigation_link')
          .replace(
            'pub use crate::{bindings, children, hstack, navigation_stack, vstack, zstack};',
            'pub use crate::{bindings, children, hstack, vstack, zstack};',
          ),
      )
  }
  return vendor
}

test('older vendored SDKs keep the legacy SwiftUI navigation fallbacks', t => {
  const tmp = mkdtempSync(join(tmpdir(), 'sloy-legacy-navigation-'))
  t.after(() => rmSync(tmp, { recursive: true, force: true }))
  const old = legacySource(tmp, 'old')
  for (const profile of ['full', 'page', 'stack', 'stack-images']) {
    for (const query of ['navigationTitle', 'SwiftUI.navigationTitle'])
      assert.equal(
        lookupUi({ root: old, profile, query }).items[0]?.symbol,
        'Page::new',
        profile + ' ' + query,
      )
    const navigation = lookupUi({ root: old, profile, query: 'NavigationStack' })
    assert.equal(navigation.total > 0, profile !== 'page', profile + ' NavigationStack')
    if (profile !== 'page') {
      const [item] = navigation.items
      assert.equal(item.symbol, 'Navigation::stack')
      assert.equal(item.exampleType, 'Stack<String>')
      assert.match(item.example, /Navigation::new\("inbox"\).*\.stack\(/)
      assert.doesNotMatch(item.example, /navigation_stack!/)
    }
    const sheet = lookupUi({ root: old, profile, query: 'sheet(isPresented:)' })
    assert.equal(sheet.total > 0, profile === 'full', profile + ' sheet')
    if (profile === 'full') {
      const [item] = sheet.items
      assert.equal(item.symbol, 'Scene::sheet')
      assert.match(item.example, /if presented \{ scene\.sheet\(Sheet::new/)
    }
    assert.equal(
      lookupUi({ root: old, profile, query: 'NavigationLink' }).items[0]?.symbol,
      'View::navigation_link',
    )
    assert.equal(lookupUi({ root: old, profile, query: 'ui::navigation_link' }).total, 0)
    assert.equal(lookupUi({ root: old, profile, query: 'navigation_stack!' }).total, 0)
  }
  for (const query of [
    'navigation_stack!',
    'ui::navigation_stack!',
    'ui::navigation_link',
    'View::navigation_title',
    'Page::navigation_title',
    'Page::when',
    'Scene::when',
    'Page::modifier',
    'Scene::modifier',
    'Page::sheet_if',
    'Page::sheet_item',
    'Stack::sheet_if',
    'Stack::sheet_item',
    'Scene::sheet_if',
    'Scene::sheet_item',
  ])
    assert.equal(find(query, { root: old }).total, 0, 'old api ' + query)
  assert.equal(find('View::modifier').items[0]?.symbol, 'View::modifier')
  assert.equal(find('View::when').items[0]?.symbol, 'View::when')
  assert.equal(lookupUi({ root: old, query: 'when' }).items[0]?.symbol, 'View::when')
  for (const query of ['Stack::when', 'Stack::when_some', 'Stack::modifier']) {
    assert.equal(find(query, { root: old }).total, 0, 'old api ' + query)
    assert.equal(lookupUi({ root: old, profile: 'stack', query }).total, 0, 'old ui ' + query)
  }
  const [oldBack] = lookupUi({ root: old, profile: 'stack', query: 'Stack::back_label' }).items
  assert.equal(oldBack?.symbol, 'Stack::back_label')
  assert.match(oldBack.example, /\.back_label\("К списку"\)$/)
  assert.doesNotMatch(oldBack.example, /\.(?:when|when_some|modifier)\(/)

  // New ui.rs macro and link next to old view methods: the macro falls back
  // to Page::new in its example instead of calling a missing navigation_title.
  const macroOnly = legacySource(tmp, 'macro-only', { view: true, ui: false })
  const [macroItem] = lookupUi({ root: macroOnly, query: 'navigation_stack!' }).items
  assert.equal(macroItem?.symbol, 'navigation_stack!')
  assert.match(macroItem.example, /Route::Home => \("home", Page::new\("Домой", text\("Список"\)\)\)/)
  assert.doesNotMatch(macroItem.example, /navigation_title/)
  assert.equal(
    lookupUi({ root: macroOnly, query: 'NavigationStack' }).items[0]?.symbol,
    'navigation_stack!',
  )
  assert.equal(
    lookupUi({ root: macroOnly, query: 'NavigationLink' }).items[0]?.symbol,
    'ui::navigation_link',
  )
  assert.equal(lookupUi({ root: macroOnly, query: 'navigationTitle' }).items[0]?.symbol, 'Page::new')
  assert.equal(lookupUi({ root: macroOnly, query: 'sheet(isPresented:)' }).items[0]?.symbol, 'Scene::sheet')
  assert.equal(
    lookupUi({ root: macroOnly, profile: 'page', query: 'navigationTitle' }).items[0]?.symbol,
    'Page::new',
  )
  assert.equal(
    lookupUi({ root: macroOnly, profile: 'stack', query: 'NavigationStack' }).items[0]?.symbol,
    'navigation_stack!',
  )

  // New view methods next to an old ui.rs: no macro or ui link exists, so
  // NavigationStack and NavigationLink keep their legacy Rust answers.
  const viewOnly = legacySource(tmp, 'view-only', { view: false, ui: true })
  assert.equal(
    lookupUi({ root: viewOnly, query: 'navigationTitle' }).items[0]?.symbol,
    'View::navigation_title',
  )
  assert.equal(
    lookupUi({ root: viewOnly, query: 'sheet(isPresented:)' }).items[0]?.symbol,
    'Page::sheet_if',
  )
  assert.equal(lookupUi({ root: viewOnly, query: 'NavigationStack' }).items[0]?.symbol, 'Navigation::stack')
  assert.equal(
    lookupUi({ root: viewOnly, query: 'NavigationLink' }).items[0]?.symbol,
    'View::navigation_link',
  )
  assert.equal(lookupUi({ root: viewOnly, query: 'navigation_stack!' }).total, 0)
  assert.equal(lookupUi({ root: viewOnly, query: 'ui::navigation_link' }).total, 0)
  assert.equal(
    lookupUi({ root: viewOnly, profile: 'full', query: 'Page::sheet_if' }).items[0]?.symbol,
    'Page::sheet_if',
  )
})

test('bindings macro API exposes only public branches and stays out of UI and older SDKs', t => {
  const signature =
    'bindings!($kind:ident => $fallback:ident; $($action:path => $field:ident),+ $(,)?) | ' +
    'bindings!($kind:ident; $($action:path => $field:ident),+ $(,)?)'
  const declaration = find('bindings!').items[0]
  assert.equal(declaration.signature, signature)
  assert(!declaration.signature.includes('@dispatch'))
  const ui = join(root, declaration.file)
  assert.equal(readFileSync(ui, 'utf8').split('\n')[declaration.line - 1].trim(), 'macro_rules! bindings {')

  for (const profile of ['full', 'page', 'stack', 'stack-images']) {
    for (const query of ['bindings!', 'ui::bindings!', 'sloy::ui::bindings!']) {
      const result = find(query, { profile })
      assert.equal(result.total, 1, profile + ' ' + query)
      assert.equal(result.items[0].symbol, 'bindings!')
      assert.equal(result.items[0].file, 'ui.rs')
      assert.equal(result.items[0].signature, signature)
      assert.equal(lookupUi({ root, profile, query }).total, 0)
    }
    const submit = lookupUi({ root, profile, query: 'ui::submit_field' })
    assert.equal(submit.total, 1, profile + ' submit_field')
    assert.equal(submit.items[0].symbol, 'ui::submit_field')
    assert.deepEqual(submit.items[0].events, ['Input', 'Action'])
    assert.match(
      submit.items[0].example,
      /sloy::ui::submit_field\("Поиск", query\.binding\("query"\.into\(\)\), "submit"\.into\(\)\)/,
    )
    assert.equal(find('Binding', { profile }).items[0]?.symbol, 'Binding')
    const [binding] = lookupUi({ root, profile, query: 'Binding' }).items
    assert.match(binding.example, /bindings! \{ update;/)
    assert.match(binding.example, /UiEvent::Input/)
  }

  const vendor = mkdtempSync(join(tmpdir(), 'sloy-bindings-macro-'))
  t.after(() => rmSync(vendor, { recursive: true, force: true }))
  cpSync(root, vendor, { recursive: true })
  const fixture = join(vendor, 'ui.rs')
  writeFileSync(
    fixture,
    `#[macro_export]
macro_rules! bindings {
    (@dispatch $update:ident) => { () };
}
#[macro_export]
macro_rules! following {
    ($value:ident) => { () };
}
`,
  )
  assert.equal(find('bindings!', { root: vendor }).total, 0)
  assert.equal(find('following!', { root: vendor }).items[0]?.signature, 'following!($value:ident)')
  rmSync(fixture)
  for (const query of ['bindings!', 'ui::bindings!', 'sloy::ui::bindings!', 'ui::submit_field']) {
    assert.equal(find(query, { root: vendor }).total, 0, 'old api ' + query)
    assert.equal(lookupUi({ root: vendor, query }).total, 0, 'old ui ' + query)
  }
})

test('Binding guidance follows bindings macro and text field availability', t => {
  const [automatic] = lookupUi({ root, query: 'Binding' }).items
  assert.match(automatic.example, /bindings! \{ update; Action::Name => name, \}/)
  assert.match(automatic.example, /вариант без данных/)
  assert.match(automatic.example, /Строковый action ниже — ручной UiEvent::Input/)

  const vendor = mkdtempSync(join(tmpdir(), 'sloy-partial-binding-'))
  t.after(() => rmSync(vendor, { recursive: true, force: true }))
  cpSync(root, vendor, { recursive: true })
  const ui = join(vendor, 'ui.rs')
  const source = readFileSync(ui, 'utf8')
  const start = source.indexOf('#[macro_export]\nmacro_rules! bindings {')
  const end = source.indexOf('\npub use crate::{bindings,', start)
  assert(start >= 0 && end > start)
  writeFileSync(ui, source.slice(0, start) + source.slice(end + 1).replace('bindings, ', ''))

  const [manual] = lookupUi({ root: vendor, query: 'Binding' }).items
  assert.equal(manual.symbol, 'Binding')
  assert.doesNotMatch(manual.example, /bindings!/)
  assert.match(manual.example, /В update обработайте UiEvent::Input и измените State/)
  assert.match(manual.example, /sloy::ui::text_field/)
  assert.equal(find('bindings!', { root: vendor }).total, 0)
  assert.equal(lookupUi({ root: vendor, query: 'bindings!' }).total, 0)

  writeFileSync(
    ui,
    readFileSync(ui, 'utf8').replace('pub fn text_field<M>', 'pub fn previous_text_field<M>'),
  )
  assert.equal(
    lookupUi({ root: vendor, query: 'Binding' }).items.some(item => item.symbol === 'Binding'),
    false,
  )
  assert.equal(
    lookupUi({ root: vendor, query: 'State::binding' }).items.some(
      item => item.symbol === 'State::binding',
    ),
    false,
  )
  const available = lookupUi({ root: vendor, limit: 100 })
  assert(!available.views.includes('Binding') && !available.views.includes('State::binding'))
  for (const query of ['Binding', 'State::binding'])
    assert(
      lookupUi({ root: vendor, query, limit: 100 }).items.every(
        item => !item.example?.includes('sloy::ui::text_field'),
      ),
    )
})

test('declarative UI and typed bindings use actual declarations in every profile and disappear from older SDKs', t => {
  const expected = new Map([
    ['vstack!', 'vstack!'],
    ['ui::vstack!', 'vstack!'],
    ['sloy::ui::vstack!', 'vstack!'],
    ['hstack!', 'hstack!'],
    ['zstack!', 'zstack!'],
    ['children!', 'children!'],
    ['ui::text', 'ui::text'],
    ['ui::button', 'ui::button'],
    ['ui::spacer', 'ui::spacer'],
    ['ui::text_field', 'ui::text_field'],
    ['ui::submit_field', 'ui::submit_field'],
    ['ui::text_editor', 'ui::text_editor'],
    ['ui::toggle', 'ui::toggle'],
    ['ui::switch', 'ui::switch'],
    ['ui::search_field', 'ui::search_field'],
    ['ui::picker', 'ui::picker'],
    ['ui::stepper', 'ui::stepper'],
    ['ui::slider', 'ui::slider'],
    ['Binding', 'Binding'],
    ['State::binding', 'State::binding'],
    ['Binding::into_parts', 'Binding::into_parts'],
  ])
  for (const profile of ['full', 'page', 'stack', 'stack-images']) {
    for (const [query, symbol] of expected) {
      assert.equal(find(query, { profile }).items[0]?.symbol, symbol, profile + ' api ' + query)
      if (query !== 'Binding::into_parts')
        assert.equal(lookupUi({ root, profile, query }).items[0]?.symbol, symbol, profile + ' ui ' + query)
    }
    for (const [query, symbol] of [
      ['SwiftUI.ForEach', 'children!'],
      ['ForEach(_:id:)', 'children!'],
      ['VStack(spacing:)', 'vstack!'],
      ['VStack(alignment:spacing:)', 'vstack!'],
      ['HStack(spacing:)', 'hstack!'],
      ['HStack(alignment:spacing:)', 'hstack!'],
      ['ZStack(alignment:)', 'zstack!'],
    ]) {
      assert.equal(lookupUi({ root, profile, query }).items[0]?.symbol, symbol, profile + ' alias ' + query)
    }
    for (const [query, symbol] of [
      ['HStack', 'View::row'],
      ['VStack', 'View::column'],
      ['ZStack', 'View::zstack'],
      ['TextField', 'FormField::new'],
      ['Toggle', 'View::toggle'],
      ['Picker', 'View::picker'],
      ['Slider', 'View::slider'],
      ['Stepper', 'View::stepper'],
      ['SearchField', 'View::search_field'],
    ]) {
      const expected = query === 'TextField' && profile !== 'full' ? 'View::field' : symbol
      assert.equal(
        lookupUi({ root, profile, query }).items[0]?.symbol,
        expected,
        profile + ' legacy ' + query,
      )
    }
    for (const [query, legacy] of [
      ['DatePicker', 'View::date_picker'],
      ['TimePicker', 'View::time_picker'],
    ])
      assert.equal(
        lookupUi({ root, profile, query }).items[0]?.symbol,
        profile === 'full' ? legacy : undefined,
        profile + ' legacy ' + query,
      )
    assert.equal(find('@collect', { profile }).total, 0)
    assert.equal(find('ui::app!', { profile }).total, 0)
    assert.equal(find('ui::routes!', { profile }).total, 0)
    assert.equal(lookupUi({ root, profile, query: '@collect' }).total, 0)
    assert.equal(find('ui::image', { profile }).total > 0, profile === 'full' || profile === 'stack-images')
    for (const query of ['ui::date_picker', 'ui::time_picker']) {
      const symbol = profile === 'full' ? query : undefined
      assert.equal(find(query, { profile }).items[0]?.symbol, symbol, profile + ' api ' + query)
      assert.equal(lookupUi({ root, profile, query }).items[0]?.symbol, symbol, profile + ' ui ' + query)
    }
    for (const query of ['ui::stepper', 'ui::slider']) {
      const [item] = lookupUi({ root, profile, query }).items
      assert.deepEqual(item.events, ['Input'])
      assert.match(item.example, /UiEvent::Input передаёт число десятичной строкой/)
    }
  }

  const vendor = mkdtempSync(join(tmpdir(), 'sloy-declarative-older-'))
  t.after(() => rmSync(vendor, { recursive: true, force: true }))
  cpSync(root, vendor, { recursive: true })
  rmSync(join(vendor, 'ui.rs'))
  writeFileSync(
    join(vendor, 'state.rs'),
    `pub struct State<T> { value: T }
impl<T> State<T> {
    pub fn new(value: T) -> Self {
        Self { value }
    }
    pub fn get(&self) -> &T {
        &self.value
    }
}
`,
  )
  for (const query of [...expected.keys(), 'ui::image', 'ui::date_picker', 'ui::time_picker']) {
    assert.equal(find(query, { root: vendor }).total, 0, 'old api ' + query)
    assert.equal(lookupUi({ root: vendor, query }).total, 0, 'old ui ' + query)
  }
  assert.equal(lookupUi({ root: vendor, query: 'HStack' }).items[0]?.symbol, 'View::row')
  assert.equal(lookupUi({ root: vendor, query: 'Toggle' }).items[0]?.symbol, 'View::toggle')
})

test('the first result is an exact Rust symbol, with a one-based link to its declaration', () => {
  for (const [query, symbol, file, source] of [
    ['sloy::prelude::View::button()', 'View::button', 'view.rs', 'pub fn button('],
    ['button', 'View::button', 'view.rs', 'pub fn button('],
    ['ActionItem::new', 'ActionItem::new', 'actions.rs', 'pub fn new('],
    ['ListRange::anchored', 'ListRange::anchored', 'lazy/anchor.rs', 'pub fn anchored('],
    ['GrowingEditor::new', 'GrowingEditor::new', 'growing_editor.rs', 'pub fn new('],
    ['Glass::interactive', 'Glass::interactive', 'glass.rs', 'pub fn interactive('],
    ['TextRun::mark', 'TextRun::mark', 'rich_text.rs', 'pub fn mark('],
    ['TabBar::colors', 'TabBar::colors', 'tab_bar.rs', 'pub fn colors('],
    ['Shortcut::primary', 'Shortcut::primary', 'actions.rs', 'pub fn primary('],
    ['vstack!', 'vstack!', 'ui.rs', 'macro_rules! vstack'],
    ['hstack!', 'hstack!', 'ui.rs', 'macro_rules! hstack'],
    ['zstack!', 'zstack!', 'ui.rs', 'macro_rules! zstack'],
    ['children!', 'children!', 'ui.rs', 'macro_rules! children'],
    ['ui::text', 'ui::text', 'ui.rs', 'pub fn text<M>'],
    ['ui::button', 'ui::button', 'ui.rs', 'pub fn button<M>'],
    ['ui::spacer', 'ui::spacer', 'ui.rs', 'pub fn spacer<M>'],
    ['ui::text_field', 'ui::text_field', 'ui.rs', 'pub fn text_field<M>'],
    ['ui::submit_field', 'ui::submit_field', 'ui.rs', 'pub fn submit_field<M>('],
    ['ui::text_editor', 'ui::text_editor', 'ui.rs', 'pub fn text_editor<M>'],
    ['ui::toggle', 'ui::toggle', 'ui.rs', 'pub fn toggle<M>'],
    ['ui::switch', 'ui::switch', 'ui.rs', 'pub fn switch<M>'],
    ['ui::search_field', 'ui::search_field', 'ui.rs', 'pub fn search_field<M>'],
    ['ui::picker', 'ui::picker', 'ui.rs', 'pub fn picker<M, K: Into<String>, L: Into<String>>('],
    ['ui::stepper', 'ui::stepper', 'ui.rs', 'pub fn stepper<M>('],
    ['ui::slider', 'ui::slider', 'ui.rs', 'pub fn slider<M>('],
    ['ui::date_picker', 'ui::date_picker', 'ui.rs', 'pub fn date_picker<M>'],
    ['ui::time_picker', 'ui::time_picker', 'ui.rs', 'pub fn time_picker<M>'],
    ['Binding', 'Binding', 'state.rs', 'pub struct Binding'],
    ['State::binding', 'State::binding', 'state.rs', 'pub fn binding<M>'],
    ['Binding::into_parts', 'Binding::into_parts', 'state.rs', 'pub fn into_parts(self)'],
    ['View::swipe_actions', 'View::swipe_actions', 'actions.rs', 'pub fn swipe_actions('],
    ['Page', 'Page', 'view.rs', 'pub struct Page<M>'],
    ['.padding()', 'View::padding', 'layout.rs', 'pub fn padding('],
    ['PAGE::MAP', 'Page::map', 'map.rs', 'pub fn map<N>'],
    ['View::component_with', 'View::component_with', 'state.rs', 'pub fn component_with('],
    ['View::select', 'View::select', 'state.rs', 'pub fn select<T: PartialEq'],
    ['View::select_with', 'View::select_with', 'state.rs', 'pub fn select_with<T: PartialEq'],
    ['Application::TRACK_VIEW', 'Application::TRACK_VIEW', 'application.rs', 'const TRACK_VIEW: bool'],
    ['Application::region', 'Application::region', 'application.rs', 'fn region('],
    [
      'Application::select_value',
      'Application::select_value',
      'application.rs',
      'fn select_value<T: Clone + PartialEq',
    ],
    [
      'Application::select_region',
      'Application::select_region',
      'application.rs',
      'fn select_region<T: PartialEq',
    ],
    ['Context::invalidate_view', 'Context::invalidate_view', 'application.rs', 'pub fn invalidate_view('],
    ['Context::announce', 'Context::announce', 'application.rs', 'pub fn announce('],
    ['Context::announce_urgent', 'Context::announce_urgent', 'application.rs', 'pub fn announce_urgent('],
    ['Announcement::Assertive', 'Announcement::Assertive', 'application.rs', 'Assertive(String)'],
    [
      'app.announcements',
      'testing::TestApp::announcements',
      'application/testing.rs',
      'pub fn announcements(',
    ],
    ['View::button_style', 'View::button_style', 'style.rs', 'pub fn button_style('],
    ['View::document_editor', 'View::document_editor', 'document.rs', 'pub fn document_editor('],
    ['Retained::selection', 'Retained::selection', 'lazy/selection.rs', "pub fn selection<'a>("],
    ['Context::after', 'Context::after', 'application.rs', 'pub fn after('],
    ['Context::share', 'Context::share', 'application/platform.rs', 'pub fn share('],
    ['Context.records', 'Context.records', 'application.rs', 'pub records:'],
    ['TestApp', 'testing::TestApp', 'application/testing.rs', 'pub struct TestApp<'],
    [
      'app.track_updates',
      'testing::TestApp::track_updates',
      'application/testing.rs',
      'pub fn track_updates(',
    ],
    ['app.view_update', 'testing::TestApp::view_update', 'application/testing.rs', 'pub fn view_update('],
    ['FormField::new', 'FormField::new', 'form.rs', 'pub fn new('],
    ['FieldPurpose::Email', 'FieldPurpose::Email', 'form.rs', 'Email,'],
    ['app.tap', 'testing::TestApp::tap', 'application/testing.rs', 'pub fn tap<'],
    ['app.control', 'testing::TestApp::control', 'application/testing.rs', 'pub fn control<'],
    ['app.controls', 'testing::TestApp::controls', 'application/testing.rs', 'pub fn controls('],
    ['Target::id', 'testing::Target::id', 'application/testing.rs', 'pub fn id('],
    ['ControlState', 'testing::ControlState', 'application/testing.rs', 'pub struct ControlState<'],
    ['Target::within', 'testing::Target::within', 'application/testing.rs', 'pub fn within('],
    [
      'sloy::application::testing::TestApp::reply_json',
      'testing::TestApp::reply_json',
      'application/testing.rs',
      'pub fn reply_json(',
    ],
    ['Application::loaded', 'Application::loaded', 'application.rs', 'fn loaded('],
    ['application::Action', 'Application::Action', 'application.rs', 'type Action:'],
    ['sloy::application::Frame', 'application::Frame', 'application.rs', 'pub struct Frame<'],
    ['sloy::application::Context::after', 'Context::after', 'application.rs', 'pub fn after('],
    ['sloy::app!', 'app!', 'application.rs', 'macro_rules! app'],
    ['routes!', 'routes!', 'routes.rs', 'macro_rules! routes'],
    ['colors::hig::BLUE', 'colors::hig::BLUE', 'colors.rs', 'pub const BLUE:'],
    ['ButtonStyle::Prominent', 'ButtonStyle::Prominent', 'style.rs', 'Prominent,'],
    ['ControlSize::Medium', 'ControlSize::Medium', 'style.rs', 'Medium,'],
  ]) {
    const [hit] = find(query).items
    assert.equal(hit?.symbol, symbol, query)
    assert.equal(hit.file, file)
    const line = readFileSync(join(root, hit.file), 'utf8').split('\n')[hit.line - 1]
    assert.ok(line.trim().startsWith(source), query + ' resolved to ' + line)
  }
})

test('signatures keep closures, generics, lifetimes, arrays and bounds without implementation bodies', () => {
  const signature = query => find(query).items[0].signature
  assert.equal(signature('View::button'), 'pub fn button(text: impl Into<String>, on: M) -> Self')
  assert.deepEqual(symbols('lazy_list'), ['View::lazy_list', 'Selection::lazy_list'])
  assert.equal(
    signature('lazy_list'),
    'pub fn lazy_list(title: impl Into<String>, row_height: impl Into<RowHeight>, count: usize, range: ListRange, on: M, row: impl FnMut(usize) -> Self) -> Self',
  )
  assert.equal(
    signature('Context::request_json'),
    "pub fn request_json<T: DeserializeOwned>(&mut self, key: impl Into<String>, request: Request, action: impl FnOnce(Result<T, HttpError>) -> A::Action + 'static)",
  )
  assert.match(
    signature('Navigation::stack'),
    /mut page: impl FnMut\(&T\) -> \(K, Page<M>\)\) -> Stack<M>$/,
  )
  assert.match(
    signature('Navigation::stack_indexed'),
    /mut page: impl FnMut\(usize, &T\) -> \(K, Page<M>\)\) -> Stack<M>$/,
  )
  for (const profile of ['full', 'stack', 'stack-images'])
    assert.equal(find('Navigation::stack_indexed', { profile }).total, 1)
  assert.equal(find('Navigation::stack_indexed', { profile: 'page' }).total, 0)
  assert.match(signature('View::mesh_gradient'), /colors: \[u32; 4\], animated: bool\) -> Self$/)
  assert.match(signature('State::set'), /where T: PartialEq$/)
  assert.match(signature('Application::view'), /^fn view\(&self\) -> Scene<Self::Action>$/)
  assert.match(signature('Retained::selection'), /-> Selection<'a>$/)
  assert.equal(signature('app!'), 'app!($model:ty)')
})

test('records leads from the context field to real write methods within the default limit', () => {
  const result = find('cx.records')
  assert.deepEqual(result, find('Context.records'))
  assert.deepEqual(result, find('Context::records'))
  const [field, put, remove] = result.items
  assert.equal(field.symbol, 'Context.records')
  assert.equal(field.signature, 'pub records: Changes<A::Record>')
  assert.equal(put.symbol, 'Changes::put')
  assert.equal(remove.symbol, 'Changes::remove')
  assert.equal(put.file, 'store.rs')
  assert.equal(remove.file, 'store.rs')
  assert.deepEqual([put, remove], [find('Changes::put').items[0], find('Changes::remove').items[0]])
  const records = symbols('records')
  assert.deepEqual(records.slice(0, 2), ['Records', 'Context.records'])
  assert.ok(records.includes(put.symbol) && records.includes(remove.symbol))
  assert.equal(new Set(records).size, records.length)
  assert.deepEqual(symbols('cx.records', { limit: 1 }), ['Context.records'])
  assert.deepEqual(symbols('cx.rec'), ['Context.records'])
  assert.deepEqual(symbols('cx.records.put'), ['Changes::put', 'Changes::put_in'])
  assert.deepEqual(find('cx.records.remove()').items[0], remove)
  assert.deepEqual(find('Context::records::put_in'), find('Changes::put_in'))
  assert.deepEqual(find('records.remove'), find('Changes::remove'))
  assert.deepEqual(find('cx.after'), find('Context::after'))
  assert.deepEqual(symbols('cx.records.unknown'), [])
  assert.deepEqual(symbols('Split.sidebar.new'), [])
  assert.deepEqual(symbols('Split.sidebar.searchable'), ['Page::searchable'])
  assert.equal(symbols('Page::overlay')[0], 'Page::overlay')
  assert.equal(symbols('Page.overlay')[0], 'Page.overlay')
})

test('app calls and TestApp paths use current test helper declarations', () => {
  const lines = readFileSync(join(root, 'application/testing.rs'), 'utf8').split('\n')
  let inTestApp = false
  const methods = lines.flatMap((line, index) => {
    if (/^impl/.test(line)) inTestApp = / TestApp<A> \{/.test(line)
    if (!inTestApp) return []
    const name = /^    pub fn (\w+)/.exec(line)?.[1]
    return name ? [[name, index + 1]] : []
  })
  const all = find('TestApp::', { limit: methods.length }).items
  assert.deepEqual(
    all.map(item => [item.symbol, item.line]),
    methods.map(([name, line]) => ['testing::TestApp::' + name, line]),
  )
  assert.ok(symbols('TestApp').includes('testing::TestApp::with_storage'))
  assert.ok(symbols('TestApp').includes('testing::TestApp::restart'))
  for (const method of [
    'action',
    'restart',
    'snapshot',
    'records',
    'reply_json',
    'tap',
    'submit',
    'fill',
    'set_checked',
  ]) {
    const canonical = find('testing::TestApp::' + method)
    assert.equal(canonical.items[0].symbol, 'testing::TestApp::' + method)
    assert.deepEqual(find('app.' + method + '()'), canonical)
    assert.deepEqual(find('TestApp.' + method), canonical)
  }
  assert.equal(symbols('App::update')[0], 'App::update')
})

test('profile filtering follows method and impl cfg plus capabilities of the selected host', () => {
  for (const profile of ['full', 'stack', 'stack-images', 'page']) {
    const full = profile === 'full'
    const data = profile !== 'page'
    const picture = full || profile === 'stack-images'
    for (const query of [
      'records',
      'cx.records',
      'cx.records.put',
      'cx.after',
      'app.action',
      'app.restart',
      'app.snapshot',
      'StorageSnapshot::open',
      'StorageSnapshot::put',
      'TestApp::with_storage',
    ]) {
      assert.equal(find(query, { profile }).total > 0, data, profile + ' ' + query)
    }
    for (const query of ['cx.share', 'cx.records.keep_files', 'app.reply_photo']) {
      assert.equal(find(query, { profile }).total > 0, full, profile + ' ' + query)
    }
    const check = (available, ...names) => {
      for (const name of names) {
        assert.equal(symbols(name, { profile }).includes(name), available, profile + ' ' + name)
      }
    }
    check(
      true,
      'View::button',
      'View::lazy_list',
      'View::text_editor',
      'Page::map',
      'Page::searchable',
      'Scene::theme',
      'Theme::material3',
    )
    check(
      data,
      'Stack::new',
      'Navigation::stack',
      'Scene::Stack',
      'ToolbarItem::new',
      'Page::toolbar',
      'Context::request_json',
      'Context::after',
      'Changes::put_in',
      'testing::TestApp::reply_json',
      'testing::TestApp::fill',
      'testing::TestApp::tap',
      'testing::Target::within',
    )
    check(picture, 'ImageFit::Contain', 'View::image')
    check(
      full,
      'Tabs::new',
      'FormField::new',
      'FormField::error',
      'FieldPurpose::Email',
      'testing::TestApp::field_error',
      'Tab::new',
      'Split',
      'Scene::Split',
      'Scene::sheet',
      'Alert::new',
      'DateMode',
      'View::date_picker',
      'View::mesh_gradient',
      'Glass::regular',
      'Glass::capsule',
      'View::glass_effect',
      'ToolbarItem::editor_command',
      'View::document_editor',
      'Context::share',
      'Context::pick_photo',
      'testing::TestApp::reply_photo',
    )
  }
})

test('stable bounded results exclude wire internals, private functions and hidden types', () => {
  const page = find('Page')
  assert.equal(page.items.length, 8)
  assert.ok(page.total > 8)
  assert.deepEqual(find('Page', { limit: 2 }), { total: page.total, items: page.items.slice(0, 2) })
  assert.equal(page.items[1].symbol, 'Page::new')
  assert.deepEqual(symbols('View::button', { limit: 1 }), ['View::button'])
  for (const name of [
    'Bridge',
    'Observation',
    'RowTuple',
    'View::keyed',
    'View::map_with',
    'Context::stage',
    'Context::commit',
    'testing::TestApp::finish',
    '.*',
  ]) {
    assert.deepEqual(find(name), { total: 0, items: [] }, name)
  }
})

test('the vendored source determines both signature and line, even after the first lookup', t => {
  const tmp = mkdtempSync(join(tmpdir(), 'sloy-agent-api-'))
  t.after(() => rmSync(tmp, { recursive: true, force: true }))
  const vendor = join(tmp, 'vendor/sloy/src')
  cpSync(root, vendor, { recursive: true })
  const lookup = () => find('View::button', { root: vendor }).items[0]
  const before = lookup()
  const file = join(vendor, before.file)
  const changed = readFileSync(file, 'utf8').replace('pub fn button(text:', 'pub fn button(label:')
  writeFileSync(file, '// Project-local SDK\r\n' + changed.replace(/\r?\n/g, '\r\n'))
  assert.deepEqual(lookup(), {
    ...before,
    line: before.line + 1,
    signature: before.signature.replace('text:', 'label:'),
  })
})

test('offset paginates ranked API and UI results without gaps or duplicates', () => {
  for (const [command, query, profile] of [
    ['api', 'View', 'full'],
    ['api', 'View', 'page'],
    ['api', 'Page', 'full'],
    ['ui', 'text', 'full'],
    ['ui', 'stack', 'page'],
    ['ui', 'navigation', 'full'],
    ['ui', 'navigation', 'stack'],
  ]) {
    const lookup = options =>
      command === 'api'
        ? lookupApi({ root, query, profile, ...options })
        : lookupUi({ root, query, profile, ...options })
    const full = lookup({ limit: 1000 })
    assert(full.total > 0, command + ' ' + query)
    const limit = 3
    const first = lookup({ limit })
    assert.deepEqual(lookup({ limit, offset: 0 }), first)
    const seen = []
    for (let offset = 0; offset < full.total; offset += limit) {
      const page = lookup({ limit, offset })
      assert.equal(page.total, full.total)
      assert.deepEqual(page.items, full.items.slice(offset, offset + limit))
      seen.push(...page.items.map(item => item.symbol))
    }
    assert.deepEqual(
      seen,
      full.items.map(item => item.symbol),
    )
    assert.equal(new Set(seen).size, seen.length)
    const beyond = lookup({ limit, offset: full.total + 10 })
    assert.equal(beyond.total, full.total)
    assert.deepEqual(beyond.items, [])
    assert.deepEqual(
      { unavailable: beyond.unavailable, alternative: beyond.alternative },
      { unavailable: first.unavailable, alternative: first.alternative },
    )
  }
})

test('reject empty queries, invalid limits and unsupported profiles before reading the SDK', () => {
  for (const query of ['', '  ', null, 42, 'sloy::']) assert.throws(() => find(query), TypeError)
  for (const limit of [0, -1, 1.3, NaN, '5']) assert.throws(() => find('View', { limit }), RangeError)
  for (const offset of [-1, 1.3, NaN, '5', Number.MAX_SAFE_INTEGER + 1])
    assert.throws(() => find('View', { offset }), RangeError)
  for (const offset of [-1, 1.5, NaN, '1', Number.MAX_SAFE_INTEGER + 1])
    assert.throws(() => lookupUi({ root, query: 'View', offset }), RangeError)
  assert.throws(() => lookupUi({ root, offset: 1 }), RangeError)
  assert.throws(() => find('Page', { profile: 'other' }), RangeError)
  assert.throws(() => find('Page', { root: './src' }), TypeError)
})

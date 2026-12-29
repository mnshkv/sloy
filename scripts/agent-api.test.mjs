import { test } from 'node:test'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { lookupApi } from '../templates/app/agent-api.mjs'
import { lookupUi, suggestUi } from '../templates/app/agent-ui.mjs'

const root = resolve(import.meta.dirname, '../crates/sloy/src')
const find = (query, options) => lookupApi({ root, query, ...options })
const symbols = (query, options) => find(query, options).items.map(item => item.symbol)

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
  const compact = lookupUi({ root, query: 'UIKit.UITextField', profile: 'page' })
  assert.equal(compact.unavailable.symbol, 'FormField::new')
  assert.equal(compact.alternative.symbol, 'View::field')
  assert.equal(
    lookupUi({ root, query: 'Figma.Header', profile: 'page' }).alternative.symbol,
    'View::section',
  )
})

test('actions are full-profile commands with typed receivers and stable TestApp selectors', () => {
  const group = lookupUi({ root, query: 'contextMenu' }).items[0]
  assert.equal(group.kind, 'modifier')
  assert.match(group.test.example, /Target::action_in\("trip", "pin"\)/)
  assert.equal(lookupUi({ root, query: 'toolbar' }).items[0].exampleType, 'Page<String>')
  assert.match(lookupUi({ root, query: 'toolbar' }).items[0].test.example, /Target::toolbar_action/)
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
    examples.push('}')
    if (profile === 'page') assert.equal(cases.length, 0)
    else {
      assert(cases.length >= (profile === 'full' ? 20 : 9))
      examples.push(exercise(cases))
    }
    if (profile === 'full') {
      const guide = readFileSync(resolve(root, '../../../docs/COMPONENTS.md'), 'utf8')
      const snippets = [...guide.matchAll(/\x60{3}rust\n(use sloy[^]*?)\n\x60{3}/g)]
      assert(snippets.length >= 6)
      for (const [index, snippet] of snippets.entries()) {
        examples.push('#[allow(dead_code)] mod guide_' + index + ' {', snippet[1], '}')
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
    ['View::swipe_actions', 'View::swipe_actions', 'actions.rs', 'pub fn swipe_actions('],
    ['Page', 'Page', 'view.rs', 'pub struct Page<M>'],
    ['.padding()', 'View::padding', 'layout.rs', 'pub fn padding('],
    ['PAGE::MAP', 'Page::map', 'map.rs', 'pub fn map<N>'],
    ['View::component_with', 'View::component_with', 'state.rs', 'pub fn component_with('],
    ['View::button_style', 'View::button_style', 'style.rs', 'pub fn button_style('],
    ['View::document_editor', 'View::document_editor', 'document.rs', 'pub fn document_editor('],
    ['Retained::selection', 'Retained::selection', 'lazy/selection.rs', "pub fn selection<'a>("],
    ['Context::after', 'Context::after', 'application.rs', 'pub fn after('],
    ['Context::share', 'Context::share', 'application/platform.rs', 'pub fn share('],
    ['Context.records', 'Context.records', 'application.rs', 'pub records:'],
    ['TestApp', 'testing::TestApp', 'application/testing.rs', 'pub struct TestApp<'],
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

test('reject empty queries, invalid limits and unsupported profiles before reading the SDK', () => {
  for (const query of ['', '  ', null, 42, 'sloy::']) assert.throws(() => find(query), TypeError)
  for (const limit of [0, -1, 1.3, NaN, '5']) assert.throws(() => find('View', { limit }), RangeError)
  assert.throws(() => find('Page', { profile: 'other' }), RangeError)
  assert.throws(() => find('Page', { root: './src' }), TypeError)
})

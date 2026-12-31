// Project-side CLI. Also runs from the SDK before an app exists.
// Context and API discovery work without packages, builds, or network access.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

const glassSymbol = /^(?:Glass(?:$|::)|TabBar::selection_glass$|View::(?:glass_effect|mesh_gradient)$)/
const conversationSymbol =
  /^(?:(?:ListAnchor|GrowingEditor|TextReplacement|PastedFile|TextRun|ControlLabel|MenuPanel|TabBar)(?:$|::|\.)|ListRange::anchored$|View::(?:anchored_list|rich_text|push_to_end|list_style|content_row|content_button|anchored_menu)$|Page::(?:bottom_bar|inline_title)$|Tabs::bottom_bar$|Tab::indicator$|Symbol::asset$)/

export const starterInfo = {
  app: [
    'Application',
    'mountApplication',
    'Несколько экранов, свои действия и данные. Есть генератор модулей.',
  ],
  conversation: [
    'Application',
    'mountApplication',
    'Две колонки, 10 000 местных записей, черновик и меню по удержанию.',
  ],
  tabs: ['Application', 'mountApplication', 'Вкладки с независимой навигацией, HTTP и записями.'],
  minimal: ['UiApp + LocalState', 'mountLocal', 'Один экран с локальным состоянием.'],
  stack: ['UiApp + LocalState', 'mountLocal', 'Список и карточка с локальным состоянием.'],
  split: ['UiApp + LocalState', 'mountLocal', 'Список и детали в соседних колонках.'],
  notes: ['UiApp + RecordState', 'mountRecords', 'Редактор документов, записи и отдельные коллекции.'],
}
const profiles = ['full', 'page', 'stack', 'stack-images']
export const launchModes = {
  web: 'Прямая ссылка без установки.',
  embedded: 'Миниапп внутри WebView. Для локальной проверки есть dev:mock.',
  pwa: 'Установка из браузера, запуск с главного экрана, офлайн-обновления.',
}
const usage =
  'agent context | agent ui [поиск] [--kind view|modifier] [--limit 8] [--offset 0] | agent api <символ> [--limit 8] [--offset 0] | agent check | agent test [фильтр] | agent verify | agent replay <сценарий.json> [--public]. Добавьте --json для автоматизации.'

export const failure = (code, message, hint) => Object.assign(new Error(message), { code, hint })
export function printFailure(command, error, json) {
  const { code = 'INVALID_ARGUMENTS', message, hint } = error
  if (json)
    console.log(JSON.stringify({ schemaVersion: 1, ok: false, command, error: { code, message, hint } }))
  else console.error('Sloy · ' + message + (hint ? '\n' + hint : ''))
  process.exitCode = 1
}

function sdkContext({ version, themes }) {
  return {
    scope: 'sdk',
    version,
    defaults: { new: 'app', create: 'stack', target: 'pwa', theme: 'hig' },
    templates: Object.entries(starterInfo).map(([template, [model, mount, purpose]]) => ({
      template,
      model,
      mount,
      purpose,
      ...(template === 'stack' || template === 'minimal'
        ? { compact: template === 'stack' ? 'stack' : 'page' }
        : {}),
    })),
    targets: launchModes,
    themes,
    commands: {
      ui: ['node', 'scripts/sloy.mjs', 'agent', 'ui', '--json'],
      upgrade: ['node', 'scripts/sloy.mjs', 'upgrade', '<directory>', '--dry-run', '--json'],
    },
    constraints: [
      '--compact несовместим с --shaders.',
      'add screen, add component и add modifier доступны в app.',
    ],
    example: ['node', 'scripts/sloy.mjs', 'new', 'MyApp', '--target', 'web', '--json'],
    next: 'В созданном проекте прочитайте AGENTS.md и выполните node agent.mjs context --json.',
  }
}

function projectConfig(directory) {
  const file = join(directory, 'package.json')
  if (!existsSync(file)) return
  let manifest
  try {
    manifest = JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    throw failure('INVALID_MANIFEST', 'Исправьте JSON в package.json.')
  }
  if (!Object.hasOwn(manifest ?? {}, 'sloy')) return
  const config = manifest.sloy
  if (
    !config ||
    typeof config.template !== 'string' ||
    typeof config.version !== 'string' ||
    (config.target !== undefined && typeof config.target !== 'string') ||
    !Object.hasOwn(starterInfo, config.template) ||
    !Object.hasOwn(launchModes, config.target ?? 'pwa')
  )
    throw failure('INVALID_PROJECT', 'Проверьте sloy.template и sloy.target в package.json.')
  return config
}

// Only inspect the static entry point of generated projects. Never report
// storage keys, environment variables, arbitrary source text or package scripts.
function projectContext(directory, config, sdk) {
  const { template, target = 'pwa', theme = 'hig', compact = false, version } = config
  const [, defaultMount] = starterInfo[template]
  const entry = join(directory, 'main.ts')
  const source = existsSync(entry) ? readFileSync(entry, 'utf8') : ''
  // Prefer the mount import over unrelated @sloy/ui utilities or a
  // commented example. The template is only a fallback after customization.
  const ui = source.match(
    /^\s*import\s*\{[^}]*?\b(mountLocal|mountApplication|mountRecords)\b[^}]*\}\s*from\s*['"]@sloy\/ui(?:\/(stack-images|stack|page))?['"]/m,
  )
  const profile = ui ? (ui[2] ?? 'full') : compact ? (template === 'stack' ? 'stack' : 'page') : 'full'
  const mount = ui?.[1] ?? defaultMount
  const model = Object.values(starterInfo).find(([, host]) => host === mount)[0]
  const storage = mount === 'mountLocal' ? 'localStorage' : 'IndexedDB'
  const files = {
    'src/lib.rs': 'Состояние, действия, обновление модели и экспорт Rust.',
    'src/screens/mod.rs': 'Реестр маршрутов sloy::routes!.',
    'src/screens/home.rs': 'Стартовая страница и ссылки на экраны.',
    'src/components/mod.rs': 'Регистрация компонентов.',
    'src/screens.rs': 'Представления и навигация.',
    'src/settings.rs': 'Настройки.',
    'src/library.rs': 'Операции над документами.',
    'docs/records.md': 'Запись, удаление и тест перезапуска через TestApp.',
    'docs/replay.md': 'Сверка точечных обновлений с полным экраном на собранном Wasm.',
    'docs/replay.json': 'Сценарий replay для исходного шаблона.',
    'docs/migration.md': 'Проверка чтения прежних данных через StorageSnapshot и TestApp::snapshot.',
    'docs/forms.md': 'Адаптивная форма, фокус после ошибки и проверка по подписям и test_id через TestApp.',
    'docs/actions.md':
      'ActionItem, свайпы, контекстное меню, сочетания клавиш и тест через Target::action_in.',
    'docs/refresh.md': 'Обновление списка, request_json, ответ, ошибка и повтор в TestApp.',
    'docs/selection.md': 'MultiSelection, check_row, выбор при фильтрации и групповые действия.',
    'docs/reactivity.md':
      'TRACK_VIEW, Application::region, Application::search_region, Application::select_value, Application::select_region, State, View::select и проверка через TestApp::track_updates.',
    'docs/local-state.md':
      'UiApp::TRACK_VIEW, области, селекторы и сохранение через LocalState или RecordState.',
    'docs/glass.md': 'Жидкое стекло, градиент, настройка шейдеров и проверка действий.',
    'docs/conversation.md': 'История по ключам, ввод над клавиатурой и меню записи с реакциями.',
    'src/tests.rs': 'Сценарии модели.',
    'theme.css': 'Токены оформления и стили представлений.',
    'main.ts': 'Подключение хоста, Wasm и ключа данных.',
    'mock-host.ts': 'Локальная имитация WebView.',
    'index.html': 'Тема и точка входа.',
    'Cargo.toml': 'Зависимости и возможности Rust.',
    'package.json': 'Параметры Sloy и команды.',
  }
  const modules = []
  for (const group of ['screens', 'components']) {
    const path = 'src/' + group
    if (!existsSync(join(directory, path))) continue
    for (const file of readdirSync(join(directory, path), { withFileTypes: true })) {
      if (file.isFile() && file.name !== 'mod.rs' && /^[a-zA-Z_][a-zA-Z0-9_]*\.rs$/.test(file.name))
        modules.push(path + '/' + file.name)
    }
  }
  const add = template === 'app' && existsSync(join(directory, 'add.mjs'))
  // Alpha 2 and other older projects can use the CLI in a neighboring SDK
  // without replacing their own code, dependencies, instructions or scripts.
  const external = sdk && !existsSync(join(directory, 'agent.mjs'))
  const cli = external ? join(sdk.root, 'scripts/sloy.mjs') : undefined
  const agent = external ? ['node', cli, 'agent'] : ['node', 'agent.mjs']
  const runner =
    sdk && !existsSync(join(directory, 'agent-test.mjs'))
      ? ['node', join(sdk.root, 'scripts/sloy.mjs'), 'agent']
      : agent
  const uiRunner =
    sdk && !existsSync(join(directory, 'agent-ui.mjs'))
      ? ['node', join(sdk.root, 'scripts/sloy.mjs'), 'agent']
      : agent
  const generator = external ? ['node', cli, 'add'] : ['node', 'add.mjs']
  return {
    scope: 'project',
    version,
    project: { template, target, theme, profile, model, mount, storage, shaders: !!config.shaders },
    files: Object.fromEntries(Object.entries(files).filter(([path]) => existsSync(join(directory, path)))),
    modules: modules.sort().slice(0, 40),
    ...(modules.length > 40 && { modulesOmitted: modules.length - 40 }),
    commands: {
      setup: ['npm', 'ci'],
      api: [...agent, 'api', 'View::button', '--json'],
      ui: [...uiRunner, 'ui', '--json'],
      ...(add && {
        screen: [...generator, 'screen', 'profile', '--dry-run', '--json'],
        component: [...generator, 'component', 'profile_card', '--dry-run', '--json'],
        ...(existsSync(join(directory, 'agent-ui.mjs')) && {
          modifier: [...generator, 'modifier', 'subtitle', '--dry-run', '--json'],
        }),
      }),
      check: [...agent, 'check', '--json'],
      test: ['npm', 'test'],
      testJson: [...runner, 'test', '--json'],
      ...(existsSync(join(directory, 'agent-verify.mjs')) && { verify: [...agent, 'verify', '--json'] }),
      ...(existsSync(join(directory, 'agent-replay.mjs')) && {
        replay: [...agent, 'replay', 'docs/replay.json', '--json'],
        wasm: ['node', 'build.mjs', 'wasm'],
        replayWasm: [...agent, 'replay', 'docs/replay.json', '--public', '--json'],
      }),
      build: ['npm', 'run', 'build'],
      dev: ['npm', 'run', target === 'embedded' ? 'dev:mock' : 'dev'],
    },
    guidance: [
      launchModes[target],
      ...(template === 'conversation'
        ? [
            'В исходном шаблоне переписки сообщения и черновики живут в памяти. Для сохранения после перезапуска подключите записи из docs/records.md и проверьте восстановление.',
          ]
        : []),
      'Сохраните ключ в main.ts и схему данных при обновлении.',
      'Код приложения размещайте в src/. Согласованную пару vendor/sloy и vendor/ui обновляйте вместе.',
    ],
  }
}

export async function runAgent(args, sdk, directory = process.cwd()) {
  const json = args.includes('--json')
  let command = 'context'
  try {
    if (args.length === 1 && ['--help', '-h', 'help'].includes(args[0])) return console.log(usage)
    let parsed
    try {
      parsed = parseArgs({
        args,
        allowPositionals: true,
        options: {
          json: { type: 'boolean' },
          public: { type: 'boolean' },
          profile: { type: 'string' },
          kind: { type: 'string' },
          limit: { type: 'string' },
          offset: { type: 'string' },
        },
      })
    } catch {
      command =
        args.find(arg => ['context', 'api', 'ui', 'check', 'test', 'verify', 'replay'].includes(arg)) ??
        command
      throw failure('INVALID_ARGUMENTS', usage)
    }
    const { values, positionals } = parsed
    command = positionals[0] ?? 'context'
    if (
      !['context', 'api', 'ui', 'check', 'test', 'verify', 'replay'].includes(command) ||
      (values.public !== undefined && command !== 'replay') ||
      (values.kind !== undefined && (command !== 'ui' || !['view', 'modifier'].includes(values.kind))) ||
      (values.offset !== undefined && !['api', 'ui'].includes(command)) ||
      (command === 'api' || command === 'ui'
        ? positionals.length > 2 ||
          (positionals.length < 2 &&
            (command === 'api' || values.limit !== undefined || values.offset !== undefined))
        : (command === 'replay'
            ? positionals.length !== 2 || !positionals[1].trim()
            : positionals.length > (command === 'test' ? 2 : 1)) ||
          values.profile !== undefined ||
          values.limit !== undefined)
    )
      throw failure('INVALID_ARGUMENTS', usage)
    const config = projectConfig(directory)
    const projectCheck = ['check', 'test', 'verify', 'replay'].includes(command)
    if (!config && (!sdk || projectCheck))
      throw failure('NOT_SLOY_PROJECT', 'Запустите команду из каталога приложения Sloy.')
    const context = config ? projectContext(directory, config, sdk) : sdkContext(sdk)
    let result = { schemaVersion: 1, ok: true, command, version: context.version, scope: context.scope }
    if (command === 'context') {
      result = { ...result, ...context }
      if (!config && sdk.upgradeVersions) {
        const releases = sdk.upgradeVersions()
        result.upgrade = {
          from: releases.filter(v => v !== sdk.version),
          sameVersion: releases.includes(sdk.version),
        }
      }
    }
    if (command === 'api' || command === 'ui') {
      const query = positionals[1]?.trim() ?? ''
      const profile = values.profile ?? context.project?.profile ?? 'full'
      if (
        (positionals.length === 2 && !query) ||
        query.length > 100 ||
        /[\x00-\x1f]/.test(query) ||
        !/^(?:[1-9]|1\d|20)$/.test(values.limit ?? '8') ||
        (values.offset !== undefined &&
          (!/^(?:0|[1-9]\d*)$/.test(values.offset) || !Number.isSafeInteger(Number(values.offset)))) ||
        !profiles.includes(profile)
      )
        throw failure(
          'INVALID_ARGUMENTS',
          'Укажите символ, --limit от 1 до 20, --offset от 0 и допустимый профиль ' +
            profiles.join('|') +
            '.',
        )
      if (config && values.profile && values.profile !== context.project.profile)
        throw failure(
          'PROFILE_MISMATCH',
          'В проекте поиск ограничен профилем ' + context.project.profile + '.',
        )
      const dir = config ? directory : sdk.root
      const base = config ? 'vendor/sloy/src' : 'crates/sloy/src'
      const root = join(dir, base)
      if (!existsSync(join(root, 'lib.rs')))
        throw failure('API_SOURCE_MISSING', 'Нет исходников ' + base + '.')
      const limit = Number(values.limit ?? 8)
      const offset = values.offset === undefined ? 0 : Number(values.offset)
      const locate = item => ({ ...item, file: base + '/' + item.file })
      if (command === 'ui') {
        const { lookupUi } = await import('./agent-ui.mjs')
        const matches = lookupUi({
          root,
          profile,
          query,
          limit,
          offset,
          kind: values.kind,
          application: !config || context.project.mount === 'mountApplication',
        })
        result = { ...result, profile, query, kind: values.kind, ...matches }
        if (matches.items) {
          result.items = matches.items.map(locate)
          if (offset + result.items.length < matches.total) result.nextOffset = offset + result.items.length
          if (profile === 'full' && result.items.length === 1) {
            const symbol = result.items[0].symbol
            if (symbol === 'View::refreshable' && context.files?.['docs/refresh.md'])
              result.example = 'docs/refresh.md'
            if (symbol === 'View::check_row' && context.files?.['docs/selection.md'])
              result.example = 'docs/selection.md'
            if (glassSymbol.test(symbol) && context.files?.['docs/glass.md'])
              result.example = 'docs/glass.md'
            else if (conversationSymbol.test(symbol) && context.files?.['docs/conversation.md'])
              result.example = 'docs/conversation.md'
            if (
              /^(?:ActionItem::|Shortcut::|View::(?:context_menu|swipe_actions|snackbar)$)/.test(symbol) &&
              context.files?.['docs/actions.md']
            )
              result.example = 'docs/actions.md'
          }
          if (matches.alternative) result.alternative = locate(matches.alternative)
          if (result.items.length || matches.alternative) {
            const types = new Set(result.items.map(item => item.exampleType ?? 'View<String>'))
            const type = types.size === 1 ? [...types][0] : undefined
            result.exampleContext = { imports: 'use sloy::prelude::*;', type: type || 'View<String>' }
            if (result.items.some(item => item.test) || matches.alternative?.test)
              result.exampleContext.test = 'let mut app = sloy::testing::TestApp::<Model>::start()?;'
          }
          if (matches.unavailable) {
            result.hint =
              matches.unavailable.symbol +
              ' доступен в профилях ' +
              matches.unavailable.profiles.join(', ') +
              '.'
          } else if (!matches.total)
            result.hint = 'Проверьте имя через agent ui без запроса или используйте agent api.'
        }
      } else {
        const { lookupApi } = await import('./agent-api.mjs')
        const { total, items } = lookupApi({ root, query, profile, limit, offset })
        result = { ...result, profile, query, total, items: items.map(locate) }
        if (offset + items.length < total) result.nextOffset = offset + items.length
        if (total === 1 && items[0]?.symbol === 'bindings!') {
          const application = context.project?.mount === 'mountApplication'
          const both = !context.project?.mount && profile === 'full'
          const kind = application || both ? 'update' : 'handle'
          result.hint = both
            ? 'Для impl Application используйте update, для impl UiApp — handle. Пример bindings! { update; Action::Name => name, }. Формы update => on_event; и handle => on_event; передают остальные события. Метод on_event объявите в отдельном impl модели.'
            : 'Для impl ' +
              (application ? 'Application' : 'UiApp') +
              ' используйте bindings! { ' +
              kind +
              '; Action::Name => name, } или форму ' +
              kind +
              ' => on_event; для необработанных событий. Метод on_event объявите в отдельном impl модели.'
        }
        if (
          context.files?.['docs/records.md'] &&
          /records|changes|application::start|restart|with_storage/i.test(query)
        )
          result.example = 'docs/records.md'
        if (
          context.files?.['docs/migration.md'] &&
          total &&
          /StorageSnapshot|(?:^|::|\.)snapshot\b/i.test(query)
        )
          result.example = 'docs/migration.md'
        if (
          context.files?.['docs/forms.md'] &&
          context.project.profile === 'full' &&
          total &&
          /FormField|FieldPurpose|SubmitLabel|ControlState|Target::id|(?:^|::|\.)(?:tap|fill|submit|choose|controls?|field_error|set_checked|within|test_id|request_focus|adaptive_stack|switch_row)\b/i.test(
            query,
          )
        )
          result.example = 'docs/forms.md'
        if (
          context.files?.['docs/actions.md'] &&
          profile === 'full' &&
          total &&
          /ActionItem|ActionInfo|Shortcut|SwipeEdge|Target::(?:toolbar_)?action|context_menu|swipe_actions|snackbar/i.test(
            query,
          )
        )
          result.example = 'docs/actions.md'
        if (
          context.files?.['docs/refresh.md'] &&
          profile === 'full' &&
          total &&
          /refreshable|request_json|reply_json/i.test(query)
        )
          result.example = 'docs/refresh.md'
        if (
          context.files?.['docs/selection.md'] &&
          profile === 'full' &&
          total &&
          /MultiSelection|CheckState|check_row|indeterminate/i.test(query)
        )
          result.example = 'docs/selection.md'
        if (
          profile === 'full' &&
          context.files?.['docs/conversation.md'] &&
          conversationSymbol.test(items[0]?.symbol)
        )
          result.example = 'docs/conversation.md'
        if (profile === 'full' && context.files?.['docs/glass.md'] && glassSymbol.test(items[0]?.symbol))
          result.example = 'docs/glass.md'
        if (!total) result.hint = 'Уточните имя, проверьте профиль и исходники в ' + base + '.'
      }
      if (
        profile === 'full' &&
        context.files?.['docs/reactivity.md'] &&
        /^(?:bindings!|(?:State|Binding|Announcement)(?:$|::)|View::(?:component|component_with|select(?:_with)?)$|Application::(?:TRACK_VIEW|region|search_region|select_region|select_value)$|Context::(?:invalidate_view|announce|announce_urgent)$|testing::(?:ViewUpdate|TestApp::(?:track_updates|view_update|announcements))$)/.test(
          result.items?.[0]?.symbol,
        )
      )
        result.example = 'docs/reactivity.md'
      if (
        context.files?.['docs/local-state.md'] &&
        /^(?:bindings!|UiApp::(?:TRACK_VIEW|region|search_region|select_region|select_value)$|State(?:$|::)|Binding(?:$|::)|LocalState::snapshot(?:_version)?$|View::(?:component|component_with|select(?:_with)?)$)/.test(
          result.items?.[0]?.symbol,
        )
      )
        result.example = 'docs/local-state.md'
    }
    if (projectCheck) {
      const testFilter = command === 'test' ? (positionals[1]?.trim() ?? '') : undefined
      if (
        testFilter !== undefined &&
        positionals.length === 2 &&
        (!testFilter || testFilter.length > 160 || /^-|[\x00-\x1f]/.test(testFilter))
      )
        throw failure('INVALID_ARGUMENTS', 'Укажите часть имени теста длиной до 160 символов.')
      if (command === 'replay') {
        if (!context.commands.replay || (sdk && sdk.version !== context.version))
          throw failure(
            'SLOY_REPLAY_UNAVAILABLE',
            'Используйте agent.mjs из проекта с поддержкой replay или SDK той же версии.',
          )
        const { replayProject } = await import('./agent-replay.mjs')
        result = {
          ...result,
          ...(await replayProject(directory, positionals[1], context.version, {
            sdkRoot: sdk?.root,
            fromPublic: values.public,
          })),
        }
      } else if (command === 'verify') {
        if (!context.commands.verify)
          throw failure(
            'SLOY_VERIFY_UNAVAILABLE',
            'Обновите приложение из SDK или выполните check, test и npm run build отдельно.',
          )
        const { verifyProject } = await import('./agent-verify.mjs')
        const npmCommand = sdk?.npmCommand ?? (await import('./agent-npm.mjs')).npmCommand
        result = { ...result, ...(await verifyProject(directory, context.project.target, npmCommand)) }
      } else {
        const { checkProject } = await import('./agent-check.mjs')
        result = { ...result, ...(await checkProject(directory, { testFilter })) }
      }
      if (result.diagnostics.some(d => d.code === 'E0599')) {
        const { suggestUi } = await import('./agent-ui.mjs')
        try {
          suggestUi(join(directory, 'vendor/sloy/src'), context.project.profile, result.diagnostics)
        } catch (error) {
          // A partial or older vendor tree must not mask the compiler error.
          if (!['ENOENT', 'ENOTDIR', 'EACCES'].includes(error.code)) throw error
        }
      }
    }
    if (!result.ok) process.exitCode = 1
    if (json) console.log(JSON.stringify(result))
    else if (command === 'ui') {
      if (!result.query) {
        console.log('Профиль ' + result.profile)
        if (result.views.length) console.log('Представления\n' + result.views.join(', '))
        if (result.modifiers.length) console.log('Модификаторы\n' + result.modifiers.join(', '))
      }
      if (result.hint) console.log(result.hint)
      const show = item => {
        console.log(item.symbol + ' · ' + item.file + ':' + item.line + '\n' + item.signature)
        if (item.example)
          console.log('let view: ' + (item.exampleType ?? 'View<String>') + ' = ' + item.example + ';')
        if (item.test) console.log(item.test.symbol + ' · ' + item.test.example)
      }
      if (result.exampleContext) console.log(result.exampleContext.imports)
      if (result.alternative) show(result.alternative)
      for (const item of result.items ?? []) show(item)
      if (result.nextOffset !== undefined) console.log('Продолжение · --offset ' + result.nextOffset)
      if (result.example) console.log('Пример проекта · ' + result.example)
    } else if (command === 'api') {
      for (const item of result.items)
        console.log(item.symbol + ' · ' + item.file + ':' + item.line + '\n' + item.signature)
      if (result.nextOffset !== undefined) console.log('Продолжение · --offset ' + result.nextOffset)
      if (result.example) console.log('Пример проекта · ' + result.example)
      if (result.hint) console.log(result.hint)
    } else if (projectCheck) {
      for (const check of result.checks) console.log((check.ok ? '✓ ' : '× ') + check.name)
      if (result.replay) console.log(`Проверено шагов ${result.replay.checked} из ${result.replay.steps}.`)
      if (result.artifacts)
        console.log(
          'Сборка ' +
            result.artifacts.target +
            ' · ' +
            result.artifacts.entry +
            ' · ' +
            result.artifacts.wasm +
            (result.artifacts.buildId ? ' · ' + result.artifacts.buildId : ''),
        )
      if (result.tests) {
        const { passed, failed, ignored, filteredOut } = result.tests
        console.log(`Прошли ${passed}, упали ${failed}, пропущены ${ignored}, вне фильтра ${filteredOut}.`)
      }
      for (const diag of result.diagnostics)
        console.log(
          (diag.test ? diag.test + ' · ' : '') +
            (diag.step ? 'Шаг ' + diag.step + ' ·' : '') +
            [diag.file, diag.line, diag.column].filter(Boolean).join(':') +
            ' ' +
            diag.code +
            ' ' +
            diag.message +
            (diag.hint ? '\n' + diag.hint : '') +
            (diag.ui
              ? '\nSloy · ' +
                diag.ui.symbol +
                ' · ' +
                diag.ui.file +
                ':' +
                diag.ui.line +
                '\n' +
                diag.ui.example
              : ''),
        )
    } else console.log(JSON.stringify(result, null, 2))
  } catch (error) {
    printFailure(command, error, json)
  }
}
if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename)
  await runAgent(process.argv.slice(2))

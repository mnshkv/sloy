import {
  existsSync,
  cpSync,
  lstatSync,
  statSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createHash } from 'node:crypto'
import { basename, dirname, resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { failure, starterInfo } from '../templates/app/agent.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const read = file => readFileSync(join(root, file), 'utf8')
export const version = JSON.parse(read('package.json')).version
export const targets = ['pwa', 'web', 'embedded']
export const templates = Object.keys(starterInfo)
const compactHosts = new Map([
  ['minimal', '@sloy/ui/page'],
  ['stack', '@sloy/ui/stack'],
])
// Check the same entry points and shared styles in doctor and both npm packages.
export const uiFiles = [
  'LICENSE',
  'index.js',
  'index.d.ts',
  'host.js',
  'host.d.ts',
  'host-channel.js',
  'host-channel.d.ts',
  'session.js',
  'session.d.ts',
  'back.js',
  'back.d.ts',
  'storage-notice.js',
  'storage-notice.d.ts',
  'storage-failure.js',
  'storage-failure.d.ts',
  'local-lock.js',
  'local-lock.d.ts',
  'form-field.js',
  'form-field.d.ts',
  'text-composition.js',
  'text-composition.d.ts',
  'list-row.js',
  'list-row.d.ts',
  'section-index.js',
  'section-index.d.ts',
  'accessory.js',
  'accessory.d.ts',
  'accessory.css',
  'calendar.js',
  'calendar.d.ts',
  'calendar.css',
  'color-panel.js',
  'color-panel.d.ts',
  'color-panel.css',
  'popover.js',
  'popover.d.ts',
  'popover.css',
  'scroll-edges.js',
  'scroll-edges.d.ts',
  'scroll-edges.css',
  'keyboard-bar.js',
  'keyboard-bar.d.ts',
  'actions.js',
  'actions.d.ts',
  'actions.css',
  'action-menu.js',
  'action-menu.d.ts',
  'edit-menu.js',
  'edit-menu.d.ts',
  'menu-panel.js',
  'menu-panel.d.ts',
  'menu-content.js',
  'menu-content.d.ts',
  'action-swipe.js',
  'action-swipe.d.ts',
  'refreshable.js',
  'refreshable.d.ts',
  'reading.js',
  'reading.d.ts',
  'growing-editor.js',
  'growing-editor.d.ts',
  'glass.css',
  'glass.js',
  'glass.d.ts',
  'shaders.js',
  'shaders.d.ts',
  'shader-common.js',
  'shader-common.d.ts',
  'glass-optics.js',
  'glass-optics.d.ts',
  'glass-program.js',
  'glass-program.d.ts',
  'glass-shader.js',
  'glass-shader.d.ts',
  'rich-text.js',
  'rich-text.d.ts',
  'shortcuts.js',
  'shortcuts.d.ts',
  'base.css',
  'scenes.css',
  'core.css',
  'scene-basic.css',
  'layout-basic.css',
  'basic.js',
  'basic.d.ts',
  'controls-extended.js',
  'controls-extended.d.ts',
  'extended.js',
  'extended.d.ts',
  'kinds.js',
  'kinds.d.ts',
  'layout-patches.js',
  'layout-patches.d.ts',
  'lazy-full.js',
  'lazy-full.d.ts',
  'lazy-page.js',
  'lazy-page.d.ts',
  'lazy-plan.js',
  'lazy-plan.d.ts',
  'lazy-scene.js',
  'lazy-scene.d.ts',
  'lazy-stack.js',
  'lazy-stack.d.ts',
  'mount.js',
  'mount.d.ts',
  'page-core.js',
  'page-core.d.ts',
  'page-features.js',
  'page-features.d.ts',
  'stack-scene.js',
  'stack-scene.d.ts',
  'styles.js',
  'styles.d.ts',
  'view-basic.js',
  'view-basic.d.ts',
  'view-full.js',
  'view-full.d.ts',
  'layout.d.ts',
  'layout.js',
  'style.d.ts',
  'style.js',
  'controls.d.ts',
  'controls.js',
  'view.d.ts',
  'view.js',
  'dialogs.css',
  'sheet-host.js',
  'sheet-host.d.ts',
  'page.js',
  'page.d.ts',
  'page.css',
  'page-themes.css',
  'stack.js',
  'stack.d.ts',
  'stack-images.js',
  'stack-images.d.ts',
  'stack-images.css',
  'stack-types.d.ts',
  'pictures.css',
  'announcements.js',
  'announcements.d.ts',
  'effects.js',
  'effects.d.ts',
  'stack.css',
  'stack-themes.css',
  'toolbar.css',
  'stack-layout.css',
  'page-toolbar.css',
  'popup.css',
  'tool-surface.css',
  'scene-tools.css',
  'foundation.css',
  'scene.css',
  'layout.css',
  'install.css',
  'themes.css',
  'sheet-themes.css',
  'offline.mjs',
  'offline.d.mts',
  'pwa-retry.js',
  'pwa-retry.d.ts',
  'worker.js',
]
const colors = { hig: '#f2f2f7', material3: '#fef7ff' }
export const themes = Object.keys(colors)

// Standalone crates must keep their license even when moved out of the SDK.
export function localizeCrateLicense(directory) {
  const manifest = join(directory, 'Cargo.toml')
  const cargo = readFileSync(manifest, 'utf8')
  writeFileSync(manifest, cargo.replace('license-file = "../../LICENSE"', 'license-file = "LICENSE"'))
  cpSync(join(root, 'LICENSE'), join(directory, 'LICENSE'))
}

export function bundledUI() {
  const lib = join(root, 'packages/sloy/lib')
  const fix = existsSync(join(root, 'scripts/library.mjs'))
    ? 'Выполните npm run build:ui'
    : 'Распакуйте SDK заново из архива этой версии'
  const missing = uiFiles.find(file => !existsSync(join(lib, file)))
  if (missing) return { ok: false, detail: 'Нет файла ' + missing, fix }
  try {
    const manifest = JSON.parse(readFileSync(join(lib, 'package.json'), 'utf8'))
    const host = manifest.exports?.['./host']
    if (host?.import !== './host.js' || host?.types !== './host.d.ts')
      return { ok: false, detail: 'Нет экспорта @sloy/ui/host', fix }
    const detail = manifest.version
    return { ok: detail === version, detail: detail || 'Версия не указана', fix }
  } catch {
    return { ok: false, detail: 'Не удалось прочитать версию @sloy/ui', fix }
  }
}

const modelGuides = {
  conversation:
    '`Application` находится в `src/lib.rs`, экраны в `src/screens.rs`, тесты в `src/tests.rs`. `View::anchored_list` строит окно истории, `GrowingEditor` ведёт черновик, `anchored_menu` связывает действия со стабильным ключом. Данные существуют только в открытом приложении. Начни с `node agent.mjs test send_draft --json`.',
  app: '`src/lib.rs` задаёт `Application`, `Model` и `Action`. Экраны описаны в `src/screens/`, маршруты зарегистрированы в `src/screens/mod.rs`. Проверь `node add.mjs screen profile --title "Профиль" --dry-run --json`, `node add.mjs component profile_card --dry-run --json` или `node add.mjs modifier subtitle --dry-run --json`. Убери `--dry-run`, чтобы применить. Меняй созданный модуль. Проверь переходы через `sloy::testing::TestApp`.',
  tabs: '`Application`, события, запросы и записи находятся в `src/lib.rs`. Экраны и настройки разделены между `src/screens.rs` и `src/settings.rs`. Расширяй сценарии `TestApp` в `src/tests.rs`. При обновлении данных учитывай текущую вкладку и отмену старого запроса.',
  notes:
    'Модель `UiApp` и сохранение `RecordState` находятся в `src/lib.rs`. Проверь операции с документами в `src/library.rs` и экраны в `src/screens.rs`. Обновляй отдельные записи по устойчивому ключу.',
  minimal:
    'Состояние, обработка действий и единственная страница находятся в `src/lib.rs`. Проект использует `UiApp` и `LocalState`. Проверь восстановление после повторного открытия.',
  stack:
    'Список, карточка и стек навигации описаны в `src/lib.rs` через `UiApp` и `LocalState`. Сохраняй системный возврат через модель и проверяй восстановление списка.',
  split:
    'В `src/lib.rs` находятся `UiApp`, `LocalState` и колонки Split. Проверь выбор и возврат и на узком, и на широком экране.',
}
const targetGuides = {
  pwa: 'Режим `pwa`. Для разработки используй `npm run dev`. В production браузер показывает установщик. Сохраняй запуск с главного экрана и обновления офлайн-кэша.',
  web: 'Режим `web`. Используй `npm run dev`. После сборки `npm run serve` открывает приложение прямо в браузере. Сохраняй прямой запуск без установщика и Service Worker.',
  embedded:
    'Режим `embedded`. Для разработки используй `npm run dev:mock`. В production нужны WebView и `init` от владельца. Сохраняй обработку Back и подтверждение `closed` после успешной записи. Имитатор не подтверждает работу на устройстве.',
}

/** Preflight is shared with --dry-run. Creation still takes an exclusive directory. */
export function planApp(
  directory,
  {
    split = false,
    compact = false,
    template = split ? 'split' : compact ? 'minimal' : 'stack',
    name,
    theme = 'hig',
    shaders = false,
    target = 'pwa',
  } = {},
) {
  if (!targets.includes(target)) throw new Error('Выберите --target ' + targets.join('|'))
  if (theme !== undefined && !themes.includes(theme))
    throw new Error('Выберите тему из списка ' + themes.join(', '))
  if (!templates.includes(template)) throw new Error('Неизвестный шаблон: ' + template)
  const compactHost = compact && compactHosts.get(template)
  if (compact && (!compactHost || split || shaders))
    throw new Error('Режим --compact поддерживает шаблоны minimal и stack без --shaders.')
  const out = resolve(directory)
  const title = (name ?? basename(out)).trim()
  if (!title || /[\x00-\x1f\x7f]/.test(title)) throw new Error('Укажите однострочное название проекта')
  if (lstatSync(out, { throwIfNoEntry: false }))
    throw failure('PATH_EXISTS', 'Выберите новый каталог. Путь уже существует: ' + out)
  if (!statSync(dirname(out), { throwIfNoEntry: false })?.isDirectory())
    throw failure('PARENT_MISSING', 'Нет родительского каталога ' + dirname(out))
  const ui = bundledUI()
  if (!ui.ok)
    throw failure('INCOMPATIBLE_UI', 'Несовместимая сборка @sloy/ui (' + ui.detail + '). ' + ui.fix)
  return {
    directory: out,
    template,
    title,
    target,
    theme,
    shaders,
    compact,
    profile: compactHost ? compactHost.split('/').at(-1) : 'full',
    mount: starterInfo[template][1],
  }
}

/** Create a self-contained app. No package installation or registry is used. */
export function createApp(directory, options) {
  const {
    directory: out,
    title,
    template,
    target,
    theme,
    shaders,
    compact,
    mount: host,
  } = planApp(directory, options)
  const pwa = target === 'pwa'
  const compactHost = compact && compactHosts.get(template)
  // Fail atomically on a pre-existing directory, including an empty one.
  mkdirSync(out, { recursive: false })
  const copy = (from, to) => cpSync(join(root, from), join(out, to), { recursive: true })
  const put = (to, value) => writeFileSync(join(out, to), value)
  const json = (to, value) => put(to, JSON.stringify(value, null, 2) + '\n')
  try {
    const id = createHash('sha256').update(basename(out)).digest('hex').slice(0, 12)
    const crate = 'sloy_' + template + '_' + id
    copy('templates/app/gitignore', '.gitignore')
    copy('scripts/npm.mjs', 'agent-npm.mjs')
    for (const file of [
      'agent.mjs',
      'agent-api.mjs',
      'agent-ui.mjs',
      'agent-check.mjs',
      'agent-test.mjs',
      'agent-verify.mjs',
      'agent-replay.mjs',
      'sdk-version.mjs',
      'build.mjs',
      'size.mjs',
      'wasm-paths.mjs',
      'web-targets.mjs',
      'tsconfig.json',
      'theme.css',
      'vite.config.mjs',
      ...(pwa
        ? ['public/icon.svg', 'public/icon-192.png', 'public/icon-512.png', 'public/apple-touch-icon.png']
        : ['direct.css']),
      ...(target === 'embedded' ? ['mock-host.ts'] : []),
    ])
      copy('templates/app/' + file, file)
    // npm pack can omit nested package-lock files from the executable SDK.
    copy(
      existsSync(join(root, 'templates/app/npm-lock.json'))
        ? 'templates/app/npm-lock.json'
        : 'templates/app/package-lock.json',
      'package-lock.json',
    )
    copy('rust-toolchain.toml', 'rust-toolchain.toml')
    for (const file of ['src', 'Cargo.toml', 'README.md'])
      copy('crates/sloy/' + file, 'vendor/sloy/' + file)
    localizeCrateLicense(join(out, 'vendor/sloy'))
    copy('packages/sloy/lib', 'vendor/ui')
    // Carry Sloy's notice into dist without licensing the developer's application.
    copy('LICENSE', 'public/sloy-license.txt')
    const cargoTemplate = file =>
      read('templates/app/' + file).replace('name = "sloy_app"', 'name = "' + crate + '"')
    let cargo = cargoTemplate('Cargo.toml')
    if (compactHost) {
      const stack = template === 'stack' ? ', features = ["stack"]' : ''
      cargo = cargo.replace(
        'path = "vendor/sloy"',
        'path = "vendor/sloy", default-features = false' + stack,
      )
    }
    put('Cargo.toml', cargo)
    put('Cargo.lock', cargoTemplate('Cargo.lock'))
    const model = {
      app: 'templates/project/lib.rs',
      tabs: 'templates/tabs/src/lib.rs',
      conversation: 'templates/conversation/src/lib.rs',
      stack: 'templates/app/src/lib.rs',
      minimal: 'templates/minimal/lib.rs',
      split: 'templates/split/lib.rs',
      notes: 'templates/notebook/lib.rs',
    }[template]
    mkdirSync(join(out, 'src'))
    put(
      'src/lib.rs',
      read(model).replaceAll('"Мой проект"', () => JSON.stringify(title)),
    )
    if (template === 'app') {
      copy('templates/project/screens', 'src/screens')
      copy('templates/project/components', 'src/components')
      copy('templates/app/add.mjs', 'add.mjs')
      put(
        'src/screens/home.rs',
        read('templates/project/screens/home.rs').replace('"Мой проект"', () => JSON.stringify(title)),
      )
    }
    if (template === 'tabs') {
      for (const file of ['screens.rs', 'settings.rs', 'tests.rs'])
        copy('templates/tabs/src/' + file, 'src/' + file)
      copy('templates/tabs/public/sessions.json', 'public/sessions.json')
    }
    if (template === 'conversation') {
      for (const file of ['screens.rs', 'tests.rs'])
        copy('templates/conversation/src/' + file, 'src/' + file)
    }
    if (template === 'notes') {
      for (const file of ['library.rs', 'screens.rs']) copy('templates/notebook/' + file, 'src/' + file)
    }
    const profileGuide = compactHost
      ? 'Компактный профиль `' +
        compactHost +
        '`. Перед использованием нового компонента проверь поддержку в Rust и выбранном хосте. Сохраняй соответствие импортов JS, CSS и Cargo features.'
      : 'Полный профиль `@sloy/ui`. Точка входа использует `' + host + '`. Меняй логику приложения в Rust.'
    const launch = targetGuides[target]
    const application = host === 'mountApplication'
    const modelGuide = application
      ? modelGuides[template]
      : modelGuides[template] +
        ' Проверь `UiApp::TRACK_VIEW` и режим экспорта. В `docs/local-state.md` описаны зависимости экрана, обновление областей и сохранение данных.'
    if (application) {
      for (const topic of [
        'records',
        'forms',
        'actions',
        'refresh',
        'selection',
        'reactivity',
        'conversation',
        'glass',
        'migration',
      ])
        copy('templates/app/' + topic + '.md', 'docs/' + topic + '.md')
    } else copy('templates/app/local-state.md', 'docs/local-state.md')
    copy('templates/app/replay.md', 'docs/replay.md')
    json('docs/replay.json', {
      schemaVersion: 1,
      steps: JSON.parse(read('templates/app/replays.json'))[template],
    })
    const storage = application
      ? 'Хост сохраняет записи в IndexedDB. В `docs/records.md` есть пример `cx.records` и тест перезапуска через `TestApp::with_storage`. Перед изменением схемы записи проверь прежнюю версию через `StorageSnapshot` по примеру `docs/migration.md`. В `docs/forms.md` показаны `FormField`, `View::adaptive_stack`, возврат фокуса после ошибки и тест по подписи или `Target::id`. В `docs/actions.md` одна команда связана с меню, свайпом, клавиатурой и панелью. В `docs/refresh.md` список обновляется через `refreshable` и `cx.request_json` с повтором после ошибки. В `docs/selection.md` показаны `MultiSelection`, общий флажок и команда для выбранных записей. Проверь `Application::TRACK_VIEW`. Если он включён, читай меняющиеся входы через `State` или вызывай `cx.invalidate_view()` после изменения обычного поля. В `docs/reactivity.md` показано, как обновить строку и счётчик через `self.region` и `View::select` без вызова корневого `view()`. В `docs/glass.md` есть пример стеклянной кнопки поверх градиента и проверка без WebGL. В `docs/conversation.md` показано, как связать историю по ключам, поле ввода и меню записи. Для проверки привязок активной сцены вызови `app.controls()?`.'
      : host === 'mountRecords'
        ? '`Stored` сохраняет индекс, документы и вложения локально в IndexedDB.'
        : '`LocalState` хранит небольшой снимок в localStorage в открытом виде.'
    const details = {
      version,
      template,
      theme,
      target,
      model: modelGuide,
      profile: profileGuide,
      launch,
      storage,
      dev: target === 'embedded' ? 'dev:mock' : 'dev',
      start: { pwa: 'launchApp', web: 'startWeb', embedded: 'startEmbedded' }[target],
      serve: {
        web: 'Запустите `npm run serve` и откройте адрес из терминала в обычной вкладке.',
        pwa: 'Запустите `npm run serve`, чтобы проверить установщик. Для телефона разместите приложение на HTTPS-сервере, добавьте на экран «Домой» и откройте с иконки. При обновлении сохраните адрес, путь и `public/manifest.webmanifest`.',
        embedded:
          'Опубликуйте статические файлы по доверенному HTTPS-адресу и откройте в контейнере. Протокол описан в `docs/MINIAPPS.md` распакованного SDK. Локальный имитатор в сборку не входит.',
      }[target],
    }
    const guide = file =>
      read('templates/app/' + file).replace(/\{\{(\w+)\}\}/g, (_, key) => {
        if (!Object.hasOwn(details, key)) throw new Error('Unknown guide field ' + key)
        return details[key]
      })
    put('AGENTS.md', guide('agent-guide.md'))
    put('README.md', guide('README.md'))
    let entry = read(pwa ? 'templates/app/main.ts' : 'templates/app/direct.ts')
      .replaceAll('mountLocal', host)
      .replace('sloy.example.v1', crate + '.v1')
    if (compactHost)
      entry = entry
        .replace('@sloy/ui/base.css', compactHost + '.css')
        .replace('@sloy/ui/themes.css', compactHost + '-themes.css')
        .replace("from '@sloy/ui'", "from '" + compactHost + "'")
    else if (host === 'mountLocal') entry = entry.replace('@sloy/ui/base.css', '@sloy/ui/scenes.css')
    if (target === 'embedded') {
      entry = entry
        .replace('import { startWeb }', 'import { startEmbedded, webViewTransport }')
        .replace('startWeb<string>', 'startEmbedded<string>')
        .replace('      root,', '      root,\n      transport: webViewTransport(),')
        .replace('Проверьте подключение к сети.', 'Откройте миниапп в приложении с поддержкой Sloy.')
    }
    put('main.ts', entry)
    const safe = title.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    let html = read('templates/app/index.html').replace('Мой проект', () => safe)
    // Keep one same-origin Wasm preload. Direct launches need it before any init message.
    if (!pwa)
      html = html
        .replace(' media="(display-mode: standalone)"', '')
        .replace(
          /^    <(?:meta name="apple-mobile-web-app-capable"|link rel="(?:manifest|icon|apple-touch-icon)").*\r?\n/gm,
          '',
        )
    if (theme)
      html = html
        .replace('<html lang="ru">', '<html lang="ru" data-sl-theme="' + theme + '">')
        .replace('content="#f3f3f6"', 'content="' + colors[theme] + '"')
    put('index.html', html)
    if (pwa) {
      const manifest = JSON.parse(read('templates/app/public/manifest.webmanifest'))
      if (theme) manifest.background_color = manifest.theme_color = colors[theme]
      json('public/manifest.webmanifest', { ...manifest, name: title, short_name: title })
    }
    const manifestApp = JSON.parse(read('templates/app/package.json'))
    if (template === 'app') manifestApp.scripts.add = 'node add.mjs'
    if (target === 'embedded') {
      manifestApp.scripts['dev:mock'] = manifestApp.scripts.dev + ' --mode mock'
      const tsconfig = JSON.parse(read('templates/app/tsconfig.json'))
      tsconfig.include.push('mock-host.ts')
      json('tsconfig.json', tsconfig)
    }
    json('package.json', {
      ...manifestApp,
      sloy: {
        version,
        template,
        theme,
        ...(!pwa && { target }),
        ...(shaders && { shaders: true }),
        ...(compact && { compact }),
      },
    })
    return out
  } catch (error) {
    rmSync(out, { recursive: true, force: true })
    throw error
  }
}

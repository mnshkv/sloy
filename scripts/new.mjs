import { existsSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { basename, resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const read = file => readFileSync(join(root, file), 'utf8')
export const version = JSON.parse(read('package.json')).version
export const targets = ['pwa', 'web', 'embedded']
export const templates = ['app', 'tabs', 'minimal', 'stack', 'split', 'notes']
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
  'base.css',
  'scenes.css',
  'dialogs.css',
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
  'offline.mjs',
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

/** Create a self-contained app. No package installation or registry is used. */
export function createApp(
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
  const pwa = target === 'pwa'
  if (theme !== undefined && !themes.includes(theme))
    throw new Error('Выберите тему из списка ' + themes.join(', '))
  if (!templates.includes(template)) throw new Error('Неизвестный шаблон: ' + template)
  const compactHost = compact && compactHosts.get(template)
  if (compact && (!compactHost || split || shaders))
    throw new Error('Режим --compact поддерживает шаблоны minimal и stack без --shaders.')
  const out = resolve(directory)
  const title = (name ?? basename(out)).trim()
  if (!title || /[\x00-\x1f\x7f]/.test(title)) throw new Error('Укажите однострочное название проекта')
  if (existsSync(out)) throw new Error('Выберите новый каталог. Путь уже существует: ' + out)
  const ui = bundledUI()
  if (!ui.ok) throw new Error('Несовместимая сборка @sloy/ui (' + ui.detail + '). ' + ui.fix)
  // Fail atomically on a pre-existing directory, including an empty one.
  mkdirSync(out, { recursive: false })
  const copy = (from, to) => cpSync(join(root, from), join(out, to), { recursive: true })
  const put = (to, value) => writeFileSync(join(out, to), value)
  const json = (to, value) => put(to, JSON.stringify(value, null, 2) + '\n')
  try {
    const id = createHash('sha256').update(basename(out)).digest('hex').slice(0, 12)
    const crate = 'sloy_' + template + '_' + id
    copy('templates/app/gitignore', '.gitignore')
    for (const file of [
      'build.mjs',
      'size.mjs',
      'wasm-paths.mjs',
      'web-targets.mjs',
      'README.md',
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
      // Smaller view enums leave room to optimize the hot serialization
      // and update paths for speed. Keep size optimization for full apps.
      cargo = cargo
        .replace('path = "vendor/sloy"', 'path = "vendor/sloy", default-features = false' + stack)
        .replace('opt-level = "s"', 'opt-level = 2')
    }
    put('Cargo.toml', cargo)
    put('Cargo.lock', cargoTemplate('Cargo.lock'))
    const model = {
      app: 'templates/project/lib.rs',
      tabs: 'templates/tabs/src/lib.rs',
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
    if (template === 'notes') {
      for (const file of ['library.rs', 'screens.rs']) copy('templates/notebook/' + file, 'src/' + file)
    }
    const host =
      template === 'app' || template === 'tabs'
        ? 'mountApplication'
        : template === 'notes'
          ? 'mountRecords'
          : 'mountLocal'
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

// Explicit project command. Discovery, upgrades and template generation never
// execute this module. Only the structured compiler/test reports leave it.
import { spawn } from 'node:child_process'
import { lstatSync, readFileSync, readdirSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { checkProject } from './agent-check.mjs'

const issue = (code, message, file, hint) => ({
  tool: 'dist',
  code,
  severity: 'error',
  message,
  file,
  hint,
})
const rebuild = 'Соберите приложение заново и проверьте содержимое dist/.'
const invalidWasm = () =>
  issue('SLOY_WASM_INVALID', 'Не удалось прочитать собранный модуль Wasm.', 'dist/app.wasm', rebuild)
const missingShell = () =>
  issue(
    'SLOY_OFFLINE_MISMATCH',
    'Офлайн-кэш и файлы сборки не совпадают.',
    'dist/sw.js',
    'Завершайте сборку вызовом buildOffline() после всех изменений в dist/. Проверьте версию SDK.',
  )
const stat = path => lstatSync(path, { bigint: true, throwIfNoEntry: false })

// Resolve links relative to a nested deployment. Only names found under dist
// are accepted. Never open a URL or read a path supplied by the HTML.
function localAsset(link, files, entry = false) {
  if (typeof link !== 'string' || !link.trim()) return false
  try {
    const root = 'https://example.invalid/sloy/'
    const target = new URL(link, root)
    if (!target.href.startsWith(root)) return false
    const name = decodeURIComponent(target.pathname.slice('/sloy/'.length))
    return entry ? name === '' || name === 'index.html' : files.has(name)
  } catch {
    return false
  }
}

export async function inspectBuild(directory, target) {
  const dist = join(directory, 'dist')
  const read = name => readFileSync(join(dist, name))
  if (!stat(dist)?.isDirectory())
    return issue('SLOY_DIST_MISSING', 'Не найден каталог сборки.', 'dist/', rebuild)
  const files = new Set(
    readdirSync(dist, { recursive: true, withFileTypes: true })
      .filter(f => f.isFile())
      .map(f => relative(dist, join(f.parentPath, f.name)).split(sep).join('/')),
  )
  if (!files.has('index.html'))
    return issue('SLOY_ENTRY_MISSING', 'Не найден входной HTML.', 'dist/index.html', rebuild)
  const html = read('index.html')
    .toString('utf8')
    .replace(/<!--[\s\S]*?-->/g, '')
  const scripts = [...html.matchAll(/<script\b[^>]*?\ssrc\s*=\s*["']([^"']+)["']/gi)]
  if (!scripts.some(([, src]) => localAsset(src, files)))
    return issue(
      'SLOY_ENTRY_SCRIPT',
      'Не найден локальный скрипт приложения.',
      'dist/index.html',
      'Проверьте подключение main.ts и относительные ссылки сборщика.',
    )
  if (!files.has('app.wasm'))
    return issue(
      'SLOY_WASM_MISSING',
      'Нет файла приложения Wasm.',
      'dist/app.wasm',
      'Проверьте шаг npm run wasm и каталог public/.',
    )
  let wasm
  try {
    wasm = new WebAssembly.Module(read('app.wasm'))
  } catch {
    return invalidWasm()
  }
  const symbols = new Map(WebAssembly.Module.exports(wasm).map(item => [item.name, item.kind]))
  if (
    WebAssembly.Module.imports(wasm).length ||
    symbols.get('memory') !== 'memory' ||
    ['reserve', 'send', 'output_len'].some(name => symbols.get(name) !== 'function')
  )
    return issue(
      'SLOY_WASM_EXPORTS',
      'Модуль не предоставляет интерфейс запуска Sloy.',
      'dist/app.wasm',
      'Проверьте sloy::app!(Model) или sloy::export!(Model) в src/lib.rs и цель wasm32-unknown-unknown.',
    )
  const artifacts = { target, entry: 'dist/index.html', wasm: 'dist/app.wasm', offline: target === 'pwa' }
  if (!artifacts.offline) {
    if ((files.has('sw.js') || files.has('release.json')) && html.includes('name="sloy-build"'))
      return issue(
        'SLOY_UNEXPECTED_WORKER',
        'В прямой сборке остался установщик PWA.',
        'dist/sw.js',
        'Проверьте sloy.target и удалите генерацию кэша PWA из сборки для web или embedded.',
      )
    return { artifacts }
  }
  let manifest
  try {
    if (files.has('manifest.webmanifest')) manifest = JSON.parse(read('manifest.webmanifest'))
  } catch {
    /* Return a stable error without any manifest contents. */
  }
  const linked = [...html.matchAll(/<link\s[^>]*>/gi)].some(
    ([tag]) =>
      /\srel\s*=\s*["']manifest["']/i.test(tag) &&
      /\shref\s*=\s*["'](?:\.\/)?manifest\.webmanifest(?:[?#][^"']*)?["']/i.test(tag),
  )
  if (
    !linked ||
    !manifest ||
    ![manifest.name, manifest.short_name].some(name => typeof name === 'string' && name.trim()) ||
    manifest.display !== 'standalone' ||
    !localAsset(manifest.start_url, files, true) ||
    !Array.isArray(manifest.icons) ||
    !manifest.icons.some(icon => localAsset(icon?.src, files))
  )
    return issue(
      'SLOY_PWA_MANIFEST',
      'Манифест PWA отсутствует или не подходит для запуска с главного экрана.',
      'dist/manifest.webmanifest',
      'Проверьте ссылку на манифест, имя, относительный start_url, display со значением standalone и локальные иконки.',
    )
  if (!files.has('sw.js') || !files.has('release.json')) return missingShell()
  try {
    const api = pathToFileURL(join(directory, 'vendor/ui/offline.mjs'))
    const { verifyOffline } = await import(api.href)
    const { hash } = verifyOffline(dist)
    return { artifacts: { ...artifacts, buildId: hash } }
  } catch {
    return missingShell()
  }
}

// Keep stdout valid JSON even when a build plugin writes to both streams.
// Package scripts can include credentials and unbounded output.
function build(directory, npmCommand) {
  const [bin, ...prefix] = npmCommand()
  return new Promise(resolve => {
    const child = spawn(bin, [...prefix, 'run', 'build'], {
      cwd: directory,
      stdio: 'ignore',
      windowsHide: true,
      env: { ...process.env, SLOY_AGENT_VERIFY: '1', npm_config_update_notifier: 'false' },
    })
    child.once('error', () => resolve(null))
    child.once('close', code => resolve(code))
  })
}

export async function verifyProject(directory, target, npmCommand) {
  const result = { ok: true, checks: [], diagnostics: [] }
  const fail = (name, diagnostic, exitCode = null) => {
    result.ok = false
    result.checks.push({ name, ok: false, exitCode })
    result.diagnostics.push({ ...diagnostic, tool: name })
    return result
  }
  if (process.env.SLOY_AGENT_VERIFY === '1')
    return fail(
      'build',
      issue(
        'SLOY_RECURSIVE_VERIFY',
        'Команда build повторно вызывает verify.',
        'package.json',
        'Вызывайте verify отдельно от скрипта build.',
      ),
    )
  const checked = await checkProject(directory)
  if (!checked.ok) return checked
  result.checks.push(...checked.checks)
  result.diagnostics.push(...checked.diagnostics)
  const tested = await checkProject(directory, { testFilter: '' })
  result.tests = tested.tests
  result.checks.push(...tested.checks.map(row => ({ ...row, name: 'test' })))
  result.diagnostics.push(...tested.diagnostics)
  if (!tested.ok) return { ...result, ok: false }
  for (const file of ['dist', 'public', 'public/app.wasm'])
    if (stat(join(directory, file))?.isSymbolicLink())
      return fail(
        'build',
        issue(
          'SLOY_OUTPUT_LINK',
          'Путь вывода сборки является символьной ссылкой.',
          file,
          'Проверьте расположение файлов проекта перед сборкой.',
        ),
      )
  const entry = join(directory, 'dist/index.html')
  const previous = stat(entry)
  const code = await build(directory, npmCommand)
  if (code !== 0)
    return fail(
      'build',
      issue(
        'SLOY_BUILD_FAILED',
        'Сборка приложения завершилась с ошибкой.',
        'package.json',
        'Запустите npm run build отдельно для полного вывода.',
      ),
      code,
    )
  result.checks.push({ name: 'build', ok: true, exitCode: 0 })
  let inspected
  try {
    const current = stat(entry)
    if (previous && current && previous.ino === current.ino && previous.ctimeNs === current.ctimeNs)
      return fail(
        'dist',
        issue(
          'SLOY_STALE_BUILD',
          'Сборка не обновила входной HTML.',
          'dist/index.html',
          'Проверьте, что npm run build собирает приложение в dist/.',
        ),
      )
    inspected = await inspectBuild(directory, target)
  } catch {
    return fail('dist', issue('SLOY_DIST_READ', 'Не удалось прочитать файлы приложения.', 'dist/', rebuild))
  }
  if (!inspected.artifacts) return fail('dist', inspected)
  result.checks.push({ name: 'dist', ok: true, exitCode: 0 })
  result.artifacts = inspected.artifacts
  return result
}

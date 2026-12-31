#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { npmCommand } from './npm.mjs'
import { add } from '../templates/app/add.mjs'
import { printFailure, runAgent } from '../templates/app/agent.mjs'
import { bundledUI, createApp, planApp, targets, templates, themes, version } from './new.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const usage = `Sloy ${version}

  sloy new <каталог> [--target pwa|web|embedded] [--name "Название"] [--theme hig|material3] [--shaders]
  sloy create <каталог> [--target pwa|web|embedded] --compact [--stack] [--name "Название"] [--theme hig|material3]
  sloy add screen <имя> [--title "Заголовок"]
  sloy add component <имя>
  sloy add modifier <имя>
  sloy create <каталог> [--target pwa|web|embedded] [--template app|conversation|tabs|minimal|stack|split|notes] [--name "Название"] [--theme hig|material3] [--shaders]
  sloy doctor [--json]
  sloy upgrade <каталог> [--dry-run] [--rollback] [--json]
  sloy agent context [--json]
  sloy agent ui [поиск] [--kind view|modifier] [--profile full|page|stack|stack-images] [--limit 8] [--offset 0] [--json]
  sloy agent api <символ> [--profile full|page|stack|stack-images] [--limit 8] [--offset 0] [--json]
  sloy agent check [--json]
  sloy agent test [фильтр] [--json]
  sloy agent verify [--json]
  sloy agent replay <сценарий.json> [--public] [--json]
  sloy dev | build | test | serve
  sloy size [--json] [--max-gzip BYTES]
  sloy --version

new создаёт чистый проект app. create по умолчанию выбирает stack.
--target pwa по умолчанию показывает установщик в браузере.
--target web открывает приложение напрямую по ссылке.
--target embedded ожидает WebView. Локальный имитатор запускается через npm run dev:mock.
--compact создаёт одноэкранный проект minimal с @sloy/ui/page.
--compact --stack создаёт проект с навигацией на @sloy/ui/stack.
Оба варианта --compact работают без --shaders.
--shaders подключает анимацию MeshGradient. Без него остаётся статичный фон.
--offset N продолжает поиск agent ui или agent api с позиции N.
Для new, create, add и upgrade доступны --dry-run без записи в проект и --json.
upgrade обновляет библиотеки и инструменты проекта. --rollback возвращает предыдущий комплект.
В созданном проекте начните с node agent.mjs context --json, затем выполните npm ci.`

function create(args, fallback = 'stack') {
  const json = args.includes('--json')
  const dryRun = args.includes('--dry-run')
  const options = args.filter(arg => !['--json', '--dry-run'].includes(arg))
  if (options.length + Number(dryRun) + Number(json) !== args.length)
    throw new Error('Повторный флаг --dry-run или --json.')
  args = options
  let directory, template, name, theme, shaders, compact, target
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--shaders' && !shaders) shaders = true
    else if (arg === '--compact' && !compact) compact = true
    else if (arg === '--target' || arg.startsWith('--target=')) {
      if (target !== undefined) throw new Error('Параметр --target можно указать только один раз')
      target = arg === '--target' ? args[++i] : arg.slice('--target='.length)
      if (!targets.includes(target)) throw new Error('Выберите --target ' + targets.join('|'))
    } else if (arg === '--name' && !name) {
      name = args[++i]
      if (!name || name.startsWith('-')) throw new Error('Укажите название после --name')
    } else if (arg === '--theme' && !theme) {
      theme = args[++i]
      if (!themes.includes(theme)) throw new Error('Выберите тему из списка ' + themes.join(', '))
    } else if (
      (arg === '--template' || (arg.startsWith('--') && templates.includes(arg.slice(2)))) &&
      !template
    ) {
      template = arg === '--template' ? args[++i] : arg.slice(2)
      if (!templates.includes(template)) throw new Error('Выберите шаблон: ' + templates.join(', '))
    } else if (!directory && !arg.startsWith('-')) directory = arg
    else throw new Error('Лишний аргумент: ' + arg)
  }
  if (!directory) throw new Error(usage)
  template ??= compact ? 'minimal' : fallback
  const settings = { template, name, theme, shaders, compact, target }
  const project = planApp(directory, settings)
  const app = dryRun ? project.directory : createApp(directory, settings)
  if (json)
    return console.log(
      JSON.stringify({
        schemaVersion: 1,
        ok: true,
        command: fallback === 'app' ? 'new' : 'create',
        version,
        dryRun,
        project,
        next: dryRun ? 'Повторите команду без --dry-run.' : 'node agent.mjs context --json',
      }),
    )
  if (dryRun)
    return console.log(
      [project.template, project.target, project.profile, project.theme, project.directory].join(' · '),
    )
  const path = "'" + app.replaceAll("'", "'\\''") + "'"
  const start = target === 'embedded' ? 'npm run dev:mock' : 'npm run dev'
  console.log(
    'Sloy ' +
      version +
      ' · ' +
      template +
      '\n\ncd ' +
      path +
      '\nnpm ci\n' +
      start +
      '\n\nДля агента · AGENTS.md и node agent.mjs context --json',
  )
}

function doctor(json) {
  const env = { ...process.env }
  if (existsSync(join(root, '.tools/rustup/toolchains'))) env.RUSTUP_HOME = join(root, '.tools/rustup')
  const check = (command, ...args) => {
    const result = spawnSync(command, args, { env, encoding: 'utf8', timeout: 8000, windowsHide: true })
    return result.status === 0 ? result.stdout.trim() : ''
  }
  const toolchain = readFileSync(join(root, 'rust-toolchain.toml'), 'utf8').match(
    /channel\s*=\s*"([^"]+)"/,
  )[1]
  const [major, minor] = process.versions.node.split('.').map(Number)
  const installed = check('rustup', 'target', 'list', '--installed', '--toolchain', toolchain).split(/\s+/)
  const ui = bundledUI()
  const npmVersion = check(...npmCommand(), '--version')
  const checks = [
    [
      'Node.js',
      major > 22 || (major === 22 && minor >= 13),
      process.version,
      'Установите Node.js 22.13 или новее',
    ],
    ['npm', !!npmVersion, npmVersion, 'Установите npm вместе с Node.js'],
    [
      'Rust',
      !!check('rustup', 'which', '--toolchain', toolchain, 'rustc') &&
        !!check('rustup', 'which', '--toolchain', toolchain, 'cargo'),
      toolchain,
      'rustup toolchain install ' + toolchain + ' --profile minimal',
    ],
    [
      'WebAssembly',
      installed.includes('wasm32-unknown-unknown'),
      'wasm32-unknown-unknown',
      'rustup target add wasm32-unknown-unknown --toolchain ' + toolchain,
    ],
    ['UI', ui.ok, ui.detail, ui.fix],
  ].map(([name, ok, detail, fix]) => ({ name, ok, detail, ...(!ok ? { fix } : {}) }))
  const ok = checks.every(result => result.ok)
  if (json) console.log(JSON.stringify({ version, ok, checks }))
  else
    for (const item of checks)
      console.log(
        (item.ok ? '✓ ' : '× ') + item.name + ' ' + item.detail + (item.ok ? '' : '  →  ' + item.fix),
      )
  if (!ok) process.exitCode = 1
}
function run() {
  const [command, ...args] = process.argv.slice(2)
  if (!command || ['-h', '--help', 'help'].includes(command)) return console.log(usage)
  if (['-v', '--version', 'version'].includes(command)) return console.log(version)
  if (command === 'agent')
    return runAgent(args, {
      root,
      version,
      themes,
      npmCommand,
      upgradeVersions: () =>
        JSON.parse(readFileSync(join(root, 'scripts/upgrade-releases.json'), 'utf8')).map(r => r.version),
    })
  if (command === 'new') return create(args, 'app')
  if (command === 'upgrade') return import('./upgrade.mjs').then(({ upgrade }) => upgrade(args))
  if (command === 'add') return console.log(add(args))
  if (command === 'create') return create(args)
  if (command === 'doctor' && (!args.length || (args.length === 1 && args[0] === '--json')))
    return doctor(args.length > 0)
  if (!['build', 'test', 'dev', 'serve', 'size'].includes(command)) throw new Error(usage)
  const app = existsSync('package.json') && JSON.parse(readFileSync('package.json', 'utf8'))
  if (!app?.sloy || !existsSync('vendor/sloy/Cargo.toml'))
    throw new Error('Запустите эту команду из папки созданного проекта Sloy.')
  const [npm, ...prefix] = npmCommand()
  if (command === 'size') prefix.push('--silent')
  const child = spawnSync(npm, [...prefix, 'run', command, '--', ...args], { stdio: 'inherit' })
  if (child.error) throw child.error
  process.exitCode = child.status ?? 1
}
try {
  await run()
} catch (error) {
  printFailure(process.argv[2], error, process.argv.slice(3).includes('--json'))
}

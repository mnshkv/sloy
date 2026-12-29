// Local and CI checks use the same commands. No publishing or deployment.
import { spawnSync } from 'node:child_process'
import { existsSync, realpathSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { npmCommand } from './npm.mjs'
import { browserServers, changedChecks, changedFiles } from './changed.mjs'

const usage = `node scripts/ci.mjs [pr|sdk|site|all]... [--offline] [--functional] [--dry-run]
node scripts/ci.mjs runner [--dry-run]
node scripts/ci.mjs changed [--base REF | FILE...] [--offline] [--dry-run]

  changed  Локальные тесты изменённых файлов. Без аргументов учитывает рабочее дерево и индекс
  runner   Проверка Rust, Wasm, WebKit и Chromium без сборки фреймворка
  pr    Проверки исходников, Rust, WebKit и Chromium (по умолчанию)
  sdk   Архивы, проекты, CLI и обновление PWA
  site  Сборка сайта, документация и Playground
  all   Все этапы с общей сборкой

  --offline  Использовать кэши npm и Cargo
  --functional  Только функциональные проверки, без замеров и сравнения бюджетов\n  --dry-run  Только показать команды`

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      base: { type: 'string' },
      offline: { type: 'boolean' },
      functional: { type: 'boolean' },
      'dry-run': { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  })
  const local = positionals[0] === 'changed'
  if (values.base !== undefined && (!local || positionals.length > 1 || !values.base))
    throw new Error('Укажите --base REF только для changed без списка файлов.')
  const stages = new Set(local ? [] : positionals.length ? positionals : ['pr'])
  if (stages.has('runner') && stages.size > 1) throw new Error('Запускайте проверку раннера отдельно.')
  for (const name of stages) {
    if (!['runner', 'pr', 'sdk', 'site', 'all'].includes(name))
      throw new Error('Неизвестный этап «' + name + '».')
  }
  if (values.help) return console.log(usage)
  if (resolve(import.meta.dirname, '..') !== realpathSync('.'))
    throw new Error('Запустите проверку из корня репозитория.')

  const selected = stage => stages.has(stage) || stages.has('all')
  const commands = []
  if (stages.has('runner')) commands.push(['node', 'scripts/check-runner.mjs'])
  if (local) {
    const files = positionals.length > 1 ? positionals.slice(1) : changedFiles(values.base)
    const plan = changedChecks(files)
    commands.push(...plan.commands)
    if (plan.unmatched.length)
      console.error(
        'Без локального соответствия, проверьте в CI или укажите файл теста:\n' + plan.unmatched.join('\n'),
      )
    if (!commands.length) console.log(files.length ? 'Нет выбранных тестов.' : 'Нет изменений.')
  }
  if (selected('pr')) {
    commands.push(
      ['node', '--test', 'scripts/ci.test.mjs', 'scripts/changed.test.mjs', 'scripts/release.test.mjs'],
      ['npm', 'run', 'format:check'],
      ['npm', 'run', 'lint'],
      ['node', 'scripts/rust.mjs', 'test', '--locked', '-p', 'sloy', '--features', 'serde-json-input'],
      ...(values.functional
        ? [
            ['npm', 'run', 'test:rust'],
            ['npm', 'run', 'build'],
            ['node', 'scripts/check-reactivity.mjs', '--functional'],
            ['node', 'scripts/check-application.mjs', '--functional'],
            ['npm', 'run', 'test:e2e'],
          ]
        : [['npm', 'test']]),
    )
  }
  if (selected('sdk') || selected('site')) {
    // npm test already built the framework, examples and portable catalog.
    commands.push(selected('pr') ? ['node', 'scripts/bundle.mjs'] : ['npm', 'run', 'bundle'])
    commands.push(['npm', 'run', 'bundle:create-sloy'])
  }
  if (selected('sdk')) {
    const bundleArgs = [
      ...(values.offline ? ['--offline'] : []),
      ...(values.functional ? ['--functional'] : []),
    ]
    commands.push(
      ['npm', 'run', 'test:agent'],
      ['npm', 'run', 'test:create-sloy'],
      ['npm', 'run', 'verify:bundle', ...(bundleArgs.length ? ['--', ...bundleArgs] : [])],
      ['npm', 'run', 'test:sdk', ...(values.functional ? ['--', '--functional'] : [])],
      ['node', 'scripts/check-offline.mjs'],
      ['node', 'scripts/miniapps.mjs'],
      ...(values.functional
        ? [
            ['node', '--test', 'examples/mini-catalog/api.test.mjs'],
            ['node', 'examples/mini-catalog/check.mjs', '--functional'],
          ]
        : [['npm', 'run', 'test:mini-catalog']]),
    )
  }
  if (selected('site')) commands.push(['npm', 'run', 'site:render'], ['npm', 'run', 'site:test'])

  const env = { ...process.env, CI: '1', COPYFILE_DISABLE: '1', npm_config_update_notifier: 'false' }
  if (existsSync('.tools/rustup/toolchains')) env.RUSTUP_HOME = resolve('.tools/rustup')
  if (values.offline) Object.assign(env, { CARGO_NET_OFFLINE: 'true', npm_config_offline: 'true' })
  for (const [tool, ...args] of commands) {
    const servers =
      local && tool === 'npm' && args[1] === 'test:e2e'
        ? browserServers(args.slice(3)).join(',')
        : undefined
    console.log('>', ...(servers === undefined ? [] : ['SLOY_TEST_SERVERS=' + servers]), tool, ...args)
    if (values['dry-run']) continue
    const [program, ...prefix] = tool === 'npm' ? npmCommand() : [process.execPath]
    const result = spawnSync(program, [...prefix, ...args], {
      stdio: 'inherit',
      env: servers === undefined ? env : { ...env, SLOY_TEST_SERVERS: servers },
    })
    if (result.error) throw result.error
    if (result.status !== 0) {
      process.exitCode = result.status ?? 1
      return
    }
  }
}

try {
  main()
} catch (error) {
  console.error(error.message + '\n\n' + usage)
  process.exitCode = 2
}

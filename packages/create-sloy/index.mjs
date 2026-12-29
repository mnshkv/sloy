#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { version } from '../../scripts/new.mjs'
import { wizard } from './prompts.mjs'

const help = `Sloy ${version}

  create-sloy [папка] [--yes]
  create-sloy <папка> [--template app|conversation|tabs|minimal|stack|split|notes]
                      [--theme hig|material3] [--name "Название"] [--shaders]
                      [--target pwa|web|embedded]
  create-sloy <папка> --compact [--stack] [--target pwa|web|embedded] [--theme hig|material3] [--name "Название"]

В терминале без параметров можно выбрать проект, тему и режим запуска. Ctrl+C отменяет создание.
Параметры проекта или --yes (-y) пропускают диалог. По умолчанию выбраны app, hig и pwa.
Режим web открывает приложение по ссылке, embedded ждёт контекст от WebView.
Для Page укажите --compact, для Stack добавьте --stack. Обе сборки работают без --shaders.
Папка должна быть новой. Инициализатор не устанавливает зависимости.
--json отключает диалог и возвращает один объект. --dry-run проверяет план без создания файлов.

  create-sloy MyApp --yes
  create-sloy Trips --stack --compact --theme material3 --target web
  create-sloy --license
  create-sloy --version`

async function main(args) {
  const flags = args.filter(arg => arg !== '--yes' && arg !== '-y')
  if (flags.length === 1 && ['--help', '-h'].includes(flags[0])) return console.log(help)
  if (flags.length === 1 && ['--version', '-v'].includes(flags[0])) return console.log(version)
  if (flags.length === 1 && flags[0] === '--license')
    return process.stdout.write(readFileSync(new URL('../../LICENSE', import.meta.url)))
  const defaults = flags.length !== args.length
  if (defaults && flags.length && flags.every(flag => ['--json', '--dry-run'].includes(flag)))
    flags.unshift('my-app')
  const terminal = process.stdin.isTTY && process.stdout.isTTY && !process.env.CI
  const simple = !flags.length || (flags.length === 1 && !flags[0].startsWith('-'))
  if (simple && terminal && !defaults) {
    console.log('Sloy ' + version + '\n')
    args = await wizard(flags[0], process.stdin, process.stdout)
  } else if (flags.length) args = flags
  else if (defaults) args = ['my-app']
  else throw new Error('Укажите папку проекта, например create-sloy MyApp. Помощь — create-sloy --help.')

  // Delegate parsing, validation, creation and next steps to this very SDK.
  const cli = fileURLToPath(new URL('../../scripts/sloy.mjs', import.meta.url))
  const child = spawnSync(process.execPath, [cli, 'new', ...args], { stdio: 'inherit' })
  if (child.error) throw child.error
  process.exitCode = child.status ?? 1
}

try {
  await main(process.argv.slice(2))
} catch (error) {
  const cancelled = error.name === 'AbortError'
  console.error(cancelled ? '\nСоздание отменено.' : 'Sloy · ' + error.message)
  process.exitCode = cancelled ? 130 : 1
}

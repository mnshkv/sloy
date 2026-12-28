import { existsSync, lstatSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { failure, printFailure } from './agent.mjs'

const keywords = new Set(
  'as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self static struct super trait true type unsafe use where while abstract become box do final gen macro override priv try typeof unsized virtual yield'.split(
    ' ',
  ),
)
const usage = 'sloy add screen <имя> [--title "Заголовок"] или sloy add component|modifier <имя>'

/** Add to the neutral app scaffold only. Keep developer-owned files intact
 * when the module structure has been customized or the name already exists. */
export function add(args, directory = process.cwd()) {
  const dryRun = args.includes('--dry-run')
  const json = args.includes('--json')
  const filtered = args.filter(arg => !['--dry-run', '--json'].includes(arg))
  if (args.length !== filtered.length + Number(json) + Number(dryRun)) throw new Error(usage)
  args = filtered
  const [kind, name, option, title] = args
  const screen = kind === 'screen'
  const modifier = kind === 'modifier'
  if (
    !(screen || modifier || kind === 'component') ||
    !name ||
    !(args.length === 2 || (screen && args.length === 4 && option === '--title'))
  )
    throw new Error(usage)
  const variant = name.replace(/(?:^|_)([a-z])/g, (_, c) => c.toUpperCase())
  if (!/^[a-z][a-z0-9]*(?:_[a-z][a-z0-9]*)*$/.test(name) || keywords.has(name) || variant === 'Self')
    throw new Error('Выберите имя модуля Rust в snake_case, например user_profile.')
  const label = (title ?? name[0].toUpperCase() + name.slice(1).replaceAll('_', ' ')).trim()
  if (!label || /[\x00-\x1f\x7f]/.test(label)) throw new Error('Нужен непустой однострочный заголовок.')
  const manifest = join(directory, 'package.json')
  if (!existsSync(manifest) || JSON.parse(readFileSync(manifest, 'utf8')).sloy?.template !== 'app')
    throw failure(
      'UNSUPPORTED_TEMPLATE',
      'Запустите команду в проекте, созданном через sloy new с шаблоном app.',
    )
  if (modifier) {
    const style = join(directory, 'vendor/sloy/src/style.rs')
    if (!existsSync(style) || !/^pub trait ViewModifier</m.test(readFileSync(style, 'utf8')))
      throw failure('UNSUPPORTED_API', 'В локальной библиотеке проекта нет ViewModifier.')
  }
  const group = screen ? 'screens' : 'components'
  const folder = join(directory, 'src', group)
  const index = join(folder, 'mod.rs')
  const file = join(folder, name + '.rs')
  for (const path of [join(directory, 'src'), folder, index]) {
    const stat = lstatSync(path, { throwIfNoEntry: false })
    if (!stat || (path === index ? !stat.isFile() : !stat.isDirectory()))
      throw new Error('Не удалось найти обычный файл src/' + group + '/mod.rs в проекте.')
  }
  const source = readFileSync(index, 'utf8')
  if (
    lstatSync(file, { throwIfNoEntry: false }) ||
    existsSync(join(folder, name)) ||
    new RegExp('\\bmod\\s+' + name + '\\b').test(source) ||
    (screen && new RegExp('\\b' + variant + '\\s*=>').test(source))
  )
    throw failure('MODULE_EXISTS', 'Модуль или маршрут уже существует. Выберите другое имя.')
  const newline = source.includes('\r\n') ? '\r\n' : '\n'
  let next
  if (screen) {
    const marker = /^([ \t]*)\/\/ sloy:routes[ \t]*\r?$/gm
    const position = /^sloy::routes!\s*\{/gm
    if (source.match(marker)?.length !== 1 || source.match(position)?.length !== 1)
      throw new Error(
        'Проверьте sloy::routes! и метку // sloy:routes в src/screens/mod.rs. Файлы не изменены.',
      )
    next = source
      .replace(position, match => 'pub mod ' + name + ';' + newline + newline + match)
      .replace(marker, (match, indent) => indent + variant + ' => ' + name + ',' + newline + match)
  } else next = source.trimEnd() + newline + 'pub mod ' + name + ';' + newline
  const module = screen
    ? `use crate::{Action, Model};
use sloy::prelude::*;

pub const TITLE: &str = ${JSON.stringify(label)};

pub fn view(_model: &Model) -> Page<Action> {
    Page::new(TITLE, View::column([]))
}
`
    : modifier
      ? `pub struct ${variant};

impl<M> sloy::ViewModifier<M> for ${variant} {
    fn body(self, content: sloy::View<M>) -> sloy::View<M> {
        content
            .text_style(sloy::TextStyle::Caption)
            .foreground(sloy::ColorRole::Muted)
    }
}
`
      : `use sloy::prelude::*;

pub fn view<M>(text: impl Into<String>) -> View<M> {
    View::text(text).text_style(TextStyle::Headline)
}
`
  const path = 'src/' + group + '/' + name + '.rs'
  const example = screen
    ? 'Action::Open(Route::' + variant + ')'
    : modifier
      ? 'View::text("Подпись").modifier(components::' + name + '::' + variant + ')'
      : 'components::' + name + '::view("Заголовок")'
  const changes = [
    { operation: 'create', path },
    { operation: 'update', path: 'src/' + group + '/mod.rs' },
  ]
  const outcome = json
    ? JSON.stringify({ schemaVersion: 1, ok: true, command: 'add', dryRun, kind, name, changes, example })
    : dryRun
      ? changes.map(change => change.operation + ' ' + change.path).join('\n')
      : path + '\n' + example
  if (dryRun) return outcome
  const staging = join(folder, '.sloy-add.tmp')
  writeFileSync(staging, next, { flag: 'wx', mode: lstatSync(index).mode })
  try {
    writeFileSync(file, module, { flag: 'wx' })
    try {
      if (readFileSync(index, 'utf8') !== source) throw new Error('Модуль изменился. Повторите команду.')
      renameSync(staging, index)
    } catch (error) {
      rmSync(file, { force: true })
      throw error
    }
  } finally {
    rmSync(staging, { force: true })
  }
  return outcome
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    console.log(add(process.argv.slice(2)))
  } catch (error) {
    printFailure('add', error, process.argv.slice(2).includes('--json'))
  }
}

import { existsSync, cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { basename, resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
export function createApp(directory, { split = false } = {}) {
  const out = resolve(directory)
  if (existsSync(out)) throw new Error('Выберите новый каталог. Путь уже существует: ' + out)
  if (!existsSync(join(root, 'packages/sloy/lib/index.js')))
    throw new Error('Сначала выполните npm run build:ui')
  mkdirSync(out, { recursive: false })
  const copy = (from, to = from) =>
    cpSync(join(root, from), join(out, to), { recursive: true, dereference: true })
  copy('templates/app', '.')
  // A shared Cargo target can otherwise mistake two generated crates for
  // one when the extracted files have the same modification time. Persist
  // the id in the project, so subsequent moves don't change its storage key.
  const kind = split ? 'split' : 'stack'
  const id = createHash('sha256').update(basename(out)).digest('hex').slice(0, 12)
  const name = 'sloy_' + kind + '_' + id
  for (const file of ['Cargo.toml', 'Cargo.lock']) {
    const path = join(out, file)
    const template = readFileSync(path, 'utf8')
    writeFileSync(path, template.replace('name = "sloy_app"', 'name = "' + name + '"'))
  }
  copy('rust-toolchain.toml')
  for (const file of ['src', 'Cargo.toml', 'README.md']) copy('crates/sloy/' + file, 'vendor/sloy/' + file)
  copy('packages/sloy/lib', 'vendor/ui')
  for (const file of [
    'index.html',
    'theme.css',
    'public/icon.svg',
    'public/apple-touch-icon.png',
    'public/icon-192.png',
    'public/icon-512.png',
    'public/manifest.webmanifest',
  ]) {
    copy('examples/packing/' + file, file)
  }
  if (split) copy('examples/packing/lib.rs', 'src/lib.rs')
  const host = readFileSync(join(root, 'examples/packing/main.ts'), 'utf8')
  writeFileSync(
    join(out, 'main.ts'),
    host.replace('./packing.wasm', './app.wasm').replace('packing.v1', name + '.v1'),
  )
  return out
}
if (resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  if (!args[0] || args[0].startsWith('-') || args.length > 2 || (args[1] && args[1] !== '--split')) {
    console.error('npm run create -- <новый-каталог> [--split]')
    process.exitCode = 1
  } else {
    const folder = createApp(args[0], { split: args[1] === '--split' })
    console.log(
      'Sloy   ' + folder + '\n\ncd ' + JSON.stringify(folder) + '\nnpm ci\nnpm run build\nnpm run serve',
    )
  }
}

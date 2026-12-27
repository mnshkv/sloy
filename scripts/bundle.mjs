import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { basename, extname, join, resolve } from 'node:path'
import { createApp } from './new.mjs'

const output = resolve('artifacts')
mkdirSync(output, { recursive: true })
const staging = mkdtempSync(join(output, '.bundle-'))
const files = []
const env = { ...process.env, COPYFILE_DISABLE: '1' }
const run = (cmd, args, cwd = staging) => execFileSync(cmd, args, { env, cwd, encoding: 'utf8' })
function zip(name, cwd, entry) {
  const path = join(staging, name)
  run('zip', ['-q', '-X', '-r', path, entry], cwd)
  run('unzip', ['-tq', path])
  files.push(name)
}
function copySource() {
  const dest = join(staging, 'sloy')
  mkdirSync(dest)
  // Only include project sources, manifests, documentation and public images.
  // Build directories, caches, local configuration and private QA files stay out.
  const allowed = new Set([
    '.ts',
    '.mts',
    '.rs',
    '.css',
    '.mjs',
    '.js',
    '.webmanifest',
    '.svg',
    '.png',
    '.webp',
    '.html',
    '.md',
  ])
  const manifests = new Set([
    'Cargo.toml',
    'Cargo.lock',
    'package.json',
    'package-lock.json',
    'tsconfig.json',
    '.gitignore',
  ])
  const exclude = new Set([
    'target',
    'dist',
    'node_modules',
    '.git',
    'lib',
    '.tools',
    'ocr',
    'test-results',
    'artifacts',
  ])
  for (const name of [
    'Cargo.toml',
    'Cargo.lock',
    'rust-toolchain.toml',
    'README.md',
    'package-lock.json',
    'package.json',
    'playwright.config.ts',
    'vite.config.ts',
    'tsconfig.json',
    '.gitignore',
    '.prettierignore',
    '.prettierrc.json',
  ]) {
    cpSync(name, join(dest, name))
  }
  for (const dir of [
    'apps/notes',
    'crates/notes',
    'crates/sloy',
    'docs',
    'examples/counter',
    'examples/packing',
    'packages/sloy',
    'scripts',
    'templates/app',
    'tests',
  ]) {
    cpSync(dir, join(dest, dir), {
      recursive: true,
      filter: path => {
        const name = basename(path),
          stat = lstatSync(path)
        if (stat.isSymbolicLink() || exclude.has(name)) return false
        if (manifests.has(name)) return true
        return !name.startsWith('.') && (stat.isDirectory() || allowed.has(extname(name)))
      },
    })
  }
  for (const key of [
    'templates/app/.gitignore',
    'apps/notes/public/icon.svg',
    'crates/sloy/src/lib.rs',
    'packages/sloy/src/scene.ts',
  ]) {
    if (!existsSync(join(dest, key))) throw new Error('Missing ' + key)
  }
}
// Ready-to-use generator. Take only whitelisted sources and the built ESM
// library, so creating a project needs neither the Notes app nor npm install.
function copySDK() {
  const src = join(staging, 'sloy')
  const dest = join(staging, 'sloy-sdk')
  for (const path of [
    'scripts/new.mjs',
    'rust-toolchain.toml',
    'templates/app',
    'crates/sloy',
    'examples/counter/lib.rs',
    'examples/packing/lib.rs',
    'examples/packing/main.ts',
    'examples/packing/theme.css',
    'examples/packing/index.html',
    'examples/packing/public',
  ])
    cpSync(join(src, path), join(dest, path), { recursive: true })
  cpSync('packages/sloy/lib', join(dest, 'packages/sloy/lib'), { recursive: true })
  const { version } = JSON.parse(readFileSync('packages/sloy/package.json', 'utf8'))
  writeFileSync(
    join(dest, 'package.json'),
    JSON.stringify(
      {
        name: 'sloy-sdk',
        version,
        private: true,
        type: 'module',
        scripts: { create: 'node scripts/new.mjs' },
      },
      null,
      2,
    ) + '\n',
  )
  cpSync('docs/SDK.md', join(dest, 'README.md'))
  mkdirSync(join(dest, 'docs'))
  // The full guide also refers to integration examples in the source archive.
  const guide = readFileSync('docs/FRAMEWORK.md', 'utf8').replace(
    /\[([^\]]+)\]\((?:\.\.\/(?:apps|crates)\/notes\/|QA\.md#)[^)]+\)/g,
    '$1',
  )
  writeFileSync(join(dest, 'docs/FRAMEWORK.md'), guide)
}
try {
  if (!existsSync('dist/release.json')) throw new Error('Build the production PWA first')
  copySource()
  zip('sloy-source.zip', staging, 'sloy')
  zip('sloy-notes-pwa.zip', resolve('dist'), '.')
  copySDK()
  zip('sloy-sdk.zip', staging, 'sloy-sdk')
  for (const [name, split] of [
    ['sloy-starter', false],
    ['sloy-split', true],
  ]) {
    createApp(join(staging, name), { split })
    zip(name + '.zip', staging, name)
  }
  const [packed] = JSON.parse(
    run(
      'npm',
      ['pack', './packages/sloy/lib', '--ignore-scripts', '--pack-destination', staging, '--json'],
      process.cwd(),
    ),
  )
  if (!packed.files.some(f => f.path === 'index.d.ts') || !packed.files.some(f => f.path === 'worker.js'))
    throw new Error('Incomplete browser package')
  files.push(packed.filename)
  const checks = files.map(name => {
    const bytes = readFileSync(join(staging, name))
    console.log(name, bytes.length, 'bytes')
    return createHash('sha256').update(bytes).digest('hex') + '  ' + name
  })
  writeFileSync(join(staging, 'SHA256SUMS'), checks.join('\n') + '\n')
  for (const name of [...files, 'SHA256SUMS']) renameSync(join(staging, name), join(output, name))
} finally {
  rmSync(staging, { recursive: true, force: true })
}

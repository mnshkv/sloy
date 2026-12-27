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
import { npmCommand } from './npm.mjs'
import { createApp, version } from './new.mjs'
import { output, references, starters, frameworkManifest } from './distribution.mjs'
const json = file => JSON.parse(readFileSync(file, 'utf8'))
const save = (file, value) => writeFileSync(file, JSON.stringify(value, null, 2) + '\n')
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
    '.swift',
    '.kt',
    '.dart',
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
    'gitignore',
    'tsconfig.json',
    'palettes.json',
    'sessions.json',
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
    'playwright.config.ts',
    'vite.catalog.config.mjs',
    'tsconfig.json',
    '.gitignore',
    '.prettierignore',
    '.prettierrc.json',
    'docs/FRAMEWORK.md',
    'docs/APPLICATIONS.md',
    'docs/SDK.md',
    'docs/COMPONENTS.md',
    'docs/THEMING.md',
    'docs/DOCUMENTS.md',
    'docs/PLATFORM.md',
    'tests/ui-fixtures.ts',
    'tests/runtime.spec.ts',
    'tests/page.spec.ts',
    'tests/measured.spec.ts',
    'tests/photos.spec.ts',
    'tests/shaders.spec.ts',
    'tests/application.spec.ts',
    'tests/framework.spec.ts',
    'tests/catalog.spec.ts',
    'tests/document.spec.ts',
    'tests/notebook.spec.ts',
    ...[
      'benchmark-ui',
      'benchmark-shaders',
      'benchmark-documents',
      'notebook-fixture',
      'build-examples',
      'bundle',
      'check-dev',
      'check-reactivity',
      'check-records',
      'check-application',
      'distribution',
      'icons',
      'library',
      'new',
      'npm',
      'rust',
      'serve',
      'sloy',
      'smoke',
      'test-server',
      'verify-bundle',
    ].map(name => 'scripts/' + name + '.mjs'),
  ]) {
    cpSync(name, join(dest, name))
  }
  save(join(dest, 'package.json'), frameworkManifest(json('package.json')))
  for (const dir of [
    'crates/sloy',
    'examples/catalog',
    'examples/counter',
    'examples/packing',
    'packages/sloy',
    'templates/app',
    'templates/project',
    'templates/tabs',
    'templates/minimal',
    'templates/split',
    'templates/notebook',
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
    'templates/app/gitignore',
    'templates/app/size.mjs',
    'templates/app/public/icon.svg',
    'crates/sloy/src/lib.rs',
    'packages/sloy/src/scene.ts',
  ]) {
    if (!existsSync(join(dest, key))) throw new Error('Missing ' + key)
  }
}
// No dependency installation is needed to generate the first project.
function copySDK() {
  const src = join(staging, 'sloy')
  const dest = join(staging, 'sloy-sdk')
  for (const path of [
    'scripts/new.mjs',
    'scripts/npm.mjs',
    'scripts/sloy.mjs',
    'rust-toolchain.toml',
    'templates',
    'crates/sloy',
    'docs/FRAMEWORK.md',
    'docs/APPLICATIONS.md',
    'docs/COMPONENTS.md',
    'docs/THEMING.md',
    'docs/DOCUMENTS.md',
    'docs/PLATFORM.md',
  ])
    cpSync(join(src, path), join(dest, path), { recursive: true })
  renameSync(join(dest, 'templates/app/package-lock.json'), join(dest, 'templates/app/npm-lock.json'))
  cpSync('packages/sloy/lib', join(dest, 'packages/sloy/lib'), { recursive: true })
  for (const file of references) cpSync(join('examples/catalog/dist', file), join(dest, file))
  // The SDK guide moves up one directory in the standalone package.
  const guide = readFileSync(join(src, 'docs/SDK.md'), 'utf8')
  writeFileSync(join(dest, 'README.md'), guide.replaceAll('](FRAMEWORK.md', '](docs/FRAMEWORK.md'))
  save(join(dest, 'package.json'), {
    name: 'sloy-sdk',
    version,
    private: true,
    type: 'module',
    description: 'CLI and templates for Sloy Rust/WebAssembly projects',
    engines: { node: '>=22.13.0' },
    bin: { sloy: './scripts/sloy.mjs' },
    scripts: {
      new: 'node scripts/sloy.mjs new',
      create: 'node scripts/sloy.mjs create',
      doctor: 'node scripts/sloy.mjs doctor',
    },
  })
  return dest
}
function pack(directory, required) {
  const [npm, ...prefix] = npmCommand()
  const [packed] = JSON.parse(
    run(
      npm,
      [...prefix, 'pack', directory, '--ignore-scripts', '--pack-destination', staging, '--json'],
      staging,
    ),
  )
  if (packed.version !== version) throw new Error('Version mismatch in ' + directory)
  const names = new Set(packed.files.map(f => f.path))
  for (const path of required)
    if (!names.has(path)) throw new Error('Missing ' + path + ' in ' + packed.filename)
  files.push(packed.filename)
}
try {
  if (!existsSync('examples/catalog/dist/catalog.wasm')) throw new Error('Run npm run build first')
  copySource()
  zip('sloy-source.zip', staging, 'sloy')
  const sdk = copySDK()
  zip('sloy-sdk.zip', staging, 'sloy-sdk')
  zip('sloy-catalog.zip', resolve('examples/catalog/dist'), '.')
  for (const [name, template] of starters) {
    createApp(join(staging, name), { template })
    zip(name + '.zip', staging, name)
  }
  pack(resolve('packages/sloy/lib'), [
    'index.d.ts',
    'page.js',
    'page.d.ts',
    'page.css',
    'foundation.css',
    'install.css',
    'shaders.js',
    'shaders.d.ts',
    'worker.js',
    'shell.css',
    'base.css',
    'controls.css',
    'tabs.css',
    'runtime.js',
    'picture.js',
    'platform.js',
    'platform.d.ts',
    'themes.css',
  ])
  pack(sdk, [
    ...references,
    'docs/APPLICATIONS.md',
    'docs/THEMING.md',
    'docs/DOCUMENTS.md',
    'docs/PLATFORM.md',
    'packages/sloy/lib/themes.css',
    'scripts/sloy.mjs',
    'scripts/npm.mjs',
    'templates/app/add.mjs',
    'templates/app/size.mjs',
    'templates/project/lib.rs',
    'templates/tabs/src/lib.rs',
    'templates/tabs/public/sessions.json',
    'templates/project/screens/home.rs',
    'templates/minimal/lib.rs',
    'templates/notebook/lib.rs',
    'templates/notebook/library.rs',
    'templates/notebook/screens.rs',
    'templates/app/gitignore',
    'templates/app/npm-lock.json',
    'packages/sloy/lib/index.js',
    'packages/sloy/lib/page.js',
    'packages/sloy/lib/page.d.ts',
    'packages/sloy/lib/page.css',
    'packages/sloy/lib/foundation.css',
    'packages/sloy/lib/install.css',
    'packages/sloy/lib/shaders.js',
    'packages/sloy/lib/shaders.d.ts',
    'crates/sloy/src/state.rs',
    'crates/sloy/src/document.rs',
    'crates/sloy/src/document/order.rs',
    'packages/sloy/lib/editor.js',
  ])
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

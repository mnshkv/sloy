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
import { createApp, localizeCrateLicense, uiFiles, version } from './new.mjs'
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
  // Explicit native sources only. Do not archive local IDE settings, signing
  // material, built apps or Gradle/Xcode caches.
  for (const path of [
    'README.md',
    '.gitignore',
    'diagnostics/probe.js',
    'protocol/check.sh',
    'protocol/Check.kt',
    'protocol/main.swift',
    'protocol/v1.txt',
    'ios/Host',
    'ios/Info.plist',
    'ios/project.yml',
    'android/app/src',
    'android/app/build.gradle.kts',
    'android/settings.gradle.kts',
    'android/gradle.properties',
  ]) {
    const name = join('examples/mini-host', path)
    cpSync(name, join(dest, name), {
      recursive: true,
      filter: file => {
        const info = lstatSync(file)
        return (
          !info.isSymbolicLink() &&
          (info.isDirectory() || file === name || ['.swift', '.xml', '.kt'].includes(extname(file)))
        )
      },
    })
  }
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
    'LICENSE',
    'AGENTS.md',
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
    'docs/MINIAPPS.md',
    'tests/ui-fixtures.ts',
    'tests/host.spec.ts',
    'tests/host-back.spec.ts',
    'tests/runtime.spec.ts',
    'tests/composition.spec.ts',
    'tests/adaptive.spec.ts',
    'tests/settings.spec.ts',
    'tests/actions.spec.ts',
    'tests/refreshable.spec.ts',
    'tests/selection.spec.ts',
    'tests/page.spec.ts',
    'tests/compact-themes.spec.ts',
    'tests/stack-compact.spec.ts',
    'tests/toolbar-overflow.spec.ts',
    'tests/scene-lifetime.spec.ts',
    'tests/measured.spec.ts',
    'tests/reading.spec.ts',
    'tests/growing-editor.spec.ts',
    'tests/rich-text.spec.ts',
    'tests/content-button.spec.ts',
    'tests/tab-panels.spec.ts',
    'tests/menu-panels.spec.ts',
    'tests/photos.spec.ts',
    'tests/shaders.spec.ts',
    'tests/glass.spec.ts',
    'tests/application.spec.ts',
    'tests/conversation.spec.ts',
    'tests/framework.spec.ts',
    'tests/catalog.spec.ts',
    'tests/document.spec.ts',
    'tests/notebook.spec.ts',
    'scripts/upgrade-releases.json',
    ...[
      'capture-upgrade',
      'check-upgrade',
      'check-offline',
      'check-upgrade-pwa',
      'upgrade',
      'upgrade-files',
      'upgrade.test',
      'agent.test',
      'agent-api.test',
      'agent-check.test',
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
      'miniapps',
      'miniapp-driver',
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
    'examples/mini-catalog',
    'examples/counter',
    'examples/packing',
    'packages/sloy',
    'templates/app',
    'templates/project',
    'templates/tabs',
    'templates/conversation',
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
    'LICENSE',
    'AGENTS.md',
    'scripts/new.mjs',
    'scripts/upgrade.mjs',
    'scripts/upgrade-files.mjs',
    'scripts/upgrade-releases.json',
    'scripts/npm.mjs',
    'scripts/sloy.mjs',
    'scripts/serve.mjs',
    'rust-toolchain.toml',
    'templates',
    'crates/sloy',
    'docs/FRAMEWORK.md',
    'docs/APPLICATIONS.md',
    'examples/mini-host',
    'docs/COMPONENTS.md',
    'docs/THEMING.md',
    'docs/DOCUMENTS.md',
    'docs/PLATFORM.md',
    'docs/MINIAPPS.md',
  ])
    cpSync(join(src, path), join(dest, path), { recursive: true })
  localizeCrateLicense(join(dest, 'crates/sloy'))
  renameSync(join(dest, 'templates/app/package-lock.json'), join(dest, 'templates/app/npm-lock.json'))
  cpSync('packages/sloy/lib', join(dest, 'packages/sloy/lib'), { recursive: true })
  for (const file of references) cpSync(join('examples/catalog/dist', file), join(dest, file))
  // In the SDK the generator guide lives at the root.
  for (const file of ['MINIAPPS', 'FRAMEWORK']) {
    const path = join(dest, 'docs', file + '.md')
    writeFileSync(path, readFileSync(path, 'utf8').replace(/\]\(SDK\.md(?=[#)])/g, '](../README.md'))
  }
  const guide = readFileSync(join(src, 'docs/SDK.md'), 'utf8')
  // The SDK guide moves up one level. Its sibling guides stay under docs/.
  writeFileSync(
    join(dest, 'README.md'),
    guide.replace(/\]\(([\w-]+\.md)(?=[#)])/g, '](docs/$1').replaceAll('](../LICENSE)', '](LICENSE)'),
  )
  save(join(dest, 'package.json'), {
    name: 'sloy-sdk',
    version,
    license: json('package.json').license,
    private: true,
    type: 'module',
    description: 'CLI and templates for Sloy Rust/WebAssembly projects',
    engines: { node: '>=22.13.0' },
    bin: { sloy: './scripts/sloy.mjs' },
    scripts: {
      new: 'node scripts/sloy.mjs new',
      upgrade: 'node scripts/sloy.mjs upgrade',
      create: 'node scripts/sloy.mjs create',
      doctor: 'node scripts/sloy.mjs doctor',
      agent: 'node scripts/sloy.mjs agent',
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
  for (const [name, options] of starters) {
    createApp(join(staging, name), options)
    zip(name + '.zip', staging, name)
  }
  pack(resolve('packages/sloy/lib'), [
    ...uiFiles,
    'worker.js',
    'shell.css',
    'controls.css',
    'tabs.css',
    'runtime.js',
    'picture.js',
    'platform.js',
    'platform.d.ts',
  ])
  pack(sdk, [
    'LICENSE',
    'crates/sloy/LICENSE',
    'crates/sloy/src/glass.rs',
    ...references,
    'docs/APPLICATIONS.md',
    'docs/THEMING.md',
    'docs/DOCUMENTS.md',
    'docs/PLATFORM.md',
    'docs/MINIAPPS.md',
    'scripts/sloy.mjs',
    'scripts/npm.mjs',
    'scripts/upgrade.mjs',
    'scripts/upgrade-files.mjs',
    'scripts/upgrade-releases.json',
    'templates/app/add.mjs',
    'templates/app/agent.mjs',
    'templates/app/agent-check.mjs',
    'templates/app/sdk-version.mjs',
    'templates/app/agent-test.mjs',
    'templates/app/agent-verify.mjs',
    'templates/app/agent-api.mjs',
    'templates/app/agent-ui.mjs',
    'templates/app/agent-guide.md',
    'templates/app/records.md',
    'templates/app/forms.md',
    'templates/app/actions.md',
    'templates/app/refresh.md',
    'templates/app/selection.md',
    'templates/app/conversation.md',
    'templates/app/glass.md',
    'templates/app/migration.md',
    'crates/sloy/src/form.rs',
    'crates/sloy/src/row.rs',
    'crates/sloy/src/multi_selection.rs',
    'crates/sloy/src/actions.rs',
    'crates/sloy/src/accessory.rs',
    'crates/sloy/src/popover.rs',
    'crates/sloy/src/calendar.rs',
    'crates/sloy/src/color_panel.rs',
    'crates/sloy/src/sidebar_split.rs',
    'crates/sloy/src/lazy/anchor.rs',
    'crates/sloy/src/growing_editor.rs',
    'crates/sloy/src/rich_text.rs',
    'crates/sloy/src/tab_bar.rs',
    'crates/sloy/src/application/testing/controls.rs',
    'AGENTS.md',
    'templates/app/mock-host.ts',
    'templates/app/direct.ts',
    'examples/mini-host/ios/Host/App.swift',
    'examples/mini-host/android/app/src/main/java/dev/sloy/minihost/MainActivity.kt',
    'templates/app/size.mjs',
    'templates/project/lib.rs',
    'templates/tabs/src/lib.rs',
    'templates/conversation/src/lib.rs',
    'templates/conversation/src/screens.rs',
    'templates/conversation/src/tests.rs',
    'templates/tabs/public/sessions.json',
    'templates/project/screens/home.rs',
    'templates/minimal/lib.rs',
    'templates/notebook/lib.rs',
    'templates/notebook/library.rs',
    'templates/notebook/screens.rs',
    'templates/app/gitignore',
    'templates/app/npm-lock.json',
    ...uiFiles.map(file => 'packages/sloy/lib/' + file),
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

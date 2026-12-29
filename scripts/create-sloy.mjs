// Repack the tested SDK with an initializer. Keep the release directory immutable.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { licensedManifest } from '../packages/create-sloy/packument.mjs'
import { version } from './new.mjs'
import { npmCommand } from './npm.mjs'

const { values } = parseArgs({ options: { sdk: { type: 'string' }, out: { type: 'string' } } })
const archive = resolve(values.sdk ?? 'artifacts/next/sloy-sdk-' + version + '.tgz')
const out = resolve(values.out ?? 'artifacts/create-sloy')
const sha = data => createHash('sha256').update(data).digest('hex')
const read = file => readFileSync(file, 'utf8')
if (!existsSync(archive))
  throw new Error('Сначала выполните npm run bundle или укажите --sdk <путь к TGZ>.')
const input = readFileSync(archive)
const sums = join(dirname(archive), 'SHA256SUMS')
if (existsSync(sums))
  assert(
    read(sums)
      .split('\n')
      .includes(sha(input) + '  ' + basename(archive)),
    'SDK checksum mismatch',
  )

// Only plain files inside package/ are produced by npm pack. Use the same
// bytes for inspection and extraction, including with a custom --sdk path.
const tar = (...args) => execFileSync('tar', args, { input, encoding: 'utf8' })
const paths = tar('-tzf', '-').trimEnd().split('\n')
const details = tar('-tvzf', '-').trimEnd().split('\n')
assert.equal(paths.length, new Set(paths).size, 'Duplicate SDK files')
assert.equal(paths.length, details.length)
assert(
  details.every(line => line.startsWith('-')),
  'Unexpected link or directory in SDK',
)
assert(
  paths.every(path => /^package\/(?:[\w-][\w.-]*\/)*[\w-][\w.-]*$/.test(path)),
  'Unexpected path in SDK',
)
const manifest = licensedManifest(input)
assert.equal(manifest.name, 'sloy-sdk')
assert.equal(manifest.version, version)
mkdirSync(out, { recursive: true })
const staging = mkdtempSync(join(out, '.create-sloy-'))
try {
  tar('-xzf', '-', '-C', staging)
  const pkg = join(staging, 'package')
  assert.equal(JSON.parse(read(join(pkg, 'packages/sloy/lib/package.json'))).version, version)
  for (const file of [
    'scripts/sloy.mjs',
    'scripts/new.mjs',
    'scripts/upgrade.mjs',
    'scripts/upgrade-files.mjs',
    'scripts/upgrade-releases.json',
    'scripts/npm.mjs',
    'AGENTS.md',
    'templates/app/agent.mjs',
    'templates/conversation/src/lib.rs',
    'templates/conversation/src/screens.rs',
    'templates/conversation/src/tests.rs',
    'templates/app/agent-api.mjs',
    'templates/app/agent-ui.mjs',
    'templates/app/agent-check.mjs',
    'templates/app/sdk-version.mjs',
    'templates/app/agent-test.mjs',
    'templates/app/agent-verify.mjs',
    'templates/app/agent-guide.md',
    'templates/app/add.mjs',
    'templates/app/records.md',
    'templates/app/forms.md',
    'templates/app/actions.md',
    'templates/app/refresh.md',
    'templates/app/selection.md',
    'templates/app/reactivity.md',
    'templates/app/conversation.md',
    'templates/app/glass.md',
    'templates/app/migration.md',
  ]) {
    assert.equal(read(join(pkg, file)), read(file), 'Stale SDK file ' + file)
  }
  const launcher = 'packages/create-sloy'
  mkdirSync(join(pkg, launcher))
  const files = ['index.mjs', 'prompts.mjs'].map(name => launcher + '/' + name)
  for (const file of files) copyFileSync(file, join(pkg, file))
  chmodSync(join(pkg, files[0]), 0o755)
  renameSync(join(pkg, 'README.md'), join(pkg, 'SDK.md'))
  copyFileSync(join(launcher, 'README.md'), join(pkg, 'README.md'))
  const creator = {
    name: 'create-sloy',
    version,
    description: 'Create a Sloy Rust/WebAssembly app with a bundled SDK',
    type: 'module',
    engines: manifest.engines,
    license: manifest.license,
    bin: { 'create-sloy': './' + files[0] },
    repository: { type: 'git', url: 'git+https://github.com/mnshkv/sloy.git', directory: launcher },
  }
  writeFileSync(join(pkg, 'package.json'), JSON.stringify(creator, null, 2) + '\n')
  const [npm, ...prefix] = npmCommand()
  const [packed] = JSON.parse(
    execFileSync(npm, [...prefix, 'pack', pkg, '--ignore-scripts', '--json'], {
      cwd: staging,
      encoding: 'utf8',
    }),
  )
  const name = 'create-sloy-' + version + '.tgz'
  assert.equal(packed.filename, name)
  const expected = [...paths.map(file => file.slice('package/'.length)), ...files, 'SDK.md']
  assert.deepEqual(packed.files.map(file => file.path).sort(), expected.sort(), 'Different SDK inventory')
  const bytes = readFileSync(join(staging, name))
  assert.equal(licensedManifest(bytes).name, 'create-sloy')
  writeFileSync(join(staging, name + '.sha256'), sha(bytes) + '  ' + name + '\n')
  for (const file of [name, name + '.sha256']) renameSync(join(staging, file), join(out, file))
  console.log(join(out, name))
} finally {
  rmSync(staging, { force: true, recursive: true })
}

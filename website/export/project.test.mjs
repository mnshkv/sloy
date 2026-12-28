import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, sep } from 'node:path'
import { inflateRawSync } from 'node:zlib'
import { after, before, test } from 'node:test'
import { unzipSync } from 'fflate'
import { createApp } from '../../scripts/new.mjs'
import { agentTask } from '../agent.mjs'
import { exportRust, presets } from '../playground/source.mjs'
import { optionsFor, targets, templates, themes } from '../shared.mjs'
import { buildTemplates } from './build.mjs'
import { projectZip } from './project.mjs'

const baseURL = 'https://sloy.example/sloy/v1/templates/'
const license = readFileSync(new URL('../../LICENSE', import.meta.url))
const root = mkdtempSync(join(tmpdir(), 'sloy-zip-test-'))
const page = { ...optionsFor('page', 'hig', 'Counter'), baseURL }
let bundle

before(async () => {
  await buildTemplates(join(root, 'templates'))
  bundle = readFileSync(join(root, 'templates', 'projects.bin'))
})
after(() => rmSync(root, { recursive: true, force: true }))

function compare(zip, options) {
  assert(zip instanceof Uint8Array)
  const files = unzipSync(zip)
  const { name, rust } = options
  const dir = createApp(join(root, name), options)
  const paths = readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter(item => item.isFile())
    .map(item => relative(root, join(item.parentPath, item.name)).split(sep).join('/'))
    .sort()
  assert.deepEqual(Object.keys(files).sort(), paths)
  for (const path of ['vendor/sloy/LICENSE', 'vendor/ui/LICENSE', 'public/sloy-license.txt']) {
    assert(license.equals(files[name + '/' + path]), 'Incorrect license in ' + path)
  }
  const task = agentTask(options)
  const references = task.match(/\b(?:[\w-]+\/)*[\w-]+\.(?:md|mjs|json|rs|ts)\b/g) ?? []
  for (const path of [
    ...references,
    'AGENTS.md',
    'agent.mjs',
    'agent-api.mjs',
    'agent-ui.mjs',
    'agent-check.mjs',
    'agent-test.mjs',
    'agent-verify.mjs',
    'agent-npm.mjs',
  ])
    assert(files[name + '/' + path]?.length, 'Missing agent file ' + path)
  for (const path of paths) {
    const expected =
      rust && path === name + '/src/lib.rs' ? Buffer.from(rust) : readFileSync(join(root, path))
    assert(expected.equals(files[path]), path + ' differs from the SDK')
  }
  rmSync(dir, { recursive: true })
}

test('all eight presets, themes and targets unpack byte-for-byte like the CLI', async t => {
  const calls = t.mock.method(globalThis, 'fetch', async () => new Response(bundle))
  for (const { id } of templates) {
    for (const theme of themes) {
      for (const target of targets) {
        const options = { ...optionsFor(id, theme, 'A_' + id + '-' + theme + '6', target), baseURL }
        compare(await projectZip(options), options)
      }
    }
  }
  assert.equal(calls.mock.callCount(), 48)
  compare(await projectZip({ ...page, target: 'pwa' }), page)
  const header = JSON.parse(bundle.subarray(32, bundle.indexOf(10, 32)).toString())
  assert.equal(Object.keys(header.variants).length, 16)
  const extra = JSON.parse(inflateRawSync(bundle.subarray(bundle.indexOf(10, 32) + 1 + header.delta)))
  for (const target of ['web', 'embedded']) {
    const mode = extra.overrides[target]
    assert.equal(Object.keys(mode).length, 16)
    for (const delta of Object.values(mode)) {
      assert.equal(delta['public/icon-512.png'], null)
      assert(!Object.keys(delta).some(path => path.startsWith('vendor/')))
    }
  }
  for (const path of ['vendor/sloy/Cargo.toml', 'vendor/ui/package.json', 'public/icon-512.png']) {
    assert(Object.hasOwn(header.shared, path))
    assert(Object.values(header.variants).every(tree => !Object.hasOwn(tree, path)))
  }
})

test('Playground replaces only src/lib.rs and requests one static resource with no user data', async t => {
  const calls = t.mock.method(globalThis, 'fetch', async () => new Response(bundle))
  const rust = '// Проект на Rust, $&\nfn main() { println!("🍋"); }\n'
  for (const name of ['A', 'Z'.repeat(48)]) {
    for (const target of targets) {
      const options = { ...page, name, rust, target }
      compare(await projectZip(options), options)
    }
  }
  for (const {
    arguments: [url, init],
  } of calls.mock.calls) {
    assert.equal(url.href, baseURL + 'projects.bin')
    assert.deepEqual(init, { credentials: 'omit', referrerPolicy: 'no-referrer' })
  }
})

test('agent context and API work in the extracted Playground project before npm ci', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response(bundle))
  const options = optionsFor('page', 'material3', 'SloyPlayground')
  const rust = exportRust(presets[0].code, options)
  const zip = await projectZip({ ...options, rust, baseURL })
  const cwd = join(root, options.name)
  for (const [path, contents] of Object.entries(unzipSync(zip))) {
    const file = join(root, path)
    assert(file.startsWith(cwd + sep))
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, contents)
  }
  const run = (...args) =>
    JSON.parse(execFileSync(process.execPath, ['agent.mjs', ...args, '--json'], { cwd, encoding: 'utf8' }))
  const context = run('context')
  assert(context.ok && context.files['src/lib.rs'])
  assert.equal(context.project.profile, 'page')
  assert.equal(context.project.target, 'pwa')
  assert.equal(context.project.theme, options.theme)
  const api = run('api', 'View::button')
  assert(api.ok && api.total > 0)
  assert.equal(api.profile, context.project.profile)
})

test('invalid file names, presets or Rust overrides are rejected before fetching', async t => {
  const calls = t.mock.method(globalThis, 'fetch', async () => new Response(bundle))
  for (const name of [
    undefined,
    null,
    '',
    '.',
    '..',
    '../dir',
    'a/dir',
    'X\\Y',
    'B\n',
    'Счётчик',
    '0A',
    '-X',
    'X'.repeat(49),
  ]) {
    await assert.rejects(projectZip({ ...page, name }), /латинской буквы/)
  }
  for (const patch of [
    { template: 'unknown' },
    { template: 'app' },
    { theme: 'custom' },
    { target: '' },
    { target: null },
    { target: 'native' },
    { compact: 'yes' },
    { rust: '' },
    { rust: false },
    { compact: false, rust: 'rust' },
    { template: 'stack', rust: 'rust' },
    { baseURL: 'file:///templates/' },
    { baseURL: 'https://example.test/templates' },
  ])
    await assert.rejects(projectZip({ ...page, ...patch }))
  assert.equal(calls.mock.callCount(), 0)
})

test('missing, damaged, truncated or unsafe project data fails closed', async t => {
  let response = new Response('', { status: 404 })
  t.mock.method(globalThis, 'fetch', async () => response)
  await assert.rejects(projectZip(page), /загрузить шаблоны/)
  const damaged = Buffer.from(bundle)
  damaged[damaged.length - 1] ^= 1
  for (const bytes of [damaged, bundle.subarray(0, -20), '<html>404</html>']) {
    response = new Response(bytes)
    await assert.rejects(projectZip(page), /прочитать шаблон/)
  }
  const end = bundle.indexOf(10, 32)
  const header = JSON.parse(bundle.subarray(32, end).toString())
  // A page updated before projects.bin must never silently install PWA
  // files for a direct launch.
  delete header.delta
  const legacy = Buffer.concat([Buffer.from(JSON.stringify(header) + '\n'), bundle.subarray(end + 1)])
  const bytes = Buffer.concat([createHash('sha256').update(legacy).digest(), legacy])
  response = new Response(bytes)
  await assert.rejects(projectZip({ ...page, target: 'web' }), /прочитать шаблон/)
  response = new Response(bytes)
  compare(await projectZip(page), page)
  header.shared['../../other'] = 0
  const data = Buffer.concat([Buffer.from(JSON.stringify(header) + '\n'), bundle.subarray(end + 1)])
  response = new Response(Buffer.concat([createHash('sha256').update(data).digest(), data]))
  await assert.rejects(projectZip(page), /прочитать шаблон/)
})

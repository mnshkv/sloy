import assert from 'node:assert/strict'
import { execFile, execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { PassThrough } from 'node:stream'
import test, { after, before } from 'node:test'
import { promisify } from 'node:util'
import { packument } from '../packages/create-sloy/packument.mjs'
import { wizard } from '../packages/create-sloy/prompts.mjs'
import { version } from './new.mjs'
import { npmCommand } from './npm.mjs'

const tmp = mkdtempSync(join(tmpdir(), 'sloy-creator-'))
const sdk = resolve('artifacts/next/sloy-sdk-' + version + '.tgz')
const tgz = join(tmp, 'packed', 'create-sloy-' + version + '.tgz')
const root = join(tmp, 'package')
const cli = join(root, 'packages/create-sloy/index.mjs')
const read = file => readFileSync(file, 'utf8')
const json = file => JSON.parse(read(file))
const app = name => json(join(tmp, name, 'package.json')).sloy
const sha = file => createHash('sha256').update(readFileSync(file)).digest('hex')
const env = {
  ...process.env,
  CI: '1',
  npm_config_offline: 'true',
  npm_config_update_notifier: 'false',
  npm_config_fund: 'false',
  npm_config_audit: 'false',
  npm_config_fetch_retries: '0',
  npm_config_userconfig: join(tmp, 'npmrc'),
  npm_config_registry: 'http://127.0.0.1:1/',
}
const [npm, ...prefix] = npmCommand()
const launch = (args, cache, offline = true, overrides = {}) =>
  promisify(execFile)(npm, [...prefix, ...args], {
    cwd: tmp,
    env: { ...env, npm_config_cache: join(tmp, cache), npm_config_offline: String(offline), ...overrides },
    encoding: 'utf8',
    timeout: 30000,
  })

before(() => {
  execFileSync(process.execPath, ['scripts/create-sloy.mjs', '--sdk', sdk, '--out', join(tmp, 'packed')], {
    env,
  })
  execFileSync('tar', ['-xzf', tgz, '-C', tmp])
})
after(() => rmSync(tmp, { force: true, recursive: true }))

test('npm pack keeps every SDK file including the lock, CLI, Wasm catalog and docs', () => {
  assert.equal(read(tgz + '.sha256'), sha(tgz) + '  ' + basename(tgz) + '\n')
  const original = join(tmp, 'original')
  mkdirSync(original)
  execFileSync('tar', ['-xzf', sdk, '-C', original])
  const copy = join(original, 'package')
  for (const entry of readdirSync(copy, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue
    const file = join(entry.parentPath, entry.name)
    const relative = file.slice(copy.length + 1)
    if (relative === 'package.json') continue
    const destination = join(root, relative === 'README.md' ? 'SDK.md' : relative)
    assert.equal(sha(destination), sha(file), relative)
  }
  const manifest = json(join(root, 'package.json'))
  assert.equal(manifest.name, 'create-sloy')
  assert.equal(manifest.version, version)
  assert.equal(manifest.scripts, undefined)
  assert.equal(manifest.dependencies, undefined)
})

test('the installer exposes the unmodified license bundled with the SDK', () => {
  const source = readFileSync('LICENSE')
  assert.equal(json(join(root, 'package.json')).license, 'SEE LICENSE IN LICENSE')
  assert(readFileSync(join(root, 'LICENSE')).equals(source))
  assert(execFileSync(process.execPath, [cli, '--license'], { cwd: tmp, env }).equals(source))
})

test('the packer and static registry reject a missing, changed or mislabelled license', () => {
  const folder = join(tmp, 'license-fixture')
  const pkg = join(folder, 'package')
  mkdirSync(pkg, { recursive: true })
  const bad = join(folder, 'altered.tgz')
  const original = json(join(root, 'package.json'))
  const hash = sha(tgz)
  for (const [license, text, expected] of [
    [original.license, null, /Missing or unreadable package\/LICENSE/],
    [original.license, 'truncated', /Package LICENSE differs/],
    ['MIT', read('LICENSE'), /invalid package license/],
  ]) {
    if (text !== null) writeFileSync(join(pkg, 'LICENSE'), text)
    for (const name of ['create-sloy', 'sloy-sdk']) {
      writeFileSync(join(pkg, 'package.json'), JSON.stringify({ ...original, name, license }))
      execFileSync(
        'tar',
        ['-czf', bad, '-C', folder, 'package/package.json', ...(text !== null ? ['package/LICENSE'] : [])],
        { env: { ...env, COPYFILE_DISABLE: '1' } },
      )
      if (name === 'create-sloy') {
        assert.throws(() => packument(bad, 'https://example.org/installer.tgz'), expected)
      } else {
        const result = spawnSync(
          process.execPath,
          ['scripts/create-sloy.mjs', '--sdk', bad, '--out', join(tmp, 'packed')],
          { env, encoding: 'utf8' },
        )
        assert.notEqual(result.status, 0)
        assert.match(result.stderr, expected)
        assert.equal(sha(tgz), hash)
      }
    }
  }
})

test('bad checksums stop the packer before it replaces any output', () => {
  const bad = join(tmp, 'bad.tgz')
  writeFileSync(bad, 'truncated')
  writeFileSync(join(tmp, 'SHA256SUMS'), '0'.repeat(64) + '  bad.tgz\n')
  const hash = sha(tgz)
  const result = spawnSync(
    process.execPath,
    ['scripts/create-sloy.mjs', '--sdk', bad, '--out', join(tmp, 'packed')],
    { env, encoding: 'utf8' },
  )
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /SDK checksum mismatch/)
  assert.equal(sha(tgz), hash)
})

test('a local tarball runs with an empty npm cache and no network', async () => {
  const { stdout } = await launch(
    ['exec', '--offline', '--yes', '--package=' + tgz, '--', 'create-sloy', 'Мой проект', '--yes'],
    'local-cache',
  )
  assert.match(stdout, /cd .*Мой проект.*\r?\nnpm ci\r?\nnpm run dev/)
  assert.deepEqual(app('Мой проект'), { version, template: 'app', theme: 'hig' })
  assert(!existsSync(join(tmp, 'Мой проект/node_modules')))
})

async function answer(directory, values) {
  const input = new PassThrough()
  const output = new PassThrough()
  output.on('data', data => {
    if (!data.toString().endsWith('› ')) return
    const value = values.shift()
    setImmediate(() => (value === undefined ? input.end() : input.write(value + '\n')))
  })
  try {
    return await wizard(directory, input, output)
  } finally {
    input.destroy()
    output.destroy()
  }
}

test('wizard choices generate all nine projects with both themes and all three launch targets', async () => {
  const choices = [
    ['app'],
    ['minimal', true],
    ['stack', true],
    ['tabs'],
    ['split'],
    ['notes'],
    ['minimal'],
    ['stack'],
    ['conversation'],
  ]
  for (const [i, [template, compact]] of choices.entries()) {
    const name = 'demo-' + i
    const theme = i % 2 ? 'hig' : 'material3'
    const target = ['pwa', 'web', 'embedded'][i % 3]
    const args = await answer(join(tmp, name), [String(i + 1), theme, target])
    execFileSync(process.execPath, [cli, ...args], { cwd: tmp, env })
    assert.deepEqual(app(name), {
      version,
      template,
      theme,
      ...(compact && { compact }),
      ...(target !== 'pwa' && { target }),
    })
    const manifest = join(tmp, name, 'public/manifest.webmanifest')
    if (target === 'pwa') assert.equal(json(manifest).name, name)
    else assert(!existsSync(manifest))
    assert.equal(existsSync(join(tmp, name, 'mock-host.ts')), target === 'embedded')
    assert(existsSync(join(tmp, name, 'vendor/ui/host.js')))
    assert(existsSync(join(tmp, name, 'vendor/sloy/src/lib.rs')))
    assert(existsSync(join(tmp, name, 'vendor/ui/index.js')))
    for (const file of ['vendor/sloy/LICENSE', 'vendor/ui/LICENSE', 'public/sloy-license.txt']) {
      assert.equal(sha(join(tmp, name, file)), sha('LICENSE'), file)
    }
    if (compact)
      assert(
        read(join(tmp, name, 'main.ts')).includes('@sloy/ui/' + (template === 'stack' ? 'stack' : 'page')),
      )
  }
})

test('the wizard accepts defaults, retries a choice and cancels on EOF without creating a directory', async () => {
  const path = join(tmp, 'Cancelled')
  assert.deepEqual(await answer(undefined, [path, '', '', '']), [path, '--app', '--theme', 'hig'])
  assert.deepEqual(await answer(path, ['wrong', 'page', 'bad', '2', 'invalid', '3']), [
    path,
    '--minimal',
    '--compact',
    '--theme',
    'material3',
    '--target',
    'embedded',
  ])
  await assert.rejects(answer(path, ['stack', 'hig']), { name: 'AbortError' })
  assert(!existsSync(path))
})

test('non-interactive errors and existing directories never leave a new or overwritten project', () => {
  const path = join(tmp, 'Existing')
  mkdirSync(path)
  writeFileSync(join(path, 'keep'), 'unchanged')
  for (const args of [
    [],
    ['Existing', '--yes'],
    ['Invalid', '--compact', '--tabs'],
    ['Invalid', '--theme', 'bad'],
    ['Invalid', '--target'],
    ['Invalid', '--target', ''],
    ['Invalid', '--target', 'native'],
    ['Invalid', '--target', 'pwa', '--target', 'web'],
    ['Invalid', '--compact', '--shaders'],
  ]) {
    const result = spawnSync(process.execPath, [cli, ...args], { cwd: tmp, env, encoding: 'utf8' })
    assert.equal(result.status, 1, result.stderr)
    assert.match(result.stderr, /Sloy/)
  }
  assert.deepEqual(readdirSync(path), ['keep'])
  assert.equal(read(join(path, 'keep')), 'unchanged')
  assert(!existsSync(join(tmp, 'Invalid')))
  assert.equal(
    execFileSync(process.execPath, [cli, '--version'], { cwd: tmp, env, encoding: 'utf8' }).trim(),
    version,
  )
})

test('npm create and npm exec can use a static site under a path prefix with no public registry', async t => {
  const data = readFileSync(tgz)
  const path = '/sloy/v' + version + '/' + basename(tgz)
  const requests = []
  const server = createServer((req, res) => {
    requests.push(req.url)
    res.setHeader('Content-Type', 'application/octet-stream')
    if (req.url === '/sloy/create-sloy') res.end(JSON.stringify(metadata))
    else if (req.url === path) res.end(data)
    else res.writeHead(404).end()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const base = 'http://127.0.0.1:' + server.address().port
  const url = base + path
  const metadata = packument(tgz, url)
  assert.equal(metadata['dist-tags'].latest, version)
  assert.equal(metadata.versions[version].license, 'SEE LICENSE IN LICENSE')
  assert.deepEqual(metadata.versions[version].dist, {
    tarball: url,
    integrity: 'sha512-' + createHash('sha512').update(data).digest('base64'),
  })
  await launch(
    [
      'create',
      'sloy',
      '--registry=' + base + '/sloy/',
      '--yes',
      'Trips',
      '--',
      '--stack',
      '--compact',
      '--theme',
      'material3',
      '--name',
      'В дорогу',
    ],
    'registry-cache',
    false,
  )
  assert.deepEqual(app('Trips'), { version, template: 'stack', theme: 'material3', compact: true })
  assert.equal(json(join(tmp, 'Trips/public/manifest.webmanifest')).name, 'В дорогу')
  assert.deepEqual(new Set(requests), new Set(['/sloy/create-sloy', path]))
  requests.length = 0
  // The site's copyable command places the directory before npm options.
  // Accept npm's install prompt in CI. Its separator must preserve the CLI's --yes.
  await launch(
    [
      'create',
      'sloy',
      'MyApp',
      '--registry=' + base + '/sloy/',
      '--',
      '--yes',
      '--compact',
      '--theme',
      'material3',
    ],
    'site-cache',
    false,
    { npm_config_yes: 'true' },
  )
  assert.deepEqual(app('MyApp'), { version, template: 'minimal', theme: 'material3', compact: true })
  assert.deepEqual(new Set(requests), new Set(['/sloy/create-sloy', path]))
  requests.length = 0
  await launch(
    [
      'exec',
      '--yes',
      '--package=' + url,
      '--',
      'create-sloy',
      'Counter',
      '--compact',
      '--target',
      'embedded',
    ],
    'url-cache',
    false,
  )
  assert.deepEqual(app('Counter'), {
    version,
    template: 'minimal',
    theme: 'hig',
    target: 'embedded',
    compact: true,
  })
  assert.deepEqual(new Set(requests), new Set([path]))
})

test('the packument rejects the wrong npm package and non-public URLs', () => {
  assert.throws(() => packument(sdk, 'https://example.org/file.tgz'), assert.AssertionError)
  for (const url of [
    'file:///tmp/local',
    'http://example.org/file.tgz',
    'https://me@example.org/file.tgz#abc',
  ]) {
    assert.throws(() => packument(tgz, url), assert.AssertionError)
  }
})

test('create-sloy supports unattended planning, exact JSON results and conflicts from the TGZ', () => {
  const args = ['Agent project', '--target', 'web', '--json']
  const create = (extra, status = 0) => {
    const result = spawnSync(process.execPath, [cli, ...args, ...extra], {
      cwd: tmp,
      env,
      encoding: 'utf8',
      timeout: 10000,
    })
    assert.equal(result.status, status, result.stdout + result.stderr)
    assert.equal(result.stderr, '')
    return JSON.parse(result.stdout)
  }
  const preview = create(['--dry-run'])
  assert.equal(preview.project.template, 'app')
  assert.equal(preview.project.target, 'web')
  const dir = join(tmp, 'Agent project')
  assert(!existsSync(dir))
  assert.deepEqual(create([]).project, preview.project)
  assert(existsSync(join(dir, 'AGENTS.md')))
  assert.equal(create([], 1).error.code, 'PATH_EXISTS')
  assert(!existsSync(join(dir, 'node_modules')))
  const response = JSON.parse(
    execFileSync(process.execPath, ['agent.mjs', 'context', '--json'], { cwd: dir, env, encoding: 'utf8' }),
  )
  assert.equal(response.project.target, 'web')
})

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import test from 'node:test'

function run(args, env = {}) {
  const result = spawnSync(process.execPath, ['scripts/ci.mjs', ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...env },
    timeout: 10000,
  })
  if (result.error) throw result.error
  return result
}

function plan(...args) {
  const result = run([...args, '--dry-run'])
  assert.equal(result.status, 0, result.stderr)
  return result.stdout
    .trim()
    .split('\n')
    .map(line => line.replace(/^> /, ''))
}

test('default PR checks include Rust profiles and both browsers through npm test', () => {
  const pr = plan()
  assert.deepEqual(pr, plan('pr'))
  assert(pr[0].includes('scripts/release.test.mjs'))
  assert(pr.includes('npm run format:check'))
  assert(pr.includes('npm run lint'))
  assert(pr.some(line => line.includes('serde-json-input')))
  assert.equal(pr.at(-1), 'npm test')
  assert(!pr.some(line => /bundle|site:/.test(line)))
})

test('each distribution stage builds its inputs and a combined run reuses them', () => {
  const build = ['npm run bundle', 'npm run bundle:create-sloy']
  const site = ['npm run site:render', 'npm run site:test']
  const sdk = [
    'npm run test:agent',
    'npm run test:create-sloy',
    'npm run verify:bundle',
    'npm run test:sdk',
    'node scripts/check-offline.mjs',
    'node scripts/miniapps.mjs',
    'npm run test:mini-catalog',
  ]
  assert.deepEqual(plan('site'), [...build, ...site])
  assert.deepEqual(plan('sdk'), [...build, ...sdk])
  assert.deepEqual(plan('site', 'sdk', 'site'), [...build, ...sdk, ...site])
  assert.deepEqual(plan('all'), [...plan(), 'node scripts/bundle.mjs', build[1], ...sdk, ...site])
  assert.deepEqual(plan('all'), plan('pr', 'site', 'sdk'))
  assert(plan('sdk', '--offline').includes('npm run verify:bundle -- --offline'))
})

test('unknown stages and flags fail before the first command', () => {
  for (const args of [['sdk', 'missing'], ['--unknown'], ['constructor'], ['pr', 'all', 'typo']]) {
    const result = run([...args, '--dry-run'])
    assert.equal(result.status, 2)
    assert.equal(result.stdout, '')
    assert.match(result.stderr, /node scripts\/ci.mjs/)
  }
  assert.equal(run(['--help']).status, 0)
})

test('offline mode reaches child commands and their first failure stops the run', t => {
  const dir = mkdtempSync(join(tmpdir(), 'sloy check-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  // npmCommand accepts a local npm-cli.js. This fixture never starts a build.
  const cli = join(dir, 'npm-cli.js')
  writeFileSync(
    cli,
    `
    if (process.env.CI !== '1' || process.env.CARGO_NET_OFFLINE !== 'true' ||
        process.env.npm_config_offline !== 'true') process.exit(21)
    if (process.argv[3] === 'bundle:create-sloy') process.exit(17)
  `,
  )
  const result = run(['sdk', 'site', '--offline'], { npm_execpath: cli })
  assert.equal(result.status, 17, result.stderr)
  assert.equal(result.stdout.trim(), '> npm run bundle\n> npm run bundle:create-sloy')
})

test('functional mode keeps SDK, web, embedded and browser flows separate from performance suites', () => {
  const commands = plan('all', '--offline', '--functional')
  assert(commands.includes('npm run test:agent'))
  assert(commands.includes('npm run test:e2e'))
  assert(commands.includes('node scripts/check-reactivity.mjs --functional'))
  assert(commands.includes('node scripts/check-application.mjs --functional'))
  assert(commands.includes('npm run verify:bundle -- --offline --functional'))
  assert(commands.includes('npm run test:sdk -- --functional'))
  assert(commands.includes('node scripts/check-offline.mjs'))
  assert(commands.includes('node examples/mini-catalog/check.mjs --functional'))
  assert(!commands.some(x => /bench|test:wire|test:mini-catalog|^npm test$/.test(x)))
})

test('one functional job reuses the framework build for SDK and site', () => {
  const framework = plan('pr', '--functional')
  const distribution = plan('sdk', 'site', '--functional')
  assert.equal(distribution[0], 'npm run bundle')
  assert.deepEqual(
    [...framework, 'node scripts/bundle.mjs', ...distribution.slice(1)],
    plan('all', '--functional'),
  )
})

test('the runner probe stays separate from framework, SDK and website builds', () => {
  const probe = 'node scripts/check-runner.mjs'
  assert.deepEqual(plan('runner', '--functional'), [probe])
  assert.deepEqual(plan('changed', 'scripts/check-runner.mjs'), [probe])
  assert(!plan('all', '--functional').includes(probe))
  assert.equal(run(['runner', 'pr', '--dry-run']).status, 2)
})

test('the ARM runner can serialize Playwright without changing the local default', () => {
  for (const [serial, workers] of [
    ['1', 1],
    ['', 2],
  ]) {
    const result = spawnSync(
      process.execPath,
      [
        '--experimental-strip-types',
        '--input-type=module',
        '-e',
        "import config from './playwright.config.ts'; console.log(config.workers)",
      ],
      {
        env: { ...process.env, SLOY_SERIAL_BROWSER_TESTS: serial },
        encoding: 'utf8',
      },
    )
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.stdout.trim(), String(workers))
  }
})

test('local mode accepts an explicit scope without adding any general CI steps', () => {
  assert.deepEqual(plan('changed', 'scripts/ci.mjs'), ['node --test scripts/ci.test.mjs'])
  assert.equal(
    plan('changed', 'tests/growing-editor.spec.ts:7').at(-1),
    'SLOY_TEST_SERVERS= npm run test:e2e -- tests/growing-editor.spec.ts:7',
  )
  assert.equal(
    plan('changed', 'tests/application.spec.ts', 'tests/conversation.spec.ts').at(-1),
    'SLOY_TEST_SERVERS=conversation,tabs npm run test:e2e -- tests/application.spec.ts tests/conversation.spec.ts',
  )
  assert.equal(run(['changed', '--base', 'HEAD', 'scripts/ci.mjs', '--dry-run']).status, 2)
  assert.equal(run(['pr', '--base', 'HEAD', '--dry-run']).status, 2)
})

test('a UI rebuild keeps the last library readable until the new exports are complete', t => {
  const dir = mkdtempSync(join(tmpdir(), 'sloy ui build-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const root = join(dir, 'packages/sloy')
  const lib = join(root, 'lib')
  const bin = join(dir, 'node_modules/typescript/bin')
  for (const path of [lib, join(root, 'src'), bin]) mkdirSync(path, { recursive: true })
  const manifest = readFileSync('packages/sloy/package.json', 'utf8')
  const entries = Object.values(JSON.parse(manifest).exports)
  const modules = entries.filter(f => f.endsWith('.ts')).map(f => basename(f, '.ts'))
  writeFileSync(join(root, 'package.json'), manifest)
  writeFileSync(join(dir, 'LICENSE'), 'fixture')
  for (const file of ['worker.js', 'offline.d.mts', 'README.md', 'src/pwa-retry.js', ...entries])
    writeFileSync(join(root, file), 'new')
  for (const file of ['base.css', 'index.js', 'obsolete.js']) writeFileSync(join(lib, file), 'old')
  symlinkSync(join(dir, 'LICENSE'), join(lib, 'README.md'), 'file')
  mkdirSync(join(root, '.lib-unrelated'))
  const before = readdirSync(root).sort()
  // Observe the live files from inside the compiler, without timers or a watcher.
  writeFileSync(
    join(bin, 'tsc'),
    `
    const { mkdirSync, readFileSync, writeFileSync } = require('node:fs')
    const { join } = require('node:path')
    const flag = process.argv.indexOf('--outDir')
    const out = flag < 0 ? 'packages/sloy/lib' : process.argv[flag + 1]
    mkdirSync(out, { recursive: true })
    for (const name of ${JSON.stringify(modules)}) {
      writeFileSync(join(out, name + '.js'), 'new')
      if (process.env.UI_FIXTURE !== 'incomplete') writeFileSync(join(out, name + '.d.ts'), 'new')
    }
    for (const file of ['base.css', 'index.js'])
      if (readFileSync(join('packages/sloy/lib', file), 'utf8') !== 'old') throw Error('Live output changed')
    if (process.env.UI_FIXTURE === 'broken') throw Error('Compilation failed')
  `,
  )
  const build = mode =>
    spawnSync(process.execPath, [resolve('scripts/library.mjs')], {
      cwd: dir,
      encoding: 'utf8',
      env: { ...process.env, UI_FIXTURE: mode },
    })
  for (const mode of ['broken', 'incomplete', 'ready']) {
    const result = build(mode)
    const ready = mode === 'ready'
    assert.equal(result.status, ready ? 0 : 1, result.stderr)
    if (!ready) assert.match(result.stderr, mode === 'broken' ? /Compilation failed/ : /index\.d\.ts/)
    for (const file of ['base.css', 'index.js'])
      assert.equal(readFileSync(join(lib, file), 'utf8'), ready ? 'new' : 'old')
    assert.equal(readFileSync(join(dir, 'LICENSE'), 'utf8'), 'fixture')
    assert.equal(readFileSync(join(lib, 'README.md'), 'utf8'), ready ? 'new' : 'fixture')
    assert.equal(existsSync(join(lib, 'obsolete.js')), !ready)
    assert.deepEqual(readdirSync(root).sort(), before)
  }
})

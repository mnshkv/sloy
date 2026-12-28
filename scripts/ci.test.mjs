import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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
  assert(commands.includes('npm run verify:bundle -- --offline --functional'))
  assert(commands.includes('npm run test:sdk -- --functional'))
  assert(commands.includes('node scripts/check-offline.mjs'))
  assert(commands.includes('node examples/mini-catalog/check.mjs --functional'))
  assert(!commands.some(x => /bench|test:wire|test:mini-catalog|^npm test$/.test(x)))
})

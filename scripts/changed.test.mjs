import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { changedChecks, changedFiles } from './changed.mjs'
import { checkDocument } from './check-links.mjs'

test('changed includes staged, unstaged, renamed and new files, with an optional base', t => {
  const dir = mkdtempSync(join(tmpdir(), 'sloy diff-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const git = (...args) =>
    execFileSync(
      'git',
      [
        '-c',
        'core.hooksPath=/dev/null',
        '-c',
        'commit.gpgSign=false',
        '-c',
        'user.email=test@example.org',
        '-c',
        'user.name=Test',
        ...args,
      ],
      { cwd: dir },
    )
  const put = (name, value = name) => writeFileSync(join(dir, name), value)
  git('init', '-q')
  for (const file of ['old', 'tracked', 'staged', 'previous']) put(file)
  git('add', '.')
  git('commit', '-qm', 'base')
  put('previous', 'committed')
  git('commit', '-qam', 'next')
  assert.deepEqual(changedFiles(undefined, dir), [])
  git('mv', 'old', 'new')
  put('staged', 'staged change')
  git('add', 'staged')
  put('tracked', 'unstaged change')
  put('два слова')
  const diff = ['new', 'old', 'staged', 'tracked', 'два слова']
  assert.deepEqual(changedFiles(undefined, dir), diff)
  assert.deepEqual(changedFiles('HEAD~1', dir), [...diff, 'previous'].sort())
})

test('module filters and adjacent tests are deduplicated without widening to the workspace', () => {
  const { commands, unmatched } = changedChecks([
    'crates/sloy/src/state/root/tests.rs',
    'crates/sloy/src/state.rs',
    'crates/sloy/src/application.rs',
    'templates/conversation/src/screens.rs',
    'scripts/ci.mjs',
    './scripts/ci.test.mjs',
    '.github/workflows/functional.yml',
    'scripts/changed.mjs',
  ])
  assert.deepEqual(unmatched, [])
  assert.deepEqual(commands, [
    [
      'node',
      'scripts/rust.mjs',
      'test',
      '--locked',
      '-p',
      'sloy',
      '--lib',
      '--',
      'application::',
      'state::',
    ],
    ['node', 'scripts/rust.mjs', 'test', '--locked', '-p', 'conversation', '--lib'],
    ['node', '--test', 'scripts/ci.test.mjs', 'scripts/changed.test.mjs'],
  ])
})

test('only selected browser specs run, with fresh fixtures after source changes', () => {
  const spec = 'tests/reactivity.spec.ts'
  const browser = ['npm', 'run', 'test:e2e', '--', spec]
  const build = ['npm', 'run', 'build']
  assert.deepEqual(changedChecks([spec], () => true).commands, [browser])
  assert.deepEqual(changedChecks([spec], path => path === spec).commands, [build, browser])
  const plan = changedChecks(
    ['packages/sloy/src/retained.ts', spec, 'scripts/check-reactivity.mjs'],
    () => true,
  )
  assert.deepEqual(plan.commands, [
    ['npm', 'run', 'build:ui'],
    ['node', 'scripts/check-reactivity.mjs', '--functional'],
    browser,
  ])
  const model = changedChecks(['templates/conversation/src/lib.rs', spec], () => true)
  assert.deepEqual(model.commands.slice(-2), [build, browser])
  assert.deepEqual(changedChecks(['packages/sloy/src/viewport.ts'], () => true).commands, [
    ['npm', 'run', 'build:ui'],
    ['npm', 'run', 'test:e2e', '--', 'tests/scene-lifetime.spec.ts'],
  ])
})

test('a repository guide is not available to the source README just because it exists locally', t => {
  const dir = mkdtempSync(join(tmpdir(), 'sloy links-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  mkdirSync(join(dir, 'docs'))
  writeFileSync(join(dir, 'docs/CHECKS.md'), '[README](../README.md#tests)')
  writeFileSync(join(dir, 'README.md'), '[Checks](docs/CHECKS.md)')
  assert.throws(() => checkDocument(dir, 'README.md', true), /missing from the source ZIP/)
  checkDocument(dir, 'docs/CHECKS.md', true)
  assert.deepEqual(changedChecks(['README.md']).commands, [
    ['node', 'scripts/check-links.mjs', 'README.md'],
  ])
})

test('an empty diff, missing tests and benchmarks never fall back to all tests', () => {
  assert.deepEqual(changedChecks([]), { commands: [], unmatched: [] })
  const files = ['LICENSE', 'scripts/benchmark.test.mjs', 'tests/removed.spec.ts']
  assert.deepEqual(
    changedChecks(files, file => !file.includes('removed')),
    { commands: [], unmatched: files },
  )
})

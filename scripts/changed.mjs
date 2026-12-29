// Local checks are an aid to iteration. GitHub runs the complete functional
// suite even when a path has no known test or the local checkout is clean.
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { posix } from 'node:path'

export function changedFiles(base, cwd = process.cwd()) {
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' })
  let from = 'HEAD'
  if (base !== undefined) {
    const ref = git('rev-parse', '--verify', '--end-of-options', base + '^{commit}').trim()
    from = git('merge-base', 'HEAD', ref).trim()
  }
  // A rename can affect the tests for both its old and its new module.
  const tracked = git('diff', '--name-only', '-z', '--no-renames', from, '--')
  const untracked = git('ls-files', '--others', '--exclude-standard', '-z')
  return [...new Set((tracked + untracked).split('\0').filter(Boolean))].sort()
}

// Names that differ between a source file and its nearest regression test.
const related = new Map([
  ['.github/workflows/functional.yml', 'scripts/ci.test.mjs'],
  ['scripts/check-api.mjs', 'scripts/agent-api.test.mjs'],
  ['scripts/check-links.mjs', 'scripts/changed.test.mjs'],
  ['scripts/distribution.mjs', 'scripts/changed.test.mjs'],
  ['scripts/new.mjs', 'scripts/agent.test.mjs'],
  ['scripts/sloy.mjs', 'scripts/agent.test.mjs'],
  ['scripts/upgrade-files.mjs', 'scripts/upgrade.test.mjs'],
  ['scripts/upgrade-releases.json', 'scripts/upgrade.test.mjs'],
  ['templates/app/agent.mjs', 'scripts/agent.test.mjs'],
  ['templates/app/agent-api.mjs', 'scripts/agent-api.test.mjs'],
  ['templates/app/agent-ui.mjs', 'scripts/agent-api.test.mjs'],
  ['templates/app/agent-check.mjs', 'scripts/agent-check.test.mjs'],
  ['packages/sloy/src/retained.ts', 'tests/reactivity.spec.ts'],
  ['packages/sloy/src/bridge.ts', 'tests/reactivity.spec.ts'],
  ['packages/sloy/src/view.ts', 'tests/runtime.spec.ts'],
])

export function changedChecks(files, exists = existsSync) {
  const commands = []
  const unmatched = []
  const docs = []
  const modules = new Set()
  const models = new Set()
  const specs = new Set()
  const node = new Set()
  let wire = false
  const paths = [...new Set(files.map(file => posix.normalize(file)))].sort()
  for (const file of paths) {
    if (/^(?:AGENTS|README|docs\/[\w-]+)\.md$/.test(file) && exists(file)) {
      docs.push(file)
      continue
    }
    const rust = /^crates\/sloy\/src\/(\w+)(?:\/.*)?\.rs$/.exec(file)
    if (rust && rust[1] !== 'lib') {
      modules.add(rust[1] + '::')
      continue
    }
    const model =
      /^(?:templates\/(tabs|conversation|notebook)|examples\/(counter|catalog|packing))\/.*\.rs$/.exec(file)
    if (model) {
      models.add(model[1] || model[2])
      continue
    }
    if (file === 'scripts/check-reactivity.mjs' && exists(file)) {
      wire = true
      continue
    }
    const source = /^packages\/sloy\/src\/([\w-]+)\.(ts|css)$/.exec(file)
    const test =
      related.get(file) ??
      (source ? 'tests/' + source[1] + '.spec.ts' : file.replace(/(?:\.test)?\.mjs$/, '.test.mjs'))
    if (/^tests\/[\w-]+\.spec\.ts$/.test(test) && exists(test)) specs.add(test)
    else if (/^scripts\/(?!bench)[\w-]+\.test\.mjs$/.test(test) && exists(test)) node.add(test)
    else unmatched.push(file)
  }

  if (docs.length) commands.push(['node', 'scripts/check-links.mjs', ...docs])
  if (modules.size)
    commands.push(['node', 'scripts/rust.mjs', 'test', '--locked', '-p', 'sloy', '--lib', '--', ...modules])
  for (const name of models)
    commands.push(['node', 'scripts/rust.mjs', 'test', '--locked', '-p', name, '--lib'])

  // Playwright starts one server per example. Rebuild shared fixtures on
  // source changes, but reuse them when iterating on just a test.
  const fixtures = ['catalog', 'conversation', 'counter', 'notebook', 'packing', 'tabs']
  const sources = paths.some(path => /^(crates|examples|templates|packages)\//.test(path))
  const missing = fixtures.some(name => !exists('examples/' + name + '/dist/index.html'))
  if (node.has('scripts/create-sloy.test.mjs')) commands.push(['npm', 'run', 'bundle'])
  else if ((wire || specs.size) && (missing || sources || !exists('packages/sloy/lib/index.js')))
    commands.push(['npm', 'run', 'build'])
  else if (node.has('scripts/agent.test.mjs') || node.has('scripts/upgrade.test.mjs'))
    commands.push(['npm', 'run', 'build:ui'])

  if (node.size) commands.push(['node', '--test', ...node])
  if (wire) commands.push(['node', 'scripts/check-reactivity.mjs', '--functional'])
  if (specs.size) commands.push(['npm', 'run', 'test:e2e', '--', ...specs])
  return { commands, unmatched }
}

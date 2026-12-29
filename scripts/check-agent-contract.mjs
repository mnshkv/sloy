// Maintainer tool. Run only verified SDKs. Each CLI generates its own disposable
// app, without installing dependencies or running an existing project's code.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

const source = resolve(import.meta.dirname, '..')
const kind = value => (Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value)
const prose = /^(?:message|hint|next|purpose|guidance|constraints|example)$/

// Compare what a schema-v1 consumer reads. User-facing explanations, source
// locations, build versions and result counts can change between releases.
export function responseChanges(before, after) {
  const errors = []
  function compare(old, current, path, key) {
    const fail = (expected, actual) => errors.push({ path, expected, actual })
    if (kind(old) !== kind(current)) return fail(kind(old), kind(current))
    if (Array.isArray(old)) {
      if (path.startsWith('commands.') || path === 'example') {
        if (JSON.stringify(old) !== JSON.stringify(current)) fail(old, current)
      } else if (key === 'templates' || key === 'items') {
        const id = key === 'templates' ? 'template' : 'symbol'
        const entries = new Map(current.map(item => [item?.[id], item]))
        for (const entry of old) compare(entry, entries.get(entry[id]), path + '[' + entry[id] + ']', id)
      } else if (prose.test(key)) {
        if (old.length && !current.length) fail('nonempty array', current)
        if (current.some(x => typeof x !== 'string' || !x)) fail('text entries', current)
      } else {
        const entries = new Set(current)
        for (const name of old) if (!entries.has(name)) fail(name, 'missing')
      }
      return
    }
    if (kind(old) === 'object') {
      for (const [name, value] of Object.entries(old))
        compare(value, current[name], path ? path + '.' + name : name, name)
      return
    }
    if (key === 'line' || key === 'total') {
      const min = key === 'line' ? 1 : (after.items?.length ?? 0)
      if (!Number.isSafeInteger(current) || current < min) fail('integer >= ' + min, current)
    } else if (key === 'file' || prose.test(key) || /^(?:files|targets)\./.test(path)) {
      if (!current.trim()) fail('nonempty text', current)
    } else if (key !== 'version' && path !== 'upgrade.sameVersion' && old !== current) fail(old, current)
  }
  compare(before, after, '', '')
  return errors
}

function responses(root) {
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  if (root !== source) assert.equal(manifest.name, 'sloy-sdk', 'Expected an unpacked SDK')
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'Sloy CLI '))
  const app = join(dir, 'Project')
  const cli = join(root, 'scripts/sloy.mjs')
  const replies = new Map()
  function request(command, project = false) {
    const label = (project ? 'project ' : 'sdk ') + command
    const cwd = project ? app : dir
    const result = spawnSync(
      process.execPath,
      [project ? 'agent.mjs' : cli, ...command.split(' '), '--json'],
      {
        cwd,
        encoding: 'utf8',
        timeout: 15000,
        env: { ...process.env, CI: '1' },
      },
    )
    if (result.error) throw result.error
    assert.equal(result.stderr, '', label + ' unexpected stderr ' + result.stderr)
    assert.equal(result.stdout.trim().split('\n').length, 1, label + ' expected one JSON line')
    let answer
    try {
      answer = JSON.parse(result.stdout)
    } catch {
      throw new Error(label + ' invalid JSON')
    }
    assert.equal(answer.schemaVersion, 1, label + ' schemaVersion')
    assert.equal(typeof answer.ok, 'boolean', label + ' ok')
    assert.equal(result.status, answer.ok ? 0 : 1, label + ' exit code')
    if (answer.ok) assert.equal(answer.version, manifest.version, label + ' version')
    else assert.equal(typeof answer.error?.code, 'string', label + ' error.code')
    if (answer.project?.directory) {
      assert.equal(answer.project.directory, resolve(cwd, 'Project'), label + ' project directory')
      answer.project.directory = 'Project'
    }
    replies.set(label, answer)
  }
  try {
    request('agent context')
    for (const profile of ['full', 'page', 'stack', 'stack-images'])
      for (const query of [
        'ui',
        'ui HStack --limit 1',
        'api View::button --limit 1',
        'api TestApp --limit 1',
        'ui NoSuchComponent',
      ])
        request('agent ' + query + ' --profile ' + profile)
    for (const query of ['ui GrowingEditor --profile page', 'ui --profile no-profile', 'api', 'check'])
      request('agent ' + query)
    request('new Project --target web --dry-run')
    assert(!existsSync(app), 'Dry run created a project')
    request('new Project --target web')
    for (const query of ['context', 'ui HStack', 'api View::button --limit 1', 'ui --profile page', 'api'])
      request(query, true)
    return { version: manifest.version, replies }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

export function compareAgent(previous, candidate = source) {
  assert.notEqual(resolve(previous), source, 'Expected an unpacked previous SDK')
  const before = responses(resolve(previous))
  const after = responses(resolve(candidate))
  const errors = []
  let failures = 0
  for (const [scenario, reply] of before.replies) {
    if (!reply.ok) failures++
    for (const change of responseChanges(reply, after.replies.get(scenario)))
      errors.push({ scenario, ...change })
  }
  return {
    schemaVersion: 1,
    command: 'check-agent-contract',
    ok: !errors.length,
    fromVersion: before.version,
    toVersion: after.version,
    checked: before.replies.size,
    errorCases: failures,
    errors,
  }
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  let report
  try {
    const { positionals } = parseArgs({ allowPositionals: true, options: { json: { type: 'boolean' } } })
    if (!positionals.length || positionals.length > 2)
      throw new Error('node scripts/check-agent-contract.mjs <previous-sdk> [current-sdk] [--json]')
    report = compareAgent(...positionals)
  } catch (error) {
    report = {
      schemaVersion: 1,
      command: 'check-agent-contract',
      ok: false,
      error: { message: error.message },
    }
  }
  console.log(JSON.stringify(report, null, process.argv.includes('--json') ? 0 : 2))
  if (!report.ok) process.exitCode = 1
}

import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { checkProject } from '../templates/app/agent-check.mjs'

const checker = new URL('../templates/app/agent-check.mjs', import.meta.url).href

// Isolate PATH in a subprocess. No rustup, npm, network access or global tsc needed.
function fixture(t, cargo, tsc) {
  const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'sloy check ')))
  t.after(() => rmSync(tmp, { recursive: true, force: true }))
  const dir = join(tmp, 'App')
  mkdirSync(dir)
  const write = (path, text) => writeFileSync(join(dir, path), text)
  write(
    'package.json',
    JSON.stringify({
      type: 'module',
      sloy: { template: 'app', version: 'test' },
      dependencies: { '@sloy/ui': 'file:vendor/ui' },
    }),
  )
  write('Cargo.toml', '')
  write('tsconfig.json', '{}')
  const bin = join(dir, 'bin')
  mkdirSync(bin)
  if (cargo !== undefined) {
    // With Node as cargo, "cargo check" runs the fixture script named "check".
    symlinkSync(process.execPath, join(bin, process.platform === 'win32' ? 'cargo.exe' : 'cargo'), 'file')
    write(
      'check',
      `
      const args = process.argv.slice(2)
      if (!args.includes('--locked') || !args.includes('--message-format=json') ||
          args[args.indexOf('--target') + 1] !== 'wasm32-unknown-unknown') throw Error('wrong cargo args')
      function rust(message) { console.log(JSON.stringify({ reason: 'compiler-message', message })) }
      ${cargo}
    `,
    )
  }
  if (tsc !== undefined) {
    mkdirSync(join(dir, 'node_modules/typescript/bin'), { recursive: true })
    write(
      'node_modules/typescript/bin/tsc',
      `
      const args = process.argv.slice(2)
      if (!args.includes('--noEmit') || args[args.indexOf('--pretty') + 1] !== 'false' ||
          args[args.indexOf('--project') + 1] !== 'tsconfig.json') throw Error('wrong tsc args')
      ${tsc}
    `,
    )
  }
  const run = (...args) =>
    JSON.parse(
      execFileSync(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          `import {checkProject} from ${JSON.stringify(checker)}
     console.log(JSON.stringify(await checkProject(process.argv[1])))`,
          ...args,
        ],
        { cwd: dir, encoding: 'utf8', env: { ...process.env, PATH: bin } },
      ),
    )
  return { dir, write, run }
}

test('reject a missing or unrelated project before spawning any compiler', async t => {
  const { dir, write } = fixture(t)
  for (const value of ['{', '{}', '{"sloy":{"version":"test","template":"app"}}']) {
    write('package.json', value)
    const result = await checkProject(dir)
    assert.equal(result.ok, false)
    assert.deepEqual(result.checks, [{ name: 'project', ok: false, exitCode: null }])
    assert.equal(result.diagnostics[0].code, 'NOT_SLOY_PROJECT')
  }
  assert.equal((await checkProject(join(dir, 'missing'))).diagnostics[0].code, 'NOT_SLOY_PROJECT')
})

test('only meaningful diagnostics survive a successful build', t => {
  const { run } = fixture(
    t,
    `
    console.log(JSON.stringify({reason: 'compiler-artifact', filenames: ['ignore.wasm']}))
    rust({level:'warning', code:{code:'unused_imports'}, message:'unused import'})
    console.log(JSON.stringify({reason: 'build-finished', success:true}))
  `,
    '',
  )
  const result = run()
  assert.equal(result.ok, true)
  assert.deepEqual(result.checks, [
    { name: 'cargo', ok: true, exitCode: 0 },
    { name: 'tsc', ok: true, exitCode: 0 },
  ])
  assert.deepEqual(result.diagnostics, [
    { tool: 'cargo', severity: 'warning', code: 'unused_imports', message: 'unused import' },
  ])
})

test('both tools report source positions, primary spans, hints and global errors', t => {
  const { run } = fixture(
    t,
    `
    rust({level:'error', code:{code:'E0308'}, message:'mismatched types',
      spans:[{file_name:'other.rs'},{is_primary:true, file_name:process.cwd()+'/src/lib.rs',
        line_start:7,column_start:3,label:'expected a number'}],
      children:[{level:'note',message:'extra note'},
        {level:'help',message:'try converting',spans:[{suggested_replacement:'.into()'}]}]})
    console.error('error: could not compile app due to 1 previous error')
    process.exitCode = 101
  `,
    `
    console.log(process.cwd() + '/вид (1).ts(8,5): error TS2322: wrong type')
    console.log('  missing property')
    process.stdout.write('error TS5023: unknown option')
    process.exitCode = 2
  `,
  )
  const result = run()
  assert.equal(result.ok, false)
  assert.deepEqual(result.checks, [
    { name: 'cargo', ok: false, exitCode: 101 },
    { name: 'tsc', ok: false, exitCode: 2 },
  ])
  assert.deepEqual(result.diagnostics, [
    {
      tool: 'cargo',
      code: 'E0308',
      severity: 'error',
      message: 'mismatched types',
      hint: 'expected a number · try converting · .into()',
      file: 'src/lib.rs',
      line: 7,
      column: 3,
    },
    {
      tool: 'tsc',
      code: 'TS2322',
      severity: 'error',
      message: 'wrong type',
      hint: 'missing property',
      file: 'вид (1).ts',
      line: 8,
      column: 5,
    },
    { tool: 'tsc', code: 'TS5023', severity: 'error', message: 'unknown option' },
  ])
})

test('missing tools and configs have distinct codes and never stop the other check', t => {
  const { dir, run } = fixture(t)
  const codes = () => run().diagnostics.map(d => d.code)
  assert.deepEqual(codes(), ['CARGO_NOT_FOUND', 'TSC_NOT_FOUND'])
  rmSync(join(dir, 'Cargo.toml'))
  rmSync(join(dir, 'tsconfig.json'))
  assert.deepEqual(codes(), ['CARGO_MANIFEST_MISSING', 'TSC_CONFIG_MISSING'])
  const one = fixture(t, undefined, '').run()
  assert.equal(one.ok, false)
  assert.equal(one.checks[1].ok, true)
  assert.deepEqual(
    one.diagnostics.map(d => d.code),
    ['CARGO_NOT_FOUND'],
  )
})

test('retain plain Cargo stderr and explain a silent non-zero exit', t => {
  const { run } = fixture(
    t,
    `
    console.error('\\x1b[31merror:\\x1b[0m failed to read ' + process.cwd() + '/Cargo.lock')
    process.stderr.write('Caused by: invalid entry')
    process.exitCode = 101
  `,
    'process.exitCode = 1',
  )
  const result = run()
  assert.deepEqual(
    result.diagnostics.map(d => d.code),
    ['CARGO_FAILED', 'TSC_FAILED'],
  )
  assert.equal(result.diagnostics[0].message, 'error: failed to read Cargo.lock\nCaused by: invalid entry')
  assert.match(result.diagnostics[1].message, /1/)
})

test('report a manifest error through a symlink without exposing source lines', t => {
  const { dir, run } = fixture(
    t,
    `
    console.error('x'.repeat(2000))
    console.error('error: invalid manifest')
    console.error('  --> ' + process.cwd() + '/Cargo.toml:3:2')
    console.error('  3 | source fragment')
    process.exitCode = 101
  `,
    `process.stderr.write('error TS18003: no inputs')`,
  )
  const alias = join(dir, '..', 'alias')
  symlinkSync(dir, alias, 'junction')
  const result = run(alias)
  assert.deepEqual(result.diagnostics[0], {
    tool: 'cargo',
    severity: 'error',
    code: 'CARGO_FAILED',
    message: 'error: invalid manifest\n--> Cargo.toml:3:2',
    file: 'Cargo.toml',
    line: 3,
    column: 2,
  })
  assert.equal(result.diagnostics[1].code, 'OUTPUT_TRUNCATED')
  assert.equal(result.diagnostics[2].code, 'TS18003')
  assert.equal(result.checks[1].ok, false)
})

test('keep a plain Cargo summary if no structured error was emitted', t => {
  const message = 'error: could not compile app due to 1 previous error'
  const { run } = fixture(t, `console.error(${JSON.stringify(message)});process.exitCode=101`, '')
  assert.deepEqual(run().diagnostics, [{ tool: 'cargo', severity: 'error', code: 'CARGO_FAILED', message }])
})

test('each compiler has a bounded budget, preserves late errors and reports clipping once', t => {
  const { run } = fixture(
    t,
    `
    console.log(JSON.stringify({reason:'compiler-message', message:{level:'error',message:'x'.repeat(300000)}}))
    for (let i=0; i<50; i++) rust({level:'warning',message:'noise'})
    rust({level:'error',message:'late error'})
    process.exitCode = 101
  `,
    `
    console.log('main.ts(2,3): error TS2322: ' + 'x'.repeat(300000))
    console.log('  ' + 'y'.repeat(1000))
    console.log('main.ts(4,5): error TS9999: still drained')
    process.exitCode = 2
  `,
  )
  const result = run()
  assert.equal(result.ok, false)
  assert.ok(result.diagnostics.length <= 50)
  assert.ok(result.diagnostics.some(d => d.message === 'late error'))
  assert.ok(result.diagnostics.some(d => d.code === 'TS9999'))
  assert.deepEqual(
    result.diagnostics.filter(d => d.code === 'OUTPUT_TRUNCATED').map(d => d.tool),
    ['cargo', 'tsc'],
  )
  assert.ok(result.diagnostics.every(d => d.message.length <= 800 && (d.hint?.length ?? 0) <= 480))
})

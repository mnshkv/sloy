import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { checkProject } from '../templates/app/agent-check.mjs'
import { compareSteps, replayProject } from '../templates/app/agent-replay.mjs'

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
  for (const name of ['ui', 'sloy']) mkdirSync(join(dir, 'vendor', name), { recursive: true })
  write('vendor/ui/package.json', '{"name":"@sloy/ui","version":"test"}')
  write('vendor/sloy/Cargo.toml', '[package]\nname = "sloy"\nversion = "test"\n')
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
     console.log(JSON.stringify(await checkProject(process.argv[1], {testFilter: process.argv[2]})))`,
          ...args,
        ],
        { cwd: dir, encoding: 'utf8', env: { ...process.env, PATH: bin } },
      ),
    )
  const runTests = (source, filter = '') => {
    write(
      'test',
      `
      const args = process.argv.slice(2)
      if (!args.includes('--locked') || !args.includes('--message-format=json') ||
        !args.includes('--no-fail-fast') || args.includes('--target') ||
        args[args.indexOf('--format') + 1] !== 'pretty') throw Error('wrong cargo test args')
      if (${JSON.stringify(filter)} && args.at(-1) !== ${JSON.stringify(filter)}) throw Error('wrong test filter')
      ${source}
    `,
    )
    return run(dir, filter)
  }
  return { dir, write, run, runTests }
}

test('reject mixed Rust, UI and installed dependency versions before compilation', t => {
  const { dir, write, run } = fixture(t)
  const installed = 'node_modules/@sloy/ui/package.json'
  mkdirSync(join(dir, 'node_modules/@sloy/ui'), { recursive: true })
  for (const path of [installed, 'vendor/ui/package.json', 'vendor/sloy/Cargo.toml']) {
    write(path, '{"name":"@sloy/ui","version":"stale-user-value"}')
    const result = run()
    assert.equal(result.ok, false)
    assert.equal(result.diagnostics[0].code, 'SLOY_VERSION_MISMATCH')
    assert.equal(result.diagnostics[0].file, path)
    assert(!JSON.stringify(result).includes('stale-user-value'))
  }
})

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

test('agent test only runs the Rust harness, totals every suite and fails on an empty selection', t => {
  const { runTests } = fixture(t, '')
  const command = text => 'console.log(' + JSON.stringify(text) + ')'
  const summary = (passed, ignored, filtered) =>
    [
      'running ' + (passed + ignored) + ' tests',
      'test result: ok. ' +
        passed +
        ' passed; 0 failed; ' +
        ignored +
        ' ignored; 0 measured; ' +
        filtered +
        ' filtered out; finished in 0.01s',
    ].join('\r\n')
  const result = runTests(
    command([summary(2, 1, 1), summary(3, 2, 4), summary(0, 0, 0)].join('\n')),
    'profile::edit',
  )
  assert.deepEqual(result.checks, [{ name: 'cargo', ok: true, exitCode: 0 }])
  assert.deepEqual(result.tests, { passed: 5, failed: 0, ignored: 3, filteredOut: 5 })
  assert.deepEqual(result.diagnostics, [])
  for (const ignored of [0, 2]) {
    const none = runTests(command(summary(0, ignored, 4)), 'unknown')
    assert(!none.ok)
    assert.equal(none.diagnostics[0].code, 'NO_TESTS_RUN')
    assert.equal(none.tests.ignored, ignored)
  }
  const unknown = runTests(command('running 1 test\ntest incomplete ...'))
  assert(!unknown.ok)
  assert.equal(unknown.diagnostics[0].code, 'TEST_REPORT_UNAVAILABLE')
  assert.equal(unknown.tests, undefined)
})

test('test failures preserve bindings, assertion locations and bounded details without forwarding output', t => {
  const { runTests } = fixture(t, '')
  const raw = [
    'running 3 tests',
    'test other ... ok',
    'test invalid_action ... FAILED',
    'test screens::back ... FAILED',
    '',
    'failures:',
    '---- invalid_action stdout ----',
    'Error: "No button Save in the active scene."',
    '---- screens::back stdout ----',
    'ignored_user_stdout',
    '{"reason":"compiler-message","message":{"level":"error","message":"ignored_nested_output"}}',
    "thread 'screens::back' (4972) panicked at src/lib.rs:60:13:",
    'assertion failed',
    '  left: Home',
    ' right: Profile',
    'note: run with RUST_BACKTRACE=1',
    'failures:',
    '    invalid_action',
    '    screens::back',
    'test result: FAILED. 1 passed; 2 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s',
  ].join('\n')
  const result = runTests(`
    console.log(${JSON.stringify(raw)})
    console.error('error: test failed, to rerun pass --lib')
    console.error('error: 1 target failed:')
    console.error('    \`--lib\`')
    process.exitCode=101
  `)
  assert.deepEqual(result.checks, [{ name: 'cargo', ok: false, exitCode: 101 }])
  assert.deepEqual(result.tests, { passed: 1, failed: 2, ignored: 0, filteredOut: 0 })
  assert.deepEqual(result.diagnostics, [
    {
      tool: 'cargo',
      code: 'TEST_FAILED',
      severity: 'error',
      test: 'invalid_action',
      message: 'Error: "No button Save in the active scene."',
    },
    {
      tool: 'cargo',
      code: 'TEST_FAILED',
      severity: 'error',
      test: 'screens::back',
      message: 'assertion failed',
      file: 'src/lib.rs',
      line: 60,
      column: 13,
      hint: 'left: Home\nright: Profile',
    },
  ])
})

test('a test compilation error stays actionable even when the harness never starts', t => {
  const { runTests } = fixture(t, '')
  const result = runTests(`
    console.log(JSON.stringify({reason:'compiler-message',message:{
      code:{code:'E0308'}, level:'error', message:'incompatible',
      spans:[{file_name:'tests/profile.rs',line_start:8,column_start:4,is_primary:true}],
    }}))
    console.error('error: could not compile demo due to 1 previous error')
    process.exitCode=101
  `)
  assert(!result.ok)
  assert.equal(result.tests, undefined)
  assert.deepEqual(result.diagnostics, [
    {
      tool: 'cargo',
      code: 'E0308',
      severity: 'error',
      message: 'incompatible',
      file: 'tests/profile.rs',
      line: 8,
      column: 4,
    },
  ])
})

test('a TestApp error returned through ? points to the call site and keeps label suggestions', t => {
  const { runTests } = fixture(t, '')
  const error =
    'tests/profile.rs:39:9: No button "Готово" in the active scene. Available labels: ["Сохранить"]'
  const output = [
    'running 1 test',
    'test missing ... FAILED',
    'failures:',
    '---- missing stdout ----',
    'Error: ' + JSON.stringify(error),
    'failures:',
    'test result: FAILED. 0 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s',
  ].join('\n')
  const report = runTests('console.log(' + JSON.stringify(output) + ');process.exitCode=101')
  assert.deepEqual(report.diagnostics, [
    {
      tool: 'cargo',
      code: 'TEST_FAILED',
      severity: 'error',
      test: 'missing',
      file: 'tests/profile.rs',
      line: 39,
      column: 9,
      message: 'No button "Готово" in the active scene. Available labels: ["Сохранить"]',
    },
  ])
})

const verifier = new URL('../templates/app/agent-verify.mjs', import.meta.url).href
const passing = `console.log('running 1 test\\ntest submit ... ok\\ntest result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.01s')`
function verifyFixture(dir, env = {}) {
  const output = execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `import {verifyProject} from ${JSON.stringify(verifier)}
     console.log(JSON.stringify(await verifyProject(process.cwd(),'web',()=>[process.execPath,'bundle.mjs'])))`,
    ],
    { cwd: dir, encoding: 'utf8', env: { ...process.env, PATH: join(dir, 'bin'), ...env } },
  )
  assert.equal(output.trim().split('\n').length, 1)
  assert.doesNotMatch(output, /sensitive|private draft/)
  return JSON.parse(output)
}

test('verify stops before a build on compiler and test failure, including empty suites', t => {
  const { dir, write } = fixture(t, 'process.exitCode=11', '')
  write('bundle.mjs', 'process.exitCode=7')
  const compiled = verifyFixture(dir)
  assert.equal(compiled.ok, false)
  assert.deepEqual(
    compiled.checks.map(c => c.name),
    ['cargo', 'tsc'],
  )
  write('check', '')
  write(
    'test',
    "console.log('running 0 tests\\ntest result: ok. 0 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.01s')",
  )
  const tested = verifyFixture(dir)
  assert.equal(tested.ok, false)
  assert.equal(tested.checks.at(-1).name, 'test')
  assert.equal(tested.diagnostics.at(-1).code, 'NO_TESTS_RUN')
  assert.equal(tested.tests.passed, 0)
  assert.equal(tested.artifacts, undefined)
  assert.equal(verifyFixture(dir, { SLOY_AGENT_VERIFY: '1' }).diagnostics[0].code, 'SLOY_RECURSIVE_VERIFY')
})

test('verify separates build failures from invalid app files and never forwards package logs', t => {
  const { dir, write } = fixture(t, '', '')
  write('test', passing)
  write(
    'bundle.mjs',
    `
    console.log('sensitive')
    console.error('private draft')
    process.exitCode=process.argv.slice(2).join('/')==='run/build'?18:2
  `,
  )
  const failed = verifyFixture(dir)
  assert.equal(failed.ok, false)
  assert.equal(failed.tests.passed, 1)
  assert.deepEqual(failed.checks.at(-1), { name: 'build', ok: false, exitCode: 18 })
  assert.equal(failed.diagnostics.at(-1).code, 'SLOY_BUILD_FAILED')
  write('bundle.mjs', "console.log('sensitive')")
  const code = () => verifyFixture(dir).diagnostics.at(-1).code
  assert.equal(code(), 'SLOY_DIST_MISSING')
  mkdirSync(join(dir, 'dist'))
  assert.equal(code(), 'SLOY_ENTRY_MISSING')
  write('dist/index.html', '<script src="./app.js"></script>')
  assert.equal(code(), 'SLOY_STALE_BUILD')
  write(
    'bundle.mjs',
    `import {writeFileSync} from 'node:fs'
    writeFileSync('dist/index.html','<script type="module" src="./app.js"></script>')`,
  )
  assert.equal(code(), 'SLOY_ENTRY_SCRIPT')
  write('dist/app.js', '// OK')
  assert.equal(code(), 'SLOY_WASM_MISSING')
  write('dist/app.wasm', 'private draft')
  assert.equal(code(), 'SLOY_WASM_INVALID')
  write('dist/app.wasm', Buffer.from([0, 97, 115, 109, 1, 0, 0, 0]))
  assert.equal(code(), 'SLOY_WASM_EXPORTS')
  mkdirSync(join(dir, 'public'))
  symlinkSync(join(dir, 'dist/app.wasm'), join(dir, 'public/app.wasm'), 'file')
  assert.equal(code(), 'SLOY_OUTPUT_LINK')
})

test('agent replay validates the complete scenario before loading a module', async t => {
  const { dir, write } = fixture(t)
  const run = () => replayProject(dir, 'private-data.json', 'test')
  const step = { event: { input: ['Draft', 'private-data'] } }
  const wait = { ...step, defer: true, expect: 'unchanged' }
  function rejects(result, code) {
    assert.equal(result.ok, false)
    assert.equal(result.diagnostics[0].code, code)
    assert(!JSON.stringify(result).includes('private-data'))
  }
  rejects(await run(), 'SLOY_REPLAY_READ')
  write('private-data.json', '{ private-data')
  rejects(await run(), 'SLOY_REPLAY_READ')
  for (const bad of [
    null,
    {},
    { schemaVersion: 1, steps: [] },
    { schemaVersion: 2, steps: [step] },
    { schemaVersion: 1, steps: [step], extraneous: true },
  ]) {
    write('private-data.json', JSON.stringify(bad))
    rejects(await run(), 'SLOY_REPLAY_INVALID')
  }
  for (const bad of [
    null,
    {},
    { event: 'private-data' },
    { event: { input: [], action: 'Start' } },
    { ...step, exepct: 'scene' },
    { ...step, expect: [] },
    { ...step, expect: [42] },
    { ...step, expect: 'skip' },
    { ...step, defer: 'true' },
    wait,
  ]) {
    write('private-data.json', JSON.stringify({ schemaVersion: 1, steps: [step, bad] }))
    const result = await run()
    rejects(result, 'SLOY_REPLAY_INVALID')
    assert.equal(result.diagnostics[0].step, 2)
  }
  for (const bad of [
    { ...step, defer: true },
    { ...wait, event: { action: 'Skip' } },
  ]) {
    write('private-data.json', JSON.stringify({ schemaVersion: 1, steps: [bad, step] }))
    rejects(await run(), 'SLOY_REPLAY_INVALID')
  }
  write('private-data.json', JSON.stringify({ schemaVersion: 1, steps: [wait, { event: 'idle' }] }))
  rejects(await run(), 'SLOY_REPLAY_WASM')
  mkdirSync(join(dir, 'dist'))
  write('dist/app.wasm', 'private-data')
  rejects(await run(), 'SLOY_REPLAY_WASM')
  write('vendor/ui/package.json', 'private-data')
  rejects(await run(), 'SLOY_VERSION_MISMATCH')
})

test('agent replay keeps the visible scene and acknowledged snapshot across region updates', () => {
  const scene = { kind: 'stack', pages: [{ title: 'private-data' }] }
  const snapshot = { note: 'private-data' }
  const next = { kind: 'stack', pages: [{ title: 'edited' }] }
  const first = { scene, snapshot, snapshotVersion: '5' }
  const one = { name: '@/6:я🙂' }
  const two = { name: '@/3:a/:' }
  const steps = [
    { event: { action: 'Start' }, expect: 'scene' },
    { event: { input: ['Draft', 'private-data'] }, defer: true, expect: 'unchanged' },
    { event: 'idle', expect: ['я🙂', 'a/:'] },
    { event: { toggle: ['Check', false] }, expect: 'reconcile' },
    { event: 'idle', expect: 'unchanged' },
  ]
  const reference = { send: event => (event.action ? first : { scene: next, snapshot }) }
  function run(second = {}, third = {}) {
    const saved = []
    const frames = [
      first,
      { unchanged: true, ...second },
      { scene: next, regions: [one, two], ...third },
      { scene: next, regions: [] },
      { unchanged: true },
    ]
    const result = compareSteps(steps, reference, {
      update(_event, apply) {
        const frame = frames.shift()
        if (!frame.unchanged) apply(structuredClone(frame.scene))
        return frame
      },
      saved: version => saved.push(version),
    })
    assert(!JSON.stringify(result).includes('private-data'))
    if (result.ok) assert.deepEqual(saved, ['5'])
    return result
  }
  assert.deepEqual(run().replay, {
    steps: 5,
    checked: 5,
    deferred: 1,
    updates: { scene: 1, regions: 1, reconcile: 1, unchanged: 2 },
  })
  assert.equal(run({}, { regions: [two, one] }).diagnostics[0].code, 'SLOY_REPLAY_EXPECT')
  assert.equal(run({}, { scene }).diagnostics[0].code, 'SLOY_REPLAY_SCENE')
  assert.equal(run({ changes: { writes: ['private-data'] } }).diagnostics[0].code, 'SLOY_REPLAY_EFFECTS')
  assert.equal(run({ commands: ['private-data'] }).diagnostics[0].code, 'SLOY_REPLAY_EFFECTS')
  assert.equal(run({ snapshot: null }).diagnostics[0].code, 'SLOY_REPLAY_SNAPSHOT')
  delete steps[1].defer
  const stale = run()
  assert.equal(stale.diagnostics[0].code, 'SLOY_REPLAY_SCENE')
  assert.equal(stale.diagnostics[0].step, 2)
  assert.equal(stale.replay.checked, 1)
})

test('agent replay hides private payloads in both model and host errors', () => {
  const fail = () => {
    throw new Error('private-data')
  }
  const steps = [{ event: { action: 'private-data' } }]
  for (const [send, code] of [
    [fail, 'SLOY_REPLAY_EVENT'],
    [() => ({ kind: 'stack' }), 'SLOY_REPLAY_FRAME'],
  ]) {
    const report = compareSteps(steps, { send }, { update: fail })
    assert.equal(report.ok, false)
    assert.equal(report.diagnostics[0].code, code)
    assert.equal(report.diagnostics[0].step, 1)
    assert(!JSON.stringify(report).includes('private-data'))
  }
})

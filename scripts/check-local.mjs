// The generated project's own host expands patches. Its sibling Wasm
// instance uses plain send() as the reference for every scene and snapshot.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createApp } from './new.mjs'

export async function checkLocal(directory, template, output = 'dist') {
  const ui = file => import(pathToFileURL(join(directory, 'vendor/ui', file)).href)
  const { openBridge } = await ui('bridge.js')
  const { sceneBridge } = await ui('retained.js')
  const module = await WebAssembly.compile(readFileSync(join(directory, output, 'app.wasm')))
  const reference = await openBridge(module)
  const host = await sceneBridge(module, true)
  let visible, saved
  function step(event, update, acknowledge = true) {
    const expected = reference.send(event)
    let applied = 0
    const frame = host.update(event, scene => {
      visible = scene
      applied++
    })
    const kind = frame.unchanged ? 'unchanged' : (frame.regions?.map(r => r.name) ?? 'scene')
    assert.deepEqual(kind, update, JSON.stringify(event))
    assert.equal(applied, frame.unchanged ? 0 : 1)
    if (!frame.unchanged) assert(frame.root)
    assert.deepEqual(visible, expected.scene)
    if ('snapshot' in frame) {
      assert.deepEqual(frame.snapshot, expected.snapshot)
      if (acknowledge) {
        host.saved(frame.snapshotVersion)
        saved = frame.snapshot
      }
    } else {
      assert.deepEqual(saved, expected.snapshot)
    }
    return frame
  }
  if (template === 'app') {
    const home = step({ launch: [[], { online: true, visible: true }] }, 'scene').scene
    step({ action: 'Back' }, 'unchanged')
    const route = step({ action: { Open: 'Details' } }, 'scene').scene
    assert.equal(route.pages.at(-1).id, 'details')
    step({ action: { Open: 'Details' } }, 'unchanged')
    assert.deepEqual(step({ action: 'Back' }, 'scene').scene, home)
    return
  }
  step({ action: 'Start' }, 'scene')
  if (template === 'minimal') {
    step({ input: ['Set', '11'] }, ['@/7:counter'])
    step({ input: ['Set', '12'] }, []) // clamp to the same value, reconcile the native field
    step({ action: 'Reset' }, ['@/7:counter'])
  } else if (template === 'stack') {
    step({ input: ['Draft', 'К'] }, 'scene') // Add becomes available
    step({ input: ['Draft', 'Карта'] }, ['@/5:draft'])
    step({ action: 'Add' }, 'scene')
    step({ toggle: [{ Check: 0 }, true] }, ['@/5:items'], false)
    // A failed storage write must be retried without another view update.
    assert('snapshot' in step({ action: 'Start' }, 'unchanged'))
    step({ action: 'Edit' }, 'scene')
    step({ input: [{ Rename: 0 }, 'Паспорт'] }, ['@/5:names'])
    step({ action: 'Save' }, 'scene')
  } else {
    assert.equal(template, 'split')
    step({ input: ['Query', 'втор'] }, ['@/8:sections', '@/5:query'])
    step({ action: 'First' }, 'scene')
    step({ toggle: [{ Favorite: 1 }, true] }, ['@/8:sections', '@/8:favorite'])
    step({ action: 'Back' }, 'scene')
  }
  assert(!('snapshot' in step({ action: 'Start' }, 'unchanged')))
  step({ restore: saved }, 'scene')
}

// These starters have no workspace crate. Exercise the generated model and
// protocol without npm dependencies, browser or server.
async function checkStarters(names) {
  const allowed = ['minimal', 'stack', 'split', 'app']
  if (!names.length || names.some(name => !allowed.includes(name)))
    throw new Error('node scripts/check-local.mjs <' + allowed.join('|') + '> ...')
  const root = resolve(import.meta.dirname, '..')
  const target = join(root, 'target')
  mkdirSync(target, { recursive: true })
  const temp = mkdtempSync(join(target, 'check-local-'))
  const env = { ...process.env, CARGO_TARGET_DIR: join(temp, 'target') }
  if (existsSync(join(root, '.tools/rustup/toolchains'))) env.RUSTUP_HOME = join(root, '.tools/rustup')
  try {
    for (const template of new Set(names)) {
      const cwd = createApp(join(temp, template), {
        template,
        target: 'web',
        compact: template === 'minimal' || template === 'stack',
      })
      const options = { cwd, env, stdio: 'inherit' }
      if (template === 'app') execFileSync(process.execPath, ['add.mjs', 'screen', 'details'], options)
      execFileSync('cargo', ['test', '--locked', '--lib'], options)
      execFileSync(process.execPath, ['build.mjs', 'wasm'], options)
      execFileSync(
        process.execPath,
        ['agent.mjs', 'replay', 'docs/replay.json', '--public', '--json'],
        options,
      )
      await checkLocal(cwd, template, 'public')
      console.log('Verified generated model and Wasm host for ' + template)
    }
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename)
  await checkStarters(process.argv.slice(2))

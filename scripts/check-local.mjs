// The generated project's own host expands patches. Its sibling Wasm
// instance uses plain send() as the reference for every scene and snapshot.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export async function checkLocal(directory, template) {
  const ui = file => import(pathToFileURL(join(directory, 'vendor/ui', file)).href)
  const { openBridge } = await ui('bridge.js')
  const { sceneBridge } = await ui('retained.js')
  const module = await WebAssembly.compile(readFileSync(join(directory, 'dist/app.wasm')))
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

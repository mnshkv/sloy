// Deterministic budgets independent of the local CPU and display refresh rate.
// Drive the generated starter's Wasm directly, without browser test doubles.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { openBridge } from '../packages/sloy/lib/bridge.js'
import { sceneBridge } from '../packages/sloy/lib/retained.js'
import { notebookFixture } from './notebook-fixture.mjs'

const module = await WebAssembly.compile(readFileSync('examples/notebook/dist/app.wasm'))
const size = value => Buffer.byteLength(JSON.stringify(value))
async function measure(blocks, count) {
  const { index, body, content } = notebookFixture({ count, blocks })
  const wire = await openBridge(module)
  const host = await sceneBridge(module, true)
  const references = {}
  let applied = 0,
    renders = 0
  const apply = () => {
    renders++
  }
  const step = event => {
    const result = wire.send(event, { views: references, scene: applied > 0 })
    const live = host.update(event, apply)
    assert.deepEqual(result.changes, live.changes)
    if (!result.unchanged) {
      applied++
      for (const page of ['sidebar', 'content', 'detail']) {
        const v = result.scene[page].body
        if (v.kind === 'retained') references[v.name] = v.version
      }
    }
    assert.equal(applied, renders)
    return result
  }
  const restored = step({ restore: index })
  const indexMemory = wire.memoryBytes()
  assert.equal(restored.changes?.load, undefined)
  assert.equal(restored.scene.detail.onAppear, 'DetailAppeared')
  let pending = restored.changes?.idle
  let slices = 0
  while (pending) {
    const frame = step({ idle: null })
    assert.equal(frame.unchanged, true)
    assert(size(frame) < 80, 'Index preparation sent unrelated data')
    pending = frame.changes?.idle
    assert(++slices <= Math.ceil(count / 512))
  }
  assert.equal(slices, count >= 512 ? Math.ceil(count / 512) : 0)
  const preparedMemory = wire.memoryBytes()
  const selected = step({ action: { Open: 1 } })
  assert.equal(selected.changes.load, 'body/1')
  assert(size(restored) < 17000, 'The host received too many index entries')
  step({ loaded: ['body/1', body] })
  const documentMemory = wire.memoryBytes()
  step({ action: { Open: 1 } })
  const input = (i, text) => ({
    input: [
      { Edit: 1 },
      JSON.stringify({
        at: i,
        remove: [content[i].id],
        insert: [{ ...content[i], text }],
        time: 1750012345000,
      }),
    ],
  })
  step(input(blocks - 1, 'Change 1'))
  const edit = step(input(blocks - 1, 'Change 2'))
  assert.equal(edit.unchanged, true, 'An ordinary native edit invalidated the scene')
  assert.equal(edit.scene, undefined)
  assert.equal(edit.changes.writes.length, 1)
  assert.deepEqual(edit.changes.writes[0].put.slice(0, 2), ['body/1', 'b/' + blocks])
  assert(size(edit) < 256, 'A paragraph edit leaked unrelated rows or toolbar data')
  const rename = step(input(0, 'Обновлённый заголовок'))
  assert.equal(rename.scene.detail.body.body, undefined)
  assert.equal(rename.scene.sidebar.body.body, undefined)
  assert(JSON.stringify(rename.scene.content).includes('Обновлённый заголовок'))
  assert.equal(rename.changes.writes.length, 2)
  const splice = (at, remove, insert) =>
    step({ input: [{ Edit: 1 }, JSON.stringify({ at, remove, insert, time: 1750012345000 })] })
  // A flat legacy record can migrate once. Subsequent insertions must only
  // write a bounded run of IDs and the newly inserted paragraph.
  splice(blocks, [], [{ id: 'new-a', text: 'a' }])
  const split = splice(blocks + 1, [], [{ id: 'new-b', text: 'b' }])
  assert(split.unchanged)
  assert.equal(split.changes.writes.length, 2)
  assert(size(split) < 2048, 'Inserting one block rewrote the whole order')
  if (blocks > 256) assert(split.changes.writes[0].put[1].startsWith('o/'))
  splice(blocks, ['new-a', 'new-b'], [])
  const rewind = step({ action: 'Back' })
  assert(size(rewind) < 17000)
  const editAgain = input(blocks - 1, 'After losing the host')
  const fallback = wire.send(editAgain, { views: {} })
  assert(fallback.scene && JSON.stringify(fallback.scene).includes('After losing the host'))
  host.clear()
  host.update(editAgain, scene => assert(JSON.stringify(scene).includes('After losing the host')))
  return {
    count,
    blocks,
    indexMemory,
    preparedMemory,
    documentMemory,
    indexBytes: size(restored),
    editBytes: size(edit),
    titleBytes: size(rename),
    insertBytes: size(split),
    fullBytes: size(fallback),
  }
}
const small = await measure(100, 100)
const large = await measure(10000, 10000)
assert(large.editBytes - small.editBytes < 10, 'The cost of an edit must scale with the changed text')
// Wasm allocates 64 KiB pages. These ceilings cover this released module
// and fixture, including both JSON buffers, not DOM or browser process memory.
assert(large.indexMemory <= 10 * 1024 ** 2, 'Index restore buffered an extra copy')
assert(large.preparedMemory <= 10 * 1024 ** 2, 'Search preparation exceeded the index budget')
assert(large.documentMemory <= 23 * 1024 ** 2, 'Excess memory while opening long documents')
console.log(JSON.stringify({ small, large }))

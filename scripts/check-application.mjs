// Check an actual generated application. Measure the scene and storage
// separately: the first successful request also persists the entire response.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { openBridge } from '../packages/sloy/lib/bridge.js'
import { sceneBridge } from '../packages/sloy/lib/retained.js'

const module = await WebAssembly.compile(readFileSync('examples/tabs/dist/app.wasm'))
const bytes = value => Buffer.byteLength(JSON.stringify(value))
const rows = Array.from({ length: 5000 }, (_, i) => ({
  id: i + 1,
  title: 'Доклад ' + (i + 1),
  room: 'B',
  speaker: 'Ира',
  time: '10:30',
  description: 'Описание ' + (i + 1),
}))
const wire = await openBridge(module)
const host = await sceneBridge(module, true)
const legacy = await openBridge(module)
let views = {}
let applied = 0
function step(event) {
  const result = wire.send(event, { views, scene: applied > 0 })
  const expected = legacy.send(event)
  const before = applied
  const actual = host.update(event, scene => {
    applied++
    assert.deepEqual(scene, expected.scene)
  })
  assert.equal(applied - before, result.unchanged ? 0 : 1)
  assert.deepEqual(actual.changes, expected.changes)
  assert.deepEqual(actual.commands, expected.commands)
  if (result.unchanged) {
    assert.equal(result.scene, undefined)
    return result
  }
  views = {}
  // This fixture uses only known action types and explicitly visits the
  // outer, keyed list. The host itself resolves arbitrary nested views.
  const component = result.scene.content.pages?.[0].page.body.children.find(
    child => child.kind === 'keyed' && child.body.kind === 'retained',
  )?.body
  if (component) views[component.name] = component.version
  return { ...result, component }
}

const launch = step({ launch: [[], { online: true, visible: true }] })
const loaded = step({ resolve: [launch.commands[0].fetch[0], { text: JSON.stringify(rows) }] })
assert.equal(loaded.changes.writes.length, 1)
const list = loaded.component.body
assert.equal(list.count, rows.length)
assert.equal(list.children.length, 32)
assert(bytes(loaded.scene) < 10000)
const input = step({ input: ['Search', ' '] })
assert(input.unchanged && bytes(input) < 80)
const repeat = step({ resolve: [input.commands[0].after[0], 'elapsed'] })
assert.equal(repeat.component.version, loaded.component.version)
assert(!repeat.component.body)
assert(bytes(repeat.scene) < 1100)
const last = step({ input: [list.on, JSON.stringify({ start: 4984, end: 5000, focus: 1 })] })
const window = last.component.body
assert.equal(window.children.length, 17)
assert.equal(window.children[15].body.title, 'Доклад 5000')
assert.equal(window.children[16].body.title, 'Доклад 2')
assert(bytes(last.scene) < 5500)
const detail = step({ action: window.children[15].body.on })
assert.equal(detail.scene.content.pages[1].page.title, 'Доклад 5000')
assert(!detail.component.body)
step({ action: { Save: 5000 } })
step({ action: { Select: 'Saved' } })
step({ action: { Select: 'Settings' } })
step({ action: { Select: 'Agenda' } })
step({ action: 'Back' })
const pending = step({ input: ['Search', 'Д'] })
const next = step({ input: ['Search', 'Доклад 1498'] })
assert.equal(next.commands[0].cancel, pending.commands[0].after[0])
assert(step({ resolve: [next.commands[0].cancel, 'elapsed'] }).unchanged)
const match = step({ resolve: [next.commands[1].after[0], 'elapsed'] })
assert.equal(match.component.body.children.length, 1)
assert.equal(match.component.body.children[0].body.title, 'Доклад 1498')
console.log(
  'Application, %d items: %d initial rows / %d scene bytes, %d input bytes, %d bytes after debounce, %d bytes for 16 rows + focus',
  rows.length,
  list.children.length,
  bytes(loaded.scene),
  bytes(input),
  bytes(repeat.scene),
  bytes(last.scene),
)

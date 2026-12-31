// Replay the generated tabs app on a full renderer and a region-aware host.
// The functional path uses a small, still windowed list and no byte budgets.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { openBridge } from '../packages/sloy/lib/bridge.js'
import { sceneBridge } from '../packages/sloy/lib/retained.js'

const module = await WebAssembly.compile(readFileSync('examples/tabs/dist/app.wasm'))
const functional = process.argv.includes('--functional')
const bytes = value => Buffer.byteLength(JSON.stringify(value))
const rows = Array.from({ length: functional ? 64 : 5000 }, (_, i) => ({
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
let root = ''
let applied = 0
function step(event) {
  const result = wire.send(event, { views, scene: applied > 0, root, pageSearch: true })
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
  assert(result.root)
  root = result.root
  if (result.scene) views = {}
  const body = result.scene?.content.pages?.[0].page.body
  const regions = result.regions ?? (body?.kind === 'pageSearch' ? [body.body.body, body.search.body] : [])
  let component
  for (const region of regions) {
    views[region.name] = region.version
    const child = region.body?.children?.find(
      child => child.kind === 'keyed' && child.body.kind === 'retained',
    )?.body
    if (child) {
      views[child.name] = child.version
      component = child
    }
  }
  return { ...result, component }
}

const launch = step({ launch: [[], { online: true, visible: true }] })
const loaded = step({ resolve: [launch.commands[0].fetch[0], { text: JSON.stringify(rows) }] })
assert.equal(loaded.scene, undefined)
assert.equal(loaded.regions.length, 1)
assert.equal(loaded.changes.writes.length, 1)
const list = loaded.component.body
assert.equal(list.count, rows.length)
assert.equal(list.children.length, 32)
if (!functional) assert(bytes(loaded.regions) < 10000)
const input = step({ input: ['Search', ' '] })
assert(input.unchanged)
if (!functional) assert(bytes(input) < 80)
const repeat = step({ resolve: [input.commands[0].after[0], 'elapsed'] })
assert.equal(repeat.scene, undefined)
assert.deepEqual(
  repeat.regions.map(r => r.name),
  ['@/13:agenda-search'],
)
assert.equal(repeat.regions[0].body.value, ' ')
if (!functional) assert(bytes(repeat.regions) < 1100)
const last = step({
  input: [list.on, JSON.stringify({ start: rows.length - 16, end: rows.length, focus: 1 })],
})
assert.equal(last.scene, undefined)
assert.equal(last.regions.length, 1)
const window = last.component.body
assert.equal(window.children.length, 17)
assert.equal(window.children[15].body.title, rows.at(-1).title)
assert.equal(window.children[16].body.title, 'Доклад 2')
if (!functional) assert(bytes(last.regions) < 5500)
const detail = step({ action: window.children[15].body.on })
assert.equal(detail.scene.content.pages[1].page.title, rows.at(-1).title)
assert(!detail.component.body)
step({ action: { Save: rows.length } })
step({ action: { Select: 'Saved' } })
step({ action: { Select: 'Settings' } })
step({ action: { Select: 'Agenda' } })
step({ action: 'Back' })
const pending = step({ input: ['Search', 'Д'] })
const title = functional ? rows.at(-2).title : 'Доклад 1498'
const next = step({ input: ['Search', title] })
assert.equal(next.commands[0].cancel, pending.commands[0].after[0])
assert(step({ resolve: [next.commands[0].cancel, 'elapsed'] }).unchanged)
const match = step({ resolve: [next.commands[1].after[0], 'elapsed'] })
assert.deepEqual(
  match.regions.map(r => r.name),
  ['@/14:agenda-content', '@/13:agenda-search'],
)
assert.equal(match.component.body.children.length, 1)
assert.equal(match.component.body.children[0].body.title, title)
const detailKeys = scene =>
  scene.content.pages.slice(1).map(({ id, page }) => ({ id, awake: page.body.body.children.at(-1).key }))
step({ action: { Open: 2 } })
step({ action: { Open: 3 } })
const repeated = step({ action: { Open: 2 } })
const forward = detailKeys(repeated.scene)
assert.equal(new Set(forward.map(item => item.id)).size, 3)
assert.equal(new Set(forward.map(item => item.awake)).size, 3)
const third = step({ action: 'Back' })
assert.deepEqual(detailKeys(third.scene), forward.slice(0, 2))
const second = step({ action: 'Back' })
assert.deepEqual(detailKeys(second.scene), forward.slice(0, 1))
const reopened = step({ action: { Open: 3 } })
assert.deepEqual(detailKeys(reopened.scene), forward.slice(0, 2))

if (!functional)
  console.log(
    'Application, %d items: %d initial rows / %d scene bytes, %d input bytes, %d bytes after debounce, %d bytes for 16 rows + focus',
    rows.length,
    list.children.length,
    bytes(loaded.regions),
    bytes(input),
    bytes(repeat.regions),
    bytes(last.regions),
  )

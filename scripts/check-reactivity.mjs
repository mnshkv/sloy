// Replay the same events against three isolated instances of one compiled
// module. Compare the real host's reconstructed scene to a full projection
// and bound redundant wire traffic without timing-sensitive assertions.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { openBridge } from '../packages/sloy/lib/bridge.js'
import { sceneBridge } from '../packages/sloy/lib/retained.js'

const module = await WebAssembly.compile(readFileSync('examples/catalog/dist/catalog.wasm'))
const full = await openBridge(module)
const observed = await sceneBridge(module)
const wire = await openBridge(module)
assert(wire.retained)
const size = frame => Buffer.byteLength(JSON.stringify(frame))
let views = {}
let events = 0
function step(event) {
  const expected = full.send(event)
  let applied = 0
  observed.update(event, scene => {
    assert.deepEqual(scene, expected, 'full and retained scenes differ for ' + JSON.stringify(event))
    applied++
  })
  assert.equal(applied, 1)
  events++
  const response = wire.send(event, { views })
  const rebuilt = []
  views = {}
  // This is a controlled fixture. Application events and snapshots could
  // contain arbitrary JSON, so the host itself walks typed view nodes only.
  JSON.stringify(response, (_key, value) => {
    if (value?.kind === 'retained') {
      views[value.name] = value.version
      if (value.body) rebuilt.push(value.name)
    }
    return value
  })
  return { full: size(expected), observed: size(response), rebuilt, detail: expected.base?.detail }
}
const action = action => step({ action })
const open = id => action({ OpenExample: id })

assert.equal(action('Start').rebuilt.length, 2)
assert.deepEqual(action('Start').rebuilt, [])
assert.equal(open('Windowed').rebuilt.length, 2)
const choice = action({ Edit: { Choose: 900 } })
assert.deepEqual(choice.rebuilt, [])
assert(choice.full > 100_000)
assert(choice.observed < choice.full / 20, '1,000 static rows crossed the bridge again')
assert.deepEqual(step({ input: ['Query', 'Wi'] }).rebuilt, ['@/5:index'])
assert.deepEqual(step({ input: ['Query', 'Wi'] }).rebuilt, [])
assert.deepEqual(step({ toggle: ['ShowCode', false] }).rebuilt, ['@/7:preview'])
assert.deepEqual(step({ input: ['Query', ''] }).rebuilt, ['@/5:index'])
open('Field')
for (const text of ['a', 'a', 'α', '<code>', 'α 🙂', '']) step({ input: [{ Edit: 'Text' }, text] })
assert.deepEqual(action({ Edit: 'Submit' }).rebuilt, [])
open('Disclosure')
step({ toggle: [{ Edit: 'Expand' }, true] })
step({ toggle: [{ Edit: 'Check' }, false] })
action('Reset')
open('Modal')
action({ Edit: 'Present' })
step({ input: ['Rename', 'ok'] })
action('Confirm')
open('Progress')
step({ input: [{ Edit: 'Value' }, '7'] })
assert.deepEqual(step({ input: [{ Edit: 'Value' }, '7'] }).rebuilt, [])
assert.equal(action('Reset').rebuilt.length, 1)
open('Theme')
step({ toggle: [{ Edit: 'Check' }, false] })
open('Button')
action('Customize')
assert.deepEqual(step({ input: [{ Design: 'Palette' }, 'material3'] }).rebuilt, [])
step({ input: [{ Design: 'Button' }, 'bordered'] })
action('Confirm')
action('Customize')
step({ input: [{ Design: 'Radius' }, '24'] })
action('Cancel')
const lazy = open('LazyList')
// The catalog's index grows as we add examples. Budget the demo itself,
// including its code, and verify the exact number of rows in the first slice.
const initial = lazy.detail.body.body.body.children[0].body.children.find(v => v.kind === 'lazyList')
assert.equal(initial.count, 100000)
assert.equal(initial.children.length, 32)
assert(size(lazy.detail) < 5200, 'initial lazy slice was not bounded')
const jump = { input: [{ Edit: 'Range' }, JSON.stringify({ start: 99966, end: 100000, focus: 1 })] }
const far = step(jump)
assert(far.observed < 9500, 'lazy jump serialized the gap')
assert.deepEqual(step(jump).rebuilt, [])
assert.deepEqual(action({ Edit: { Choose: 100000 } }).rebuilt, [])
// Dropping all host acknowledgements must force a self-contained rebuild.
views = {}
observed.clear()
assert.equal(action('Start').rebuilt.length, 2)
console.log(
  JSON.stringify({
    events,
    rows: 1000,
    fullSceneBytes: choice.full,
    observedSceneBytes: choice.observed,
    lazyCount: initial.count,
    lazyInitialRows: initial.children.length,
    lazyInitialDetailBytes: size(lazy.detail),
    lazyJumpBytes: far.observed,
  }),
)

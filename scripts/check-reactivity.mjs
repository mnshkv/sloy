// Replay the same events against three isolated instances of one compiled
// module. Compare the real host's reconstructed scene to a full projection
// and bound redundant wire traffic without timing-sensitive assertions.
import { mock } from 'node:test'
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

// Drive the real serializer with scripted frames that include user-defined
// names and failed applications. Only module instantiation is substituted.
const memory = new WebAssembly.Memory({ initial: 1 })
let request, response, length
const instantiate = mock.method(WebAssembly, 'instantiate', async () => ({
  exports: {
    memory,
    reserve(n) {
      length = n
      return 0
    },
    send: assert.fail,
    send_retained() {
      request = JSON.parse(Buffer.from(memory.buffer, 0, length).toString()).retained
      const data = Buffer.from(JSON.stringify({ ok: response }))
      new Uint8Array(memory.buffer).set(data)
      length = data.length
      return 0
    },
    output_len: () => length,
  },
}))
const fixture = await sceneBridge(module, true).finally(() => instantiate.mock.restore())
const row = (name, version, text) => ({
  kind: 'retained',
  name,
  version,
  body: text === undefined ? undefined : { kind: 'text', text },
})
function render(children, apply = () => {}) {
  response = { kind: 'page', body: { kind: 'column', children } }
  return fixture.update(null, apply).body.children
}
const names = ['__proto__', 'constructor', 'toJSON', 'hasOwnProperty', '0', '', 'книга 📖']
const versions = Object.fromEntries(names.map(name => [name, '1']))
const first = render(names.map(name => row(name, '1', name)))
assert.deepEqual(request, { rowChanges: true, compactRows: true, views: {} })
const second = render(names.map(name => row(name, '1')))
assert.deepEqual(request, { rowChanges: true, compactRows: true, views: versions, scene: true })
first.forEach((view, i) => assert.equal(second[i], view))
fixture.saved('saved')
response = { unchanged: true }
fixture.update(null, assert.fail)
assert.deepEqual(request, {
  rowChanges: true,
  compactRows: true,
  views: versions,
  scene: true,
  snapshot: 'saved',
})
assert.throws(
  () =>
    render([row('__proto__', '2', 'discard')], () => {
      throw Error('apply failed')
    }),
  /apply failed/,
)
response = { unchanged: true }
assert.throws(() => fixture.update(null, assert.fail), /Missing acknowledged scene/)
assert.equal(render([row('constructor', '1')])[0], first[1])
assert.deepEqual(request, { rowChanges: true, compactRows: true, views: versions, snapshot: 'saved' })
const changed = render([row('constructor', '2', 'new')])
assert.deepEqual(request.views, { constructor: '1' })
assert.throws(() => render([row('__proto__', '1')]), /Missing retained view/)
assert.throws(() => render([row('constructor', '1')]), /Missing retained view/)
assert.throws(() => render([row('', '1', 'a'), row('', '2', 'b')]), /Duplicate retained view/)
assert.throws(
  () => render([{ ...row('outer', '1'), body: row('outer', '1', 'nested') }]),
  /Duplicate retained view/,
)
assert.equal(render([row('constructor', '2')])[0], changed[0])
assert.deepEqual(request.views, { constructor: '2' })
fixture.clear()
assert.throws(() => render([row('constructor', '2')]), /Missing retained view/)
render([])
assert.deepEqual(request, { rowChanges: true, compactRows: true, views: {} })

// Body and overlay form one acknowledgement, including on a covered route.
function cover(overlay) {
  const page = { title: '', body: row('article', '1', 'Body'), overlay }
  const next = { title: 'Settings', body: { kind: 'text', text: 'Options' } }
  response = {
    kind: 'stack',
    pages: [
      { id: 'a', page },
      { id: 'b', page: next },
    ],
    back: 'pop',
  }
  return fixture.update(null, () => {}).pages[0].page
}
const notice = cover(row('notice', '3', 'Undo')).overlay
assert.deepEqual(notice, { kind: 'text', text: 'Undo' })
assert.equal(cover(row('notice', '3')).overlay, notice)
assert.deepEqual(request.views, { article: '1', notice: '3' })
assert.throws(() => cover(row('article', '1')), /Duplicate retained view/)
cover()
assert.throws(() => cover(row('notice', '3')), /Missing retained view/)
assert.deepEqual(request.views, { article: '1' })
render([])

// A failed application, stale index or missing base must not leak partially
// replaced rows back into the last acknowledged frame.
const rows = (version, body) => ({ kind: 'retained', name: 'rows', version, body })
const textRow = text => ({ kind: 'text', text })
const delta = (version, changes) => rows(version, { kind: 'rowChanges', changes })
const original = render([rows('0', { kind: 'column', children: [textRow('a'), textRow('b')] })])[0]
assert.throws(
  () =>
    render([delta('1', [[0, textRow('x')]])], () => {
      throw Error('reject')
    }),
  /reject/,
)
for (const index of [-1, 1.5, 2]) {
  assert.throws(() => render([delta('1', [[index, textRow('x')]])]), /Invalid retained row/)
}
const updated = render([delta('1', [[1, textRow('c')]])])[0]
assert.deepEqual(request.views, { rows: '0' })
assert.equal(updated.children[0], original.children[0])
assert.equal(updated.children[1].text, 'c')
assert.equal(original.children[1].text, 'b')
assert.equal(render([rows('1')])[0], updated)
assert.throws(() => render([delta('2', [[5, textRow('missing')]])]), /Invalid retained row/)
response = { unchanged: true }
assert.throws(() => fixture.update(null, assert.fail), /Missing acknowledged scene/)
assert.equal(render([rows('1')])[0], updated)
fixture.clear()
assert.throws(() => render([delta('1', [])]), /Missing retained rows/)

// Only expand row tuples. Action payloads can be arrays or protocol-shaped objects.
const payload = ['nested', 'text', { kind: 'retained', version: '7' }]
const compact = rows('2', {
  kind: 'column',
  children: [
    ['книга 📖', 'A'],
    ['', 'B', null],
    ['__proto__', 'C', payload, false],
    { kind: 'keyed', key: 'styled', body: { kind: 'styled', style: { name: 'old' }, body: textRow('D') } },
  ],
})
const expanded = render([compact])[0]
assert.deepEqual(expanded.children, [
  { kind: 'keyed', key: 'книга 📖', body: textRow('A') },
  { kind: 'keyed', key: '', body: { kind: 'button', text: 'B', on: null } },
  { kind: 'keyed', key: '__proto__', body: { kind: 'button', text: 'C', on: payload, pressed: false } },
  compact.body.children[3],
])
assert.equal(render([rows('2')])[0], expanded)
for (const bad of [[], ['key'], [null, 'A'], ['key', 3], ['key', 'A', [], 0], ['key', 'A', 1, true, 2]]) {
  assert.throws(() => render([rows('3', { kind: 'column', children: [bad] })]), /Invalid compact row/)
  assert.equal(render([rows('2')])[0], expanded)
}
assert.throws(
  () =>
    render([rows('3', { kind: 'column', children: [['next', 'row']] })], () => {
      throw Error('reject')
    }),
  /reject/,
)
const pressed = { kind: 'keyed', key: '__proto__', body: { ...expanded.children[2].body, pressed: true } }
const patched = render([delta('3', [[2, pressed]])])[0]
assert.deepEqual(request.views, { rows: '2' })
assert.equal(patched.children[0], expanded.children[0])
assert.deepEqual(patched.children[2], pressed)
assert.equal(expanded.children[2].body.pressed, false)

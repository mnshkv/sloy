// Compare decoded screens independently of the browser timing hooks.
// Run after building the SDK and Atlas, optionally with an imported baseline.
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { openBridge } from '../../../packages/sloy/lib/bridge.js'
import { columnChanges, sceneBridge } from '../../../packages/sloy/lib/retained.js'
import { dist } from './config.mjs'

const { values } = parseArgs({ options: { baseline: { type: 'boolean' }, stack: { type: 'boolean' } } })
const compile = id => WebAssembly.compile(readFileSync(join(dist, id, 'atlas.wasm')))
const module = await compile('sloy')
const baseline = values.baseline ? await compile('sloy-base') : undefined
const before = baseline && (await openBridge(baseline))
const upgradedHost = baseline && (await sceneBridge(baseline))
const full = await openBridge(module)
const resolved = await sceneBridge(module)
const legacy = await openBridge(module)
const wire = await openBridge(module)
const profiles = []
if (values.stack) {
  for (const id of ['sloy-page', 'sloy-stack']) {
    const variant = await compile(id)
    profiles.push({
      id,
      full: await openBridge(variant),
      wire: await openBridge(variant),
      resolved: await sceneBridge(variant),
    })
  }
}
function checkProfile(id, actual, expected) {
  // The Page type has no toolbar field. The full and Stack profiles must
  // serialize exactly the same screen, including an empty toolbar.
  if (id === 'sloy-page') {
    assert(!Object.hasOwn(actual, 'toolbar'))
    assert.deepEqual({ ...actual, toolbar: [] }, expected)
  } else assert.deepEqual(actual, expected)
}
// Keep the same modifier around full columns, retained replies and row deltas.
function listGroup(frame) {
  const group = frame.body.body.children[2]
  if (group.kind === 'styled') {
    assert.deepEqual(group.style, { layout: { isolation: true } })
    assert(['column', 'retained'].includes(group.body.kind))
    return group.body
  }
  assert(['lazyList', 'retained'].includes(group.kind))
  return group
}
const bytes = value => Buffer.byteLength(JSON.stringify(value))
let views = {}
let events = 0
let previousRows
function send(event) {
  const frame = full.send(event)
  if (before) {
    const expected = before.send(event)
    // The new host also works with an older, already deployed module.
    assert.deepEqual(
      upgradedHost.update(event, () => {}),
      expected,
    )
    // Older builds isolated either every group or none. Verify the modifier
    // before normalizing it for the eager column only.
    const children = expected.body.body.children
    if (children[2].kind === 'styled') {
      assert.deepEqual(children[2].style, { layout: { isolation: true } })
      children[2] = children[2].body
    }
    if (children[2].kind === 'column')
      children[2] = { kind: 'styled', body: children[2], style: { layout: { isolation: true } } }
    // The original preview was the final child of the scrolling body.
    // Only its location changed. Compare its full content and the side.
    if (!expected.overlay && children.length === 4) {
      const preview = children.pop()
      assert.deepEqual(preview.style, { name: 'preview' })
      expected.overlay = {
        kind: 'styled',
        style: expected.body.style,
        body: { kind: 'column', children: [preview] },
      }
    }
    // Older builds had an extra style wrapper for each row. Verify its
    // exact meaning, including agreement with aria-pressed when present.
    for (const row of listGroup(expected).children) {
      if (row.body.kind !== 'styled') continue
      const { body, style } = row.body
      assert(body.kind === 'button' || body.kind === 'text')
      if (body.kind === 'button') body.pressed ??= style.name === 'selected'
      assert.deepEqual(style, { name: body.pressed ? 'selected' : 'entry' })
      row.body = body
    }
    assert.deepEqual(expected, frame)
  }
  const tree = resolved.update(event, () => {})
  assert.deepEqual(tree, frame)
  const rows = listGroup(tree)
  const ordinary = legacy.send(event, { views, rowChanges: true })
  const options = { views, rowChanges: true, compactRows: true }
  const raw = wire.send(event, options)
  const list = listGroup(raw)
  const original = listGroup(ordinary)
  if (original.body?.children) {
    assert.deepEqual(original.body, rows)
    assert.equal(original.version, list.version)
    assert.equal(list.body.children.length, rows.children.length)
    assert(list.body.children.every(Array.isArray))
  } else assert.deepEqual(raw, ordinary)
  const sizes = {}
  for (const profile of profiles) {
    const screen = profile.full.send(event)
    const reply = profile.wire.send(event, options)
    checkProfile(profile.id, screen, frame)
    checkProfile(
      profile.id,
      profile.resolved.update(event, () => {}),
      frame,
    )
    checkProfile(profile.id, reply, raw)
    sizes[profile.id] = { full: bytes(screen), wire: bytes(reply) }
  }
  assert.equal(list.name, 'list')
  if (rows.kind === 'column' && list.body?.kind === 'rowChanges' && list.body.changes.length) {
    const delta = columnChanges.get(rows.children)?.get(previousRows)
    assert.deepEqual(delta, list.body.changes)
    const changed = new Set(delta.map(([index]) => index))
    rows.children.forEach((item, i) => {
      if (!changed.has(i)) assert.equal(item, previousRows[i])
    })
  }
  previousRows = rows.children
  views = { list: list.version }
  events++
  return {
    rows: list.body?.changes?.length,
    full: bytes(frame),
    legacy: bytes(ordinary),
    wire: bytes(raw),
    ...sizes,
  }
}

const select = id => send({ action: { Select: id } })
for (const [mode, count] of [
  ['eager', 1000],
  ['lazy', 10000],
  ['editor', 1000],
  ['lazy', 1000],
  ['eager', 1000],
]) {
  const initial = send({ action: { Start: { mode, count } } })
  if (mode === 'eager') {
    assert(initial.wire < initial.legacy / 2)
    console.log('Complete selection (JSON bytes)', initial)
    if (events === 1) {
      // Measure before any earlier high water mark from another workload.
      const capacity = { legacy: legacy.memoryBytes(), compact: wire.memoryBytes() }
      assert(capacity.compact <= capacity.legacy)
      console.log('Initial Wasm linear memory (bytes)', capacity)
    }
  }
  if (mode !== 'editor') {
    const first = select(1)
    const second = select(42)
    if (mode === 'eager') {
      assert.equal(first.rows, 1)
      assert.equal(second.rows, 2)
      for (const result of [first, second]) {
        assert(result.wire < result.full / 50)
        for (const { id } of profiles) assert(result[id].wire < result[id].full / 50)
      }
      console.log('Selection reply (JSON bytes)', { first, second })
    }
    for (const id of [42, 1, 2, 2]) select(id)
  }
  for (let i = 0; i < 12; i++) {
    const start = i * 23
    const focus = i * 7 + 353
    send({ action: 'Open' })
    send({ action: 'Move' })
    send({ action: 'Open' })
    if (mode !== 'eager') send({ input: ['Range', JSON.stringify({ start, end: start + 64, focus })] })
    for (const text of ['2', '25', '257', '', '🧳 Семья', '\u0000', '']) {
      send({ input: ['Edit', text] })
      if (mode !== 'editor') {
        select(2)
        select(focus + 1)
        select(start + 1)
      }
    }
  }
}
console.log(events, 'identical scenes', before ? 'including the baseline' : '')
if (profiles.length) console.log('Matched full scenes, deltas and reconstructed screens for Page and Stack')

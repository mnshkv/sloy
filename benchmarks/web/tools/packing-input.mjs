// Compare two stack-layout.css files in the same built app. Measure synchronous
// draft updates with a layout read, not keyboard latency or physical display.
import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { gzipSync, gunzipSync } from 'node:zlib'
import { launch } from './launch.mjs'
import { paired } from './response-details.mjs'
import { serve } from './serve.mjs'
import { describe } from './statistics.mjs'

const { values } = parseArgs({
  options: {
    root: { type: 'string', default: '../..' },
    'old-css': { type: 'string' },
    out: { type: 'string' },
    read: { type: 'string' },
  },
})
const plan = {
  rounds: 8,
  count: 1000,
  warmup: 12,
  samples: 80,
  batch: 3,
  viewport: { width: 469, height: 669 },
  screen: { width: 951, height: 669 },
}
const engines = ['webkit', 'chromium']
const variants = ['before', 'after']
const sheet = '/stack-layout.css'
const order = (names, flip) => (flip ? [...names].reverse() : names)

function asset(bytes) {
  return {
    body: gzipSync(bytes),
    raw: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  }
}

function prepare() {
  const lib = join(values.root, 'packages/sloy/lib')
  const after = new Map([
    [
      '/index.html',
      asset(
        Buffer.from(
          '<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width, initial-scale=1"><link rel=icon href="data:,"><link rel=stylesheet href=base.css><main></main>',
        ),
      ),
    ],
    ['/packing.wasm', asset(readFileSync(join(values.root, 'examples/packing/dist/packing.wasm')))],
  ])
  for (const name of readdirSync(lib))
    if (/\.(?:css|js)$/.test(name)) after.set('/' + name, asset(readFileSync(join(lib, name))))
  const before = new Map(after).set(sheet, asset(readFileSync(values['old-css'])))
  assert.notEqual(before.get(sheet).sha256, after.get(sheet).sha256, 'Expected different stylesheets')
  return { before, after }
}

async function exercise({ count, warmup, samples, batch }) {
  const { mountLocal } = await import('./index.js')
  const main = document.querySelector('main')
  const items = Array.from({ length: count }, (_, id) => ({ id, title: 'Вещь ' + id, packed: false }))
  const data = JSON.stringify([{ name: 'Рюкзак', items }])
  let persisted
  const local = await mountLocal(main, '/packing.wasm', 'Start', {
    key: 'packing',
    storage: {
      getItem: () => data,
      setItem: (_, json) => {
        persisted = json
      },
    },
  })
  local.dispatch({ action: { Open: 0 } })
  const tick = () => new Promise(resolve => requestAnimationFrame(resolve))
  const input = main.querySelector('input.sl-field')
  if (!crossOriginIsolated || main.dataset.axis !== 'vertical' || !input?.closest('.sl-motion-body'))
    throw Error('Expected a side toolbar and an isolated page')
  if (+main.querySelector('.sl-window-row').getAttribute('aria-setsize') !== count)
    throw Error('Missing list')
  input.scrollIntoView({ block: 'nearest', behavior: 'instant' })
  input.focus({ preventScroll: true })
  const visible = () => {
    const { left, top, right, bottom } = input.getBoundingClientRect()
    if (
      document.activeElement !== input ||
      left < 0 ||
      top < 0 ||
      right > innerWidth ||
      bottom > innerHeight ||
      right <= left ||
      bottom <= top ||
      document.elementFromPoint((left + right) / 2, (top + bottom) / 2) !== input
    )
      throw Error('Field not focused and visible')
  }
  await tick()
  await tick()
  visible()
  const observer = new MutationObserver(records => {
    mutations += records.length
  })
  let mutations = 0,
    serial = 0
  const costs = []
  for (let i = -warmup; i < samples; i++) {
    await tick()
    if (!i)
      observer.observe(main, { subtree: true, childList: true, characterData: true, attributes: true })
    const start = performance.now()
    for (let j = 0; j < batch; j++) {
      input.value = 'Палатка ' + ++serial
      input.dispatchEvent(new Event('input'))
      main.getBoundingClientRect()
    }
    const ms = (performance.now() - start) / batch
    if (i >= 0) costs.push(ms)
  }
  mutations += observer.takeRecords().length
  observer.disconnect()
  visible()
  if (input.value !== 'Палатка ' + serial) throw Error('Unexpected field value')
  const mounted = main.querySelectorAll('.sl-toggle').length
  // A changed input.value alone does not prove the Wasm application received the edit.
  if (persisted !== undefined) throw Error('Unexpected persisted draft')
  local.dispatch({ action: 'Add' })
  const saved = JSON.parse(persisted)[0].items
  if (saved.length !== count + 1 || saved.at(-1).title !== 'Палатка ' + serial)
    throw Error('Rust did not receive the final draft')
  local.dispose()
  return { costs, mutations, mounted }
}

async function run() {
  const apps = prepare()
  const runs = []
  for (let round = 0; round < plan.rounds; round++) {
    for (const engine of order(engines, round % 2)) {
      const browser = await launch(engine)
      try {
        for (const id of order(variants, [1, 2].includes(round % 4))) {
          const server = await serve(apps[id], true)
          try {
            const page = await browser.newPage({
              locale: 'ru-RU',
              isMobile: true,
              hasTouch: true,
              reducedMotion: 'reduce',
              screen: plan.screen,
              viewport: plan.viewport,
            })
            const errors = []
            page.on('pageerror', error => errors.push(error.message))
            await page.goto(server.origin)
            const result = await page.evaluate(exercise, plan)
            assert.deepEqual(errors, [])
            assert(server.requests.every(r => !r.error))
            const files = Object.fromEntries(server.requests.map(({ path, sha256 }) => [path, sha256]))
            runs.push({ round, engine, id, version: browser.version(), files, ...result })
            await page.close()
          } finally {
            await server.close()
          }
        }
      } finally {
        await browser.close()
      }
    }
  }
  return { plan, runs }
}

function summarize(data) {
  assert.deepEqual(data.plan, plan)
  const { runs } = data
  const summary = {}
  const css = {}
  let next = 0
  for (let round = 0; round < plan.rounds; round++) {
    for (const engine of order(engines, round % 2)) {
      for (const id of order(variants, [1, 2].includes(round % 4))) {
        const row = runs[next++]
        assert.deepEqual([row.round, row.engine, row.id], [round, engine, id])
        assert.equal(row.mutations, 0)
        assert(Number.isSafeInteger(row.mounted) && row.mounted > 0 && row.mounted < plan.count)
        assert(row.files[sheet] && row.files['/index.js'] && row.files['/packing.wasm'])
        for (const sha of Object.values(row.files)) assert.match(sha, /^[0-9a-f]{64}$/)
        css[id] ??= row.files[sheet]
        assert.equal(row.files[sheet], css[id])
        const first = runs.find(r => r.engine === engine)
        assert.deepEqual({ ...row.files, [sheet]: null }, { ...first.files, [sheet]: null })
        assert.equal(row.mounted, first.mounted)
        assert.equal(row.version, first.version)
      }
    }
  }
  assert.equal(next, runs.length)
  assert.notEqual(css.before, css.after)
  for (const engine of engines) {
    const [before, after] = variants.map(id =>
      describe(
        runs.filter(r => r.engine === engine && r.id === id).map(r => r.costs),
        plan.samples,
      ),
    )
    summary[engine] = { before, after, rounds: paired(after, before) }
  }
  return summary
}

assert(
  values.read ? !values.out && !values['old-css'] : values.out && values['old-css'],
  'Use --read=<file.gz> or --old-css=<path> --out=<file.gz> [--root=<built tree>]',
)
const data = values.read ? JSON.parse(gunzipSync(readFileSync(values.read))) : await run()
const summary = summarize(data)
if (values.out) writeFileSync(values.out, gzipSync(JSON.stringify(data)), { flag: 'wx' })
console.log(JSON.stringify(summary, null, 2))

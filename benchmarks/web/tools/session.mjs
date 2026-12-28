// Measure retained resources at equivalent checkpoints. Run separately from latency tests.
import { strict as assert } from 'node:assert'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { gzipSync, gunzipSync } from 'node:zlib'
import { parseArgs } from 'node:util'
import { dirname, join } from 'node:path'
import { checkHardware, launch, verifyGraphics } from './launch.mjs'
import { prepare, serve } from './serve.mjs'
import { inputs } from './workloads.mjs'
import { frames, tap, scroll, visit, runtime } from './browser.mjs'
import { status, editStatus } from './verify.mjs'
import { snapshot } from './memory-snapshot.mjs'

const phases = [36, 180, 360, 720]
const { values } = parseArgs({
  options: { out: { type: 'string' }, read: { type: 'string' }, control: { type: 'boolean' } },
})
assert.equal(
  [values.out, values.read, values.control].filter(Boolean).length,
  1,
  'Specify --out=path, --read=path or --control',
)
if (values.control) {
  await inputControl()
} else {
  const target = values.read ?? values.out
  if (values.out) assert(!existsSync(target), 'Output already exists')
  const apps = ['sloy-page', 'react', 'sloy-page-base', 'sloy-stack', 'sloy']
  const modes = ['lazy', 'eager', 'editor', 'search']
  const budget = JSON.parse(readFileSync(join(dirname(target), 'budget.json')))
  const tag = id => budget[id].files.map(file => [file.path, file.sha256])
  const schema = 'atlas-endurance-local'
  async function verifyLoop(page) {
    // Move through a different window on each frame. Exercise stale click protection
    // after changing both rows and scroll position. Restore the exact initial state.
    await page.evaluate(async () => {
      for (let j = 0; j < 48; j++) {
        window.atlasScroll(((j * 613 + 237) % 981) * 56)
        await new Promise(done => requestAnimationFrame(done))
      }
    })
    for (const index of [990, 0]) {
      await scroll(page, 56 * index)
      await frames(page, 6)
      await tap(page, 70, 181, status(1000, index + 1))
      await tap(page, 70, 181, status())
    }
  }

  async function measure() {
    const browser = await launch('chromium-gpu')
    try {
      const renderer = await checkHardware(browser)
      verifyGraphics(renderer)
      const results = {
        schema,
        version: browser.version(),
        renderer,
        apps,
        modes,
        phases,
        files: {},
        runs: [],
      }
      for (const id of apps) {
        const server = await serve(prepare(id), true)
        try {
          for (const mode of modes) {
            const plan = mode === 'search' ? { count: 10000 } : { mode }
            await visit(browser, server, plan, async (page, _, requests) => {
              assert.equal(runtime(id, requests), id)
              const manifest = Object.fromEntries(requests.map(f => [f.path, f.sha256]))
              assert.deepEqual(manifest, Object.fromEntries(tag(id)))
              results.files[id] = manifest
              const s = []
              let count = 0
              for (const at of phases) {
                const samples = (at - count) / (mode === 'lazy' || mode === 'eager' ? 3 : 1)
                const data = await inputs(page, mode, { warmup: 0, samples })
                const operations = Object.values(data).reduce((a, list) => a + list.length, 0)
                count += operations
                assert.equal(count, at)
                if (mode === 'lazy') await verifyLoop(page)
                await frames(page, 4)
                const current = await page.evaluate(() => {
                  const row = document.querySelector('.sl-page-scroll,.atlas .list')
                  const field = document.querySelector('input')
                  return {
                    top: row.scrollTop,
                    pressed: document.querySelectorAll('button[aria-pressed=true]').length,
                    text: window.probe.status(),
                    value: field.value,
                  }
                })
                assert.deepEqual(current, {
                  top: 0,
                  pressed: 0,
                  text: mode === 'editor' ? editStatus('') : mode === 'search' ? status(10000) : status(),
                  value: '',
                })
                const sample = await snapshot(page, { census: true })
                assert.equal(sample.linearMemory.length, id.startsWith('sloy') ? 1 : 0)
                s.push({ at, ...sample })
              }
              results.runs.push({ id, mode, s })
              console.log(id, mode, 'finished', count, 'events')
            })
          }
        } finally {
          await server.close()
        }
      }
      writeFileSync(target, gzipSync(JSON.stringify(results)), { flag: 'wx' })
      return results
    } finally {
      await browser.close()
    }
  }

  const record = values.read ? JSON.parse(gunzipSync(readFileSync(target))) : await measure()
  assert.equal(schema, record.schema)
  verifyGraphics(record.renderer)
  assert(record.version)
  assert.deepEqual(record.apps, apps)
  assert.deepEqual(record.modes, modes)
  assert.deepEqual(record.phases, phases)
  assert.equal(record.runs.length, apps.length * modes.length)
  for (const id of apps) {
    assert.deepEqual(record.files[id], Object.fromEntries(tag(id)))
    for (const mode of modes) {
      const { s } = record.runs.find(r => r.id === id && r.mode === mode)
      assert.deepEqual(
        s.map(r => r.at),
        phases,
      )
      for (const entry of s) {
        for (const key of [
          'documents',
          'nodes',
          'jsEventListeners',
          'usedSize',
          'embedderHeapUsedSize',
          'backingStorageSize',
          'elements',
        ])
          assert(Number.isSafeInteger(entry[key]) && entry[key] >= 0, key)
        assert(entry.elements > 0 && entry.nodes >= entry.elements && entry.documents > 0)
        assert.equal(entry.linearMemory.length, id.startsWith('sloy') ? 1 : 0)
        assert(entry.linearMemory.every(n => n > 0 && Number.isSafeInteger(n) && n % 65536 === 0))
      }
      const f = (k, scale = 1) =>
        s.map(r => Math.round((k === 'wasm' ? r.linearMemory[0] || 0 : r[k]) / scale)).join('/')
      console.log(
        id,
        mode,
        'DOM',
        f('elements'),
        'all',
        f('nodes'),
        'handlers',
        f('jsEventListeners'),
        'V8',
        f('usedSize', 1024),
        'Blink',
        f('embedderHeapUsedSize', 1024),
        'Wasm',
        f('wasm', 1024),
      )
    }
  }
}

async function inputControl() {
  const browser = await launch('chromium-gpu')
  try {
    const page = await browser.newPage({
      isMobile: true,
      hasTouch: true,
      screen: { width: 951, height: 669 },
      viewport: { width: 469, height: 669 },
    })
    await page.setContent(
      '<!doctype html><meta name=viewport content="width=device-width, initial-scale=1"><input autofocus>',
    )
    await page.locator('input').focus()
    const session = await page.context().newCDPSession(page)
    let n = 0
    for (const to of phases) {
      for (; n < to; n++)
        await page.keyboard.press(['a', 'b', 'c', 'Backspace', 'Backspace', 'Backspace'][n % 6])
      assert.equal(await page.locator('input').inputValue(), '')
      await session.send('HeapProfiler.collectGarbage')
      await session.send('HeapProfiler.collectGarbage')
      console.log(n, await session.send('Memory.getDOMCounters'))
    }
  } finally {
    await browser.close()
  }
}

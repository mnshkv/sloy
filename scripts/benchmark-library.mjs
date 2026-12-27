// Exercise a real Notes build on a disposable origin, never the installed app.
import { chromium, webkit } from '@playwright/test'
import { strict as assert } from 'node:assert'
import { join } from 'node:path'
import { withBuild } from './test-server.mjs'

const root = process.env.SLOY_BENCH_ROOT ?? '.'
const [count = 1000, samples = 30] = process.argv.slice(2).map(Number)
assert(Number.isSafeInteger(count) && count >= 20 && count <= 10000)
assert(Number.isSafeInteger(samples) && samples >= 5 && samples <= 1000)

await withBuild(join(root, 'dist'), async base => {
  for (const engine of [webkit, chromium]) {
    const browser = await engine.launch()
    try {
      const page = await browser.newPage({
        hasTouch: true,
        isMobile: true,
        locale: 'ru-RU',
        reducedMotion: 'reduce',
        screen: { width: 466, height: 678 },
        viewport: { width: 466, height: 678 },
        serviceWorkers: 'block',
      })
      const errors = []
      page.on('pageerror', error => errors.push(error.message))
      await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }))
      await page.route('**/seed.html', route =>
        route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }),
      )
      await page.route('**/bridge.js', route =>
        route.fulfill({ path: join(root, 'packages/sloy/lib/bridge.js') }),
      )
      await page.goto(new URL('seed.html', base).href)
      const index = await page.evaluate(
        async ({ count, samples }) => {
          const { connect } = await import('./bridge.js')
          const send = await connect('./notes.wasm')
          const now = Date.now()
          const folders = [{ id: 'inbox', name: 'Заметки', parent: null, rule: null, order: 0 }]
          const notes = Array.from({ length: count }, (_, i) => ({
            id: 'note-' + i,
            folder: 'inbox',
            title: 'Поездка в горы ' + ((i * 937) % count),
            text: (i % 10 === 0 ? 'чай ' : 'кофе ') + 'Планы на выходные и билеты на поезд. #поход',
            keywords: '',
            locked: false,
            revision: 1,
            pinned: i < 3,
            deleted: null,
            created: now - i * 1000,
            updated: now - i * 1000,
            kinds: [],
            todos: 0,
            pending: 0,
            preview: null,
          }))
          const db = await new Promise((resolve, reject) => {
            const request = indexedDB.open('sloy-notes', 2)
            request.onupgradeneeded = () => {
              for (const name of ['notes', 'docs', 'folders', 'prefs', 'assets'])
                request.result.createObjectStore(name)
            }
            request.onsuccess = () => resolve(request.result)
            request.onerror = () => reject(request.error)
          })
          const tx = db.transaction(['notes', 'docs', 'folders', 'prefs'], 'readwrite')
          for (const note of notes) {
            tx.objectStore('notes').put(note, note.id)
            tx.objectStore('docs').put(
              {
                files: [],
                doc: {
                  type: 'doc',
                  content: [{ type: 'paragraph', content: [{ type: 'text', text: note.title }] }],
                },
              },
              note.id,
            )
          }
          tx.objectStore('folders').put(folders[0], 'inbox')
          tx.objectStore('prefs').put(1, 'initialized')
          tx.objectStore('prefs').put(1, 'generation')
          await new Promise((resolve, reject) => {
            tx.oncomplete = resolve
            tx.onabort = () => reject(tx.error)
          })
          db.close()
          send({ type: 'load', now, notes, folders })
          const times = []
          for (let i = -5; i < samples; i++) {
            const start = performance.now()
            const result = send({
              type: 'query',
              query: { folder: 'all', search: 'горы', now, sort: 'title', ascending: i % 2 === 0 },
            })
            const elapsed = performance.now() - start
            if (result.total !== count || result.sections.length !== 2)
              throw new Error('Incomplete sorted results')
            if (i >= 0) times.push(elapsed)
          }
          times.sort((a, b) => a - b)
          return { p50: times[Math.ceil(0.5 * samples) - 1], p95: times[Math.ceil(0.95 * samples) - 1] }
        },
        { count, samples },
      )
      await page.goto(base)
      await page.locator('#app.ready').waitFor()
      const result = await page.evaluate(
        async ({ count, samples }) => {
          const input = document.querySelector('input[type=search]')
          const scroller = document.querySelector('.list-scroll')
          const tick = () => new Promise(resolve => requestAnimationFrame(resolve))
          input.focus()
          const run = text => {
            input.value = text
            input.dispatchEvent(new Event('input', { bubbles: true }))
            scroller.getBoundingClientRect()
          }
          const measure = async (terms, steps) => {
            run(terms[1])
            const times = [[], []]
            for (let i = -4; i < steps; i++) {
              await tick()
              const start = performance.now()
              run(terms[i & 1])
              const elapsed = performance.now() - start
              if (i >= 0) times[i & 1].push(elapsed)
            }
            return times.map(values => {
              values.sort((a, b) => a - b)
              return {
                p50: values[Math.ceil(0.5 * values.length) - 1],
                p95: values[Math.ceil(0.95 * values.length) - 1],
              }
            })
          }
          await tick()
          const nodes = document.querySelectorAll('#app *').length
          const first = scroller.querySelector('.note-row')
          const [stable] = await measure(['горы', 'гор'], samples)
          if (first !== scroller.querySelector('.note-row')) throw new Error('Recreated first result')
          const observer = new MutationObserver(() => {})
          observer.observe(document.querySelector('#app'), {
            subtree: true,
            attributes: true,
            childList: true,
            characterData: true,
          })
          run('поездка')
          const mutations = observer.takeRecords().length
          observer.disconnect()
          const [filter, expand] = await measure(['чай', 'горы'], Math.max(6, Math.floor(samples / 4) * 2))
          run('чай')
          if (
            !scroller.querySelector('[data-note="note-0"]') ||
            scroller.querySelector('[data-note="note-1"]') ||
            document.activeElement !== input
          )
            throw new Error('Incorrect results or lost focus')
          return { count, samples, nodes, mutations, stable, filter, expand }
        },
        { count, samples },
      )
      assert.deepEqual(errors, [])
      console.log(
        JSON.stringify({ engine: engine.name(), index, ...result }, (_, v) =>
          typeof v === 'number' ? Number(v.toFixed(3)) : v,
        ),
      )
    } finally {
      await browser.close()
    }
  }
})

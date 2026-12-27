// Real release Wasm, browser editing, retained view renderer and IndexedDB.
// Measure the synchronous input + style/layout path separately from persistence.
// Neither the compositor nor a physical keyboard is timed.
import { webkit, chromium } from '@playwright/test'
import { strict as assert } from 'node:assert'
import { join } from 'node:path'
import { withBuild } from './test-server.mjs'
const root = process.env.SLOY_BENCH_ROOT ?? '.'
// When profiling a historical build, retain correctness checks but report
// its counters even if it predates this release's performance budgets.
const reference = process.argv.includes('--reference')
const [count = 10000, blocks = 1000, samples = 40] = process.argv
  .slice(2)
  .filter(arg => arg !== '--reference')
  .map(Number)
for (const [n, min, max] of [
  [count, 100, 100000],
  [blocks, 12, 10000],
  [samples, 5, 500],
])
  assert(Number.isSafeInteger(n) && n >= min && n <= max)
await withBuild(join(root, 'examples/notebook/dist'), async base => {
  for (const engine of [webkit, chromium]) {
    const browser = await engine.launch()
    try {
      const page = await browser.newPage({
        locale: 'ru-RU',
        hasTouch: true,
        isMobile: true,
        screen: { width: 951, height: 669 },
        viewport: { width: 469, height: 669 },
        reducedMotion: 'reduce',
      })
      const errors = []
      page.on('pageerror', e => errors.push(e.message))
      await page.route('**/runtime/**', route => {
        const file = new URL(route.request().url()).pathname.slice('/runtime/'.length)
        if (!file)
          return route.fulfill({
            contentType: 'text/html',
            body: '<!doctype html><html lang=ru data-sl-theme=hig><meta charset=utf-8><meta name=viewport content="width=device-width, initial-scale=1"><link rel=stylesheet href=base.css><link rel=stylesheet href=themes.css><main></main>',
          })
        if (file === 'fixture.js')
          return route.fulfill({
            path: join(root, 'scripts/notebook-fixture.mjs'),
            contentType: 'text/javascript',
          })
        if (!/^[a-z-]+\.(?:js|css)$/.test(file)) return route.abort()
        return route.fulfill({ path: join(root, 'packages/sloy/lib', file) })
      })
      await page.goto(new URL('runtime/', base).href)
      const result = await page.evaluate(
        async ({ count, blocks, samples }) => {
          const { mountRecords, openRecordStore, compileModule } = await import('./index.js')
          const { notebookFixture } = await import('./fixture.js')
          const key = 'bench'
          const { index, body } = notebookFixture({ count, blocks })
          const seed = await openRecordStore(key)
          seed.enqueue([
            ...index.map(row => ({ put: ['', ...row] })),
            ...body.map(row => ({ put: ['body/1', ...row] })),
          ])
          await seed.close()
          const compiled = await compileModule('/app.wasm')
          const target = document.querySelector('main')
          const layout = () => target.getBoundingClientRect()
          const tick = () => new Promise(done => requestAnimationFrame(done))
          const action = action => app.dispatch({ action })
          await tick()
          const start = performance.now()
          const app = await mountRecords(target, compiled, 'Start', { key })
          layout()
          const indexMs = performance.now() - start
          await app.flush()
          action({ Open: 1 })
          await app.flush()
          layout()
          const openMs = performance.now() - start
          const doc = target.querySelector('.sl-document')
          if (!doc?.querySelector('[data-block="' + blocks + '"]'))
            throw Error('Expected the last paragraph')
          const percentiles = times => {
            times.sort((a, b) => a - b)
            const ms = p => Number(times[Math.ceil(p * times.length) - 1].toFixed(3))
            return { p50: ms(0.5), p95: ms(0.95) }
          }
          const measure = async (run, batch = 3) => {
            const times = []
            for (let i = -6; i < samples; i++) {
              await tick()
              const start = performance.now()
              for (let j = 0; j < batch; j++) {
                await run()
                layout()
              }
              if (i >= 0) times.push((performance.now() - start) / batch)
            }
            return percentiles(times)
          }
          function caret(i) {
            doc.focus({ preventScroll: true })
            const line = doc.querySelector('[data-block="' + (i + 1) + '"] [data-text]')
            line.scrollIntoView({ block: 'center' })
            const t = line.firstChild
            getSelection().collapse(t, t.length)
            return line
          }
          const type = () => {
            if (!document.execCommand('insertText', false, 'я')) throw Error('Edit was rejected')
          }
          const line = caret(blocks - 1)
          const initial = line.textContent
          type()
          await app.flush()
          if (line.textContent !== initial + 'я') throw Error('No native insert')
          // No monkey patch or observer is active during the measured samples.
          const typing = await measure(type)
          await app.flush()
          const audit = async (run = type) => {
            const encode = TextEncoder.prototype.encode,
              decode = TextDecoder.prototype.decode
            const put = IDBObjectStore.prototype.put
            const measures = { sent: 0, received: 0, mutations: 0, elsewhere: 0, rows: [] }
            const observe = new MutationObserver(() => {})
            try {
              TextEncoder.prototype.encode = function (...args) {
                const v = encode.apply(this, args)
                measures.sent += v.byteLength
                return v
              }
              TextDecoder.prototype.decode = function (...args) {
                measures.received += args[0]?.byteLength || 0
                return decode.apply(this, args)
              }
              IDBObjectStore.prototype.put = function (value, key) {
                if (this.name === 'rows') measures.rows.push(key.join('/'))
                return put.call(this, value, key)
              }
              observe.observe(target, {
                subtree: true,
                attributes: true,
                characterData: true,
                childList: true,
              })
              run()
              layout()
              const changes = observe.takeRecords()
              measures.mutations = changes.length
              measures.elsewhere = changes.filter(r => !line.contains(r.target)).length
              await app.flush()
            } finally {
              observe.disconnect()
              TextEncoder.prototype.encode = encode
              TextDecoder.prototype.decode = decode
              IDBObjectStore.prototype.put = put
            }
            return measures
          }
          const oneEdit = await audit()
          if (!line.isConnected || !doc.contains(getSelection().focusNode))
            throw Error('Lost editor selection')
          const press = (key, code = key, metaKey = false) => {
            const e = new KeyboardEvent('keydown', { key, code, metaKey, bubbles: true, cancelable: true })
            if (doc.dispatchEvent(e)) throw Error('Editor ignored ' + key)
          }
          const enter = () => press('Enter')
          const undo = () => press('z', 'KeyZ', true)
          const splitUndo = await measure(() => {
            enter()
            layout()
            undo()
          }, 1)
          await app.flush()
          const oneBreak = await audit(enter)
          undo()
          await app.flush()
          if (caret(blocks - 1).textContent !== line.textContent) throw Error('Structural undo lost text')
          const title = caret(0)
          let flip = false
          const preview = await measure(() => {
            // Replace a single character so no sample reaches the title truncation limit.
            const last = title.lastChild
            getSelection().setBaseAndExtent(last, last.length - 1, last, last.length)
            if (!document.execCommand('insertText', false, (flip = !flip) ? 'A' : 'B'))
              throw Error('Title change rejected')
          })
          await app.flush()
          const persist = await measure(async () => {
            type()
            await app.flush()
          }, 1)
          doc.blur()
          const toggle = () => {
            action('Back')
            layout()
            action({ Open: 1 })
          }
          const navigation = await measure(toggle, 1)
          if (!doc.isConnected) throw Error('Reopening the active document lost its host')
          // A side correction takes effect during the next animation frame.
          // Time the work within it, excluding the wait for the frame itself.
          const back = target.querySelector('[data-column=detail] button[aria-label="Назад"]')
          const swaps = []
          await tick()
          for (let i = -6; i < samples; i++) {
            const wasLeft = back.getBoundingClientRect().x < innerWidth / 2
            let start
            requestAnimationFrame(() => {
              start = performance.now()
            })
            app.swapSide()
            await tick()
            const { x, width } = back.getBoundingClientRect()
            if (i >= 0) swaps.push(performance.now() - start)
            const isLeft = x < innerWidth / 2
            if (!width || wasLeft === isLeft || !doc.isConnected)
              throw Error('Side change lost the editor or did not move Back')
          }
          const swapSide = percentiles(swaps)
          action('Back')
          const scroll = target.querySelector('[data-column=content] .sl-page-scroll')
          let forward = false
          const jump = async () => {
            scroll.scrollTop = (forward = !forward) ? scroll.scrollHeight : 0
            scroll.dispatchEvent(new Event('scroll'))
            await Promise.resolve()
          }
          const scrollJump = await measure(jump, 1)
          if (!forward) await jump()
          const pageNodes = doc.querySelectorAll('.sl-block-page').length
          const mountedBlocks = doc.querySelectorAll('[data-block]').length
          const visibleRows = target.querySelectorAll('.sl-window-row').length
          if (!target.querySelector('[aria-posinset="' + count + '"]'))
            throw Error('End of the library was not rendered')
          // Change the last digit, keeping matches visible for each string.
          // Includes the search input event, Rust filter and list reconciliation.
          // The debounced scan of unopened bodies is deliberately separate.
          const field = target.querySelector('[data-column=content] input[type=search]')
          field.focus({ preventScroll: true })
          let term = false
          const query = value => {
            field.value = value
            field.dispatchEvent(new InputEvent('input', { bubbles: true }))
          }
          const search = await measure(() => query((term = !term) ? 'заметка 2' : 'заметка 3'), 1)
          if (!target.querySelector('.sl-window-row')?.textContent.toLowerCase().includes(field.value))
            throw Error('Stale search result')
          if (document.activeElement !== field) throw Error('Lost search focus')
          query('')
          await app.dispose()
          // A fresh model, in the same task as mount. No idle callback can
          // prepare the search keys before this first input.
          const cold = await mountRecords(target, compiled, 'Start', { key })
          layout()
          const firstInput = target.querySelector('[data-column=content] input[type=search]')
          firstInput.focus({ preventScroll: true })
          const coldStart = performance.now()
          firstInput.value = '9'
          firstInput.dispatchEvent(new InputEvent('input', { bubbles: true }))
          layout()
          const firstSearchMs = Number((performance.now() - coldStart).toFixed(3))
          if (!target.querySelector('.sl-window-row')?.textContent.includes(firstInput.value))
            throw Error('Missing immediate query results')
          await cold.dispose()
          const saved = await openRecordStore(key)
          const rows = await saved.load('body/1')
          const stored = rows.find(([key]) => key === 'b/' + blocks)?.[1].Part.block.text
          if (stored !== line.textContent) throw Error('Last typed paragraph did not persist')
          // Isolate cold full-text lookup from the input latency above.
          // One stored body for each index row, no extra timers or blobs.
          const lookup = 'необычный запрос'
          for (let i = 2; i <= count; i += 500) {
            const writes = []
            for (let id = i; id <= count && id < i + 500; id++)
              writes.push({
                put: [
                  'body/' + id,
                  'b/1',
                  { Part: { block: { id: '1', text: id === count ? lookup : 'Обычный абзац ' + id } } },
                ],
              })
            saved.enqueue(writes)
            await saved.flush()
          }
          const searchStart = performance.now()
          const matches = await saved.search({
            text: lookup,
            fields: ['text', 'name', 'cells'],
            prefix: 'body/',
          })
          const bodySearchMs = Math.round(performance.now() - searchStart)
          if (matches.length !== 1 || matches[0] !== 'body/' + count)
            throw Error('Incorrect full-text search')
          const hitStart = performance.now()
          const early = await saved.search({
            text: 'Запланировать встречу',
            fields: ['text', 'name', 'cells'],
            prefix: 'body/',
          })
          const earlyMatchMs = Math.round(performance.now() - hitStart)
          if (early.length !== 1 || early[0] !== 'body/1') throw Error('Incorrect early document match')
          await saved.close()
          return {
            indexMs: Math.round(indexMs),
            openMs: Math.round(openMs),
            typing,
            oneEdit,
            splitUndo,
            oneBreak,
            preview,
            persist,
            navigation,
            swapSide,
            scrollJump,
            search,
            firstSearchMs,
            bodySearchMs,
            earlyMatchMs,
            visibleRows,
            mountedBlocks,
            pageNodes,
          }
        },
        { count, blocks, samples },
      )
      assert.deepEqual(errors, [])
      assert(result.visibleRows > 0)
      if (!reference) {
        assert(result.visibleRows < 40)
        assert(result.mountedBlocks <= 128)
        assert(result.pageNodes < 16, 'Offscreen page wrappers leaked into the DOM')
        if (blocks >= 1024)
          assert(
            result.oneBreak.received < result.oneBreak.sent + 3072,
            'A line break leaked the full order',
          )
        assert.equal(result.oneEdit.elsewhere, 0)
        assert(result.oneEdit.received < result.oneEdit.sent + 128, 'Unrelated scene in the reply')
      }
      assert.equal(result.oneEdit.rows.filter(r => r === 'body/1/b/' + blocks).length, 1)
      console.log(
        JSON.stringify({
          engine: engine.name(),
          reference,
          version: browser.version(),
          count,
          blocks,
          samples,
          ...result,
        }),
      )
    } finally {
      await browser.close()
    }
  }
})

// Compare built ESM + Wasm, including style/layout but excluding the frame wait.
// A separate MutationObserver pass keeps instrumentation out of the timings.
import { chromium, webkit } from '@playwright/test'
import { strict as assert } from 'node:assert'
import { join } from 'node:path'
import { withBuild } from './test-server.mjs'

const root = process.env.SLOY_BENCH_ROOT ?? '.'
const [count = 1000, samples = 50] = process.argv.slice(2, 4).map(Number)
const rustOnly = process.argv[4] === '--rust-only'
assert(Number.isSafeInteger(count) && count >= 10 && count <= 10000)
assert(Number.isSafeInteger(samples) && samples >= 5 && samples <= 1000)
await withBuild(join(root, 'examples/packing/dist'), async base => {
  for (const engine of [webkit, chromium]) {
    const browser = await engine.launch()
    try {
      const page = await browser.newPage({
        locale: 'ru-RU',
        isMobile: true,
        hasTouch: true,
        reducedMotion: 'reduce',
        screen: { width: 951, height: 669 },
        viewport: { width: 469, height: 669 },
      })
      const errors = []
      page.on('pageerror', error => errors.push(error.message))
      await page.route('**/runtime/**', route => {
        const file = new URL(route.request().url()).pathname.slice('/runtime/'.length)
        if (!file)
          return route.fulfill({
            contentType: 'text/html',
            body: '<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width, initial-scale=1"><link rel=stylesheet href=base.css><main></main>',
          })
        if (!/^[a-z-]+\.(?:js|css)$/.test(file)) return route.abort()
        return route.fulfill({ path: join(root, 'packages/sloy/lib', file) })
      })
      await page.goto(new URL('runtime/', base).href)
      const result = await page.evaluate(
        async ({ count, samples, rustOnly }) => {
          const { createScene, SectionList, mountLocal, h } = await import('./index.js')
          const target = document.querySelector('main')
          const tick = () => new Promise(resolve => requestAnimationFrame(resolve))
          const layout = () => target.getBoundingClientRect()
          const measure = async (run, batch = 3) => {
            const observer = new MutationObserver(() => {})
            await tick()
            observer.observe(target, {
              attributes: true,
              childList: true,
              characterData: true,
              subtree: true,
            })
            run()
            layout()
            const mutations = observer.takeRecords().length
            observer.disconnect()
            const times = []
            for (let i = -8; i < samples; i++) {
              await tick()
              const start = performance.now()
              for (let j = 0; j < batch; j++) {
                run()
                layout()
              }
              if (i >= 0) times.push((performance.now() - start) / batch)
            }
            times.sort((a, b) => a - b)
            const percentile = p => Number(times[Math.ceil(p * samples) - 1].toFixed(3))
            return { p50: percentile(0.5), p95: percentile(0.95), mutations }
          }
          const items = Array.from({ length: count }, (_, id) => ({
            id,
            title: 'Вещь ' + id,
            packed: false,
          }))
          let list, listMulti
          if (!rustOnly) {
            const sections = new SectionList(target)
            target.style.cssText = 'height: 640px; overflow: auto'
            const groups = [{ title: 'В поездку', items }]
            const renderer = {
              key: row => row.id,
              version: row => [row.title, row.packed],
              header: text => h('h2', '', text),
              cell: row => h('div', '', row.title, row.packed ? ' ✓' : ''),
              empty: () => h('p'),
            }
            const changed = items[Math.floor(count / 2)]
            const updateList = () => {
              changed.packed = !changed.packed
              sections.update(groups, renderer)
            }
            updateList()
            const first = target.querySelector('.sl-cells').firstChild
            list = await measure(updateList, 12)
            if (first !== target.querySelector('.sl-cells').firstChild)
              throw new Error('Recreated stable row')
            renderer.headerVersion = text => [text]
            sections.update(groups, renderer)
            const edits = Array.from({ length: 10 }, (_, i) => items[Math.floor(((i + 0.5) * count) / 10)])
            listMulti = await measure(() => {
              for (const item of edits) item.packed = !item.packed
              sections.update(groups, renderer)
            }, 6)
            sections.clear()
            for (const item of items) item.packed = false
            target.removeAttribute('style')
          }
          const data = JSON.stringify([{ name: 'Рюкзак', items }])
          const storage = {
            getItem: () => data,
            setItem: () => {
              throw new Error('Draft was persisted')
            },
          }
          const local = await mountLocal(target, '/packing.wasm', 'Start', { key: 'benchmark', storage })
          local.dispatch({ action: { Open: 0 } })
          const input = target.querySelector('input.sl-field')
          const mounted = target.querySelectorAll('.sl-toggle').length
          const virtual = target.querySelector('.sl-window-row')
          if (!mounted || (virtual ? Number(virtual.getAttribute('aria-setsize')) : mounted) !== count)
            throw new Error('Incomplete list')
          input.focus({ preventScroll: true })
          let serial = 0
          const edit = () => {
            input.value = 'Палатка ' + ++serial
            input.dispatchEvent(new Event('input'))
          }
          // Count just one real response outside the timing loop, including
          // serialization framing. The bridge decodes one buffer per event.
          const decode = TextDecoder.prototype.decode
          let replyBytes = 0
          try {
            TextDecoder.prototype.decode = function (input, options) {
              replyBytes += input.byteLength
              return decode.call(this, input, options)
            }
            edit()
          } finally {
            TextDecoder.prototype.decode = decode
          }
          if (!replyBytes) throw new Error('No Wasm reply')
          const rust = { ...(await measure(edit)), mounted, replyBytes }
          if (document.activeElement !== input || input.value !== 'Палатка ' + serial)
            throw new Error('Lost edit')
          let opened = true
          const rustNavigation = await measure(() => {
            opened = !opened
            local.dispatch({ action: opened ? { Open: 0 } : 'Back' })
          }, 2)
          if (target.dataset.current !== (opened ? 'detail' : 'content'))
            throw new Error('Incorrect Rust navigation')
          local.dispose()
          if (rustOnly) return { count, samples, rust, rustNavigation }
          // Two independent, deserialized trees avoid measuring JSON here. The
          // preceding test covers serialization + Rust + Wasm + DOM together.
          const model = {
            kind: 'split',
            current: 'detail',
            showSidebar: true,
            back: 'back',
            dismiss: 'dismiss',
            sidebar: { title: 'Разделы', body: { kind: 'text', text: 'Поездки' } },
            content: {
              title: 'Поездки',
              body: { kind: 'navigationLink', text: 'Рюкзак', selected: true, on: 'open' },
            },
            detail: {
              title: 'Рюкзак',
              toolbar: [
                { label: 'Назад', symbol: '‹', placement: 'navigation', on: 'back' },
                { label: 'Добавить', symbol: '+', placement: 'compose', on: 'add' },
              ],
              body: {
                kind: 'column',
                children: [
                  { kind: 'field', label: 'Добавить', value: 'а', on: 'input' },
                  {
                    kind: 'section',
                    title: 'Список',
                    children: items.map(row => ({
                      kind: 'keyed',
                      key: String(row.id),
                      body: { kind: 'toggle', label: row.title, checked: row.packed, on: { id: row.id } },
                    })),
                  },
                ],
              },
            },
          }
          const other = JSON.parse(JSON.stringify(model))
          other.detail.body.children[0].value = 'б'
          const scene = createScene(target, () => {})
          scene.update(model)
          let toggle = false
          const field = target.querySelector('.sl-field')
          const patch = await measure(() => scene.update((toggle = !toggle) ? other : model), 5)
          if (field !== target.querySelector('.sl-field') || field.value !== (toggle ? 'б' : 'а'))
            throw new Error('Field not retained')
          other.current = 'content'
          scene.update(model)
          toggle = false
          const navigation = await measure(() => scene.update((toggle = !toggle) ? other : model))
          scene.update(model)
          await tick()
          // A swap is scheduled on requestAnimationFrame. Measure from the first
          // callback of the frame to the forced layout after the viewport callback.
          const side = () => document.documentElement.dataset.slWindowSide
          const swaps = []
          for (let i = -4; i < samples; i++) {
            const previous = side()
            let start
            requestAnimationFrame(() => {
              start = performance.now()
            })
            scene.swapSide()
            await tick()
            layout()
            if (!previous || previous === side()) throw new Error('Window did not change sides')
            if (i >= 0) swaps.push(performance.now() - start)
          }
          let windowed, measured
          if (virtual) {
            for (const frame of [model, other]) {
              const rows = frame.detail.body.children[1]
              rows.rowHeight = 56
            }
            scene.update(model)
            const size = target.querySelector('.sl-window-row')?.getAttribute('aria-setsize')
            if (Number(size) !== count) throw new Error('Invalid window size')
            toggle = false
            windowed = await measure(() => scene.update((toggle = !toggle) ? other : model))
            // Keep the same data and navigation path. This time rowHeight
            // is only an estimate, and native measurements settle first.
            for (const frame of [model, other]) frame.detail.body.children[1].measureRows = true
            scene.update(model)
            await tick()
            await tick()
            const mounted = target.querySelectorAll('.sl-measured > .sl-window-row').length
            if (mounted && count >= 100 && mounted >= count) throw new Error('Measured list not windowed')
            toggle = false
            // Earlier SDKs being compared via SLOY_BENCH_ROOT lack this mode.
            if (mounted)
              measured = {
                ...(await measure(() => scene.update((toggle = !toggle) ? other : model))),
                mounted,
              }
          }
          scene.dispose()
          swaps.sort((a, b) => a - b)
          const swap = {
            p50: swaps[Math.ceil(samples * 0.5) - 1],
            p95: swaps[Math.ceil(samples * 0.95) - 1],
          }
          return {
            count,
            samples,
            list,
            listMulti,
            rust,
            rustNavigation,
            patch,
            navigation,
            swap,
            windowed,
            measured,
          }
        },
        { count, samples, rustOnly },
      )
      assert.deepEqual(errors, [])
      console.log(
        JSON.stringify({ engine: engine.name(), version: browser.version(), ...result }, (_, v) =>
          typeof v === 'number' ? Number(v.toFixed(3)) : v,
        ),
      )
    } finally {
      await browser.close()
    }
  }
})

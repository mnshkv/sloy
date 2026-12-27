import { webkit, chromium } from '@playwright/test'
import { strict as assert } from 'node:assert'
import { join } from 'node:path'
import { withBuild } from './test-server.mjs'
// Synthetic text edit + DOM layout on a running build. No network timings,
// device FPS or physical keyboard latency are implied by this microbenchmark.
const [count = '1600', iterations = '80'] = process.argv.slice(2)
for (const n of [count, iterations]) assert(Number.isSafeInteger(+n) && +n > 0 && +n <= 10000)
await withBuild(join(process.env.SLOY_BENCH_ROOT ?? '.', 'dist'), async base => {
  for (const engine of [webkit, chromium]) {
    const browser = await engine.launch()
    try {
      const page = await browser.newPage({
        hasTouch: true,
        isMobile: true,
        locale: 'ru-RU',
        screen: { width: 466, height: 678 },
        viewport: { width: 382, height: 678 },
      })
      await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }))
      page.on('pageerror', e => console.log(e.message))
      await page.goto(base)
      await page.locator('#app.ready').waitFor()
      await page.getByRole('button', { name: 'Новая заметка', exact: true }).first().click()
      const editor = page.locator('.note-content')
      await page.keyboard.insertText('Проверка длинной заметки')
      await page.keyboard.press('Enter')
      await editor.evaluate((el, count) => {
        const data = new DataTransfer()
        data.setData(
          'text/html',
          Array.from({ length: count }, (_, i) =>
            i % 5 === 0
              ? '<p>' + i + ' + 8 =</p>'
              : '<p>Суббота. Заранее купить билеты на поезд. Взять с собой #термос и #очки для солнца. ' +
                i +
                '</p>',
          ).join('') + '<p>Здесь будет новый фрагмент. </p>',
        )
        el.dispatchEvent(
          new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
        )
      }, +count)
      await page
        .locator('.note-row')
        .filter({ hasText: 'Проверка длинной заметки' })
        .waitFor({ state: 'attached' })
      await page.waitForFunction(() => !!navigator.serviceWorker.controller)
      const results = await editor.evaluate(async (el, steps) => {
        const lines = el.querySelectorAll('p').length
        const selection = getSelection()
        selection.selectAllChildren(el.querySelector('p:last-child'))
        selection.collapseToEnd()
        const times = [],
          frames = []
        const next = () => new Promise(resolve => requestAnimationFrame(resolve))
        let previous = await next()
        for (let i = 0; i < steps + 10; i++) {
          const frame = await next()
          const t = performance.now()
          if (!document.execCommand('insertText', false, 'е')) throw new Error('Failed to type')
          await Promise.resolve()
          el.getBoundingClientRect()
          if (i >= 10) {
            times.push(performance.now() - t)
            frames.push(frame - previous)
          }
          previous = frame
        }
        const s = a => {
          const sorted = a.slice().sort((a, b) => a - b)
          return [0.5, 0.95, 1].map(f => Math.round(sorted[Math.ceil(f * sorted.length) - 1] * 100) / 100)
        }
        return {
          lines,
          steps,
          sums: el.querySelectorAll('.equation-result').length,
          tags: el.querySelectorAll('.note-tag').length,
          typed: el.querySelector('p:last-child').textContent.split('е'.repeat(steps)).length > 1,
          latency: s(times),
          frame: s(frames),
        }
      }, +iterations)
      assert(results.typed)
      assert.equal(results.lines, +count + 1)
      assert.equal(results.sums, Math.ceil(+count / 5))
      assert.equal(results.tags, 2 * (+count - Math.ceil(+count / 5)))
      console.log(engine.name(), 'milliseconds [p50, p95, max]', JSON.stringify(results))
    } finally {
      await browser.close()
    }
  }
})

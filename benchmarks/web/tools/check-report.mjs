import { strict as assert } from 'node:assert'
import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { chromium, webkit } from '@playwright/test'
import { web } from './config.mjs'

const directory = resolve(web, process.argv[2] ?? 'results/run')
const data = JSON.parse(readFileSync(join(directory, 'summary.json'), 'utf8'))
for (const engine of [webkit, chromium]) {
  const browser = await engine.launch()
  try {
    for (const [width, colorScheme] of [
      [320, 'light'],
      [728, 'dark'],
    ]) {
      const errors = []
      const page = await browser.newPage({
        viewport: { width, height: 880 },
        colorScheme,
        reducedMotion: 'reduce',
      })
      page.on('pageerror', e => errors.push(e.message))
      page.on('request', r => {
        if (!r.url().startsWith('file:')) errors.push(r.url())
      })
      await page.goto(pathToFileURL(join(directory, 'report.html')).href)
      assert.deepEqual(errors, [])
      // Exercise every combination locally, including switching from a dynamic
      // effect to static while the WebGL-only metric is selected.
      const views = await page.evaluate(({ apps, engines }) => {
        let checked = 0
        const all = selector => [...document.querySelectorAll(selector)]
        const select = (key, value) => {
          const field = document.getElementById('select-' + key)
          field.value = value
          if (field.value !== value) throw Error(key + ' has no ' + value)
          field.dispatchEvent(new Event('change'))
        }
        const options = key => all('#select-' + key + ' option').map(opt => opt.value)
        function check() {
          const bars = all('.bar')
          if (bars.length !== apps.length || !document.getElementById('metric').textContent)
            throw Error('Empty bars')
          if (document.documentElement.scrollWidth > innerWidth)
            throw Error('Horizontal overflow on ' + document.getElementById('metric').textContent)
          const values = bars.map(b => b.querySelector('.value').getBoundingClientRect().width)
          if (!values.every(v => v >= 0 && v <= innerWidth)) throw Error('Invalid bar width')
          if (/undefined|NaN|Infinity/.test(document.body.innerText)) throw Error('Missing numbers')
          if (!all('.bar[aria-pressed=true]').length) throw Error('No selected detail')
          checked++
        }
        if (all('#engines button').length !== engines.length) throw Error('Missing engine')
        for (let j = 0; j < engines.length; j++) {
          all('#engines button')[j].click()
          for (let i = 0; i < all('#areas button').length; i++) {
            all('#areas button')[i].click()
            check()
            for (const key of ['start', 'action', 'profile', 'mode', 'cold', 'pct', 'interval']) {
              for (const value of options(key)) {
                select(key, value)
                check()
              }
            }
            if (options('interval').includes('drawsPerSecond')) {
              select('interval', 'drawsPerSecond')
              select('profile', 'static')
              check()
            }
            for (const id of apps) {
              document.querySelector('.bar[data-app="' + id + '"]').click()
              check()
            }
          }
        }
        return checked
      }, data.plan)
      assert.deepEqual(errors, [])
      console.log('OK report', engine.name(), width, colorScheme, views, 'states')
      await page.close()
    }
  } finally {
    await browser.close()
  }
}

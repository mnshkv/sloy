import { strict as assert } from 'node:assert'
import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { chromium, webkit } from '@playwright/test'
import { labels, web } from './config.mjs'

const directory = resolve(web, process.argv[2] ?? 'results/run')
const data = { ...JSON.parse(readFileSync(join(directory, 'summary.json'), 'utf8')), labels }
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
      const views = await page.evaluate(
        ({ plan: { apps, engines, rounds }, startedAt, inputSeries, rows, builds, labels }) => {
          let checked = 0
          const all = selector => [...document.querySelectorAll(selector)]
          const select = (key, value) => {
            const field = document.getElementById('select-' + key)
            field.value = value
            if (field.value !== value) throw Error(key + ' has no ' + value)
            field.dispatchEvent(new Event('change'))
          }
          const options = key => all('#select-' + key + ' option').map(opt => opt.value)
          function check(engine, id) {
            const bars = all('.bar')
            if (bars.length !== apps.length || !document.getElementById('metric').textContent)
              throw Error('Empty bars')
            if (document.documentElement.scrollWidth > innerWidth)
              throw Error('Horizontal overflow on ' + document.getElementById('metric').textContent)
            const values = bars.map(b => b.querySelector('.value').getBoundingClientRect().width)
            if (!values.every(v => v >= 0 && v <= innerWidth)) throw Error('Invalid bar width')
            const text = document.body.innerText
            if (/undefined|NaN|Infinity/.test(text)) throw Error('Missing numbers')
            if (!apps.some(app => app.startsWith('flutter')) && text.includes('Flutter'))
              throw Error('Unexpected Flutter note')
            if (!apps.includes('expo') && /Expo|React Native Web/.test(text))
              throw Error('Unexpected Expo note')
            const selected = document.querySelector('.bar[aria-pressed=true]')
            if (selected?.dataset.app !== id) throw Error('Wrong selected detail')
            if (id.startsWith('react')) {
              const detail = document.querySelector('#detail strong').textContent
              const release = builds?.[id]?.react
              if (
                !detail.startsWith(labels[id]) ||
                !detail.includes('React DOM') ||
                (release && !detail.includes(release))
              )
                throw Error('Wrong React build description for ' + id)
            }
            if (id.startsWith('sloy')) {
              const release = builds?.[id]?.sloy
              const detail = document.querySelector('#detail strong').textContent
              if (
                !detail.startsWith(labels[id]) ||
                !detail.includes('Wasm + DOM') ||
                (release && !detail.includes(release))
              )
                throw Error('Wrong Sloy build description for ' + id)
            }
            const current = rows.find(r => r.id === id && r.engine === engine)
            const value = key => document.getElementById('select-' + key)?.value
            const mode = value('mode')
            const profile = value('profile')
            const action = value('action')
            const point = document.querySelector('#detail .signal')
            const area = document.querySelector('#areas [aria-pressed=true]').dataset.area
            const dom = ['dom', 'down', 'layout'].includes(area)
            const environment = document.getElementById('environment').textContent
            const date = dom ? inputSeries.startedAt : startedAt
            const n = dom ? inputSeries.plan.rounds : rounds
            if (!environment.includes('раундов ' + n + ' ·') || !environment.includes(date.slice(0, 10)))
              throw Error('Wrong measurement provenance for ' + area)
            const signal =
              !dom &&
              action &&
              apps.some(k => k.startsWith('sloy-')) &&
              id.startsWith('sloy') &&
              current.input[mode ?? action][action].signal
            if (signal) {
              const field = value('pct')
              const ms = signal[field].toLocaleString('ru-RU', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })
              if (!point?.textContent.includes(field + ' · ' + ms + ' мс'))
                throw Error('Wrong DOM checkpoint for ' + id)
            } else if (point) throw Error('Unexpected DOM checkpoint for ' + id)
            let expected
            if (value('start') === 'ready') expected = current.startup[mode][value('cold')]
            else if (value('start') === 'gzip') expected = current.bytes.gzip / 1000
            else if (value('start') === 'js') expected = (current.bytes.js + current.bytes.wasm) / 1000
            else if (action) {
              const stats = (dom ? current.dom : current.input)[mode ?? action][action]
              expected = (dom && area !== 'dom' ? stats[area] : stats)[value('pct')]
            } else expected = (profile ? current.effects[profile] : current.scroll[mode])[value('interval')]
            const printed = selected
              .querySelector('.number')
              .textContent.replace(/\s/g, '')
              .replace(',', '.')
            const tolerance = 0.5 * 10 ** -(printed.match(/\.(\d+)/)?.[1].length ?? 0) + 0.000001
            if (!(Math.abs(parseFloat(printed) - expected) < tolerance))
              throw Error([engine, id, printed, expected].join(' '))
            checked++
          }
          // Changing one selector can add or remove the others. Enumerate the
          // live options at each level, including both eager and lazy actions.
          function exercise(engine, depth = 0) {
            const field = all('#filters select')[depth]
            if (field) {
              const key = field.id.slice('select-'.length)
              for (const value of options(key)) {
                select(key, value)
                exercise(engine, depth + 1)
              }
            } else {
              for (const id of apps) {
                document.querySelector('.bar[data-app="' + id + '"]').click()
                check(engine, id)
              }
            }
          }
          if (
            Boolean(document.querySelector('#areas [data-area=layout]')) !==
            Boolean(rows[0].dom?.lazy.toggle.layout)
          )
            throw Error('Missing or unexpected layout series')
          if (Boolean(document.querySelector('#areas [data-area=dom]')) !== Boolean(rows[0].dom))
            throw Error('Missing or unexpected DOM series')
          if (
            Boolean(document.querySelector('#areas [data-area=down]')) !==
            Boolean(rows[0].dom?.lazy.toggle.down)
          )
            throw Error('Missing or unexpected input-to-DOM series')
          if (all('#engines button').length !== engines.length) throw Error('Missing engine')
          for (let j = 0; j < engines.length; j++) {
            all('#engines button')[j].click()
            for (let i = 0; i < all('#areas button').length; i++) {
              all('#areas button')[i].click()
              exercise(engines[j])
              if (options('interval').includes('drawsPerSecond')) {
                select('interval', 'drawsPerSecond')
                select('profile', 'static')
                check(engines[j], apps.at(-1))
              }
            }
          }
          return checked
        },
        data,
      )
      assert.deepEqual(errors, [])
      console.log('OK report', engine.name(), width, colorScheme, views, 'states')
      await page.close()
    }
  } finally {
    await browser.close()
  }
}

// Run directly after npm run build:ui, with no other builds running.
// The display clock is a proxy for main-thread smoothness. Never wait for the GPU.
import { chromium, webkit } from '@playwright/test'
import { strict as assert } from 'node:assert'
import { withBuild } from './test-server.mjs'

const samples = Number(process.argv[2] ?? 120)
assert(Number.isSafeInteger(samples) && samples >= 30 && samples <= 3600)
const viewport = { width: 390, height: 844 }
const deviceScaleFactor = 3

await withBuild('packages/sloy/lib', async base => {
  for (const engine of [webkit, chromium]) {
    const browser = await engine.launch()
    try {
      const page = await browser.newPage({
        viewport,
        screen: viewport,
        deviceScaleFactor,
        isMobile: true,
        hasTouch: true,
        reducedMotion: 'no-preference',
      })
      const errors = []
      page.on('pageerror', error => errors.push(error.message))
      const url = new URL('benchmark.html', base).href
      await page.route(url, route =>
        route.fulfill({
          contentType: 'text/html',
          headers: {
            'Cross-Origin-Opener-Policy': 'same-origin',
            'Cross-Origin-Embedder-Policy': 'require-corp',
          },
          body: '<!doctype html><meta name=viewport content="width=device-width, initial-scale=1"><link rel=stylesheet href=base.css><style>body{margin:0} main{width:100vw}</style><main></main>',
        }),
      )
      await page.goto(url)
      const result = await page.evaluate(async samples => {
        const { createView } = await import('./index.js')
        const { enableMeshGradients } = await import('./shaders.js')
        const target = document.querySelector('main')
        const view = createView(target, () => {})
        const mesh = animated => ({
          kind: 'meshGradient',
          height: innerHeight,
          colors: [0x291a63, 0x0088ff, 0xf45a97, 0xffc07a],
          animated,
        })
        const tick = () => new Promise(resolve => requestAnimationFrame(resolve))
        const round = value => Number(value.toFixed(3))
        const stats = values => {
          if (!values.length) return null
          const sorted = values.slice().sort((a, b) => a - b)
          const p = fraction => round(sorted[Math.ceil(fraction * values.length) - 1])
          return {
            mean: round(values.reduce((a, b) => a + b, 0) / values.length),
            p50: p(0.5),
            p95: p(0.95),
            max: p(1),
          }
        }
        const cases = []
        for (const [name, options] of [
          ['static', null],
          ['default', {}],
          ['low', { maxPixels: 48000, frameRate: 24 }],
          ['full', { maxPixels: innerWidth * innerHeight, frameRate: 60 }],
        ]) {
          const submissions = []
          const start = performance.now()
          let firstDrawMs = null
          const renderer =
            options &&
            enableMeshGradients({
              ...options,
              onFrame(timestamp, ms) {
                firstDrawMs ??= round(performance.now() - start)
                submissions.push({ timestamp, ms })
              },
            })
          view.update(mesh(!!renderer))
          for (let i = 0; i < 15; i++) await tick()
          if (renderer && !submissions.length) {
            while (!submissions.length && performance.now() - start < 2000) await tick()
            if (!submissions.length) {
              renderer.dispose()
              cases.push({ name, unavailable: true })
              break
            }
          }
          const startTime = await tick()
          const intervals = []
          let previous = startTime
          while (intervals.length < samples) {
            const now = await tick()
            intervals.push(now - previous)
            previous = now
          }
          // Collect the final draw whichever of the two rAF callbacks ran first.
          await tick()
          const draws = submissions.filter(x => x.timestamp > startTime && x.timestamp <= previous)
          const canvas = target.querySelector('canvas')
          const pixels = canvas ? canvas.width * canvas.height : 0
          const drawsPerSecond = (draws.length * 1000) / (previous - startTime)
          cases.push({
            name,
            firstDrawMs,
            pixels,
            draws: draws.length,
            drawsPerSecond: round(drawsPerSecond),
            megapixelsPerSecond: round((pixels * drawsPerSecond) / 1e6),
            displayMs: stats(intervals),
            drawIntervalMs: stats(draws.slice(1).map((item, i) => item.timestamp - draws[i].timestamp)),
            submissionMs: stats(draws.map(x => x.ms)),
          })
          renderer?.dispose()
          view.update(mesh(false))
          await tick()
        }
        view.dispose()
        return cases
      }, samples)
      assert.deepEqual(errors, [])
      for (const item of result) {
        if (item.unavailable) continue
        if (item.name === 'static') assert.equal(item.draws, 0)
        else {
          assert(item.draws > 0)
          assert(item.pixels > 0)
          const limit = { low: 48000, default: 96000, full: viewport.width * viewport.height }[item.name]
          assert(item.pixels <= limit)
        }
      }
      console.log(
        JSON.stringify({
          engine: engine.name(),
          version: browser.version(),
          viewport,
          deviceScaleFactor,
          samples,
          result,
        }),
      )
    } finally {
      await browser.close()
    }
  }
})

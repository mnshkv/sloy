import { strict as assert } from 'node:assert'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { dist } from './config.mjs'
import { frames, key, tap, scroll, viewport, phone, runtime, visit } from './browser.mjs'
import { editStatus, focusField, status } from './verify.mjs'

export const profiles = ['static', 'default', 'low', 'full']
const shorten = values => values.map(value => +value.toFixed(3))

export async function inputs(page, mode, { warmup, samples }) {
  const series = {}
  let sequence = 0
  // Vary spacing before capture. A browser may still align event delivery to
  // vsync, so also record the first rAF and how many checks were needed.
  const run = async (name, keep, act) => {
    await delay((sequence++ * 7) % 17)
    const pair = await act()
    assert(pair[0] >= pair[1] && pair[1] >= 0)
    if (keep) (series[name] ??= []).push(shorten(pair))
  }
  if (mode === 'editor' || mode === 'search') {
    await focusField(page)
    const editing = mode === 'editor'
    const keys = editing
      ? ['a', 'b', 'c', 'Backspace', 'Backspace', 'Backspace']
      : ['2', '5', '7', 'Backspace', 'Backspace', 'Backspace']
    const sizes = [3439, 299, 20, 299, 3439, 10000]
    const drafts = ['a', 'ab', 'abc', 'ab', 'a', '']
    for (let i = -warmup; i < samples; i++) {
      const n = (i + warmup) % keys.length
      await run(mode, i >= 0, () => key(page, keys[n], editing ? editStatus(drafts[n]) : status(sizes[n])))
    }
  } else {
    const right = viewport.width - 44
    for (let i = -warmup; i < samples; i += 2) {
      const keep = i >= 0
      await run('toggle', keep, () => tap(page, 70, 179, status(1000, 1)))
      await run('toggle', keep, () => tap(page, 70, 179, status()))
      await run('preview', keep, () => tap(page, right, 44, 'Open / ' + status()))
      await run('preview', keep, () => tap(page, right, 44, status()))
      await run('rail', keep, () => tap(page, right, 104, status(1000, 0, 'L')))
      await run('rail', keep, () => tap(page, 44, 104, status()))
    }
  }
  for (const rows of Object.values(series)) assert.equal(rows.length, samples)
  return series
}

// Scroll one 56 px row per animation callback. A slower browser takes more
// time to cover the same distance. A final real tap checks the exact endpoint.
async function motion(page, steps, profile) {
  const row = 56
  await scroll(page, 0)
  await frames(page, 6)
  const result = await page.evaluate(
    async ({ row, steps, profile }) => {
      const next = () => new Promise(resolve => requestAnimationFrame(resolve))
      let mesh, renderer
      const draws = []
      if (profile !== 'plain') {
        mesh = document.createElement('sloy-mesh')
        mesh.dataset.colors = '#291a63#0088ff#f45a97#ffc07a'
        mesh.style.cssText =
          'position:fixed;inset:0;pointer-events:none;display:block;overflow:hidden;opacity:.14;z-index:99999;background:linear-gradient(145deg,#291a63,#0088ff,#f45a97,#ffc07a)'
        if (profile !== 'static') {
          mesh.dataset.animated = ''
          const options =
            profile === 'full'
              ? { maxPixels: innerWidth * innerHeight, frameRate: 60 }
              : profile === 'low'
                ? { maxPixels: 48000, frameRate: 24 }
                : {}
          renderer = window.AtlasEffect.enableMeshGradients({
            ...options,
            onFrame: (t, ms) => draws.push([t, ms]),
          })
        }
        document.body.append(mesh)
        if (renderer) {
          const deadline = performance.now() + 4000
          while (!draws.length && performance.now() < deadline) await next()
          if (!draws.length) throw Error('No WebGL2 submissions for ' + profile)
          const canvas = mesh.querySelector('canvas')
          canvas.style.cssText = 'display:block;width:100%;height:100%'
        }
      }
      const warm = 18
      for (let i = 1; i <= warm; i++) {
        await next()
        window.atlasScroll(row * i)
      }
      let prior = await next()
      const start = prior
      const intervals = []
      for (let i = 1; i <= steps; i++) {
        window.atlasScroll(row * (warm + i))
        const timestamp = await next()
        intervals.push(timestamp - prior)
        prior = timestamp
      }
      await next()
      const canvas = mesh?.querySelector('canvas')
      const pixels = canvas ? canvas.width * canvas.height : 0
      const gl = canvas?.getContext('webgl2')
      const info = gl?.getExtension('WEBGL_debug_renderer_info')
      const graphics = gl ? gl.getParameter(info?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER) : null
      const updates = draws.filter(([t]) => t > start && t <= prior)
      const elapsed = prior - start
      renderer?.dispose()
      mesh?.remove()
      return {
        intervals: intervals.map(n => +n.toFixed(3)),
        elapsed: +elapsed.toFixed(3),
        firstRow: warm + steps + 1,
        pixels,
        graphics,
        draws: updates.length,
        submissionMs: updates.map(([, ms]) => +ms.toFixed(3)),
      }
    },
    { row, steps, profile },
  )
  await frames(page, 8)
  assert.equal(result.intervals.length, steps)
  assert(result.elapsed > 0 && result.intervals.every(v => v >= 0))
  if (['default', 'low', 'full'].includes(profile)) assert(result.draws > 0 && result.pixels > 0)
  await tap(page, 68, 179, status(1000, result.firstRow))
  await tap(page, 68, 179, status())
  return result
}

export async function workloads(browser, server, id, plan, round) {
  const row = { startup: {}, input: {}, scroll: {} }
  const cold = (mode, info, requests) => {
    const backend = runtime(id, requests)
    if (!row.backend) {
      row.backend = backend
      row.assets = requests.slice().sort((a, b) => a.path.localeCompare(b.path))
    }
    assert.equal(backend, row.backend)
    assert.deepEqual(
      requests.slice().sort((a, b) => a.path.localeCompare(b.path)),
      row.assets,
    )
    ;(row.startup[mode] ??= []).push(shorten([info.ready, info.first]))
  }
  const modes = round % 2 ? ['eager', 'lazy'] : ['lazy', 'eager']
  for (const mode of modes) {
    for (let n = 0; n < plan.cold; n++) {
      await visit(browser, server, { mode }, async (page, info, requests) => {
        cold(mode, info, requests)
        if (n !== plan.cold - 1) return
        row.input[mode] = await inputs(page, mode, plan)
        row.scroll[mode] = await motion(page, plan.steps, 'plain')
      })
    }
  }
  for (const mode of ['editor', 'search']) {
    await visit(
      browser,
      server,
      mode === 'editor' ? { mode } : { count: 10000 },
      async (page, info, requests) => {
        assert.equal(runtime(id, requests), row.backend)
        row.input[mode] = await inputs(page, mode, plan)
      },
    )
  }
  if (plan.effects) {
    await visit(browser, server, { size: phone, dpr: 3 }, async (page, info, requests) => {
      assert.equal(runtime(id, requests), row.backend)
      await page.addScriptTag({ path: join(dist, 'effect/mesh.js') })
      row.effects = {}
      for (let i = 0; i < profiles.length; i++) {
        const profile = profiles[(i + round) % profiles.length]
        row.effects[profile] = await motion(page, plan.steps, profile)
      }
    })
  }
  return row
}

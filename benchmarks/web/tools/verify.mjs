import { strict as assert } from 'node:assert'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { frames, tap, key, scroll, visit, runtime } from './browser.mjs'

// Common visible checks, also for the canvas renderers. No DOM-only selectors,
// platform-specific text locators or screenshots in a timed interaction.
export function verifyImage(buffer, { left = false, preview = false, selected = false } = {}) {
  const { data, width, height } = PNG.sync.read(buffer)
  assert.equal(width, 469)
  assert.equal(height, 669)
  function check(x, y, expected) {
    const pixel = (y * width + x) * 4
    for (let i = 0; i < 3; i++) {
      const channel = parseInt(expected.slice(i * 2, i * 2 + 2), 16)
      assert(
        Math.abs(data[pixel + i] - channel) < 5,
        `Pixel ${x},${y}: ${data.subarray(pixel, pixel + 3).toString('hex')} expected ${expected}`,
      )
    }
  }
  const main = left ? 88 : 16
  const rail = left ? 16 : width - 72
  const ink = (x, y, w, h) => {
    let n = 0
    for (let r = y; r < y + h; r++)
      for (let c = x; c < x + w; c++) {
        const k = 4 * (width * r + c)
        if (data[k] + data[k + 1] + data[k + 2] < 410) n++
      }
    assert(n >= 15, `No text at ${x},${y}`)
  }
  check(rail + 28, 27, '166356')
  check(rail + 28, 86, 'dceae6')
  check(main + 260, 111, 'e4ebed')
  ink(main + 1, 18, 120, 34)
  ink(main + 1, 56, 150, 20)
  if (preview) {
    check(main + 225, 172, 'ffffff')
    check(main + 225, 323, 'f4f6f8')
    ink(main + 12, 166, 125, 32)
  } else {
    for (let i = 0; i < 9; i++) {
      const y = 154 + i * 56
      check(main + 225, y + 28, selected && !i ? 'cdece1' : 'ffffff')
      check(main + 225, y + 53, 'f4f6f8')
      ink(main + 11, y + 10, 125, 30)
    }
  }
  return data
}

export const status = (count = 1000, selected = 0, side = 'R') => `${count} entries / ${selected} / ${side}`
export const editStatus = text => `1000 blocks / ${text} / R`

export async function focusField(page) {
  await page.touchscreen.tap(65, 115)
  await frames(page, 5)
}

export async function verify(browser, server, id, directory, capture) {
  if (directory) mkdirSync(directory, { recursive: true })
  async function check(page, name, state) {
    await frames(page, 5)
    const buffer = await page.screenshot()
    if (directory) writeFileSync(join(directory, name + '.png'), buffer)
    const pixels = verifyImage(buffer, state)
    capture?.(name, pixels)
  }
  const proofs = []
  for (const mode of ['lazy', 'eager', 'editor']) {
    await visit(browser, server, { mode }, async (page, startup, requests) => {
      const renderer = runtime(id, requests)
      await check(page, mode)
      if (['sloy', 'sloy-page', 'sloy-stack', 'react'].includes(id)) {
        const isolation = await page.evaluate(() => {
          const list = document.querySelector('.atlas .list, #atlas .sl-page-scroll')
          return list && getComputedStyle(list).isolation
        })
        assert.equal(isolation, 'isolate', id + ' list stacking context in ' + mode)
        if (id !== 'react' && mode === 'eager') {
          const group = page.locator('#atlas [data-sl-style="atlas"] > .sl-column:last-child')
          assert.equal(await group.evaluate(el => getComputedStyle(el).isolation), 'isolate', id + ' rows')
        }
      }
      if (mode === 'editor') {
        await focusField(page)
        await key(page, 'a', editStatus('a'))
        await key(page, 'b', editStatus('ab'))
        await key(page, 'Backspace', editStatus('a'))
        proofs.push({ mode, renderer })
        return
      }
      await tap(page, 70, 181, status(1000, 1))
      if (['sloy', 'sloy-page', 'sloy-stack', 'react', 'react-base'].includes(id)) {
        const entry = (n, pressed) =>
          page.getByRole('button', { name: 'Entry 0000' + n, exact: true, pressed })
        await entry(1, true).waitFor()
        await entry(2, false).waitFor()
      }
      await check(page, mode + '-selected', { selected: true })
      await tap(page, 425, 105, status(1000, 1, 'L'))
      await tap(page, 44, 45, 'Open / ' + status(1000, 1, 'L'))
      await check(page, mode + '-preview', { left: true, preview: true })
      await tap(page, 44, 45, status(1000, 1, 'L'))
      await tap(page, 44, 105, status(1000, 1))
      // Include a large jump, then an exact alignment near the bottom and back.
      for (const index of [40, 990, 0]) {
        await scroll(page, 56 * index)
        await frames(page, 10)
        await tap(page, 70, 181, status(1000, index + 1))
        await check(page, mode + '-row-' + (index + 1), { selected: true })
      }
      proofs.push({ mode, renderer })
    })
  }
  await visit(browser, server, { count: 10000 }, async (page, startup, requests) => {
    await focusField(page)
    await key(page, '2', status(3439))
    await key(page, '5', status(299))
    await check(page, 'filtered')
    await tap(page, 75, 181, status(299, 25))
    await check(page, 'filtered-selected', { selected: true })
    proofs.push({ mode: 'search', renderer: runtime(id, requests) })
  })
  return proofs
}

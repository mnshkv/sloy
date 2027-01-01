import { join } from 'node:path'
import { test as base, expect, type Page, type Locator } from '@playwright/test'

export const test = base.extend<{ uncaught: void }>({
  uncaught: [
    async ({ page }, use) => {
      const errors: string[] = []
      page.on('pageerror', e => errors.push(e.message))
      await use()
      expect(errors).toEqual([])
    },
    { auto: true },
  ],
})
export { expect }
export const phone = {
  viewport: { width: 390, height: 844 },
  screen: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
}
export const duo = {
  viewport: { width: 382, height: 678 },
  screen: { width: 466, height: 678 },
  hasTouch: true,
  isMobile: true,
}
export const action = (where: Page | Locator, name: string) =>
  where.getByRole('button', { name, exact: true })

// HIG tracking and tab ink use container style queries, which also work in
// Safari 27.2 where the if() function is unavailable. Evaluate this in the
// page to take the same branch as the stylesheet.
export function styleQueriesSupported() {
  const host = document.createElement('div')
  host.style.setProperty('--sl-probe', '1')
  const probe = document.createElement('span')
  probe.id = 'sl-style-probe'
  host.append(probe)
  const style = document.createElement('style')
  style.textContent = '@container style(--sl-probe: 1) { #sl-style-probe { color: rgb(1, 2, 3) } }'
  document.head.append(style, host)
  const supported = getComputedStyle(probe).color === 'rgb(1, 2, 3)'
  style.remove()
  host.remove()
  return supported
}

// Two 54pt controls, two 4pt edges and five text tabs. Some system fonts
// need more than the 75pt minimum once the 18pt side insets are included.
export async function topStripWidth(strip: Locator) {
  const labels = strip.locator('.sl-tab:not([data-sl-role]) .sl-tab-label')
  await expect(labels).toHaveCount(5)
  const widths = await labels.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().width))
  const width = widths.reduce((sum, w) => sum + Math.max(75, w + 36), 2 * 54 + 2 * 4)
  if (process.platform === 'darwin') expect(width).toBe(491)
  return width
}

export async function samplePixels(item: Locator, ...points: [number, number][]) {
  const frame = await item.screenshot({ scale: 'css' })
  return item.evaluate(
    async (_, { data, points }) => {
      const image = new Image()
      image.src = 'data:image/png;base64,' + data
      await image.decode()
      const ctx = document.createElement('canvas').getContext('2d')!
      ctx.canvas.width = image.width
      ctx.canvas.height = image.height
      ctx.drawImage(image, 0, 0)
      return points.map(([x, y]) => Array.from(ctx.getImageData(x, y, 1, 1).data).slice(0, 3))
    },
    { data: frame.toString('base64'), points },
  )
}

export async function samplePagePixels(page: Page, points: [number, number][]) {
  const frame = await page.screenshot({ scale: 'css', animations: 'disabled' })
  return page.evaluate(
    async ({ data, points }) => {
      const image = new Image()
      image.src = 'data:image/png;base64,' + data
      await image.decode()
      const ctx = document.createElement('canvas').getContext('2d')!
      ctx.canvas.width = image.width
      ctx.canvas.height = image.height
      ctx.drawImage(image, 0, 0)
      return points.map(([x, y]) =>
        Array.from(ctx.getImageData(Math.floor(x), Math.floor(y), 1, 1).data).slice(0, 3),
      )
    },
    { data: frame.toString('base64'), points },
  )
}

type SystemPalette = { canvas: number[]; text: number[] }
type ForcedPalette = SystemPalette & { scheme: 'light' | 'dark' }

async function systemPalette(page: Page): Promise<SystemPalette> {
  return page.evaluate(() => {
    const probe = document.createElement('div')
    probe.style.cssText =
      'position:fixed;left:-4px;top:0;width:2px;height:2px;background:Canvas;color:CanvasText'
    document.body.append(probe)
    const style = getComputedStyle(probe)
    const palette = {
      canvas: (style.backgroundColor.match(/[\d.]+/g) || []).slice(0, 3).map(Number),
      text: (style.color.match(/[\d.]+/g) || []).slice(0, 3).map(Number),
    }
    probe.remove()
    return palette
  })
}

// WebKit keeps its light forced palette for prefers-color-scheme: dark;
// only yield a second palette when the engine actually provides one.
export async function* forcedColorPalettes(page: Page): AsyncGenerator<ForcedPalette> {
  let light: SystemPalette | undefined
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ forcedColors: 'active', colorScheme: scheme })
    expect(await page.evaluate(() => matchMedia('(forced-colors: active)').matches)).toBe(true)
    const palette = await systemPalette(page)
    if (
      scheme === 'dark' &&
      light &&
      palette.canvas.join() === light.canvas.join() &&
      palette.text.join() === light.text.join()
    )
      continue
    if (scheme === 'light') light = palette
    yield { scheme, ...palette }
  }
}

export async function pageBackground(page: Page) {
  return page.evaluate(() => {
    const element = document.querySelector('.sl-page')
    if (!element) throw new Error('Missing .sl-page background')
    const value = getComputedStyle(element).backgroundColor
    const srgb = value.startsWith('color(srgb')
    const numbers = (value.match(/[\d.]+/g) || []).slice(0, 3).map(Number)
    return srgb ? numbers.map(v => Math.round(v * 255)) : numbers
  })
}

export const cssRgb = (rgb: number[]) => `rgb(${rgb.join(', ')})`
export const mix = (base: number[], ink: number[], alpha: number) =>
  base.map((c, i) => Math.round(c * (1 - alpha) + ink[i] * alpha))
export const near = (actual: number[], expected: number[]) =>
  actual.every((v, i) => Math.abs(v - expected[i]) <= 1)

export async function gesture(
  where: Locator,
  dx: number,
  dy = 1,
  method: 'touchend' | 'touchcancel' = 'touchend',
  start = 7,
) {
  await where.evaluate(
    (target, { dx, dy, method, start }) => {
      // Use the stationary row as the touch coordinate space. The face can
      // still be animating closed and its left edge can be offscreen.
      const left = (target.closest('.swipe') ?? target).getBoundingClientRect().left + start
      const dispatch = (type: string, k: number) => {
        const evt = new Event(type, { bubbles: true, cancelable: true })
        Object.defineProperty(evt, 'touches', {
          value:
            type === 'touchend' || type === 'touchcancel'
              ? []
              : [{ target, clientX: left + dx * k, clientY: 110 + dy * k }],
        })
        target.dispatchEvent(evt)
      }
      dispatch('touchstart', 0)
      dispatch('touchmove', 0.5)
      dispatch('touchmove', 1)
      dispatch(method, 1)
    },
    { dx, dy, method, start },
  )
}

// Load the compiled, unbundled SDK without exposing additional server routes.
export async function openRuntime({ page }: { page: Page }) {
  await page.route('**/runtime/**', route => {
    const file = new URL(route.request().url()).pathname.slice('/runtime/'.length)
    if (file === '')
      return route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width, initial-scale=1"><link rel=stylesheet href=base.css><main></main>',
      })
    if (!/^[a-z-]+\.(?:js|css)$/.test(file)) return route.abort()
    return route.fulfill({ path: join('packages/sloy/lib', file) })
  })
  await page.goto('./runtime/')
}

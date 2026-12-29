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

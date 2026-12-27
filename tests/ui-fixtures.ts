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

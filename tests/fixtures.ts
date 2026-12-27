import { test as base, expect, type Page, type Locator } from '@playwright/test'

// Desktop engines can't click the iOS Home Screen. Only these isolated browser
// contexts simulate navigator.standalone. The Duo simulator checks actual Home Screen
// launches. Unmodified browser tabs must always get the installer.
export async function installed(page: Page, path = './') {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'standalone', { value: true, configurable: true }),
  )
  await page.goto(path)
  await expect(page.locator('#app')).toHaveClass(/ready/)
}
export const test = base.extend<{ notes: Page; uncaught: void }>({
  uncaught: [
    async ({ page }, use) => {
      const errors: string[] = []
      page.on('pageerror', e => errors.push(e.message))
      await use()
      expect(errors).toEqual([])
    },
    { auto: true },
  ],
  notes: async ({ page }, use) => {
    await installed(page)
    await use(page)
  },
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
export const row = (page: Page, title: string) =>
  page.locator('.list-scroll .note-row').filter({ hasText: title })
export const editor = (page: Page) => page.locator('.note-content')
export const menuItem = (page: Page, name: string) => page.getByRole('menuitem', { name, exact: true })
export const view = (page: Page) => page.locator('#app')
export async function create(page: Page, title: string, body = '') {
  await action(page.locator('.list'), 'Новая заметка').click()
  await expect(editor(page)).toBeFocused()
  await page.keyboard.insertText(title)
  if (body) {
    await page.keyboard.press('Enter')
    await page.keyboard.insertText(body)
  }
  await expect(row(page, title)).toHaveCount(1)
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

export async function abortUpdate(page: Page, after = 1) {
  await page.evaluate(after => {
    const original = IDBDatabase.prototype.transaction
    IDBDatabase.prototype.transaction = function (names, mode, options) {
      const tx = original.call(this, names, mode, options)
      if (mode === 'readwrite' && tx.objectStoreNames.contains('docs')) {
        IDBDatabase.prototype.transaction = original
        // Abort after the put requests have been queued by the app.
        const store = tx.objectStore('notes')
        const put = store.put.bind(store)
        store.put = (...args) => {
          const request = put(...args)
          request.addEventListener('success', () => {
            if (--after === 0) tx.abort()
          })
          return request
        }
      }
      return tx
    }
  }, after)
}

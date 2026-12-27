import type { Page } from '@playwright/test'
import { test as base, expect, action } from '../../../tests/ui-fixtures'
export { expect, phone, duo, action, gesture } from '../../../tests/ui-fixtures'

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
export const test = base.extend<{ notes: Page }>({
  notes: async ({ page }, use) => {
    await installed(page)
    await use(page)
  },
})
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

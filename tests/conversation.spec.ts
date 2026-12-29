import { test, expect, phone, action } from './ui-fixtures'
import type { Page } from '@playwright/test'
const url = 'http://127.0.0.1:14979/'
test.use({ ...phone, viewport: { width: 844, height: 760 }, reducedMotion: 'reduce' })
const detail = (page: Page) => page.getByRole('tabpanel').locator('[data-column="detail"]')
const feed = (page: Page) => detail(page).locator('.sl-page-scroll')
const message = (page: Page, id: number) => feed(page).locator('.sl-actions[data-key="' + id + '"]')
const offset = (page: Page, id: number) =>
  message(page, id).evaluate(
    el =>
      el.parentElement!.getBoundingClientRect().top -
      el.closest('.sl-page-scroll')!.getBoundingClientRect().top,
  )
const settle = (page: Page) =>
  page.evaluate(async () => {
    for (let i = 0; i < 7; i++) await new Promise(r => requestAnimationFrame(r))
  })
async function launch(page: Page) {
  await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }))
  await page.goto(url)
  await expect(message(page, 10_000)).toBeInViewport({ ratio: 0.95 })
  await settle(page)
}
async function middle(page: Page) {
  const list = feed(page)
  await list.evaluate(el => (el.scrollTop = el.scrollHeight / 2))
  await expect
    .poll(() => list.evaluate(el => Number(el.querySelector('.sl-actions')?.getAttribute('data-key'))))
    .toBeGreaterThan(4800)
  await settle(page)
  const id = await list.evaluate(el => {
    const top = el.getBoundingClientRect().top
    const rows = Array.from(el.querySelectorAll('.sl-actions'))
      .map(row => ({
        key: Number(row.getAttribute('data-key')),
        y: row.parentElement!.getBoundingClientRect().top - top,
      }))
      .filter(row => row.y > 0)
      .sort((a, b) => a.y - b.y)
    el.scrollTop += rows[0].y + 13
    return rows[0].key
  })
  await settle(page)
  expect(id).toBeGreaterThan(4850)
  expect(id).toBeLessThan(5150)
  return id
}
test('real Wasm follows simultaneous insertions by key through reflow, discussion and navigation', async ({
  page,
}) => {
  await launch(page)
  const id = await middle(page)
  const y = await offset(page, id)
  expect(Math.abs(y + 13)).toBeLessThanOrEqual(1)
  const check = async () => {
    await settle(page)
    expect(Math.abs((await offset(page, id)) - y)).toBeLessThanOrEqual(1)
    expect(await feed(page).locator('.sl-window-row').count()).toBeLessThan(48)
  }
  await action(detail(page), 'Обновить историю').click()
  await expect(message(page, id).locator('..')).toHaveAttribute('aria-setsize', '10051')
  await expect(message(page, id).locator('..')).toHaveAttribute('aria-posinset', String(id + 50))
  await check()
  await page.setViewportSize({ width: 353, height: 705 })
  await expect(page.getByRole('tabpanel')).toHaveAttribute('data-layout', 'stack')
  await check()
  await action(message(page, id + 1), 'Обсуждение записи ' + (id + 1)).click()
  await action(page, 'К разговору').click()
  await check()
  await page.getByRole('tab', { name: 'Избранное' }).click()
  await page.getByRole('tab', { name: 'Разговоры' }).click()
  await check()
  await page.setViewportSize({ width: 950, height: 740 })
  await expect(page.getByRole('tabpanel')).toHaveAttribute('data-layout', 'split')
  await check()
  await action(page, 'Поездка').click()
  await expect(message(page, 75)).toBeInViewport()
  await action(page, 'Мастерская').click()
  await check()
})

test('typing updates just the draft and a real send advances the followed edge once', async ({ page }) => {
  await launch(page)
  const draft = page.getByRole('textbox', { name: 'Сообщение' })
  const last = message(page, 10_000)
  await action(last, 'Действия записи 10000').click()
  await page.getByRole('menuitem', { name: 'Ответить' }).click()
  await expect(page.getByText(/Ответ на №10000/)).toBeVisible()
  await action(page, 'Добавить пример вложения').click()
  await expect(page.getByText('Образец.txt')).toBeVisible()
  await draft.fill('План на завтра')
  await settle(page)
  const elements = await draft.evaluateHandle(input => {
    const view = document.querySelector('.sl-window')!
    const last = view.querySelector('.sl-actions[data-key="10000"]')!
    const changes: string[] = []
    const observer = new MutationObserver(records => {
      for (const r of records) changes.push(r.type)
    })
    observer.observe(view, { subtree: true, childList: true, characterData: true })
    return { input, view, observer, changes, last }
  })
  await draft.pressSequentially(' утром')
  await settle(page)
  const updates = await elements.evaluate(m => {
    m.observer.disconnect()
    ;(m.input as HTMLTextAreaElement).setSelectionRange(5, 7)
    return { count: m.changes.length, live: m.last.isConnected }
  })
  expect(updates).toEqual({ count: 0, live: true })
  await page.setViewportSize({ width: 393, height: 800 })
  await expect(page.getByRole('tabpanel')).toHaveAttribute('data-layout', 'stack')
  await settle(page)
  expect(
    await elements.evaluate(m => {
      const text = m.input as HTMLTextAreaElement
      return [text === document.activeElement, text.selectionStart, text.selectionEnd]
    }),
  ).toEqual([true, 5, 7])
  await draft.press('End')
  await draft.press('Enter')
  await expect(draft).toHaveValue('')
  await expect(action(page, 'Отправить')).toBeDisabled()
  await expect(message(page, 10001)).toContainText('План на завтра утром')
  await expect(message(page, 10001)).toContainText('Образец.txt')
  await expect(message(page, 10001)).toBeInViewport({ ratio: 0.95 })
  await expect(message(page, 10001).locator('..')).toHaveAttribute('aria-setsize', '10001')
  await expect(page.locator('.sl-page-bottom').getByText(/Ответ на/)).toHaveCount(0)
  await action(detail(page), 'Входящее сообщение').click()
  await expect(message(page, 10002)).toBeInViewport({ ratio: 0.95 })
  const geometry = await message(page, 10002).evaluate(el => ({
    row: el.getBoundingClientRect().bottom,
    bar: document.querySelector('.sl-page-bottom')!.getBoundingClientRect().top,
    dock: document.querySelector('.sl-page-bottom')!.getBoundingClientRect().bottom,
    tabs: document.querySelector('.sl-tab-bar')!.getBoundingClientRect().top,
  }))
  expect(geometry.row).toBeLessThanOrEqual(geometry.bar + 1)
  expect(geometry.dock).toBeLessThanOrEqual(geometry.tabs + 1)
})

test('the Wasm menu, accessory, unread marker and selection use the original post ID', async ({ page }) => {
  await launch(page)
  const row = message(page, 10000)
  const more = action(row, 'Действия записи 10000')
  await more.press('Shift+F10')
  const dialog = page.getByRole('dialog')
  await expect(dialog.locator('.sl-menu-preview')).toHaveCount(1)
  await action(dialog, 'Нравится').click()
  await expect(action(row, 'Нравится')).toBeVisible()
  await expect(dialog).toHaveCount(0)
  await more.click()
  await page.getByRole('menuitemcheckbox', { name: 'В избранное' }).click()
  await page.getByRole('tab', { name: /Избранное, Есть сохранённые записи/ }).click()
  const button = page.getByRole('tabpanel').getByRole('button').filter({ hasText: 'Завтра приду' })
  await button.click()
  await expect(page.getByText('Мастерская · №10000')).toBeVisible()
  await action(page, 'К разговору').click()
  await expect(action(row, 'Нравится')).toBeVisible()
})

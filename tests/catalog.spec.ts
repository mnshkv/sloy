import { test, expect, action, duo } from './ui-fixtures'
import type { Page } from '@playwright/test'

function catalog(page: Page) {
  const content = page.locator('[data-column=content]')
  const detail = page.locator('[data-column=detail]')
  const example = (title: string) => action(content, title)
  const open = async (title: string) => {
    await example(title).click()
    await expect(detail.getByRole('heading', { name: title, exact: true })).toBeVisible()
  }
  return {
    content,
    detail,
    example,
    open,
    source: detail.locator('.sl-disclosure code'),
    log: detail.locator('code').last(),
  }
}

test.beforeEach(async ({ page }) => {
  await page.goto('./')
  await expect(page.locator('main')).toHaveAttribute('data-layout', /columns|split|stack/)
})

test('the reference runs every Rust preview, including keyboard controls and child actions', async ({
  page,
}) => {
  const { content, detail, example, open, source, log } = catalog(page)
  const routes = await content
    .locator('.sl-destination')
    .evaluateAll(rows => rows.map(row => row.getAttribute('aria-label')!))
  expect(routes).toHaveLength(18)
  expect(new Set(routes).size).toBe(routes.length)
  for (const entry of routes) {
    await open(entry)
    await expect(example(entry)).toHaveAttribute('aria-current', 'page')
    await expect(source).toContainText('View::')
    await expect(content.locator('[aria-current=page]')).toHaveCount(1)
  }
  await open('Segmented')
  const day = detail.getByRole('radio', { name: 'День' })
  const week = detail.getByRole('radio', { name: 'Неделя' })
  await day.press('ArrowRight')
  await expect(week).toBeChecked()
  await expect(week).toBeFocused()
  await expect(log).toContainText('Edit(Select)')
  await expect(log).toContainText('week')
  await expect(source).toContainText('View::segmented')
  await action(detail, 'Код на Rust').click()
  await expect(action(detail, 'Код на Rust')).toHaveAttribute('aria-expanded', 'false')
  await expect(detail.getByRole('code')).toHaveCount(1)
  await action(detail, 'Сбросить').click()
  await expect(day).toBeChecked()
  await expect(log).toHaveText('—')
  await open('Progress')
  await detail.getByRole('slider').press('ArrowRight')
  await expect(detail.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '5')
  await open('Disclosure')
  await action(detail, 'Параметры').click()
  const toggle = detail.getByRole('switch')
  await toggle.uncheck()
  await expect(toggle).not.toBeChecked()
  await expect(log).toContainText('Edit(Check)')
  await open('Motion')
  await action(detail, 'Изменить').click()
  await expect(detail.getByRole('heading', { name: 'Значение · 1' })).toBeVisible()
  await open('Destination')
  await action(detail, 'Stepper').click()
  await action(detail, 'Значение +1').click()
  await expect(detail.locator('output')).toHaveText('5')
})

test('search, composition, sibling identity and modal lifecycle run through real Wasm', async ({
  page,
}) => {
  const { content, detail, open, source, log } = catalog(page)
  const search = content.getByRole('searchbox')
  await search.fill('неизвестно')
  await expect(content.locator('.sl-destination')).toHaveCount(0)
  await expect(content.getByText('Компонентов с таким названием нет.')).toBeVisible()
  await search.fill('СТРОКА С ПОДТ')
  await expect(content.locator('.sl-destination')).toHaveCount(1)
  await search.press('Enter')
  const field = detail.getByRole('textbox')
  const node = await field.elementHandle()
  const code = await source.elementHandle()
  await field.fill('Слой <b>β</b>')
  await field.press('Enter')
  await expect(log).toHaveText('Action(Edit(Submit))')
  await expect(field).toBeFocused()
  await search.fill('')
  await expect(field).toHaveValue('Слой <b>β</b>')
  expect(await node!.evaluate(el => el.isConnected)).toBe(true)
  expect(await code!.evaluate(el => el.isConnected)).toBe(true)
  await open('Modal')
  await action(detail, 'Показать форму').click()
  const dialog = page.getByRole('dialog')
  const submit = action(dialog, 'Готово')
  await expect(dialog.getByRole('textbox')).toBeFocused()
  await expect(submit).toBeDisabled()
  await dialog.getByRole('textbox').fill('Черновик')
  await submit.click()
  await expect(dialog).toHaveCount(0)
  await expect(log).toHaveText('Action(Confirm)')
  await action(detail, 'Показать форму').click()
  await expect(dialog.getByRole('textbox')).toHaveValue('Черновик')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await action(page.locator('[data-column=sidebar]'), 'Навигация').click()
  await expect(content.locator('.sl-destination')).toHaveCount(3)
  await action(page.locator('[data-column=sidebar]'), 'Все компоненты').click()
  await expect(content.locator('.sl-destination')).toHaveCount(18)
})

test('a 1,000-row observed preview keeps its scroll position and produces no redundant DOM edits', async ({
  page,
}) => {
  const { detail, open, log } = catalog(page)
  await open('Windowed')
  const scroll = detail.locator('.sl-page-scroll')
  await scroll.evaluate(el => {
    el.scrollTop = el.scrollHeight
  })
  const last = action(detail, 'Строка 1000')
  await expect(last).toBeVisible()
  expect(await detail.locator('.sl-window-row').count()).toBeLessThan(40)
  await last.scrollIntoViewIfNeeded()
  const position = await scroll.evaluate(el => el.scrollTop)
  const recorder = await detail.locator('.sl-window').evaluateHandle(el => {
    let count = 0
    const observer = new MutationObserver(records => {
      count += records.length
    })
    observer.observe(el, { childList: true, subtree: true, attributes: true, characterData: true })
    return () => {
      observer.disconnect()
      return count
    }
  })
  const item = await last.elementHandle()
  await last.click()
  await expect(log).toContainText('Choose(1000)')
  expect(await recorder.evaluate(stop => stop())).toBe(0)
  expect(await item!.evaluate(el => el.isConnected)).toBe(true)
  expect(await scroll.evaluate(el => el.scrollTop)).toBe(position)
  await open('Button')
  await expect(detail.locator('.sl-window-row')).toHaveCount(0)
  await action(detail, 'Нажатий · 0').click()
  await expect(action(detail, 'Нажатий · 1')).toBeVisible()
})

for (const width of [382, 466])
  test.describe('compact ' + width, () => {
    test.use({ ...duo, viewport: { width, height: 678 }, colorScheme: 'dark', reducedMotion: 'reduce' })
    test('right rail stays inside the available screen during push, pop and resize', async ({ page }) => {
      const { content, detail, open } = catalog(page)
      const root = page.locator('main')
      await expect(page.locator('html')).toHaveAttribute(
        'data-sl-side-bar',
        width === 466 ? 'shared' : 'reserved',
      )
      await expect(root).toHaveAttribute('data-axis', 'vertical')
      await open('Segmented')
      const back = action(detail, 'Компоненты')
      const rect = await back.boundingBox()
      expect(rect!.x).toBeGreaterThan(width - 100)
      expect(rect!.x + rect!.width).toBeLessThanOrEqual(width)
      await detail.getByRole('radio', { name: 'Месяц' }).tap()
      await back.tap()
      await expect(root).toHaveAttribute('data-current', 'content')
      await action(content, 'Разделы').tap()
      await action(page, 'Ввод').tap()
      await open('TextEditor')
      const input = detail.getByRole('textbox')
      await input.fill('текст\nの')
      await page.setViewportSize({ width: 930, height: 678 })
      await expect(root).toHaveAttribute('data-layout', 'split')
      await expect(input).toHaveValue('текст\nの')
      await page.setViewportSize({ width, height: 678 })
      // A wide touch display and a single panel can both use a vertical bar.
      // Wait for the viewport projection before inspecting the restored column.
      await expect(root).toHaveAttribute('data-layout', 'stack')
      await expect(root).toHaveAttribute('data-axis', 'vertical')
      await expect(input).toBeFocused()
      await expect(input).toHaveValue('текст\nの')
      expect(await detail.locator('.sl-page-scroll').evaluate(el => el.scrollWidth - el.clientWidth)).toBe(
        0,
      )
    })
  })

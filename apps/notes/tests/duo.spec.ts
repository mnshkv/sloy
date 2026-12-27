import { type Page } from '@playwright/test'
import { action, duo, editor, expect, row, test } from './fixtures'

test.use(duo)

const title = 'Доломитовые Альпы'
const car = (page: Page) => page.getByRole('checkbox', { name: /Арендовать машину/ })
const maps = (page: Page) => page.getByRole('checkbox', { name: /Скачать офлайн-карты/ })
const scroll = (page: Page) => page.locator('.writer-scroll')
const position = (page: Page) => scroll(page).evaluate(el => el.scrollTop)
const rail = (page: Page) => page.locator('.writer .sl-toolbar')

async function openTrip(page: Page) {
  await row(page, title).tap()
  await expect(editor(page)).toBeVisible()
  await expect(car(page)).toBeInViewport()
  await editor(page)
    .locator('img')
    .first()
    .evaluate(img => (img as HTMLImageElement).decode())
  await scroll(page).evaluate(async el => {
    await Promise.all(
      document
        .getAnimations()
        .filter(a => a.effect?.getTiming().iterations !== Infinity)
        .map(a => a.finished.catch(() => {})),
    )
    el.scrollTop = 180
  })
  await expect.poll(() => position(page)).toBeGreaterThan(100)
  // A transient focus is enough to summon the iOS keyboard even if a blur
  // follows within the same frame. Observe the whole interaction.
  await editor(page).evaluate(el => {
    el.addEventListener('focus', () => el.setAttribute('data-received-focus', ''))
  })
}

test('Duo • marking two tasks while reading leaves the editor and scroll position alone', async ({
  notes: page,
}) => {
  await openTrip(page)
  const top = await position(page)
  for (const box of [car(page), maps(page)]) {
    await box.tap()
    await expect(box).toBeChecked()
    await expect(editor(page)).not.toHaveAttribute('data-received-focus', '', { timeout: 500 })
    await expect(page.locator('.writer')).not.toHaveClass(/writing/)
    await expect(action(rail(page), 'Готово')).toHaveCount(0)
    expect(await position(page)).toBe(top)
  }
  await action(rail(page), 'Назад к заметкам').tap()
  await expect(row(page, title)).toBeVisible()
  await page.reload()
  await row(page, title).tap()
  await expect(car(page)).toBeChecked()
  await expect(maps(page)).toBeChecked()
})

test('Duo • undo and redo each check without activating the keyboard', async ({ notes: page }) => {
  await openTrip(page)
  const top = await position(page)
  await car(page).tap()
  await maps(page).tap()
  const undo = action(rail(page), 'Отменить ввод')
  const redo = action(rail(page), 'Повторить ввод')
  await undo.tap()
  await expect(car(page)).toBeChecked()
  await expect(maps(page)).not.toBeChecked()
  await undo.tap()
  await expect(car(page)).not.toBeChecked()
  await redo.tap()
  await expect(car(page)).toBeChecked()
  await expect(maps(page)).not.toBeChecked()
  await expect(editor(page)).not.toHaveAttribute('data-received-focus', '', { timeout: 500 })
  expect(await position(page)).toBe(top)
})

test('Duo • touching text edits, touching a different circle keeps the caret', async ({ notes: page }) => {
  await openTrip(page)
  const line = editor(page).getByText('Арендовать машину', { exact: true })
  await line.tap()
  await expect(editor(page)).toBeFocused()
  await page.evaluate(
    () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  )
  const caret = () =>
    page.evaluate(() => [getSelection()?.anchorNode?.textContent, getSelection()?.anchorOffset])
  const before = await caret()
  const top = await position(page)
  const target = (await maps(page).boundingBox())!
  expect(target.y).toBeGreaterThan(0)
  expect(target.y + target.height).toBeLessThan(duo.viewport.height)
  await page.touchscreen.tap(target.x + target.width / 2, target.y + target.height / 2)
  await expect(maps(page)).toBeChecked()
  await expect(editor(page)).toBeFocused()
  expect(await caret()).toEqual(before)
  expect(await position(page)).toBe(top)
  await page.keyboard.insertText('!')
  await expect(page.getByRole('checkbox', { name: /Арен.*!/ })).toHaveCount(1)
})

// These are layout tests, not a claim that every iOS release exposes the
// rightmost 84 pt. The truncated iOS 27.2 case is exercised separately below.
test.describe('Duo • full-width Home Screen window', () => {
  test.use({ viewport: duo.screen, reducedMotion: 'reduce' })

  const points = (page: Page) =>
    rail(page)
      .locator('button:visible')
      .evaluateAll(buttons =>
        buttons.map(button => {
          const r = button.getBoundingClientRect()
          return [
            button.getAttribute('aria-label'),
            r.left + r.width / 2,
            r.top + r.height / 2,
            r.width,
            r.height,
          ]
        }),
      )

  test('navigation, actions and tools share the clock column; text uses the full safe width', async ({
    notes: page,
  }) => {
    await expect(page.locator('html')).toHaveAttribute('data-sl-side-bar', 'shared')
    await expect(page.locator('meta[name=viewport]')).toHaveAttribute('content', /viewport-fit=cover/)
    await expect(action(page, 'Папки')).toBeVisible()
    const back = await action(page, 'Папки').boundingBox()
    expect(back!.x + back!.width / 2).toBe(418)
    expect(back!.y).toBe(174)
    await action(page, 'Папки').tap()
    await expect(page.locator('.folders')).toBeVisible()
    const settings = (await action(page.locator('.folders'), 'Настройки').boundingBox())!
    expect(settings.x + settings.width / 2).toBe(418)
    expect(settings.y).toBeGreaterThanOrEqual(174)
    await page.locator('[data-folder=all] .folder-name').tap()
    await row(page, title).tap()
    await expect
      .poll(() => points(page))
      .toEqual([
        ['Назад к заметкам', 418, 198, 48, 48],
        ['Поделиться', 418, 258, 48, 48],
        ['Ещё', 418, 310, 48, 48],
        ['Контрольный список', 418, 466, 48, 48],
        ['Прикрепить', 418, 518, 48, 48],
        ['Рисунок', 418, 570, 48, 48],
        ['Новая заметка', 418, 630, 48, 48],
      ])
    expect((await editor(page).boundingBox())!.width).toBe(345)
    expect(await page.evaluate(() => document.elementFromPoint(418, 90)?.closest('button') == null)).toBe(
      true,
    )
    await page.touchscreen.tap(418, 310)
    const menu = page.getByRole('menu')
    await expect(menu.getByRole('menuitem', { name: 'Формат', exact: true })).toBeVisible()
    await expect(menu.getByRole('menuitem', { name: 'Таблица', exact: true })).toBeVisible()
    const box = (await menu.boundingBox())!
    expect(box.x + box.width).toBeLessThan(394)
    await page.keyboard.press('Escape')
    await page.touchscreen.tap(418, 198)
    await expect(page.locator('.list')).toBeVisible()
  })

  test('settings, filters and drawing keep buttons below the reserved status area', async ({
    notes: page,
  }) => {
    const show = async (name: string) => {
      await action(page, 'Действия с папкой').tap()
      await page.getByRole('menuitem', { name, exact: true }).tap()
      return page.getByRole('dialog')
    }
    for (const name of ['Настройки', 'Фильтры']) {
      const sheet = await show(name)
      const ok = action(sheet, 'Готово')
      await expect(ok).toBeVisible()
      const head = (await ok.boundingBox())!
      expect(head.x + head.width / 2).toBe(418)
      expect(head.y).toBeGreaterThanOrEqual(174)
      expect(head.y + head.height).toBeLessThanOrEqual(678)
      if (name === 'Настройки') await expect(sheet.locator('.side-bar-status')).toContainText('466')
      else {
        const cancel = (await action(sheet, 'Отмена').boundingBox())!
        expect(cancel.x + cancel.width / 2).toBe(418)
        expect(cancel.y).toBeGreaterThanOrEqual(174)
        expect(head.y - cancel.y).toBeGreaterThanOrEqual(44)
      }
      await sheet.locator('.sl-sheet-body').evaluate(el => (el.scrollTop = el.scrollHeight))
      expect((await ok.boundingBox())!.y).toBe(head.y)
      await ok.tap()
      await expect(sheet).toHaveCount(0)
    }
    await row(page, title).tap()
    await page.touchscreen.tap(418, 570)
    const dialog = page.getByRole('dialog', { name: 'Рисунок' })
    await expect(dialog).toBeVisible()
    const cancel = (await action(dialog, 'Отмена').boundingBox())!
    expect(cancel.x + cancel.width / 2).toBe(418)
    expect(cancel.y).toBeGreaterThanOrEqual(174)
    await action(dialog, 'Отмена').tap()
    await expect(dialog).toHaveCount(0)
  })

  test('a real change of available width keeps the active editor and all short-keyboard actions', async ({
    notes: page,
  }) => {
    await row(page, title).tap()
    await editor(page).locator('h1').tap()
    const node = await editor(page).elementHandle()
    await page.keyboard.insertText('🚆')
    await page.evaluate(() => {
      Object.defineProperty(visualViewport, 'height', { value: 306, configurable: true })
      visualViewport!.dispatchEvent(new Event('resize'))
    })
    await expect(page.locator('#app')).toHaveAttribute('data-keyboard', '')
    await expect
      .poll(() => points(page))
      .toEqual([
        ['Назад к заметкам', 418, 180, 44, 44],
        ['Готово', 418, 229, 44, 44],
        ['Ещё', 418, 278, 44, 44],
      ])
    await page.evaluate(() => {
      Reflect.deleteProperty(visualViewport!, 'height')
      visualViewport!.dispatchEvent(new Event('resize'))
    })
    for (const [width, height, space] of [
      [951, 669, 'shared'],
      [867, 669, 'reserved'],
      [382, 678, 'reserved'],
      [466, 678, 'shared'],
    ] as const) {
      await page.setViewportSize({ width, height })
      await expect(page.locator('html')).toHaveAttribute('data-sl-side-bar', space)
      await expect(editor(page)).toBeFocused()
      await expect(editor(page)).toContainText('🚆')
      expect(await node!.evaluate(el => el === document.activeElement)).toBe(true)
      const rect = (await action(rail(page), 'Готово').boundingBox())!
      expect(rect.x + rect.width / 2).toBe(width - (space === 'shared' ? 48 : 30))
      expect(rect.y).toBeGreaterThanOrEqual(174)
      expect(rect.y + rect.height).toBeLessThanOrEqual(height)
    }
  })
})

test('Duo • a cropped window never sends controls beyond WebKit’s tappable edge', async ({
  notes: page,
}) => {
  await expect(page.locator('html')).toHaveAttribute('data-sl-side-bar', 'reserved')
  await action(page, 'Действия с папкой').tap()
  await page.getByRole('menuitem', { name: 'Настройки', exact: true }).tap()
  await expect(page.locator('.side-bar-status')).toContainText('382')
  await action(page.getByRole('dialog'), 'Готово').tap()
  await openTrip(page)
  for (const b of await rail(page).locator('button:visible').all()) {
    const rect = (await b.boundingBox())!
    expect(rect.x + rect.width).toBeLessThanOrEqual(duo.viewport.width)
    expect(rect.x + rect.width / 2).toBe(352)
    expect(rect.y).toBeGreaterThanOrEqual(174)
  }
  const area = car(page).locator('..')
  const rect = (await area.boundingBox())!
  expect(rect.width).toBeGreaterThanOrEqual(44)
  expect(rect.height).toBeGreaterThanOrEqual(44)
  await page.touchscreen.tap(rect.x + 5, rect.y + 5)
  await expect(car(page)).toBeChecked()
  await expect(editor(page)).not.toHaveAttribute('data-received-focus', '')
})

test('Duo • moving completed tasks keeps the live caret with its paragraph and undoes as one change', async ({
  notes: page,
}) => {
  await action(page, 'Действия с папкой').tap()
  await page.getByRole('menuitem', { name: 'Настройки', exact: true }).tap()
  const sheet = page.getByRole('dialog')
  await sheet.getByRole('checkbox', { name: 'Выполненные вниз' }).check()
  await action(sheet, 'Готово').tap()
  await openTrip(page)
  const items = editor(page).locator('li[data-checked] p')
  const original = await items.allTextContents()
  await items.nth(3).tap()
  await expect(editor(page)).toBeFocused()
  const selection = () =>
    page.evaluate(() => [getSelection()?.anchorNode?.textContent, getSelection()?.anchorOffset])
  const here = await selection()
  expect(here[0]).toBe(original[3])
  await car(page).tap()
  await expect(car(page)).toBeChecked()
  await expect(items.first()).toHaveText(original[3])
  expect(await selection()).toEqual(here)
  await action(rail(page), 'Отменить ввод').tap()
  await expect(car(page)).not.toBeChecked()
  expect(await items.allTextContents()).toEqual(original)
  expect(await selection()).toEqual(here)
  await page.keyboard.insertText('!')
  await expect(items.nth(3)).toContainText('!')
})
test('Duo • native keyboard activation stays on the checkbox and a deleted note is read only', async ({
  notes: page,
}) => {
  await openTrip(page)
  await car(page).focus()
  await page.keyboard.press('Space')
  await expect(car(page)).toBeChecked()
  await expect(car(page)).toBeFocused()
  await expect(editor(page)).not.toHaveAttribute('data-received-focus', '')
  await action(rail(page), 'Ещё').tap()
  await page.getByRole('menuitem', { name: 'Удалить', exact: true }).tap()
  await expect(page.locator('.list')).toBeVisible()
  await action(page, 'Папки').tap()
  await page.locator('[data-folder=trash] .folder-name').tap()
  await row(page, title).tap()
  await expect(car(page)).toBeDisabled()
  await expect(car(page)).toBeChecked()
  await expect(editor(page)).toHaveAttribute('contenteditable', 'false')
})

import {
  test,
  expect,
  duo,
  action,
  row,
  editor,
  view,
  menuItem,
  create,
  installed,
  gesture,
} from './fixtures'
import type { Page } from '@playwright/test'

async function keyboard(page: Page, height: number, top = 0) {
  await page.evaluate(
    ({ height, top }) => {
      Object.defineProperties(visualViewport, {
        height: { value: height, configurable: true },
        offsetTop: { value: top, configurable: true },
      })
      visualViewport!.dispatchEvent(new Event('resize'))
    },
    { height, top },
  )
}
async function checkClip(page: Page) {
  const bad = await page
    .locator(
      '.list-head,.writer-tools,.writer-mobile,.sl-toolbar,.paper,.note-content,.sl-sheet-body,.form-row,.sl-menu,.sl-sheet-head,.sl-popup',
    )
    .evaluateAll(nodes =>
      nodes
        .filter(n => n.clientWidth && n.scrollWidth > n.clientWidth + 2)
        .map(n => [n.className, n.clientWidth, n.scrollWidth]),
    )
  expect(bad).toEqual([])
}
test.describe('compact Duo', () => {
  test.use({ ...duo, colorScheme: 'dark', reducedMotion: 'reduce' })
  test('a sheet adapts in place, keeps a selected rule and leaves both controls reachable', async ({
    notes: page,
  }) => {
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await action(page, 'Действия с папкой').click()
    await menuItem(page, 'Фильтры').click()
    const sheet = page.getByRole('dialog')
    await action(sheet, 'Рисунки').click()
    const ok = action(sheet, 'Готово')
    const close = action(sheet, 'Отмена')
    const x = await close.boundingBox(),
      y = await ok.boundingBox()
    expect(x!.x).toBeGreaterThan(307)
    expect(Math.abs(x!.x - y!.x)).toBeLessThan(1)
    expect(y!.y - x!.y).toBeGreaterThanOrEqual(44)
    await checkClip(page)
    await sheet.locator('.sl-sheet-body').evaluate(el => (el.scrollTop = el.scrollHeight))
    expect((await ok.boundingBox())!.y).toBe(y!.y)
    await page.setViewportSize({ width: 867, height: 669 })
    await expect(view(page)).toHaveAttribute('data-layout', 'split')
    expect(Math.abs((await ok.boundingBox())!.y - (await close.boundingBox())!.y)).toBeLessThan(2)
    await expect(action(sheet, 'Рисунки')).toHaveAttribute('aria-pressed', 'true')
    await checkClip(page)
    await ok.click()
    await expect(sheet).toHaveCount(0)
    await expect(action(page, 'Изменить фильтры')).toContainText('Рисунки')
  })
  test('caret in a long note is inside the visual viewport after keyboard resize', async ({
    notes: page,
  }) => {
    await row(page, 'Доломитовые Альпы').click()
    // The final paragraph contains live tags. Put the caret in the prose above it.
    const end = editor(page).locator('p').filter({ hasText: 'День 3.' })
    await end.click()
    await page.keyboard.insertText('Здесь ')
    await keyboard(page, 279, 26)
    await expect(view(page)).toHaveAttribute('data-keyboard', '')
    await expect
      .poll(async () =>
        editor(page).evaluate(root => {
          const selection = getSelection()
          if (!selection?.rangeCount || !root.contains(selection.focusNode)) return false
          const caret = selection.getRangeAt(0).getBoundingClientRect()
          const scroll = root.closest('.writer-scroll')!.getBoundingClientRect()
          return caret.height > 0 && caret.top >= scroll.top - 1 && caret.bottom <= scroll.bottom + 1
        }),
      )
      .toBe(true)
    await checkClip(page)
    await action(page, 'Готово').click()
    await keyboard(page, 678)
    await expect(view(page)).not.toHaveAttribute('data-keyboard', '')
    await expect(editor(page)).toContainText('Здесь')
  })
  test('a stale WebKit page offset after unfolding never replaces inner scrolling or zoom', async ({
    notes: page,
  }) => {
    await row(page, 'Доломитовые Альпы').click()
    const end = editor(page).locator('p').filter({ hasText: 'День 3.' })
    await end.click()
    await keyboard(page, 306)
    await expect(view(page)).toHaveAttribute('data-keyboard', '')
    await page.setViewportSize({ width: 867, height: 669 })
    await expect(view(page)).toHaveAttribute('data-layout', 'split')
    const scroll = page.locator('.writer-scroll')
    await scroll.evaluate(el => (el.scrollTop = el.scrollHeight))
    // Reproduce the device trace. iOS reported scrollY=221 on a document
    // whose scrollHeight and clientHeight were both exactly 669.
    await page.evaluate(() => {
      let y = 221
      Object.defineProperty(window, 'scrollY', { get: () => y, configurable: true })
      const original = window.scrollTo.bind(window)
      window.scrollTo = ((options: ScrollToOptions | number, top?: number) => {
        if (typeof options === 'number') original(options, top ?? 0)
        else original(options)
        y = typeof options === 'number' ? (top ?? 0) : (options.top ?? y)
      }) as typeof window.scrollTo
      window.dispatchEvent(new Event('scroll'))
    })
    const afterFrame = () =>
      page.evaluate(
        () =>
          new Promise<number>(resolve =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve(scrollY))),
          ),
      )
    // A valid keyboard pan stays untouched.
    expect(await afterFrame()).toBe(221)
    await keyboard(page, 0, 221)
    await expect(view(page)).not.toHaveAttribute('data-keyboard', '')
    expect(await afterFrame()).toBe(0)
    expect((await view(page).boundingBox())!.height).toBe(669)
    expect(await scroll.evaluate(el => el.scrollTop)).toBeGreaterThan(0)
    await page.evaluate(() => {
      Object.defineProperties(visualViewport, {
        scale: { value: 2, configurable: true },
        width: { value: 433, configurable: true },
      })
      window.scrollTo(0, 70)
      window.dispatchEvent(new Event('scroll'))
    })
    expect(await afterFrame()).toBe(70)
  })
  test('opening a note link and going back restores the previous reading position', async ({
    notes: page,
  }) => {
    await create(page, 'Отчёт по проекту', 'Строка рабочего журнала. '.repeat(105))
    await action(page.locator('.writer'), 'Ещё').click()
    await menuItem(page, 'Добавить ссылку').click()
    await action(page.getByRole('dialog'), 'Список покупок').click()
    const link = editor(page).locator('a')
    await link.scrollIntoViewIfNeeded()
    const scroll = page.locator('.writer-scroll')
    const before = await scroll.evaluate(el => el.scrollTop)
    expect(before).toBeGreaterThan(400)
    await link.click()
    await expect(editor(page)).toContainText('Авокадо')
    await gesture(page.locator('.writer'), 194)
    await expect(editor(page)).toContainText('Строка рабочего журнала.')
    await expect
      .poll(async () => Math.abs((await scroll.evaluate(el => el.scrollTop)) - before))
      .toBeLessThan(3)
  })
})
test('outer landscape uses a trailing bar and portrait inner display separates tools without clipping', async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 594, height: 466 },
    screen: { width: 678, height: 466 },
    hasTouch: true,
    isMobile: true,
    locale: 'ru-RU',
  })
  try {
    const page = await context.newPage()
    await installed(page)
    await expect(view(page)).toHaveAttribute('data-axis', 'vertical')
    await row(page, 'Доломитовые Альпы').click()
    await checkClip(page)
    await page.setViewportSize({ width: 669, height: 951 })
    await expect(view(page)).toHaveAttribute('data-axis', 'horizontal')
    await expect(page.locator('.writer-mobile')).toBeVisible()
    const sizes = await page
      .locator('.writer :is(.writer-tools,.writer-mobile) button.tool:visible')
      .evaluateAll(els => els.map(el => [el.clientWidth, el.clientHeight]))
    expect(sizes.length).toBeGreaterThan(7)
    for (const [width, height] of sizes) {
      expect(width).toBeGreaterThanOrEqual(44)
      expect(height).toBeGreaterThanOrEqual(44)
    }
    await checkClip(page)
  } finally {
    await context.close()
  }
})
test('network-only installation offers an update and flushes current edits before reload', async ({
  page,
}) => {
  await page.addInitScript(() => Object.defineProperty(window, 'isSecureContext', { value: false }))
  await page.route('**/release.json', route => route.fulfill({ json: { hash: 'changed' } }))
  await installed(page)
  await create(page, 'Перед обновлением')
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  const update = action(page, 'Обновить')
  await expect(update).toBeVisible()
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('Последние правки')
  await Promise.all([page.waitForEvent('domcontentloaded'), update.click()])
  await expect(editor(page)).toContainText('Последние правки')
  await action(page, 'Настройки').click()
  await expect(page.getByRole('dialog')).toContainText('Для запуска нужен доступ к серверу')
  await action(page, 'Проверить обновления').click()
  await expect(action(page, 'Обновить')).toBeVisible()
})

test.describe('Duo overlays', () => {
  test.use(duo)
  test('manual update remains available after dismissing Settings and scrolling on a folded phone', async ({
    page,
  }) => {
    await page.addInitScript(() => Object.defineProperty(window, 'isSecureContext', { value: false }))
    await page.route('**/release.json', route => route.fulfill({ json: { hash: 'new-release' } }))
    await installed(page)
    const sheet = page.getByRole('dialog', { name: 'Настройки' })
    const settings = async () => {
      await action(page, 'Действия с папкой').tap()
      await menuItem(page, 'Настройки').tap()
      await expect(sheet).toBeVisible()
    }
    await settings()
    const done = action(sheet, 'Готово')
    const area = await done.boundingBox()
    expect(area!.x).toBeGreaterThanOrEqual(310)
    expect(area!.width).toBeGreaterThanOrEqual(44)
    const picker = sheet.getByRole('combobox', { name: 'Панель инструментов' })
    expect((await picker.boundingBox())!.width).toBeGreaterThan(130)
    await checkClip(page)
    const check = action(sheet, 'Проверить обновления')
    await check.scrollIntoViewIfNeeded()
    await expect(done).toBeInViewport()
    await check.click()
    const apply = action(sheet, 'Обновить')
    await expect(apply).toBeInViewport()
    await expect(sheet.locator('.sl-toast')).toHaveCount(0)
    await done.tap()
    await settings()
    await expect(apply).toBeVisible()
    await expect(check).toBeHidden()
    await Promise.all([page.waitForEvent('domcontentloaded'), apply.tap()])
    await expect(view(page)).toHaveClass(/ready/)
    await expect(sheet).toHaveCount(0)
  })

  test('an update waits for the open drawing and its discard confirmation', async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(window, 'isSecureContext', { value: false }))
    await page.route('**/release.json', route => route.fulfill({ json: { hash: 'update-while-drawing' } }))
    await installed(page)
    await row(page, 'Доломитовые Альпы').tap()
    await action(page, 'Рисунок').tap()
    const drawing = page.getByRole('dialog', { name: 'Рисунок' })
    await drawing.locator('canvas').tap()
    await expect(action(drawing, 'Отменить штрих')).toBeEnabled()
    const check = page.waitForResponse('**/release.json')
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await check
    await action(drawing, 'Отмена').tap()
    const guard = page.getByRole('dialog', { name: 'Закрыть без сохранения?' })
    await expect(guard).toBeVisible()
    await expect(page.locator('.sl-toast')).toHaveCount(0)
    await action(guard, 'Продолжить').tap()
    await expect(drawing).toBeVisible()
    await expect(action(drawing, 'Отменить штрих')).toBeEnabled()
    await expect(page.locator('.sl-toast')).toHaveCount(0)
    await action(drawing, 'Готово').tap()
    await expect(drawing).toHaveCount(0)
    const update = action(page, 'Обновить')
    await expect(update).toBeVisible()
    await Promise.all([page.waitForEvent('domcontentloaded'), update.tap()])
    await row(page, 'Доломитовые Альпы').tap()
    await expect(editor(page).locator('[data-kind=drawing] img')).toHaveCount(1)
  })

  test('a stale negative visual height cannot move the menu offscreen, keys can still select a command', async ({
    notes: page,
  }) => {
    await keyboard(page, -33554432, 221)
    await action(page, 'Действия с папкой').tap()
    const menu = page.getByRole('menu')
    await expect(menu).toBeInViewport({ ratio: 0.99 })
    await page.keyboard.press('End')
    await expect(menuItem(page, 'Настройки')).toBeFocused()
    await page.keyboard.press('Home')
    await expect(menuItem(page, 'Показать галерею')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
  })
})

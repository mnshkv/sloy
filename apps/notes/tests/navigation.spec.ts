import { test, expect, action, view, editor, row, gesture, duo, phone } from './fixtures'

test.describe('Duo', () => {
  test.use(duo)
  test('one swipe returns one screen with no additional Safari history entry', async ({ notes: page }) => {
    const list = page.locator('.list'),
      writer = page.locator('.writer')
    const initial = await page.evaluate(() => history.length)
    await expect(view(page)).toHaveAttribute('data-axis', 'vertical')
    await expect(view(page)).toHaveAttribute('data-layout', 'stack')
    await row(page, 'Список покупок').click()
    await expect(view(page)).toHaveAttribute('data-screen', 'editor')
    await expect(list).toBeHidden()
    expect(await page.evaluate(() => history.length)).toBe(initial)
    await gesture(writer, 165, 1, 'touchcancel')
    await expect(view(page)).toHaveAttribute('data-screen', 'editor')
    await expect(list).toBeHidden()
    await expect(writer).toHaveCSS('transform', 'none')
    await gesture(writer, 20, 132)
    await expect(view(page)).toHaveAttribute('data-screen', 'editor')
    await gesture(writer, 184)
    await expect(view(page)).toHaveAttribute('data-screen', 'list')
    await expect(writer).toBeHidden()
    await expect(page.locator('[data-dragging],[data-underlay]')).toHaveCount(0)
    await gesture(list, 200)
    await expect(view(page)).toHaveAttribute('data-screen', 'folders')
    await expect(page.locator('.folders')).toBeVisible()
    await expect(list).toBeHidden()
    await page.locator('[data-folder=personal] .folder-name').click()
    await expect(view(page)).toHaveAttribute('data-screen', 'list')
    await row(page, 'Список покупок').click()
    await action(writer, 'Назад к заметкам').click()
    await expect(view(page)).toHaveAttribute('data-screen', 'list')
    expect(await page.evaluate(() => history.length)).toBe(initial)
  })
  test('changing width or suspending mid-swipe cancels the old touch', async ({ notes: page }) => {
    await row(page, 'Доломитовые Альпы').click()
    const writer = page.locator('.writer')
    await expect(action(writer, 'Действия с вложением')).toHaveCSS('opacity', '1')
    const start = async () => {
      await writer.evaluate(target => {
        for (const [type, x] of [
          ['touchstart', 5],
          ['touchmove', 195],
        ] as const) {
          const e = new Event(type, { bubbles: true, cancelable: true })
          Object.defineProperty(e, 'touches', { value: [{ target, clientX: x, clientY: 150 }] })
          target.dispatchEvent(e)
        }
      })
      await expect(writer).toHaveAttribute('data-dragging', '')
    }
    const finish = async () => {
      await expect(page.locator('[data-dragging],[data-underlay]')).toHaveCount(0)
      await writer.dispatchEvent('touchend', { touches: [] })
      await expect(writer).toHaveCSS('transform', 'none')
      await expect(view(page)).toHaveAttribute('data-screen', 'editor')
    }
    await start()
    await page.setViewportSize({ width: 594, height: 466 })
    await finish()
    await start()
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
    await finish()
    await gesture(writer, 205)
    await expect(view(page)).toHaveAttribute('data-screen', 'list')
  })
  test('a row swipe only affects that row, a vertical move preserves scrolling', async ({
    notes: page,
  }) => {
    const shop = row(page, 'Список покупок')
    await expect(page.locator('.slide-actions')).toHaveCount(0)
    await gesture(shop, -90, 220, 'touchend', 140)
    await expect(page.locator('.slide-actions')).toHaveCount(0)
    await gesture(shop, -160, 2, 'touchend', 220)
    await expect(page.locator('.slide-actions')).toHaveCount(1)
    await expect(shop.locator('..')).toHaveAttribute('data-sliding', '')
    await expect(shop.locator('..').locator('.move-action')).toBeVisible()
    await shop.click({ position: { x: 150, y: 24 } })
    await expect(view(page)).toHaveAttribute('data-screen', 'list')
    await expect(shop.locator('..')).not.toHaveAttribute('data-sliding', '')
    await gesture(shop, -90, 220, 'touchend', 140)
    await expect(shop.locator('..')).not.toHaveAttribute('data-sliding', '')
    await gesture(shop, 125, 2, 'touchend', 102)
    await expect(page.locator('.slide-actions')).toHaveCount(1)
    await shop.locator('..').locator('.pin-action').click()
    await expect(page.locator('.sl-section').first().locator('.note-row')).toHaveCount(1)
    await expect(view(page)).toHaveAttribute('data-screen', 'list')
  })
  test('folding preserves editor, undo, selection, list scroll and toolbar placement', async ({
    notes: page,
  }) => {
    const list = page.locator('.list-scroll')
    await list.evaluate(el => (el.scrollTop = 380))
    const target = row(page, 'Прочитать летом')
    await target.click()
    const offset = await list.evaluate(el => el.scrollTop)
    await expect(editor(page)).toContainText('Собрать')
    await editor(page).locator('h1').click()
    await page.keyboard.press('End')
    await page.keyboard.insertText('!')
    await expect(editor(page).locator('h1')).toContainText('!')
    const text = await editor(page).innerText()
    const node = await editor(page).elementHandle()
    for (const [width, height, layout, axis] of [
      [867, 669, 'split', 'vertical'],
      [669, 951, 'split', 'horizontal'],
      [951, 669, 'split', 'vertical'],
      [382, 678, 'stack', 'vertical'],
    ] as const) {
      await page.setViewportSize({ width, height })
      await expect(view(page)).toHaveAttribute('data-layout', layout)
      await expect(view(page)).toHaveAttribute('data-axis', axis)
      await expect(view(page)).toHaveAttribute('data-screen', 'editor')
      expect(await node!.evaluate(element => element === document.querySelector('.note-content'))).toBe(
        true,
      )
      expect(await editor(page).innerText()).toBe(text)
      if (axis === 'vertical') {
        const bounds = await page.locator('.writer>.sl-toolbar').boundingBox()
        expect(bounds!.x).toBeGreaterThan(width - 75)
        expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(height)
      }
      await expect(editor(page)).toBeFocused()
    }
    await action(page.locator('.writer>.sl-toolbar'), 'Отменить ввод').click()
    await expect(editor(page).locator('h1')).not.toContainText('!')
    await action(page.locator('.writer'), 'Назад к заметкам').click()
    await expect(view(page)).toHaveAttribute('data-screen', 'list')
    await expect.poll(() => list.evaluate(el => el.scrollTop)).toBeGreaterThan(Math.min(100, offset * 0.6))
  })
  test('drawer closes on the backdrop and expanding a note restores both panes', async ({
    notes: page,
  }) => {
    await page.setViewportSize({ width: 867, height: 669 })
    await expect(editor(page)).toContainText('Северная Италия')
    await action(page, 'Показать папки').click()
    await expect(page.locator('.sl-scrim')).toBeVisible()
    await expect(page.locator('.list')).toHaveAttribute('inert', '')
    await page.locator('.sl-scrim').click({ position: { x: 545, y: 210 } })
    await expect(page.locator('.sl-scrim')).toBeHidden()
    await action(page, 'Развернуть заметку').click()
    await expect(view(page)).toHaveAttribute('data-expanded', '')
    await expect(page.locator('.list')).toHaveAttribute('inert', '')
    await action(page, 'Показать список').click()
    await expect(view(page)).not.toHaveAttribute('data-expanded', '')
    await row(page, 'Список покупок').click()
    await expect(editor(page)).toContainText('Авокадо')
  })
  test('keyboard fits navigation and confirmation, overflow keeps editing commands', async ({
    notes: page,
  }) => {
    await action(page.locator('.list'), 'Новая заметка').click()
    await expect(editor(page)).toBeFocused()
    await page.evaluate(() => {
      Object.defineProperty(visualViewport, 'height', { configurable: true, value: 320 })
      visualViewport!.dispatchEvent(new Event('resize'))
    })
    await expect(view(page)).toHaveAttribute('data-keyboard', '')
    await expect(view(page)).toHaveCSS('height', '320px')
    const rail = page.locator('.writer>.sl-toolbar')
    await expect(action(rail, 'Назад к заметкам')).toBeVisible()
    await expect(action(rail, 'Готово')).toBeVisible()
    await expect(action(rail, 'Таблица')).toBeHidden()
    const positions = await rail.locator('button:visible').evaluateAll(nodes =>
      nodes.map(b => {
        const r = b.getBoundingClientRect()
        return [r.top, r.bottom, r.width, r.height]
      }),
    )
    for (const [top, bottom, w, h] of positions) {
      expect(top).toBeGreaterThanOrEqual(0)
      expect(bottom).toBeLessThanOrEqual(320)
      expect(w).toBeGreaterThanOrEqual(44)
      expect(h).toBeGreaterThanOrEqual(44)
    }
    await action(rail, 'Ещё').click()
    await expect(page.getByRole('menuitem', { name: 'Таблица', exact: true })).toBeVisible()
    await page.getByRole('menuitem', { name: 'Таблица', exact: true }).click()
    await expect(editor(page).locator('table')).toHaveCount(1)
  })
})

test.describe('standard phone', () => {
  test.use(phone)
  test('abandoned new notes leave no record, a real edit persists on immediate Back', async ({
    notes: page,
  }) => {
    await expect(view(page)).toHaveAttribute('data-axis', 'horizontal')
    const rows = page.locator('.list .note-row')
    await expect(rows).toHaveCount(12)
    const open = action(page.locator('.list'), 'Новая заметка')
    await open.click()
    await expect(editor(page)).toBeFocused()
    await action(page, 'Назад к заметкам').click()
    await expect(rows).toHaveCount(12)
    await open.click()
    await page.keyboard.insertText('Первая буква')
    await action(page, 'Назад к заметкам').click()
    await expect(rows).toHaveCount(13)
    await expect(row(page, 'Первая буква')).toBeVisible()
    await page.reload()
    await expect(rows).toHaveCount(13)
    await expect(row(page, 'Новая заметка')).toHaveCount(0)
  })
  test('initially hidden editor follows the selected folder after unfolding', async ({ notes: page }) => {
    await row(page, 'Доломитовые Альпы').click()
    await action(page, 'Назад к заметкам').click()
    await action(page, 'Папки').click()
    await page.locator('[data-folder=personal] .folder-name').click()
    await page.setViewportSize({ width: 867, height: 669 })
    await expect(editor(page)).toContainText('Авокадо')
    await expect(editor(page)).not.toContainText('Альпы')
  })
  test('user placement preference persists across startup', async ({ notes: page }) => {
    await action(page, 'Действия с папкой').click()
    await page.getByRole('menuitem', { name: 'Настройки' }).click()
    await page.getByRole('combobox', { name: 'Панель инструментов' }).selectOption('vertical')
    await action(page.getByRole('dialog'), 'Готово').click()
    await expect(view(page)).toHaveAttribute('data-axis', 'vertical')
    await page.reload()
    await expect(view(page)).toHaveAttribute('data-axis', 'vertical')
  })
})

test.describe('contextual commands', () => {
  test.use(duo)
  test('a stationary touch opens one row menu, movement cancels it, keyboard and mouse still work', async ({
    notes: page,
  }) => {
    const note = row(page, 'Список покупок')
    const pointer = {
      pointerType: 'touch',
      clientX: 100,
      clientY: 250,
      button: 0,
      isPrimary: true,
      pointerId: 3,
    }
    await note.dispatchEvent('pointerdown', pointer)
    await note.dispatchEvent('pointermove', { ...pointer, clientY: 287 })
    // Wait beyond the actual hold threshold to catch an uncancelled timer.
    await page.waitForTimeout(550)
    await expect(page.getByRole('menu')).toHaveCount(0)
    await note.dispatchEvent('pointerup', { ...pointer, clientY: 287 })
    await note.dispatchEvent('pointerdown', pointer)
    const command = page.getByRole('menuitem', { name: 'Открепить' })
    await expect(command).toBeVisible()
    await note.dispatchEvent('pointerup', pointer)
    await note.dispatchEvent('contextmenu', { clientX: 100, clientY: 250 })
    await expect(page.getByRole('menu')).toHaveCount(1)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('menu')).toHaveCount(0)
    await expect(view(page)).toHaveAttribute('data-screen', 'list')
    await note.focus()
    await page.keyboard.press('Shift+F10')
    await expect(command).toBeVisible()
    await page.keyboard.press('Escape')
    await note.click({ button: 'right' })
    await expect(command).toBeVisible()
    await command.click()
    await expect(page.locator('.sl-section').first().locator('.note-row')).toHaveCount(1)
  })
  test('rapid row swipes never pop the list and a cancelled edge stays at rest', async ({
    notes: page,
  }) => {
    for (const title of ['Доломитовые Альпы', 'Список покупок', 'Доломитовые Альпы']) {
      const note = row(page, title)
      await gesture(note, -130, 1, 'touchend', 210)
      await expect(page.locator('[data-sliding]')).toHaveCount(1)
      await gesture(note, 140, 1, 'touchend', 107)
      await expect(view(page)).toHaveAttribute('data-current', 'content')
      await gesture(note, 32, 186, 'touchcancel', 121)
      await expect(view(page)).toHaveAttribute('data-current', 'content')
    }
    await gesture(page.locator('.list'), 150, 1, 'touchcancel', 1)
    await expect(page.locator('[data-dragging],[data-underlay]')).toHaveCount(0)
    await expect(view(page)).toHaveAttribute('data-current', 'content')
    await expect(page.locator('.list')).toHaveCSS('transform', 'none')
  })
})

test.describe('Duo search', () => {
  test.use(duo)
  test('a composing keyboard never opens a result, Escape only clears the active search', async ({
    notes: page,
  }) => {
    const input = page.getByRole('searchbox', { name: 'Поиск заметок' })
    await input.focus()
    await input.evaluate((el: HTMLInputElement) => {
      el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
      el.value = 'покупок'
      el.dispatchEvent(new InputEvent('input', { isComposing: true, bubbles: true }))
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }))
    })
    await expect(view(page)).toHaveAttribute('data-current', 'content')
    await expect(input).toBeFocused()
    await expect(row(page, 'Доломитовые Альпы')).toHaveCount(1)
    await input.evaluate(el => el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true })))
    await expect(row(page, 'Доломитовые Альпы')).toHaveCount(0)
    await expect(row(page, 'Список покупок')).toBeVisible()
    await input.press('Escape')
    await expect(input).toHaveValue('')
    await expect(view(page)).toHaveAttribute('data-current', 'content')
    await input.fill('покупок')
    await input.press('Enter')
    await expect(view(page)).toHaveAttribute('data-current', 'detail')
    await expect(editor(page)).toContainText('Авокадо')
  })
})

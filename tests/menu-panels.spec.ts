import { expect, test, action, openRuntime, phone } from './ui-fixtures'
import type { Page } from '@playwright/test'
import type { View } from '@sloy/ui'

test.use({ ...phone, reducedMotion: 'reduce', viewport: { width: 844, height: 706 } })
test.beforeEach(openRuntime)

async function feed(page: Page, virtual = false) {
  return page.evaluateHandle(async virtual => {
    const entry = './index.js'
    const { createScene }: typeof import('@sloy/ui') = await import(entry)
    const root = document.querySelector('main')!
    const events: string[] = []
    let rows = Array.from({ length: 34 }, (_, i) => i + 1)
    let version = 1,
      locked = 0
    const host = createScene<string>(root, e => {
      if (!('action' in e)) return
      events.push(e.action)
      if (e.action.startsWith('remove')) drop(Number(e.action.split('-')[1]))
    })
    const drop = (id: number) => {
      rows = rows.filter(i => i !== id)
      render()
    }
    function render() {
      const children = rows.map((i): View<string> => {
        const row: View<string> = {
          kind: 'actions',
          label: 'Команды ' + i,
          body: { kind: 'button', text: 'Запись ' + i, on: 'read-' + i },
          items: [
            { id: 'save', label: 'Сохранить', on: 'save-' + i + '-' + version },
            { id: 'remove', label: 'Удалить', on: 'remove-' + i, destructive: true },
          ],
          panel: {
            preview: {
              kind: 'column',
              children: [
                { kind: 'text', text: 'Выдержка ' + i + '.' + version },
                { kind: 'button', text: 'Инертная копия', on: 'preview' },
              ],
            },
            accessory: {
              kind: 'row',
              children: [
                { kind: 'button', text: 'Нравится', on: 'like-' + i + '-' + version },
                { kind: 'button', text: 'Спасибо', on: 'thanks-' + i + '-' + version },
              ],
            },
          },
        }
        return {
          kind: 'keyed',
          key: 'entry-' + i,
          body: i === locked ? { kind: 'styled', body: row, style: { disabled: true } } : row,
        }
      })
      host.update({
        kind: 'split',
        current: 'detail',
        back: 'back',
        dismiss: 'close',
        showSidebar: false,
        sidebar: { title: 'Папки', body: { kind: 'text', text: 'Разделы' } },
        content: {
          title: 'Обзор',
          body: { kind: 'button', text: 'Открыть соседнюю колонку', on: 'other' },
        },
        detail: {
          title: 'История',
          body: virtual
            ? {
                kind: 'lazyList',
                count: rows.length,
                start: 0,
                children,
                title: '',
                rowHeight: 64,
                on: 'range',
                scrollAnchor: { id: 'posts' },
              }
            : { kind: 'column', children },
        },
      })
    }
    render()
    return {
      host,
      events,
      drop,
      edit: () => {
        version++
        render()
      },
      prepend: () => {
        rows.unshift(0)
        render()
      },
      lock: (id: number) => {
        locked = id
        render()
      },
    }
  }, virtual)
}

test('a keyed menu follows its row, updates live and dismisses into the right column', async ({ page }) => {
  const model = await feed(page)
  const first = action(page, 'Запись 1')
  const menu = page.getByRole('dialog', { name: 'Команды 1' })
  await expect(page.locator('.sl-menu-panel')).toHaveCount(0)
  await first.press('Shift+F10')
  await expect(menu).toHaveAttribute('data-placement', 'below')
  await expect(menu.locator('.sl-menu-preview')).toHaveAttribute('inert', '')
  await expect(action(menu, 'Инертная копия')).toHaveCount(0)
  const like = action(menu, 'Нравится')
  await like.focus()
  const y = (await menu.boundingBox())!.y
  await model.evaluate(m => {
    m.edit()
    m.prepend()
  })
  await expect(menu.getByText('Выдержка 1.2')).toHaveCount(1)
  await expect.poll(async () => (await menu.boundingBox())?.y).toBeGreaterThan(y + 20)
  await expect(like).toBeFocused()
  await like.tap()
  await expect(menu).toHaveCount(0)
  await expect(first).toBeFocused()
  expect(await model.evaluate(m => m.events)).toEqual(['like-1-2'])
  await action(page, 'Команды 1').click()
  const other = page
    .locator('[data-column="content"] button')
    .filter({ hasText: 'Открыть соседнюю колонку' })
  const box = (await other.boundingBox())!
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
  await expect(menu).toHaveCount(0)
  expect(await model.evaluate(m => m.events)).toEqual(['like-1-2'])
  await other.tap()
  expect(await model.evaluate(m => m.events)).toEqual(['like-1-2', 'other'])
  await model.evaluate(m => m.host.dispose())
})

test('menu above the last row survives resize and Escape, then returns focus after a remote removal', async ({
  page,
}) => {
  const model = await feed(page)
  const last = action(page, 'Запись 34')
  await last.scrollIntoViewIfNeeded()
  await last.press('Shift+F10')
  const menu = page.getByRole('dialog')
  await expect(menu).toHaveAttribute('data-placement', 'above')
  await page.setViewportSize({ width: 320, height: 520 })
  await expect
    .poll(() =>
      menu.evaluate(el => {
        const b = el.getBoundingClientRect()
        return [b.left >= 0, b.right <= innerWidth, b.top >= 0, b.bottom <= innerHeight]
      }),
    )
    .toEqual([true, true, true, true])
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await expect(last).toBeFocused()
  await last.press('Shift+F10')
  await model.evaluate(m => m.drop(34))
  await expect(menu).toHaveCount(0)
  await expect(action(page, 'Запись 33')).toBeFocused()
  await action(page, 'Команды 32').press('ArrowDown')
  await expect(page.getByRole('menuitem', { name: 'Сохранить' })).toBeFocused()
  await model.evaluate(m => {
    m.prepend()
    m.drop(32)
  })
  await expect(action(page, 'Команды 33')).toBeFocused()
  expect(await model.evaluate(m => m.events)).toEqual([])
  await model.evaluate(m => m.host.dispose())
})

test('virtual rows restore focus by logical position and close when a binding is disabled', async ({
  page,
}) => {
  const model = await feed(page, true)
  await action(page, 'Запись 5').press('Shift+F10')
  await model.evaluate(m => m.lock(5))
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await action(page, 'Запись 4').press('Shift+F10')
  const headings = await page.evaluateHandle(() => {
    const visits: string[] = []
    document.addEventListener('focusin', event => {
      if (event.target instanceof HTMLHeadingElement) visits.push(event.target.textContent ?? '')
    })
    return visits
  })
  await page.getByRole('menuitem', { name: 'Удалить' }).click()
  await expect(action(page, 'Запись 4')).toHaveCount(0)
  await expect(action(page, 'Запись 6')).toBeFocused()
  expect(await headings.jsonValue()).toEqual([])
  expect(await model.evaluate(m => m.events)).toEqual(['remove-4'])
  await model.evaluate(m => m.host.dispose())
})

test('a hold yields to Back, scrolling and selection, then activates one accessory', async ({ page }) => {
  await page.clock.install()
  const model = await feed(page)
  const row = action(page, 'Запись 2')
  const pointer = {
    pointerType: 'touch',
    pointerId: 7,
    isPrimary: true,
    button: 0,
    clientX: 362,
    clientY: 180,
  }
  const dialog = page.getByRole('dialog')
  await row.dispatchEvent('pointerdown', { ...pointer, clientX: 5 })
  await page.clock.runFor(550)
  await expect(dialog).toHaveCount(0)
  await row.dispatchEvent('pointerdown', pointer)
  await page.locator('[data-column="detail"] .sl-page-scroll').dispatchEvent('scroll')
  await page.clock.runFor(550)
  await expect(dialog).toHaveCount(0)
  await row.dispatchEvent('pointerdown', pointer)
  const selected = await row.evaluate(el => {
    el.style.userSelect = 'text'
    el.style.setProperty('-webkit-user-select', 'text')
    const r = document.createRange()
    r.selectNodeContents(el)
    const s = document.getSelection()!
    s.removeAllRanges()
    s.addRange(r)
    document.dispatchEvent(new Event('selectionchange'))
    return !s.isCollapsed
  })
  expect(selected).toBe(true)
  await page.clock.runFor(550)
  await expect(dialog).toHaveCount(0)
  await page.evaluate(() => document.getSelection()!.removeAllRanges())
  await row.dispatchEvent('pointerdown', pointer)
  await page.clock.runFor(550)
  await row.dispatchEvent('contextmenu', pointer)
  await expect(dialog).toHaveCount(1)
  await action(dialog, 'Спасибо').tap()
  await expect(dialog).toHaveCount(0)
  await row.dispatchEvent('click', { detail: 1 })
  expect(await model.evaluate(m => m.events)).toEqual(['thanks-2-1'])
  await model.evaluate(m => m.host.dispose())
})

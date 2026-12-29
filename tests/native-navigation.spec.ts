import { expect, test, phone, duo, openRuntime } from './ui-fixtures'
import type { Page } from '@playwright/test'
import type { Scene } from '@sloy/ui'

type UI = typeof import('@sloy/ui')
const size = { width: 402, height: 874 }
test.use({ ...phone, viewport: size, screen: size, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)
test.beforeEach(async ({ page }) => {
  await page.addStyleTag({ url: './themes.css' })
})

async function tabs(page: Page) {
  return page.evaluateHandle(async entry => {
    const { createScene }: UI = await import(entry)
    const html = document.documentElement
    const host = createScene<string>(document.querySelector('main')!, evt => {
      if ('action' in evt && evt.action.startsWith('t')) draw(count, Number(evt.action.slice(1)), html.dir)
    })
    let count = 0
    function draw(n: number, index = 0, dir = 'ltr') {
      count = n
      html.dir = dir
      host.update({
        kind: 'themed',
        theme: { name: 'hig' },
        base: {
          kind: 'tabs',
          selected: 't' + index,
          items: Array.from({ length: n }, (_, i) => ({
            id: 't' + i,
            label: 'Tab ' + i,
            symbol: { icon: 'home' as const },
            on: 't' + i,
          })),
          content: {
            kind: 'page',
            title: 'Page',
            body: { kind: 'field', label: 'Draft', value: 'ok', on: 'edit' },
            toolbar: [
              { placement: 'navigation', label: 'Back', symbol: { icon: 'back' }, on: 'back' },
              { placement: 'primary', label: 'Add', symbol: { icon: 'plus' }, on: 'add' },
            ],
          },
        },
      })
    }
    draw(3)
    return { draw }
  }, './index.js')
}

// Sizes include the glass, not just the item. The visible pill can extend
// over a neighboring slot without taking its tap or focus target.
async function metrics(page: Page) {
  return page.getByRole('tablist').evaluate(bar => {
    const style = getComputedStyle(bar, '::before')
    const offset = new DOMMatrix(style.transform)
    const bounds = bar.getBoundingClientRect()
    const w = parseFloat(style.width)
    const h = parseFloat(style.height)
    const x = parseFloat(style.left) + offset.m41
    const y = parseFloat(style.top) + offset.m42
    const targets = Array.from(bar.querySelectorAll('[role=tab]'), t => t.getBoundingClientRect())
    const item = bar.querySelector('[aria-selected=true]')!.getBoundingClientRect()
    return {
      bar: [bounds.width, bounds.height].map(Math.round),
      pill: [w, h].map(Math.round),
      center: [
        x + w / 2 + bounds.left - item.x - item.width / 2,
        y + h / 2 + bounds.top - item.y - item.height / 2,
      ],
      allFit: bar.scrollWidth <= bar.clientWidth + 1 && bar.scrollHeight <= bar.clientHeight + 1,
      separate: targets.every(
        (r, i) =>
          r.width >= 44 &&
          r.height >= 44 &&
          targets.every(
            (q, j) =>
              i === j ||
              Math.min(q.right, r.right) - Math.max(q.left, r.left) < 0.1 ||
              Math.min(q.bottom, r.bottom) - Math.max(q.top, r.top) < 0.1,
          ),
      ),
    }
  })
}

test('Tab Bar – iPhone uses the measured item pitch and centers each selection in LTR and RTL', async ({
  page,
}) => {
  const model = await tabs(page)
  const list = page.getByRole('tablist')
  await expect(list).toHaveAttribute('aria-orientation', 'horizontal')
  const back = page.getByRole('button', { name: 'Back' })
  await expect(back).toHaveCSS('width', '44px')
  expect((await back.boundingBox())!.x).toBe(16)
  for (const [count, width, selection] of [
    [2, 188, 96],
    [3, 274, 97],
    [4, 360, 97],
    [5, 360, 80],
  ]) {
    for (const dir of ['ltr', 'rtl']) {
      await model.evaluate((s, [n, d]) => s.draw(n, 0, d), [count, dir] as const)
      await expect(list.locator('.sl-tab-label').first()).toHaveCSS('font-size', '10px')
      for (const i of [0, count - 1, Math.floor(count / 2)]) {
        const item = list.getByRole('tab').nth(i)
        await item.tap()
        await expect(item).toHaveAttribute('aria-selected', 'true')
        const m = await metrics(page)
        expect(m.bar).toEqual([width, 62])
        expect(m.pill).toEqual([selection, 54])
        expect(m.allFit && m.separate).toBe(true)
        expect(Math.max(...m.center.map(Math.abs))).toBeLessThan(0.6)
      }
    }
  }
  await page.setViewportSize({ width: 320, height: 568 })
  await expect(list).toHaveCSS('width', '278px')
  expect((await metrics(page)).separate).toBe(true)
})

test.describe('Tab Bar – iPhone Duo', () => {
  test.use({ ...duo, viewport: duo.screen })
  test('the selected plate travels in the side rail without shifting the button targets', async ({
    page,
  }) => {
    const model = await tabs(page)
    const list = page.getByRole('tablist')
    await expect(list).toHaveAttribute('aria-orientation', 'vertical')
    for (const [count, height, selection] of [
      [1, 48, 44],
      [2, 110, 58],
      [3, 177, 64],
      [4, 210, 58],
      [5, 260, 58],
    ]) {
      await model.evaluate((s, n) => s.draw(n), count)
      for (const i of [0, count - 1]) {
        const item = list.getByRole('tab').nth(i)
        await item.tap()
        await expect(item).toHaveAttribute('aria-selected', 'true')
        const m = await metrics(page)
        expect(m.bar).toEqual([48, height])
        expect(m.pill).toEqual([44, selection])
        expect(m.allFit && m.separate).toBe(true)
        expect(Math.max(...m.center.map(Math.abs))).toBeLessThan(0.6)
      }
    }
  })
})

test('HIG menus and alert actions use the library measurements and keep long commands accessible', async ({
  page,
}) => {
  const model = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const host = ui.createScene<string>(document.querySelector('main')!, () => {})
    const base = {
      kind: 'page',
      title: 'Команда',
      body: {
        kind: 'menu',
        label: 'Выбрать',
        items: [
          { label: 'Добавить', symbol: { icon: 'plus' }, on: 'add' },
          { label: 'Длинное название пункта меню без обрезания', on: 'open' },
        ],
      },
    } as const
    const show = (action?: string) => {
      const scene: Scene<string> = {
        kind: 'themed',
        theme: { name: 'hig' },
        base: action
          ? {
              kind: 'alert',
              base,
              alert: {
                id: 'a',
                title: 'Сохранить?',
                message: 'Файл изменился',
                dismiss: 'back',
                action: { label: action, on: 'save' },
              },
            }
          : base,
      }
      host.update(scene)
    }
    show()
    return { show }
  }, './index.js')
  await page.getByRole('button', { name: 'Выбрать' }).tap()
  const menu = page.getByRole('menu')
  await expect(menu).toHaveCSS('width', '238px')
  await expect(menu.getByRole('menuitem').first()).toHaveCSS('height', '44px')
  await expect(menu.getByRole('menuitem').first()).toHaveCSS('font-size', '17px')
  expect((await menu.getByRole('menuitem').last().boundingBox())!.height).toBeGreaterThan(44)
  expect(await menu.evaluate(n => n.scrollWidth === n.clientWidth)).toBe(true)
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await model.evaluate(s => s.show('Готово'))
  const alert = page.getByRole('alertdialog')
  await expect(alert).toHaveCSS('width', '300px')
  await expect(alert).toHaveCSS('height', '162px')
  await expect(alert).toHaveCSS('border-radius', '34px')
  const buttons = alert.getByRole('button')
  expect(await buttons.evaluateAll(ns => ns.map(n => [n.clientWidth, n.clientHeight]))).toEqual([
    [132, 48],
    [132, 48],
  ])
  await model.evaluate(s => s.show('Синхронизировать'))
  const buttonBounds = await buttons.evaluateAll(ns => ns.map(n => n.getBoundingClientRect()))
  expect(buttonBounds[1].top - buttonBounds[0].bottom).toBe(8)
  expect(buttonBounds[0].width).toBe(272)
  await model.evaluate(s => s.show('у'.repeat(90)))
  expect(await alert.evaluate(n => n.scrollWidth === n.clientWidth)).toBe(true)
})

test('Sheet – iPhone keeps its editing session across detents, keyboard changes and rotation', async ({
  page,
}) => {
  const model = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const events: unknown[] = []
    const host = ui.createScene<string>(document.querySelector('main')!, e => events.push(e))
    const draw = (detent?: import('@sloy/ui').SheetDetent) => {
      const scene: Scene<string> = {
        kind: 'themed',
        theme: { name: 'hig' },
        base: {
          kind: 'presented',
          base: { kind: 'page', title: 'Учётная запись', body: { kind: 'text', text: 'Профиль' } },
          sheet: {
            id: 'draft',
            title: 'Профиль',
            detent,
            cancel: 'back',
            confirm: 'save',
            body: {
              kind: 'column',
              children: [
                { kind: 'formField', label: 'Имя', value: 'Анна', on: 'name' },
                ...Array.from({ length: 24 }, (_, n) => ({
                  kind: 'infoRow' as const,
                  title: 'Связь ' + n,
                })),
              ],
            },
          },
        },
      }
      host.update(scene)
    }
    draw('medium')
    return { draw, events }
  }, './index.js')
  const dialog = page.getByRole('dialog')
  const dimensions = async () => {
    const rect = (await dialog.boundingBox())!
    return [rect.x, rect.y, rect.width, rect.height].map(Math.round)
  }
  await expect.poll(dimensions).toEqual([6, 409, 390, 459])
  const handle = await dialog.locator('.sl-grabber').evaluate(el => {
    const s = getComputedStyle(el, '::before')
    return [s.width, s.height]
  })
  expect(handle).toEqual(['60px', '4px'])
  const field = dialog.getByRole('textbox', { name: 'Имя' })
  await field.focus()
  const saved = await field.elementHandle()
  await field.evaluate(n => (n as HTMLInputElement).setSelectionRange(1, 3))
  await model.evaluate(s => s.draw('large'))
  await expect.poll(dimensions).toEqual([0, 62, 402, 812])
  await expect(field).toBeFocused()
  expect(
    await field.evaluate(n => {
      const e = n as HTMLInputElement
      return [e.selectionStart, e.selectionEnd]
    }),
  ).toEqual([1, 3])
  await model.evaluate(s => s.draw('medium'))
  await page.evaluate(() => {
    Object.defineProperty(visualViewport!, 'height', { value: 402, configurable: true })
    visualViewport!.dispatchEvent(new Event('resize'))
  })
  await expect.poll(dimensions).toEqual([0, 12, 402, 390])
  await expect(field).toBeFocused()
  const body = dialog.locator('.sl-sheet-body')
  await body.evaluate(n => (n.scrollTop = n.scrollHeight))
  await expect(dialog.getByRole('button', { name: 'Готово' })).toBeInViewport()
  await expect(dialog.getByText('Связь 23')).toBeInViewport()
  await page.evaluate(() => {
    Reflect.deleteProperty(visualViewport!, 'height')
    visualViewport!.dispatchEvent(new Event('resize'))
  })
  await expect.poll(dimensions).toEqual([6, 409, 390, 459])
  await page.setViewportSize({ width: 874, height: 402 })
  await expect(dialog).toHaveCSS('width', '440px')
  await page.setViewportSize(size)
  await expect.poll(dimensions).toEqual([6, 409, 390, 459])
  await model.evaluate(s => s.draw())
  await expect(dialog).not.toHaveAttribute('data-detent', /.+/)
  expect(await saved!.evaluate(n => n === document.querySelector('.sl-sheet-content input'))).toBe(true)
  await dialog.getByRole('button', { name: 'Готово' }).tap()
  expect(await model.evaluate(s => s.events)).toEqual([{ action: 'save' }])
})

test.describe('Sheet – Duo', () => {
  test.use({ ...duo, viewport: duo.screen })
  test('compact detents keep controls on the outer rail, clear of the status area and content', async ({
    page,
  }) => {
    await page.evaluate(async entry => {
      const ui: UI = await import(entry)
      Object.defineProperty(window, 'screenX', { configurable: true, value: 0 })
      const host = ui.createScene<string>(document.querySelector('main')!, () => {})
      host.update({
        kind: 'themed',
        theme: { name: 'hig' },
        base: {
          kind: 'presented',
          base: { kind: 'page', title: 'Проект', body: { kind: 'text', text: 'В работе' } },
          sheet: {
            id: 'note',
            title: 'Правка',
            detent: 'medium',
            cancel: 'back',
            confirm: 'ok',
            body: { kind: 'field', label: 'Текст', value: 'Черновик', on: 'text' },
          },
        },
      })
    }, './index.js')
    const dialog = page.getByRole('dialog')
    const confirm = dialog.getByRole('button', { name: 'Готово' })
    const input = dialog.getByRole('textbox')
    const center = async () => {
      const box = (await confirm.boundingBox())!
      return Math.round(box.x + box.width / 2)
    }
    await expect.poll(center).toBe(418)
    expect((await input.boundingBox())!.x + (await input.boundingBox())!.width).toBeLessThan(
      (await confirm.boundingBox())!.x,
    )
    await page.setViewportSize({ width: 469, height: 669 })
    await expect(page.locator('html')).toHaveAttribute('data-sl-window-side', 'left')
    await expect.poll(center).toBe(48)
    expect((await input.boundingBox())!.x).toBeGreaterThan(
      (await confirm.boundingBox())!.x + (await confirm.boundingBox())!.width,
    )
  })
})

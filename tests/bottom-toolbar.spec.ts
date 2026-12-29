import { expect, openRuntime, phone, test } from './ui-fixtures'
import type { Page } from '@playwright/test'
import type { View, UiEvent } from '@sloy/ui'

type UI = typeof import('@sloy/ui')
const size = { width: 402, height: 874 }
test.use({ ...phone, viewport: size, screen: size, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)
test.beforeEach(async ({ page }) => {
  await page.addStyleTag({ url: './themes.css' })
})
async function setup(page: Page) {
  return page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const log: UiEvent<string>[] = []
    const host = ui.createScene<string>(document.querySelector('main')!, event => log.push(event))
    const icon = (label: string): View<string> => ({
      kind: 'iconButton',
      label,
      symbol: { icon: 'plus' },
      on: label,
    })
    const draw = (
      type: 'dots' | 'leading' | 'trailing' | 'search' | 'buttons' | 'tablet' | 'empty',
      value = '',
      rtl = false,
      disabled = false,
    ) => {
      const leading: View<string>[] = [],
        center: View<string>[] = [],
        trailing: View<string>[] = []
      if (type === 'dots') {
        leading.push(icon('A'))
        center.push({ kind: 'pageControl', label: 'Page', value: 1, pages: 3, on: 'page' })
        trailing.push(icon('B'))
      } else if (type === 'buttons' || type === 'tablet') {
        leading.push(icon('A'), icon('B'))
        trailing.push(icon('E'), icon('F'))
        if (type === 'tablet') center.push(icon('C'), icon('D'))
      } else if (type !== 'empty') {
        if (type === 'leading') leading.push(icon('A'))
        center.push({
          kind: 'searchField',
          label: 'Query',
          value,
          on: 'query',
          submit: 'go',
          accessory: ['Filter', { icon: 'filter' }, 'filter'],
        })
        if (type === 'trailing') trailing.push(icon('B'))
      }
      document.documentElement.dir = rtl ? 'rtl' : 'ltr'
      const base: View<string> = { kind: 'bottomToolbar', label: 'Tools', leading, center, trailing }
      const bottomBar: View<string> | undefined =
        type === 'empty' ? undefined : disabled ? { kind: 'styled', style: { disabled }, body: base } : base
      host.update({
        kind: 'themed',
        theme: { name: 'hig' },
        base: { kind: 'page', title: 'Page', body: { kind: 'text', text: 'Top' }, bottomBar },
      })
    }
    draw('dots')
    return { draw, log }
  }, './index.js')
}
test('phone bottom toolbar fits the six search, page indicator and action arrangements', async ({
  page,
}) => {
  const model = await setup(page)
  const bar = page.getByRole('toolbar', { name: 'Tools' })
  for (const [kind, focus, expected] of [
    [
      'dots',
      false,
      [
        [28, 48],
        [157, 88],
        [326, 48],
      ],
    ],
    [
      'trailing',
      true,
      [
        [28, 286],
        [326, 48],
      ],
    ],
    [
      'leading',
      false,
      [
        [28, 48],
        [88, 286],
      ],
    ],
    [
      'trailing',
      false,
      [
        [28, 286],
        [326, 48],
      ],
    ],
    ['search', false, [[28, 346]]],
    [
      'buttons',
      false,
      [
        [28, 108],
        [266, 108],
      ],
    ],
  ] as const) {
    await model.evaluate((m, k) => m.draw(k), kind)
    if (focus) await page.getByRole('searchbox').tap()
    const actual = await bar.locator('.sl-row:not(:empty)').evaluateAll(rows =>
      rows.map(el => {
        const b = el.getBoundingClientRect()
        return [b.x, b.width, b.y, b.height]
      }),
    )
    expect(actual).toEqual(expected.map(([x, w]) => [x, w, 794, 48]))
    expect((await page.locator('.sl-page-bottom').boundingBox())!.height).toBe(84)
    if (kind === 'dots') {
      const input = bar.getByRole('slider')
      await input.press('ArrowRight')
      expect(await model.evaluate(m => m.log)).toContainEqual({ input: ['page', '2'] })
    }
  }
  await bar.getByRole('button', { name: 'A' }).press('ArrowRight')
  await expect(bar.getByRole('button', { name: 'B' })).toBeFocused()
  await page.keyboard.press('End')
  await expect(bar.getByRole('button', { name: 'F' })).toBeFocused()
  await page.keyboard.press('Enter')
  expect(await model.evaluate(m => m.log)).toContainEqual({ action: 'F' })
})
test('a moving side command preserves a search during IME composition and does not steal arrow keys', async ({
  page,
}) => {
  const model = await setup(page)
  await model.evaluate(m => m.draw('leading', 'abcd'))
  const box = page.getByRole('searchbox')
  await box.focus()
  await box.evaluate(el => {
    const input = el as HTMLInputElement
    input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    input.value = 'abc文字d'
    input.setSelectionRange(3, 5)
  })
  await model.evaluate(m => m.draw('trailing', 'abcd', true))
  await expect(box).toBeFocused()
  await expect(box).toHaveValue('abc文字d')
  await expect(box).toHaveJSProperty('selectionStart', 3)
  await expect(box).toHaveJSProperty('selectionEnd', 5)
  expect((await page.getByRole('button', { name: 'B', exact: true }).boundingBox())!.x).toBe(28)
  await box.evaluate(el => {
    el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await box.press('ArrowLeft')
  await expect(box).toBeFocused()
  await box.press('Enter')
  expect(await model.evaluate(m => m.log)).toContainEqual({ action: 'go' })
  await model.evaluate(m => m.draw('buttons', '', true, true))
  await expect(page.getByRole('button').first()).toBeDisabled()
  await model.evaluate(m => m.draw('empty'))
  await expect(page.getByRole('toolbar')).toHaveCount(0)
})
test.describe('tablet', () => {
  const screen = { width: 820, height: 1180 }
  test.use({ screen, viewport: screen })
  test('six commands fit in a centered, 500x58 bar with three groups', async ({ page }) => {
    const model = await setup(page)
    await model.evaluate(m => m.draw('tablet'))
    const bottom = page.locator('.sl-page-bottom')
    expect(await bottom.boundingBox()).toEqual({ x: 160, y: 1122, width: 500, height: 58 })
    const rects = await bottom.getByRole('button').evaluateAll(nodes =>
      nodes.map(el => {
        const b = el.getBoundingClientRect()
        return [b.x, b.width, b.height]
      }),
    )
    expect(rects).toEqual([170, 226, 360, 416, 550, 606].map(x => [x, 44, 44]))
  })
})

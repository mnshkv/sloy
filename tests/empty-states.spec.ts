import { test, expect, phone, openRuntime } from './ui-fixtures'
import type { Page } from '@playwright/test'
import type { EmptyStateStyle, View } from '@sloy/ui'

type UI = typeof import('@sloy/ui')
const size = { width: 402, height: 874 }
test.use({ ...phone, viewport: size, screen: size, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)
test.beforeEach(async ({ page }) => {
  await page.addStyleTag({ url: './themes.css' })
})
async function mount(page: Page) {
  return page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const events: string[] = []
    const main = document.querySelector('main')!
    const host = ui.createScene<string>(main, e => {
      if ('action' in e) events.push(e.action)
    })
    const draw = (
      emptyStateStyle?: EmptyStateStyle,
      mode?: 'disabled' | 'compact' | 'long' | 'passive',
    ) => {
      const long = mode === 'long'
      const body: View<string> = {
        kind: 'styled',
        style: {
          emptyStateStyle,
          theme: { name: 'hig', colors: { accent: [0xff2d55, 0xff375f] } },
          disabled: mode === 'disabled',
        },
        body: {
          kind: 'emptyState',
          title: long ? 'Не удалось загрузить документы из папки' : 'Message',
          detail: long ? 'Проверьте подключение к интернету и попробуйте снова' : 'Description',
          symbol: { icon: 'star' },
          action: mode === 'passive' ? undefined : ['Primary Action', 'add'],
        },
      }
      host.update({
        kind: 'themed',
        theme: { name: 'hig', kitColors: true },
        base: {
          kind: 'page',
          title: long ? 'Документы' : '',
          body: mode === 'compact' ? { kind: 'column', children: [body] } : body,
        },
      })
    }
    draw('largeSymbol')
    const button = main.querySelector('.sl-button')
    return { draw, events, same: () => button === main.querySelector('.sl-button'), dispose: host.dispose }
  }, './index.js')
}

test('the three Empty States use a centered message above a separate bottom action', async ({ page }) => {
  const host = await mount(page)
  for (const [style, y, h] of [
    ['largeSymbol', 399.5, 49],
    ['symbolInCircle', 400, 50],
    ['titleAndSubtitle', 367, 0],
  ] as const) {
    await host.evaluate((host, style) => host.draw(style), style)
    const heading = page.getByRole('heading', { name: 'Message' })
    await expect(heading).toHaveCSS('font-size', '22px')
    await expect(heading).toHaveCSS('font-weight', '590')
    expect((await heading.boundingBox())?.y).toBeCloseTo(y)
    expect((await page.getByText('Description').boundingBox())?.y).toBeCloseTo(y + 26)
    const symbol = page.locator('.sl-status-symbol')
    expect((await symbol.boundingBox())?.height ?? 0).toBe(h)
    if (h) await expect(symbol).toHaveCSS('color', 'rgb(255, 45, 85)')
    expect(await page.getByRole('button', { name: 'Primary Action' }).boundingBox()).toEqual({
      x: 36,
      y: 786,
      width: 330,
      height: 52,
    })
  }
  await host.evaluate(h => h.draw('symbolInCircle', 'disabled'))
  await expect(page.getByRole('button')).toBeDisabled()
  await host.evaluate(h => h.draw('symbolInCircle', 'passive'))
  await expect(page.getByRole('button')).toHaveCount(0)
  await host.evaluate(h => h.draw('symbolInCircle'))
  expect(await host.evaluate(h => h.same())).toBe(true)
  await page.getByRole('button').tap()
  expect(await host.evaluate(h => h.events)).toEqual(['add'])
  await host.evaluate(h => h.draw(undefined, 'compact'))
  await expect(page.locator('.sl-empty-state')).not.toHaveAttribute('data-sl-empty')
  expect((await page.getByRole('button').boundingBox())!.y).toBeLessThan(400)
  await host.evaluate(h => h.dispose())
})

test('large RTL text scrolls as a unit in a short page and the action stays reachable', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 300 })
  const host = await mount(page)
  await page.evaluate(() => {
    document.documentElement.dir = 'rtl'
    document.documentElement.style.fontSize = '24px'
  })
  await host.evaluate(h => h.draw('largeSymbol', 'long'))
  const scroll = page.locator('.sl-page-scroll')
  const area = await scroll.boundingBox()
  expect(
    await scroll.evaluate(el => el.scrollHeight > el.clientHeight && el.scrollWidth === el.clientWidth),
  ).toBe(true)
  const icon = await page.locator('.sl-status-symbol').boundingBox()
  expect(icon!.y).toBeGreaterThanOrEqual(area!.y)
  const button = page.getByRole('button', { name: 'Primary Action' })
  const detail = await page.locator('.sl-empty-state p').boundingBox()
  expect((await button.boundingBox())!.y).toBeGreaterThan(detail!.y + detail!.height)
  await button.tap()
  expect(await host.evaluate(h => h.events)).toEqual(['add'])
  await host.evaluate(h => h.dispose())
})

import { test, expect, phone, openRuntime } from './ui-fixtures'
import type { Page } from '@playwright/test'
import type { View, Theme, ListStyle } from '@sloy/ui'
type UI = typeof import('@sloy/ui')
const size = { width: 402, height: 874 }
test.use({ ...phone, screen: size, viewport: size, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)
test.beforeEach(async ({ page }) => {
  await page.addStyleTag({ url: './themes.css' })
})

async function makeList(page: Page) {
  return page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const root = document.documentElement
    const events: string[] = []
    const host = ui.createScene<string>(document.querySelector('main')!, e => {
      if ('action' in e) events.push(e.action)
    })
    const draw = (
      style: ListStyle = 'insetGrouped',
      indent?: number,
      theme: Theme = { name: 'hig', kitColors: true },
    ) => {
      const tablet = innerWidth >= 720
      root.style.setProperty('--sl-safe', tablet ? '32px' : '62px')
      const first: View<string> = {
        kind: 'actionRow',
        title: 'Title',
        value: 'Detail',
        navigation: true,
        on: 'open',
      }
      const row: View<string> = { ...first, title: 'Next', subtitle: 'Subtitle', on: 'next' }
      const inset: View<string> = {
        kind: 'styled',
        style: { layout: { listRowInsets: indent === undefined ? undefined : [indent, 16] } },
        body: row,
      }
      const fields: View<string> = {
        kind: 'section',
        title: tablet ? 'Header' : '',
        headerAction: tablet ? ['Action', 'action'] : undefined,
        headerStyle: tablet ? 'extraProminent' : undefined,
        children: [first, row, inset],
      }
      const body: View<string> =
        style === 'fullWidth'
          ? {
              kind: 'column',
              children: ['A', 'B'].map(title => ({
                kind: 'section',
                title,
                children: [first, { ...first, title: 'Two' }],
              })),
            }
          : fields
      host.update({
        kind: 'themed',
        theme,
        base: {
          kind: 'page',
          title: 'Title',
          titleDisplayMode: 'large',
          toolbar: [{ label: 'Back', placement: 'navigation', symbol: { icon: 'back' }, on: 'back' }],
          body: { kind: 'styled', style: { listStyle: style }, body },
        },
      })
    }
    draw('insetGrouped', 92)
    return { draw, events: () => events }
  }, './index.js')
}

test('inset table follows the published iPhone and iPad layout and mirrors per-row insets', async ({
  page,
}) => {
  const model = await makeList(page)
  const table = page.locator('.sl-form-body')
  const item = page.getByRole('button', { name: 'Next' }).last()
  expect(await table.boundingBox()).toEqual({ x: 20, y: 183, width: 362, height: 188 })
  expect(await item.boundingBox()).toEqual({ x: 112, y: 303, width: 254, height: 68 })
  await item.tap()
  expect(await model.evaluate(m => m.events())).toEqual(['next'])
  await page.evaluate(() => {
    document.documentElement.dir = 'rtl'
  })
  expect(await item.boundingBox()).toEqual({ x: 36, y: 303, width: 254, height: 68 })
  await page.evaluate(() => {
    document.documentElement.dir = 'ltr'
  })
  await page.setViewportSize({ width: 1208, height: 834 })
  await model.evaluate(s => s.draw('insetGrouped', 92))
  expect(await page.locator('.sl-section-header').boundingBox()).toEqual({
    x: 280,
    y: 144,
    width: 648,
    height: 48,
  })
  expect(await table.boundingBox()).toEqual({ x: 280, y: 202, width: 648, height: 188 })
  expect((await item.boundingBox())!.x).toBe(372)
  await page.setViewportSize({ width: 280, height: 620 })
  await model.evaluate(s => s.draw('insetGrouped', 4096))
  expect(await table.evaluate(n => n.scrollWidth <= n.clientWidth)).toBe(true)
  expect((await item.boundingBox())!.width).toBeGreaterThan(88)
})

test('full width keeps contiguous sections on the panel without changing the toolbar', async ({ page }) => {
  const model = await makeList(page)
  const back = page.getByRole('button', { name: 'Back' })
  const initial = await back.boundingBox()
  await model.evaluate(s => s.draw('fullWidth'))
  await expect(page.locator('.sl-page')).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  expect(await page.getByRole('heading', { name: 'A', exact: true }).boundingBox()).toEqual({
    x: 0,
    y: 193,
    width: 402,
    height: 39,
  })
  expect((await page.getByRole('heading', { name: 'B', exact: true }).boundingBox())!.y).toBe(336)
  expect(await back.boundingBox()).toEqual(initial)
  await expect(page.locator('.sl-form-body').first()).toHaveCSS('border-radius', '0px')
  const scroll = page.locator('.sl-page-scroll')
  expect(await scroll.evaluate(n => n.scrollWidth <= n.clientWidth)).toBe(true)
  await model.evaluate(s => s.draw('grouped'))
  expect((await page.locator('.sl-form-body').boundingBox())!.x).toBe(16)
  await expect(page.locator('.sl-page')).toHaveCSS('background-color', 'rgb(242, 242, 247)')
  await expect(scroll).toHaveCSS('margin-left', '0px')
})

test('separator color follows kit colors, overrides and contrast and inset removal keeps focus', async ({
  page,
}) => {
  const model = await makeList(page)
  const item = page.getByRole('button', { name: 'Next' }).last()
  await item.focus()
  const same = await item.elementHandle()
  await expect(item).toHaveCSS('border-top-color', 'rgb(230, 230, 230)')
  await model.evaluate(s =>
    s.draw('insetGrouped', undefined, {
      name: 'hig',
      kitColors: true,
      colors: { divider: [0xa0b0c0, 0xb0c0d0] },
    }),
  )
  await expect(item).toHaveCSS('border-top-color', 'rgb(160, 176, 192)')
  await expect(item).not.toHaveAttribute('data-sl-row-insets', 'custom')
  expect((await item.boundingBox())!.x).toBe(36)
  expect(await same!.evaluate(n => n === document.activeElement)).toBe(true)
  await model.evaluate(s => s.draw('insetGrouped', 0))
  expect((await item.boundingBox())!.x).toBe(20)
  await expect(item).toHaveCSS('border-top-color', 'rgb(230, 230, 230)')
  await page.emulateMedia({ contrast: 'more' })
  if (await page.evaluate(() => matchMedia('(prefers-contrast: more)').matches)) {
    await expect(item).toHaveCSS('border-top-color', 'rgb(174, 174, 178)')
  }
  await page.emulateMedia({ contrast: 'no-preference' })
  await model.evaluate(s => s.draw('insetGrouped', 16, { name: 'hig' }))
  await expect(item).toHaveCSS('border-top-color', 'rgb(198, 198, 200)')
  await model.evaluate(s => s.draw('plain'))
  await expect(item).toHaveCSS('border-top-width', '0px')
})

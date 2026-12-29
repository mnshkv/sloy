import { test, expect, phone, openRuntime } from './ui-fixtures'
import type { Page } from '@playwright/test'
import type { View, Theme, ListStyle, Page as Screen, Stack } from '@sloy/ui'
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
    const kit: Theme = { name: 'hig', kitColors: true }
    const screen = (style: ListStyle, indent?: number, trailing = 16): Screen<string> => {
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
        style: { layout: { listRowInsets: indent === undefined ? undefined : [indent, trailing] } },
        body: row,
      }
      // Examples/List 130 and 102 use the same twelve rows, with a header on iPad.
      let body: View<string> = {
        kind: 'section',
        title: tablet ? 'Header' : '',
        headerAction: tablet ? ['Action', 'action'] : undefined,
        headerStyle: tablet ? 'extraProminent' : undefined,
        children: [
          { ...first, accessory: { icon: 'star' } },
          row,
          inset,
          { kind: 'actionRow', title: 'Title', value: 'Button', on: 'button' },
          first,
          { kind: 'datePicker', label: 'Title', mode: 'date', value: '2024-06-01', on: 'date' },
          {
            kind: 'datePicker',
            label: 'Title',
            mode: 'datetime-local',
            value: '2024-06-01T09:41',
            on: 'both',
          },
          { kind: 'datePicker', label: 'Title', mode: 'time', value: '09:41', on: 'time' },
          { kind: 'picker', label: 'Title', value: 'one', options: [['one', 'Pop-up']], on: 'pick' },
          {
            kind: 'styled',
            style: { valueLabelHidden: true },
            body: { kind: 'stepper', label: 'Title', value: 1, min: 0, max: 10, on: 'step' },
          },
          { kind: 'switch', label: 'Title', checked: true, on: 'toggle' },
          { kind: 'button', text: 'Action', on: 'action' },
        ],
      }
      if (style === 'fullWidth' && indent !== undefined) {
        body = { kind: 'list', children: [row, row, inset, row, row, row] }
      } else if (style === 'fullWidth') {
        body = {
          kind: 'column',
          children: [3, 1, 3, 2, 2].map((count, i) => ({
            kind: 'section',
            title: 'ABCDE'[i],
            children: Array.from({ length: count }, () => first),
          })),
        }
      }
      return {
        title: 'Title',
        titleDisplayMode: 'large',
        toolbar: [{ label: 'Back', placement: 'navigation', symbol: { icon: 'back' }, on: 'back' }],
        body: { kind: 'styled', style: { listStyle: style }, body },
      }
    }
    const draw = (style: ListStyle = 'insetGrouped', indent?: number, theme = kit) => {
      host.update({ kind: 'themed', theme, base: { kind: 'page', ...screen(style, indent) } })
    }
    const show = (
      place: 'stack' | 'pushed' | 'tabs' | 'split',
      style: ListStyle,
      leading?: number,
      trailing?: number,
    ) => {
      const page = screen(style, leading, trailing)
      const home = { id: 'root', page: screen('insetGrouped', 92) }
      const stack: Stack<string> = {
        kind: 'stack',
        back: 'back',
        pages: place === 'pushed' ? [home, { id: 'detail', page }] : [{ id: 'root', page }],
      }
      host.update({
        kind: 'themed',
        theme: kit,
        base:
          place === 'tabs'
            ? {
                kind: 'tabs',
                selected: 'list',
                items: [{ id: 'list', label: 'List', symbol: 'L', on: 'tab' }],
                content: stack,
              }
            : place === 'split'
              ? {
                  kind: 'split',
                  current: 'detail',
                  showSidebar: false,
                  sidebar: { title: 'Sidebar', body: { kind: 'text', text: 'Sidebar' } },
                  content: home.page,
                  detail: page,
                  back: 'back',
                  dismiss: 'dismiss',
                }
              : stack,
      })
    }
    draw('insetGrouped', 92)
    return { draw, show, events: () => events, swap: host.swapSide }
  }, './index.js')
}

test('inset table follows the published iPhone and iPad layout and mirrors per-row insets', async ({
  page,
}) => {
  const model = await makeList(page)
  const table = page.locator('.sl-form-body')
  const item = page.getByRole('button', { name: 'Next' }).last()
  expect(await table.boundingBox()).toEqual({ x: 20, y: 183, width: 362, height: 656 })
  await expect(table).toHaveCSS('border-radius', '26px')
  expect(
    await table.evaluate(el => Array.from(el.children, n => n.getBoundingClientRect().height)),
  ).toEqual([52, 68, 68, ...Array(9).fill(52)])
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
  await expect(page.locator('html')).toHaveCSS('--sl-width', '1208px')
  await model.evaluate(s => s.draw('insetGrouped', 92))
  expect(await page.locator('.sl-section-header').boundingBox()).toEqual({
    x: 280,
    y: 144,
    width: 648,
    height: 48,
  })
  expect(await table.boundingBox()).toEqual({ x: 280, y: 202, width: 648, height: 656 })
  expect((await item.boundingBox())!.x).toBe(372)
  await page.setViewportSize({ width: 280, height: 620 })
  await expect(page.locator('html')).toHaveCSS('--sl-width', '280px')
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
  expect(
    await page
      .locator('.sl-form-section > h2')
      .evaluateAll(nodes => nodes.map(n => n.getBoundingClientRect().y)),
  ).toEqual([193, 388, 479, 674, 817])
  expect(await back.boundingBox()).toEqual(initial)
  await expect(page.locator('.sl-form-body').first()).toHaveCSS('border-radius', '0px')
  const scroll = page.locator('.sl-page-scroll')
  expect(await scroll.evaluate(n => n.scrollWidth <= n.clientWidth)).toBe(true)
  await model.evaluate(s => s.draw('grouped'))
  expect((await page.locator('.sl-form-body').boundingBox())!.x).toBe(16)
  await expect(page.locator('.sl-page')).toHaveCSS('background-color', 'rgb(242, 242, 247)')
  await expect(scroll).toHaveCSS('margin-left', '0px')
})

test('pushing a full-width index and folding its title preserve the inset route underneath', async ({
  page,
}) => {
  const model = await makeList(page)
  await model.evaluate(m => m.show('stack', 'insetGrouped', 92))
  const home = page.locator('[data-route=root]')
  const table = home.locator('.sl-form-body')
  const box = { x: 20, y: 183, width: 362, height: 656 }
  expect(await table.boundingBox()).toEqual(box)
  const open = table.locator('[data-sl-row-insets]')
  await open.press('Enter')
  await model.evaluate(m => m.show('pushed', 'fullWidth'))
  const detail = page.locator('[data-route=detail]')
  const header = detail.getByRole('heading', { name: 'A', exact: true })
  await expect(home).toHaveJSProperty('inert', true)
  await expect(detail).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  expect(await header.boundingBox()).toEqual({ x: 0, y: 193, width: 402, height: 39 })
  await detail.locator('.sl-page-scroll').evaluate(el => (el.scrollTop = 88))
  await expect(detail.getByRole('toolbar').getByRole('heading')).toHaveText('Title')
  expect((await header.boundingBox())!.y).toBe(193 - 88)
  await detail.getByRole('button', { name: 'Back' }).tap()
  expect(await model.evaluate(m => m.events())).toEqual(['next', 'back'])
  await model.evaluate(m => m.show('stack', 'insetGrouped', 92))
  await expect(detail).toHaveCount(0)
  await expect(open).toBeFocused()
  await expect(home).toHaveCSS('background-color', 'rgb(242, 242, 247)')
  expect(await table.boundingBox()).toEqual(box)
})

test('tab stacks and split panes size lists to the current pane through style and width changes', async ({
  page,
}) => {
  const model = await makeList(page)
  for (const place of ['tabs', 'split'] as const) {
    await page.setViewportSize(size)
    await expect(page.locator('html')).toHaveCSS('--sl-width', '402px')
    await model.evaluate((m, p) => m.show(p, 'fullWidth', 92), place)
    const lane = page.locator(place === 'tabs' ? '.sl-tab-panel .sl-page' : '[data-column=detail]')
    expect(await lane.locator('.sl-form-list').boundingBox()).toEqual({
      x: 0,
      y: 193,
      width: 402,
      height: 408,
    })
    await model.evaluate((m, p) => m.show(p, 'insetGrouped', 92), place)
    const table = lane.locator('.sl-form-body')
    expect(await table.boundingBox()).toEqual({ x: 20, y: 183, width: 362, height: 656 })
    await page.setViewportSize({ width: 1208, height: 834 })
    await expect(page.locator('html')).toHaveCSS('--sl-width', '1208px')
    await model.evaluate((m, p) => m.show(p, 'insetGrouped', 92), place)
    const bounds = (await lane.boundingBox())!
    const start = bounds.x + (place === 'split' ? 1 : 0) // Column divider
    const width = bounds.x + bounds.width - start
    const x = start + (width - 648) / 2
    expect(await lane.locator('.sl-section-header').boundingBox()).toEqual({
      x,
      y: 144,
      width: 648,
      height: 48,
    })
    expect(await table.boundingBox()).toEqual({ x, y: 202, width: 648, height: 656 })
    await model.evaluate((m, p) => m.show(p, 'fullWidth'), place)
    expect(await lane.locator('h2').first().boundingBox()).toMatchObject({ x: start, width })
    await expect(lane).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  }
})

test('narrow custom rows mirror both insets and keep a zero-inset chevron inside the scrollport', async ({
  page,
}) => {
  await page.setViewportSize({ width: 280, height: 620 })
  const model = await makeList(page)
  const row = page.locator('[data-sl-row-insets]')
  const scroll = page.locator('.sl-page-scroll')
  for (const dir of ['ltr', 'rtl']) {
    await page.evaluate(d => (document.documentElement.dir = d), dir)
    await model.evaluate(m => m.show('stack', 'fullWidth', 36, 0))
    expect(await row.boundingBox()).toMatchObject({ x: dir === 'ltr' ? 36 : 0, width: 244 })
    await expect(row).toHaveCSS('border-top-width', '1px')
    expect(await scroll.evaluate(n => n.scrollWidth <= n.clientWidth)).toBe(true)
    await model.evaluate(m => m.show('stack', 'insetGrouped', 4096, 16))
    const box = (await row.boundingBox())!
    expect(box.width).toBeGreaterThan(88)
    expect(dir === 'ltr' ? 280 - box.x - box.width : box.x).toBe(36)
    expect(await scroll.evaluate(n => n.scrollWidth <= n.clientWidth)).toBe(true)
    await row.tap()
  }
  expect(await model.evaluate(m => m.events())).toEqual(['next', 'next'])
})

test.describe('Duo lists', () => {
  test.use({ viewport: { width: 469, height: 669 }, screen: { width: 951, height: 669 } })
  test('the moving clip reaches the free edge and leaves the physical rail tappable in RTL', async ({
    page,
  }) => {
    await page.evaluate(() => Object.defineProperty(window, 'screenX', { value: 0, configurable: true }))
    const model = await makeList(page)
    const scroll = page.locator('.sl-page-scroll')
    await model.evaluate(m => m.draw('fullWidth'))
    expect(await scroll.boundingBox()).toMatchObject({ x: 84, width: 385 })
    await model.evaluate(m => m.show('tabs', 'fullWidth'))
    const html = page.locator('html')
    const clip = page.locator('.sl-motion-clip')
    const bar = page.getByRole('toolbar')
    const back = bar.getByRole('button', { name: 'Back' })
    await expect(page.locator('.sl-motion-body')).toHaveCSS('background-color', 'rgb(255, 255, 255)')
    for (const side of ['left', 'right']) {
      if (side === 'right') await model.evaluate(m => m.swap())
      await expect(html).toHaveAttribute('data-sl-window-side', side)
      for (const dir of ['ltr', 'rtl']) {
        await html.evaluate((el, d) => el.setAttribute('dir', d), dir)
        const bounds = { x: side === 'left' ? 84 : 0, width: 385 }
        expect(await clip.boundingBox()).toMatchObject(bounds)
        expect(await scroll.boundingBox()).toMatchObject(bounds)
        const header = page.getByRole('heading', { name: 'A', exact: true })
        expect(await header.boundingBox()).toMatchObject(bounds)
        expect(
          await header.evaluate(el => {
            const r = el.getBoundingClientRect()
            return [r.left + 1, r.right - 1].every(x => el.contains(document.elementFromPoint(x, r.y + 12)))
          }),
        ).toBe(true)
        expect(await bar.boundingBox()).toMatchObject({ x: side === 'left' ? 24 : 397, width: 48 })
        await back.tap()
      }
    }
    expect(await model.evaluate(m => m.events())).toEqual(Array(4).fill('back'))
    await page.setViewportSize({ width: 385, height: 669 })
    await expect(html).toHaveAttribute('data-sl-side-bar', 'reserved')
    expect(await clip.boundingBox()).toMatchObject({ x: 0, width: 325 })
    expect(await scroll.boundingBox()).toMatchObject({ x: 0, width: 325 })
  })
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

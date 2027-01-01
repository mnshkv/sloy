import type { Locator, Page } from '@playwright/test'
import type {
  Page as ContentPage,
  SidebarSplit,
  Split,
  Tabs,
  Theme,
  TitleDisplayMode,
  UiEvent,
  View,
} from '@sloy/ui'
import { action, duo, expect, openRuntime, samplePixels, test } from './ui-fixtures'

type UI = typeof import('@sloy/ui')
const phone = { width: 412, height: 892 }
test.use({ viewport: phone, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)
test.beforeEach(async ({ page }) => {
  await page.addStyleTag({ url: './themes.css' })
})

type Options = {
  count?: number
  rtl?: boolean
  long?: boolean
  badge?: string
  custom?: boolean
  theme?: 'material3' | 'hig'
  colors?: Theme['colors']
}

async function navigation(page: Page, splitAt = 640) {
  return page.evaluateHandle(async splitAt => {
    const entry = './index.js'
    const { createScene }: UI = await import(entry)
    const root = document.querySelector('main')!
    const names = ['Home', 'Profile', 'Library', 'Albums', 'List', 'Setup']
    const log: number[] = []
    let selected = 0
    let options: Options = {}
    const host = createScene<number>(
      root,
      event => {
        if (!('action' in event)) return
        log.push(event.action)
        if (event.action < names.length) {
          selected = event.action
          draw(options)
        }
      },
      { splitAt },
    )
    function draw(next: Options) {
      options = next
      const { count = 3, rtl, long, custom, theme = 'material3' } = next
      document.documentElement.dir = rtl ? 'rtl' : 'ltr'
      const base: Tabs<number> = {
        kind: 'tabs',
        selected: String(selected),
        label: 'Destinations',
        items: Array.from({ length: count }, (_, i) => ({
          id: String(i),
          on: i,
          label: long ? 'Очень длинное название ' + i : names[i],
          symbol: { icon: 'home' },
          badge: i === 1 ? (next.badge ?? '2') : i === 2 ? 'Unread' : undefined,
          dot: i === 2,
          role: i === count - 1 ? 'search' : undefined,
        })),
        bottomBar: custom ? { labels: true, buttonSize: 56, iconSize: 20, padding: 10 } : undefined,
        content: {
          kind: 'page',
          title: names[selected],
          titleDisplayMode: 'inlineLeading',
          toolbar: [{ placement: 'navigation', label: 'Back', symbol: { icon: 'back' }, on: 10 }],
          body: { kind: 'field', label: 'Draft', value: 'work', on: 11 },
        },
      }
      host.update({ kind: 'themed', theme: { name: theme, colors: next.colors }, base })
    }
    draw({})
    return { draw, log, swap: host.swapSide }
  }, splitAt)
}

async function boxes(items: Locator) {
  return items.evaluateAll(nodes =>
    nodes.map(node => {
      const { x, y, width, height } = node.getBoundingClientRect()
      return [x, y, width, height].map(Math.round)
    }),
  )
}

test('vertical items keep a 56 × 32 indicator, a separate label and spoken badges', async ({ page }) => {
  const app = await navigation(page)
  const bar = page.getByRole('tablist', { name: 'Destinations' })
  const tabs = bar.getByRole('tab')
  await expect(bar).toHaveAttribute('aria-orientation', 'horizontal')
  await expect(bar).toHaveCSS('background-color', 'rgb(243, 237, 247)')
  expect(await boxes(bar)).toEqual([[0, 828, 412, 64]])
  expect(await boxes(tabs)).toEqual([0, 137, 275].map(x => [x, 828, 137, 64]))
  const active = tabs.first()
  const label = active.locator('.sl-tab-label')
  const indicator = active.locator('.sl-tab-symbol')
  await expect(indicator).toHaveCSS('border-radius', '16px')
  expect(await boxes(indicator)).toEqual([[41, 834, 56, 32]])
  expect(await boxes(indicator.locator('svg'))).toEqual([[57, 838, 24, 24]])
  expect(await boxes(label)).toEqual([[0, 870, 137, 16]])
  await expect(label).toHaveCSS('font-size', '12px')
  await expect(label).toHaveCSS('font-weight', '500')
  await expect(label).toHaveCSS('letter-spacing', '0.5px')
  await expect(label).toHaveCSS('color', 'rgb(98, 91, 113)')
  await expect(tabs.nth(1)).toHaveAccessibleName('Profile, 2')
  await expect(tabs.last()).toHaveAccessibleName('Library, Unread')
  expect(await boxes(bar.locator('.sl-tab-badge:not([hidden])'))).toEqual([
    [206, 836, 16, 16],
    [349, 838, 6, 6],
  ])
  // The count and dot keep the kit offset from the rounded indicator.
  const badgeOffsets = await tabs.evaluateAll(nodes =>
    [1, 2].map(index => {
      const tab = nodes[index]
      const symbol = tab.querySelector('.sl-tab-symbol')!.getBoundingClientRect()
      const badge = tab.querySelector('.sl-tab-badge')!.getBoundingClientRect()
      const round = (value: number) => Math.round(value * 100) / 100
      return [round(badge.left - symbol.left), round(badge.top - symbol.top)]
    }),
  )
  expect(badgeOffsets).toEqual([
    [28, 2],
    [34, 4],
  ])
  await tabs.nth(1).click({ position: { x: 3, y: 61 } })
  await expect(page.getByRole('tabpanel')).toHaveAccessibleName('Profile, 2')
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true')
  await expect(tabs.nth(1).locator('.sl-tab-label')).toHaveCSS('color', 'rgb(74, 68, 89)')
  await expect(label).toHaveCSS('color', 'rgb(73, 69, 79)')
  await expect(tabs.last()).toHaveJSProperty('tabIndex', -1)
  await tabs.nth(1).press('ArrowRight')
  await expect(tabs.last()).toBeFocused()
  await expect(tabs.last()).toHaveCSS('outline-style', 'solid')
  await expect(tabs.last()).toHaveJSProperty('tabIndex', 0)
  expect(await app.evaluate(m => m.log)).toEqual([1, 2])
})

test('long counts stay within the item and retain the full spoken value', async ({ page }) => {
  const host = await navigation(page, 800)
  const tab = page.getByRole('tab', { name: 'Profile, 123456789' })
  const badge = tab.locator('.sl-tab-badge')
  for (const width of [412, 741, 1024, 600]) {
    await page.setViewportSize({ width, height: 800 })
    // The viewport observer applies the new scene width on the next frame.
    await expect(page.locator('html')).toHaveCSS('--sl-width', width + 'px')
    const scaled = width === 600
    if (scaled) await page.evaluate(() => (document.documentElement.style.fontSize = '24px'))
    for (const rtl of [false, true]) {
      await host.evaluate((m, data) => m.draw(data), { rtl, count: scaled ? 6 : 3, badge: '123456789' })
      await expect(badge).toHaveCSS('width', scaled ? '44px' : '34px')
      await expect(badge).toHaveCSS('overflow', 'hidden')
      const { bounds, count, label } = await tab.evaluate(button => {
        const rect = (element: Element) => {
          const { x, width } = element.getBoundingClientRect()
          return { x, width }
        }
        return {
          bounds: rect(button),
          count: rect(button.querySelector('.sl-tab-badge')!),
          label: rect(button.querySelector('.sl-tab-label')!),
        }
      })
      expect(count.x).toBeGreaterThanOrEqual(bounds.x)
      expect(count.x + count.width).toBeLessThanOrEqual(bounds.x + bounds.width)
      if (width === 741 || scaled) {
        const gap = rtl ? count.x - label.x - label.width : label.x - count.x - count.width
        expect(gap).toBeCloseTo(0)
      }
    }
  }
})

// Sample the painted state at a point inside the pill but outside the glyph.
// A group opacity or a full-width press background would change the outer pixel.
async function checkLayer(item: Locator, expected: number[], drawer = false) {
  const colors = drawer
    ? await samplePixels(item, [8, 28])
    : await samplePixels(item, [4, 22], [Math.floor((await item.boundingBox())!.width / 2) - 20, 22])
  if (!drawer) expect(colors[0]).toEqual([243, 237, 247])
  expect(colors.at(-1)).toEqual(expected)
}

test('hover, press and keyboard focus composite only the navigation state layer', async ({ page }) => {
  await navigation(page)
  const tabs = page.getByRole('tab')
  const home = tabs.first()
  await checkLayer(home, [232, 222, 248])
  await home.hover()
  await checkLayer(home, [219, 210, 235])
  await page.mouse.down()
  await checkLayer(home, [216, 207, 232])
  await page.mouse.up()
  await tabs.nth(1).hover()
  await checkLayer(tabs.nth(1), [226, 220, 230])
  await page.mouse.down()
  await checkLayer(tabs.nth(1), [222, 216, 226])
  await page.mouse.up()
  await page.mouse.move(0, 0)
  await tabs.nth(1).press('Home')
  await expect(home).toBeFocused()
  await checkLayer(home, [216, 207, 232])
})

test('horizontal items share one 40px pill with their label and mirror the badge in RTL', async ({
  page,
}) => {
  await page.setViewportSize({ width: 741, height: 620 })
  // Keep the real bottom dock through the portrait tablet width of the kit.
  const host = await navigation(page, 800)
  const bar = page.getByRole('tablist')
  const tabs = bar.getByRole('tab')
  for (const count of [3, 4, 5, 6]) {
    await host.evaluate((m, count) => m.draw({ count }), count)
    const inset = (7 - count) * 40
    const width = (741 - 2 * inset) / count
    const bounds = await tabs.evaluateAll(nodes => nodes.map(n => n.getBoundingClientRect().toJSON()))
    expect(bounds).toHaveLength(count)
    for (const [i, b] of bounds.entries()) {
      expect(b.width).toBeCloseTo(width, 1)
      expect(b.x).toBeCloseTo(inset + i * width, 1)
      expect(b.height).toBe(64)
    }
  }
  for (const rtl of [false, true]) {
    await host.evaluate((m, rtl) => m.draw({ count: 4, rtl }), rtl)
    const metrics = await tabs.evaluateAll(nodes =>
      nodes.map(t => {
        const item = t.getBoundingClientRect()
        const icon = t.querySelector('.sl-icon')!.getBoundingClientRect()
        const label = t.querySelector('.sl-tab-label')!.getBoundingClientRect()
        const badge = t.querySelector('.sl-tab-badge')!.getBoundingClientRect()
        const pill = getComputedStyle(t, '::before')
        const rtl = t.matches(':dir(rtl)')
        return {
          pill: [Math.round(parseFloat(pill.width) - label.width), pill.height, pill.borderRadius],
          color: pill.backgroundColor,
          glyph: [icon.width, icon.height, icon.y - item.y],
          gap: Math.round(rtl ? icon.left - label.right : label.left - icon.right),
          badge: badge.width
            ? [Math.round(rtl ? icon.right - badge.right : badge.left - icon.left), badge.y - item.y]
            : null,
        }
      }),
    )
    for (const row of metrics) {
      expect(row.pill).toEqual([60, '40px', '20px'])
      expect(row.glyph).toEqual([24, 24, 20])
      expect(row.gap).toBe(4)
    }
    expect(metrics[0].color).toBe('rgb(232, 222, 248)')
    expect(metrics[1].color).toBe('rgba(0, 0, 0, 0)')
    expect(metrics[1].badge).toEqual([12, 18])
    expect(metrics[2].badge).toEqual([18, 20])
  }
  await tabs.first().press('ArrowLeft')
  await expect(tabs.nth(1)).toBeFocused()
  await expect(page.getByRole('tabpanel')).toHaveAccessibleName('Profile, 2')
  const retained = await tabs.nth(1).elementHandle()
  await page.setViewportSize(phone)
  await expect(tabs.nth(1).locator('.sl-tab-symbol')).toHaveCSS('width', '56px')
  expect(await retained!.evaluate(el => document.activeElement === el)).toBe(true)
})

test('a narrow RTL bar respects the safe area, text scaling and app-defined tabs', async ({ page }) => {
  await page.setViewportSize({ width: 280, height: 590 })
  const host = await navigation(page)
  await host.evaluate(m => m.draw({ rtl: true, count: 5, long: true }))
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '24px'
    document.querySelector('main')!.style.setProperty('--sl-bottom', '22px')
  })
  const bar = page.getByRole('tablist')
  const tabs = bar.getByRole('tab')
  await expect(bar).toHaveCSS('height', '118px')
  await expect(page.getByRole('tabpanel')).toHaveCSS('height', '472px')
  expect(await boxes(tabs)).toEqual([224, 168, 112, 56, 0].map(x => [x, 472, 56, 96]))
  expect(
    await bar.evaluate(el => el.scrollWidth === el.clientWidth && el.scrollHeight === el.clientHeight),
  ).toBe(true)
  expect(
    await tabs
      .locator('.sl-tab-label')
      .evaluateAll(labels => labels.every(el => el.scrollWidth > el.clientWidth)),
  ).toBe(true)
  await tabs.first().press('ArrowLeft')
  await expect(page.getByRole('tabpanel')).toHaveAccessibleName('Очень длинное название 1, 2')
  await host.evaluate(m => m.draw({ rtl: true, custom: true }))
  await expect(tabs.nth(1)).toBeFocused()
  await expect(tabs.nth(1).locator('.sl-tab-symbol')).toHaveCSS('width', '20px')
  await expect(tabs.last().locator('[data-dot]')).toHaveCSS('width', '8px')
  await expect(bar).toHaveCSS('padding-bottom', '22px')
})

test('the leading rail centers 96px targets, mirrors with the panel and scrolls when short', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 800 })
  const app = await navigation(page)
  const bar = page.getByRole('tablist')
  const tabs = bar.getByRole('tab')
  const panel = page.getByRole('tabpanel')
  await expect(bar).toHaveAttribute('aria-orientation', 'vertical')
  for (const rtl of [false, true]) {
    await app.evaluate((m, rtl) => m.draw({ rtl }), rtl)
    const x = rtl ? 928 : 0
    expect(await boxes(bar)).toEqual([[x, 0, 96, 800]])
    expect(await boxes(panel)).toEqual([[rtl ? 0 : 96, 0, 928, 800]])
    expect(await boxes(tabs)).toEqual([300, 368, 436].map(y => [x, y, 96, 64]))
    expect(await boxes(tabs.first().locator('.sl-tab-symbol'))).toEqual([[x + 20, 306, 56, 32]])
  }
  await app.evaluate(m => m.draw({ count: 6, rtl: true }))
  await page.setViewportSize({ width: 820, height: 320 })
  await expect(tabs.first()).toBeInViewport({ ratio: 1 })
  await tabs.first().press('ArrowUp')
  await expect(tabs.last()).toBeFocused()
  await expect(panel).toHaveAccessibleName('Setup')
  await expect(tabs.last()).toBeInViewport({ ratio: 1 })
  await tabs.last().press('Home')
  await expect(tabs.first()).toBeInViewport({ ratio: 1 })
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true')
})

test.describe('physical Duo strip', () => {
  test.use({ ...duo, viewport: { width: 469, height: 669 }, screen: { width: 951, height: 669 } })
  test('Material tabs stay on the outer edge and clear the page toolbar in either writing direction', async ({
    page,
  }) => {
    await page.evaluate(() => Object.defineProperty(window, 'screenX', { value: 0, configurable: true }))
    const host = await navigation(page)
    const bar = page.getByRole('tablist')
    const back = action(page, 'Back')
    for (const left of [true, false]) {
      if (!left) await host.evaluate(m => m.swap())
      await expect(page.locator('html')).toHaveAttribute('data-sl-window-side', left ? 'left' : 'right')
      for (const rtl of [false, true]) {
        await host.evaluate((m, rtl) => m.draw({ count: 5, rtl }), rtl)
        const x = left ? 24 : 397
        expect(await boxes(bar)).toEqual([[x, 405, 48, 240]])
        expect(await boxes(back)).toEqual([[x, left ? 24 : 124, 48, 48]])
        await expect(bar.locator('.sl-tab-label').first()).toBeHidden()
        const toolbar = (await page.getByRole('toolbar').boundingBox())!
        expect(toolbar.y + toolbar.height).toBeLessThanOrEqual(395)
      }
    }
    await page.getByRole('tab', { name: 'Library, Unread' }).tap()
    await expect(page.getByRole('tabpanel')).toHaveAccessibleName('Library, Unread')
    expect(await host.evaluate(m => m.log)).toEqual([2])
  })
})

test('theme changes keep the selected tab, panel and focus while repainting the label and indicator', async ({
  page,
}) => {
  const app = await navigation(page)
  const selected = page.getByRole('tab', { selected: true })
  const bar = page.getByRole('tablist')
  const title = page.getByRole('heading')
  const label = selected.locator('.sl-tab-label')
  const symbol = selected.locator('.sl-tab-symbol')
  const node = await selected.elementHandle()
  const panel = await page.getByRole('tabpanel').elementHandle()
  await selected.focus()
  await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'))
  await expect(label).toHaveCSS('color', 'rgb(204, 194, 220)')
  await expect(symbol).toHaveCSS('background-color', 'rgb(74, 68, 88)')
  await page.emulateMedia({ contrast: 'more' })
  await expect(label).toHaveCSS('color', 'rgb(255, 249, 255)')
  await page.evaluate(() => (document.documentElement.dataset.theme = 'light'))
  await expect(label).toHaveCSS('color', 'rgb(39, 23, 78)')
  await app.evaluate(m => m.draw({ theme: 'hig' }))
  await expect(bar).toHaveCSS('height', '62px')
  await expect(bar.locator('.sl-tab-cluster')).toHaveCount(1)
  await app.evaluate(m => m.draw({ theme: 'material3' }))
  await expect(bar.locator('.sl-tab-cluster')).toHaveCount(0)
  await expect(bar).toHaveCSS('height', '64px')
  await expect(title).toHaveCSS('font-size', '22px')
  await expect(selected).toBeFocused()
  expect(await node!.evaluate(el => el === document.activeElement)).toBe(true)
  expect(await panel!.evaluate(el => el === document.querySelector('[role=tabpanel]:not([hidden])'))).toBe(
    true,
  )
  await page.emulateMedia({ contrast: 'no-preference' })
  await expect(label).toHaveCSS('color', 'rgb(98, 91, 113)')
  expect(await app.evaluate(m => m.log)).toEqual([])
  await app.evaluate(m => m.draw({ colors: { secondaryContainer: [0x121212, 0xffffff] } }))
  await selected.press('ArrowRight')
  await expect(symbol).toHaveCSS('background-color', 'rgb(18, 18, 18)')
  await expect(symbol).toHaveCSS('color', 'rgb(255, 255, 255)')
  await expect(label).toHaveCSS('color', 'rgb(74, 68, 89)')
  await page.emulateMedia({ contrast: 'more' })
  await expect(label).toHaveCSS('color', 'rgb(39, 23, 78)')
})

type BarOptions = {
  mode?: TitleDisplayMode
  subtitle?: string
  rtl?: boolean
  disabled?: boolean
  bottom?: 'docked' | 'floating'
  commands?: number
}

async function appBar(page: Page) {
  return page.evaluateHandle(async entry => {
    const { createScene }: UI = await import(entry)
    const log: string[] = []
    const host = createScene<string>(document.querySelector('main')!, event => {
      if ('action' in event) log.push(event.action)
    })
    const icon = (label: string): View<string> => ({
      kind: 'iconButton',
      symbol: { icon: 'plus' },
      label,
      on: label,
    })
    const tools: View<string> = {
      kind: 'bottomToolbar',
      label: 'Tools',
      leading: [icon('Start')],
      center: [icon('Middle')],
      trailing: [icon('End')],
    }
    function draw({
      mode = 'inlineLeading',
      subtitle,
      rtl,
      disabled,
      bottom,
      commands = 1,
    }: BarOptions = {}) {
      document.documentElement.dir = rtl ? 'rtl' : 'ltr'
      host.update({
        kind: 'themed',
        theme: { name: 'material3' },
        base: {
          kind: 'page',
          title: 'Headline',
          titleDisplayMode: mode,
          subtitle,
          toolbar: commands
            ? [
                { placement: 'navigation', label: 'Back', on: 'back', symbol: { icon: 'back' } },
                ...Array.from({ length: commands }, (_, i) => ({
                  placement: 'primary' as const,
                  label: 'Action ' + i,
                  on: 'action' + i,
                  disabled,
                  symbol: { icon: 'star' as const },
                })),
              ]
            : undefined,
          body:
            bottom === 'floating'
              ? tools
              : {
                  kind: 'column',
                  children: Array.from({ length: 40 }, (_, i) => ({ kind: 'text', text: 'Row ' + i })),
                },
          bottomBar: bottom === 'docked' ? tools : undefined,
        },
      })
    }
    draw()
    return { draw, log }
  }, './index.js')
}

test('small app bars lay out the title, supporting text and 48px controls without shifting the center', async ({
  page,
}) => {
  const model = await appBar(page)
  const title = page.getByRole('heading', { name: 'Headline' })
  const bar = page.getByRole('toolbar', { name: 'Headline' })
  const back = action(bar, 'Back')
  const next = action(bar, 'Action 0')
  expect(await boxes(bar)).toEqual([[0, 0, 412, 64]])
  expect(await boxes(title)).toEqual([[56, 18, 300, 28]])
  expect(await boxes(bar.getByRole('button'))).toEqual([
    [4, 8, 48, 48],
    [360, 8, 48, 48],
  ])
  expect(await boxes(bar.locator('.sl-icon'))).toEqual([
    [16, 20, 24, 24],
    [372, 20, 24, 24],
  ])
  await expect(title).toHaveCSS('font-size', '22px')
  await expect(title).toHaveCSS('font-weight', '400')
  await expect(back).toHaveCSS('color', 'rgb(29, 27, 32)')
  await expect(next).toHaveCSS('color', 'rgb(73, 69, 79)')
  await expect(bar).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(back.locator('..')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await next.hover()
  await page.mouse.down()
  await expect(next).toHaveCSS('transform', 'none')
  await expect(next).toHaveCSS('border-radius', '12px')
  await expect(next).toHaveCSS('border-top-width', '4px')
  await page.mouse.up()
  expect(await model.evaluate(m => m.log)).toEqual(['action0'])
  await model.evaluate(m =>
    m.draw({ mode: 'inline', commands: 2, rtl: true, subtitle: 'Details', disabled: true }),
  )
  await expect(next).toBeDisabled()
  await expect(next).toHaveCSS('opacity', '0.38')
  await expect(title).toHaveAccessibleDescription('Details')
  await expect(title).toHaveCSS('text-align', 'center')
  expect(await boxes(title.locator('.sl-page-name'))).toEqual([[104, 10, 204, 28]])
  expect(await boxes(title.locator('.sl-page-subtitle'))).toEqual([[104, 38, 204, 16]])
  await expect(title.locator('.sl-page-subtitle')).toHaveCSS('letter-spacing', '0.5px')
  expect(await boxes(back)).toEqual([[360, 8, 48, 48]])
  await model.evaluate(m => m.draw({ mode: 'inlineLeading', commands: 0 }))
  expect(await boxes(title.locator('.sl-page-name'))).toEqual([[16, 18, 380, 28]])
  await model.evaluate(m => m.draw({ mode: 'inlineLarge', subtitle: 'Details' }))
  await expect(title).toHaveCSS('font-size', '28px')
  await expect(title).toHaveCSS('line-height', '36px')
  await expect(title.locator('.sl-page-subtitle')).toHaveCSS('line-height', '20px')
})

test('a crowded RTL app bar keeps the top inset and restores focus after overflow', async ({ page }) => {
  const wide = { width: 600, height: 720 }
  await page.setViewportSize(wide)
  const app = await appBar(page)
  await page.locator('main').evaluate(el => el.style.setProperty('--sl-safe', '30px'))
  await app.evaluate(m => m.draw({ commands: 5, rtl: true, subtitle: 'Supporting' }))
  const bar = page.getByRole('toolbar')
  const first = action(bar, 'Action 0')
  const more = action(bar, 'Ещё')
  await first.focus()
  await page.setViewportSize({ ...wide, width: 280 })
  await expect(more).toBeFocused()
  expect(await boxes(bar)).toEqual([[0, 30, 280, 64]])
  expect(await boxes(action(bar, 'Back'))).toEqual([[228, 38, 48, 48]])
  expect(await boxes(more)).toEqual([[4, 38, 48, 48]])
  await expect(bar.getByRole('heading')).toHaveAccessibleDescription('Supporting')
  expect(await bar.evaluate(el => el.scrollWidth === el.clientWidth)).toBe(true)
  await page.setViewportSize(wide)
  await expect(first).toBeFocused()
  await expect(more).toBeHidden()
  expect(await app.evaluate(m => m.log)).toEqual([])
})

test('large app bars fold into a single accessible heading, and restore the flat surface at the start', async ({
  page,
}) => {
  const model = await appBar(page)
  const bar = page.getByRole('toolbar')
  const scroll = page.locator('.sl-page-scroll')
  const title = page.getByRole('heading')
  const node = await title.elementHandle()
  const top = async (y: number) => scroll.evaluate((el, y) => (el.scrollTop = y), y)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await top(1)
  await expect(bar).toHaveCSS('background-color', 'rgb(243, 237, 247)')
  await top(0)
  await expect(bar).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await model.evaluate(m => m.draw({ mode: 'large' }))
  expect(await boxes(title.locator('.sl-page-name'))).toEqual([[16, 64, 380, 44]])
  expect((await page.locator('.sl-page-body').boundingBox())!.y).toBe(124)
  await expect(title).toHaveCSS('font-size', '36px')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await top(280)
  await expect(bar.getByRole('heading')).toHaveCount(1)
  await expect(bar).toHaveCSS('background-color', 'rgb(243, 237, 247)')
  await expect(title).toHaveCSS('line-height', '28px')
  await expect(title).toHaveCount(1)
  expect(await node!.evaluate(el => document.querySelector('h1') === el)).toBe(true)
  await top(0)
  await expect(scroll.getByRole('heading')).toHaveCount(1)
  await expect(bar).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await model.evaluate(m => m.draw({ mode: 'large', subtitle: 'Supporting' }))
  const subtitle = title.locator('.sl-page-subtitle')
  expect(await boxes(subtitle)).toEqual([[16, 116, 380, 24]])
  await expect(subtitle).toHaveCSS('font-size', '16px')
  await expect(subtitle).toHaveCSS('letter-spacing', '0.15px')
  await expect(title).toHaveAccessibleDescription('Supporting')
})

test('docked and floating toolbars keep separate slots, accessible buttons and the bottom safe area', async ({
  page,
}) => {
  const model = await appBar(page)
  const tools = page.getByRole('toolbar', { name: 'Tools' })
  await model.evaluate(m => m.draw({ bottom: 'docked' }))
  await page.locator('main').evaluate(el => el.style.setProperty('--sl-bottom', '20px'))
  await expect(tools).toHaveCSS('background-color', 'rgb(243, 237, 247)')
  await expect(action(tools, 'Start')).toHaveCSS('color', 'rgb(73, 69, 79)')
  expect(await boxes(tools)).toEqual([[0, 808, 412, 64]])
  expect(await boxes(tools.getByRole('button'))).toEqual([28, 182, 336].map(x => [x, 816, 48, 48]))
  expect(await boxes(tools.locator('.sl-icon'))).toEqual([40, 194, 348].map(x => [x, 828, 24, 24]))
  const scroll = (await page.locator('.sl-page-scroll').boundingBox())!
  expect(scroll.y + scroll.height).toBe(808)
  await model.evaluate(m => m.draw({ bottom: 'docked', rtl: true }))
  await expect(tools).toHaveAttribute('aria-orientation', 'horizontal')
  expect(await boxes(tools.getByRole('button'))).toEqual([336, 182, 28].map(x => [x, 816, 48, 48]))
  await action(tools, 'Start').press('ArrowLeft')
  await expect(action(tools, 'Middle')).toBeFocused()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  expect(await model.evaluate(m => m.log)).toEqual(['End'])
  await model.evaluate(m => m.draw({ bottom: 'floating' }))
  await expect(tools).toHaveCSS('width', '168px')
  await expect(tools).toHaveCSS('height', '64px')
  await expect(tools).toHaveCSS('border-radius', '32px')
  await expect(tools).toHaveCSS('gap', '4px')
})

type DrawerOptions = {
  rtl?: boolean
  style?: ContentPage<string>['sidebarStyle'] | null
  triple?: boolean
  sidebarWidth?: number
  showDetail?: boolean
  theme?: Theme
  branch?: boolean
  selected?: string
}

async function navigationDrawer(page: Page) {
  await page.setViewportSize({ width: 1120, height: 754 })
  return page.evaluateHandle(async entry => {
    const { createScene }: UI = await import(entry)
    const log: UiEvent<string>[] = []
    const host = createScene<string>(document.querySelector('main')!, e => log.push(e), {
      externalBack: true,
    })
    function draw({
      rtl,
      style = 'standard',
      triple,
      sidebarWidth,
      showDetail = true,
      theme = { name: 'material3' },
      branch,
      selected = 'Inbox',
    }: DrawerOptions = {}) {
      document.documentElement.dir = rtl ? 'rtl' : 'ltr'
      const row = (title: string, value?: string): View<string> => ({
        kind: 'sidebarRow',
        title,
        value,
        symbol: title === 'Drafts' ? undefined : { icon: 'star' },
        selected: title === selected,
        on: title,
        disclosure:
          title === 'Archive' && branch !== undefined ? ['Archive folders', branch, 'folders'] : undefined,
      })
      const divider: View<string> = { kind: 'divider', axis: 'horizontal' }
      const sidebar: ContentPage<string> = {
        title: 'Mail',
        sidebarStyle: style ?? undefined,
        body: {
          kind: 'column',
          children: [
            row('Inbox', '24'),
            row('Drafts'),
            row('Sent'),
            row('Archive'),
            divider,
            { kind: 'heading', text: 'Labels' },
            row('Travel'),
            row('Friends'),
            row('Work'),
            divider,
            { kind: 'heading', text: 'More' },
            row('Trash'),
            row('Spam'),
            row('Settings'),
          ],
        },
      }
      const detail: ContentPage<string> = {
        title: 'Message',
        body: { kind: 'field', label: 'Draft', value: 'Unsent', on: 'edit' },
      }
      const base: Split<string> | SidebarSplit<string> = triple
        ? {
            kind: 'split',
            sidebar,
            detail,
            content: { title: 'List', body: { kind: 'text', text: 'Messages' } },
            current: 'content',
            showSidebar: true,
            dismiss: 'dismiss',
            back: 'back',
          }
        : {
            kind: 'sidebarSplit',
            sidebar,
            detail,
            sidebarWidth,
            showDetail,
            active: true,
            back: 'back',
            backLabel: 'All mail',
          }
      host.update({ kind: 'themed', theme, base })
    }
    draw()
    return { draw, log, back: () => host.handleBack() }
  }, './index.js')
}

test('a marked drawer matches the permanent 360px panel and mirrors its contents in RTL', async ({
  page,
}) => {
  const app = await navigationDrawer(page)
  const drawer = page.locator('[data-sl-sidebar]')
  const inbox = action(drawer, 'Inbox')
  await expect(drawer).toHaveCSS('background-color', 'rgb(247, 242, 250)')
  await expect(drawer).toHaveCSS('border-radius', '16px')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('.sl-scrim')).toHaveCount(0)
  await expect(inbox).toHaveAttribute('aria-current', 'page')
  await expect(inbox).toHaveAccessibleDescription('24')
  await expect(inbox).toHaveCSS('border-radius', '100px')
  await expect(inbox).toHaveCSS('color', 'rgb(74, 68, 89)')
  await expect(inbox.locator('..')).toHaveCSS('background-color', 'rgb(232, 222, 248)')
  for (const node of [
    drawer.getByRole('heading', { name: 'Mail' }),
    inbox.locator('.sl-row-title'),
    inbox.locator('.sl-row-value'),
  ]) {
    await expect(node).toHaveCSS('font-size', '14px')
    await expect(node).toHaveCSS('line-height', '20px')
    await expect(node).toHaveCSS('font-weight', '500')
    await expect(node).toHaveCSS('letter-spacing', '0.1px')
  }
  for (const rtl of [false, true]) {
    await app.evaluate((m, rtl) => m.draw({ rtl }), rtl)
    const start = rtl ? 760 : 0
    expect(await boxes(drawer)).toEqual([[start, 0, 360, 754]])
    expect(await boxes(drawer.getByRole('heading'))).toEqual(
      [12, 293, 518].map(y => [start + 12, y, 336, 56]),
    )
    expect(await boxes(drawer.getByRole('separator'))).toEqual([292, 517].map(y => [start + 28, y, 304, 1]))
    expect(await boxes(inbox)).toEqual([[start + 12, 68, 336, 56]])
    expect(await boxes(inbox.locator('svg'))).toEqual([[start + (rtl ? 308 : 28), 84, 24, 24]])
    expect(await boxes(action(drawer, 'Settings'))).toEqual([[start + 12, 686, 336, 56]])
    const label = (await inbox.locator('.sl-row-title').boundingBox())!
    const count = (await inbox.locator('.sl-row-value').boundingBox())!
    const plain = (await action(drawer, 'Drafts').locator('.sl-row-title').boundingBox())!
    expect([label.y, count.y, plain.y]).toEqual([86, 86, 142])
    expect(rtl ? 1120 - label.x - label.width : label.x).toBe(64)
    expect(rtl ? count.x - start : 360 - count.x - count.width).toBe(36)
    expect(rtl ? 1120 - plain.x - plain.width : plain.x).toBe(36)
  }
})

test('drawer state layers cover the selected and ordinary rows, with a separate expansion action', async ({
  page,
  browserName,
}) => {
  const app = await navigationDrawer(page)
  const inbox = action(page, 'Inbox')
  const drafts = action(page, 'Drafts')
  await checkLayer(inbox, [232, 222, 248], true)
  await inbox.hover()
  await checkLayer(inbox, [219, 210, 235], true)
  await page.mouse.down()
  await checkLayer(inbox, [216, 207, 232], true)
  await page.mouse.up()
  await drafts.hover()
  await checkLayer(drafts, [230, 225, 233], true)
  await page.mouse.down()
  await checkLayer(drafts, [225, 221, 228], true)
  await page.mouse.up()
  await page.mouse.move(0, 0)
  // macOS WebKit uses Option-Tab to include buttons in sequential navigation.
  await inbox.press(browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab')
  await expect(drafts).toBeFocused()
  await checkLayer(drafts, [225, 221, 228], true)
  await app.evaluate(m => m.draw({ selected: 'Drafts', branch: false }))
  await expect(inbox).not.toHaveAttribute('aria-current', 'page')
  await expect(drafts).toHaveAttribute('aria-current', 'page')
  const button = action(page, 'Archive folders')
  const row = (await action(page, 'Archive').boundingBox())!
  const toggle = (await button.boundingBox())!
  expect(row.x + row.width).toBeLessThanOrEqual(toggle.x)
  await button.press('Enter')
  await app.evaluate(m => m.draw({ selected: 'Drafts', branch: true }))
  await expect(button).toHaveAttribute('aria-expanded', 'true')
  await expect(button).toBeFocused()
  expect(await app.evaluate(m => m.log)).toEqual([
    { action: 'Inbox' },
    { action: 'Drafts' },
    { toggle: ['folders', true] },
  ])
})

test('a live detail survives M3, HIG, custom colors and compact Back without replacing its input', async ({
  page,
}) => {
  const app = await navigationDrawer(page)
  const drawer = page.locator('[data-sl-sidebar]')
  const field = page.getByRole('textbox', { name: 'Draft' })
  const inbox = action(drawer, 'Inbox')
  const list = drawer.locator('.sl-page-scroll')
  // Keep the list scrollable throughout. A taller viewport would naturally
  // clamp its offset to zero as soon as all ten rows fit.
  const height = 420
  await page.setViewportSize({ width: 1120, height })
  await expect(drawer).toHaveCSS('height', height + 'px')
  await list.evaluate(el => (el.scrollTop = 90))
  await expect(list).toHaveJSProperty('scrollTop', 90)
  await field.focus()
  const node = await field.evaluateHandle(el => {
    ;(el as HTMLInputElement).setSelectionRange(1, 4)
    return el as HTMLInputElement
  })
  await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'))
  await expect(drawer).toHaveCSS('background-color', 'rgb(29, 27, 32)')
  await expect(inbox.locator('..')).toHaveCSS('background-color', 'rgb(74, 68, 88)')
  await expect(inbox).toHaveCSS('color', 'rgb(232, 222, 248)')
  await page.evaluate(() => (document.documentElement.dataset.theme = 'light'))
  await app.evaluate(m => m.draw({ theme: { name: 'hig' } }))
  await expect(drawer).toHaveCSS('width', '320px')
  await expect(drawer).toHaveCSS('background-color', 'rgb(219, 219, 220)')
  await expect(inbox).toHaveCSS('height', '44px')
  await app.evaluate(m =>
    m.draw({
      theme: {
        name: 'material3',
        colors: { secondaryContainer: [0x1f2145, 0xcccccc], muted: [0x434750, 0xffffff] },
      },
    }),
  )
  await expect(drawer).toHaveCSS('width', '360px')
  await expect(inbox).toHaveCSS('height', '56px')
  await expect(inbox.locator('..')).toHaveCSS('background-color', 'rgb(31, 33, 69)')
  await expect(inbox).toHaveCSS('color', 'rgb(255, 255, 255)')
  await expect(action(drawer, 'Drafts')).toHaveCSS('color', 'rgb(67, 71, 80)')
  await expect(list).toHaveJSProperty('scrollTop', 90)
  expect(await app.evaluate(m => m.back())).toBe('unhandled')
  await page.setViewportSize({ width: phone.width, height })
  await expect(action(page, 'All mail')).toBeVisible()
  await expect(inbox).toHaveCount(0)
  await expect(field).toBeFocused()
  await page.setViewportSize({ width: 680, height })
  await expect(drawer).toHaveCSS('width', '340px')
  await expect(action(page, 'All mail')).toHaveCount(0)
  expect(
    await node.evaluate(el => [el === document.activeElement, el.selectionStart, el.selectionEnd]),
  ).toEqual([true, 1, 4])
  expect(await list.evaluate(el => el.scrollTop)).toBe(90)
  await page.setViewportSize(phone)
  await expect(action(page, 'All mail')).toBeVisible()
  expect(await app.evaluate(m => m.back())).toBe('handled')
  await app.evaluate(m => m.draw({ showDetail: false }))
  await expect(inbox).toBeVisible()
  await expect(drawer).toHaveCSS('width', '412px')
  expect(await app.evaluate(m => m.log)).toEqual([{ action: 'back' }])
})

test('only an explicitly styled sidebar uses drawer sizing, and application widths keep their priority', async ({
  page,
}) => {
  const app = await navigationDrawer(page)
  const pair = page.locator('[data-column=content]')
  await app.evaluate(m => m.draw({ style: null }))
  await expect(pair).toHaveCSS('width', '320px')
  await app.evaluate(m => m.draw({ sidebarWidth: 301 }))
  await expect(pair).toHaveCSS('width', '301px')
  await app.evaluate(m => m.draw({ sidebarWidth: 206 }))
  await expect(action(pair, 'Inbox')).toHaveCSS('height', '56px')
  await app.evaluate(m => m.draw({ sidebarWidth: 810 }))
  await expect(pair).toHaveCSS('width', '560px')
  await app.evaluate(m => m.draw({ triple: true, style: null }))
  const sidebar = page.locator('[data-column=sidebar]')
  await expect(sidebar).toHaveCSS('width', '248px')
  await expect(pair).toHaveCSS('width', '315px')
  await app.evaluate(m => m.draw({ triple: true, rtl: true }))
  expect(await boxes(sidebar)).toEqual([[760, 0, 360, 754]])
  await expect(pair).toHaveCSS('width', '315px')
  await app.evaluate(m => m.draw({ triple: true, style: null }))
  await expect(sidebar).toHaveCSS('width', '248px')
})

test('a narrow drawer with larger text scrolls inside its own pane', async ({ page }) => {
  const app = await navigationDrawer(page)
  await page.evaluate(() => (document.documentElement.style.fontSize = '24px'))
  await app.evaluate(m => m.draw({ style: 'floating', sidebarWidth: 224, branch: true, rtl: true }))
  const drawer = page.locator('[data-sl-sidebar]')
  const list = drawer.locator('.sl-page-scroll')
  await expect(drawer).toHaveCSS('width', '224px')
  await expect(action(drawer, 'Inbox')).toHaveAccessibleDescription('24')
  await expect(action(drawer, 'Inbox')).toHaveCSS('font-size', '21px')
  expect(await list.evaluate(el => el.scrollWidth === el.clientWidth)).toBe(true)
  const settings = action(drawer, 'Settings')
  await settings.focus()
  await expect(settings).toBeInViewport({ ratio: 1 })
  expect(await list.evaluate(el => el.scrollTop)).toBeGreaterThan(0)
  expect(await page.locator('[data-column=detail] .sl-page-scroll').evaluate(el => el.scrollTop)).toBe(0)
})

test('vertical indicators stay centered by the tab width across counts, directions and type sizes', async ({
  page,
}) => {
  const host = await navigation(page)
  const measure = () =>
    page.evaluate(() => {
      const bar = document.querySelector('.sl-tab-bar') as HTMLElement
      const barRect = bar.getBoundingClientRect()
      const tabs = document.querySelectorAll('.sl-tab')
      const symbols = document.querySelectorAll('.sl-tab-symbol')
      const labels = document.querySelectorAll('.sl-tab-label')
      return Array.from(tabs, (tab, index) => {
        const box = tab.getBoundingClientRect()
        const symbol = symbols[index].getBoundingClientRect()
        const label = labels[index].getBoundingClientRect()
        const symbolStyle = getComputedStyle(symbols[index])
        const labelStyle = getComputedStyle(labels[index])
        return {
          bar: {
            x: barRect.x,
            right: barRect.right,
            width: barRect.width,
            overflow: bar.scrollWidth - bar.clientWidth,
          },
          tab: { x: box.x, right: box.right, width: box.width, y: box.y, height: box.height },
          symbol: {
            y: symbol.y,
            width: symbol.width,
            height: symbol.height,
            bg: symbolStyle.backgroundColor,
            radius: symbolStyle.borderTopLeftRadius,
          },
          label: {
            width: label.width,
            height: label.height,
            color: labelStyle.color,
            font: [
              labelStyle.fontSize,
              labelStyle.lineHeight,
              labelStyle.fontWeight,
              labelStyle.letterSpacing,
            ].map(parseFloat),
          },
          selected: tab.getAttribute('aria-selected') === 'true',
          centering: symbol.x - box.x - (box.width - symbol.width) / 2,
        }
      })
    })
  async function verify(count: number, rtl: boolean, fontSize: number, dark = false) {
    await page.evaluate(
      ({ fontSize, dark }) => {
        const html = document.documentElement
        html.style.fontSize = fontSize + 'px'
        html.dataset.theme = dark ? 'dark' : 'light'
      },
      { fontSize, dark },
    )
    await host.evaluate((m, data) => m.draw(data), { count, rtl })
    await page.evaluate(
      () =>
        new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    )
    const tabs = await measure()
    expect(tabs).toHaveLength(count)
    const bar = tabs[0].bar
    expect(bar.overflow).toBeLessThanOrEqual(0)
    const ordered = [...tabs].sort((a, b) => a.tab.x - b.tab.x)
    // WebKit floors each flex item to 1/64 px without redistributing the remainder.
    const cover = count / 64
    expect(Math.abs(tabs.reduce((sum, tab) => sum + tab.tab.width, 0) - bar.width)).toBeLessThanOrEqual(
      cover,
    )
    expect(Math.abs(ordered[0].tab.x - bar.x)).toBeLessThanOrEqual(cover)
    expect(Math.abs(ordered.at(-1)!.tab.right - bar.right)).toBeLessThanOrEqual(cover)
    for (let index = 1; index < ordered.length; index++)
      expect(Math.abs(ordered[index].tab.x - ordered[index - 1].tab.right)).toBeLessThanOrEqual(1 / 64)
    for (const tab of tabs) {
      // Engine layout units are 1/64 px; centering comes from the measured tab width, not a fixed offset.
      expect(Math.abs(tab.centering)).toBeLessThanOrEqual(1 / 64)
      expect(tab.symbol.height).toBe(32)
      expect(Math.abs(tab.symbol.width - Math.min(tab.tab.width, 56))).toBeLessThanOrEqual(1 / 64)
      expect(tab.symbol.radius).toBe('16px')
      expect(Math.abs(tab.label.width - tab.tab.width)).toBeLessThanOrEqual(1 / 64)
      expect(tab.label.font).toEqual([fontSize * 0.75, fontSize, 500, 0.5])
      const free = tab.tab.height - (48 + tab.label.height)
      expect(Math.abs(tab.symbol.y - (tab.tab.y + free / 2 + 6))).toBeLessThanOrEqual(1 / 64)
    }
    return tabs
  }
  await page.setViewportSize({ width: 412, height: 892 })
  await expect(page.locator('html')).toHaveCSS('--sl-width', '412px')
  const light = await verify(3, false, 16)
  expect(light.find(tab => tab.selected)!.symbol.bg).toBe('rgb(232, 222, 248)')
  expect(light.find(tab => tab.selected)!.label.color).toBe('rgb(98, 91, 113)')
  const dark = await verify(3, true, 16, true)
  expect(dark.find(tab => tab.selected)!.symbol.bg).toBe('rgb(74, 68, 88)')
  expect(dark.find(tab => tab.selected)!.label.color).toBe('rgb(204, 194, 220)')
  for (const width of [320, 280]) {
    await page.setViewportSize({ width, height: 800 })
    await expect(page.locator('html')).toHaveCSS('--sl-width', width + 'px')
    await verify(width === 320 ? 6 : 5, width === 280, width === 280 ? 24 : 16)
  }
  await page.setViewportSize({ width: 412, height: 892 })
  await expect(page.locator('html')).toHaveCSS('--sl-width', '412px')
  await verify(3, true, 16)
  const tabs = page.getByRole('tab')
  await tabs.first().press('ArrowLeft')
  await expect(page.getByRole('tabpanel')).toHaveAccessibleName('Profile, 2')
  const current = await measure()
  expect(current[0].selected).toBe(false)
  expect(current[1].selected).toBe(true)
  expect(Math.abs(current[1].centering)).toBeLessThanOrEqual(1 / 64)
})

test('fractional tab shares center the indicator within half a layout unit instead of flooring down', async ({
  page,
}) => {
  const host = await navigation(page)
  const measure = () =>
    page.evaluate(() => {
      const bar = document.querySelector('.sl-tab-bar')!
      const barRect = bar.getBoundingClientRect()
      return {
        barWidth: barRect.width,
        count: bar.querySelectorAll('.sl-tab').length,
        rtl: document.documentElement.dir === 'rtl',
        items: Array.from(bar.querySelectorAll('.sl-tab'), tab => {
          const t = tab.getBoundingClientRect()
          const s = tab.querySelector('.sl-tab-symbol')!.getBoundingClientRect()
          return { left: t.x, right: t.right, symbolLeft: s.x, symbolRight: s.right, width: s.width }
        }),
      }
    })
  for (const count of [3]) {
    for (const rtl of [false, true]) {
      await host.evaluate((m, data) => m.draw(data), { count, rtl })
      await page.evaluate(
        () =>
          new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
      )
      const m = await measure()
      expect(m.count).toBe(count)
      expect(m.rtl).toBe(rtl)
      const ideal = (m.barWidth / m.count - m.items[0].width) / 2
      for (const item of m.items) {
        const offset = rtl ? item.right - item.symbolRight : item.symbolLeft - item.left
        // Engine layout units are 1/64 px; centering must not systematically floor by half a unit.
        expect(Math.abs(offset - ideal)).toBeLessThanOrEqual(0.5 / 64 + 1e-9)
        expect(Math.round(offset * 100) / 100).toBe(Math.round(ideal * 100) / 100)
      }
    }
  }
})

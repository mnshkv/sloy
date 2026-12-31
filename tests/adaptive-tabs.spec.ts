import { test, expect, phone, duo, openRuntime, samplePixels, topStripWidth } from './ui-fixtures'
import type { Page } from '@playwright/test'
import type { TabRole, TabBarMinimizeBehavior, Theme, View, Tabs } from '@sloy/ui'

type UI = typeof import('@sloy/ui')
type Options = {
  count?: number
  role?: TabRole
  selected?: number
  minimized?: boolean
  behavior?: TabBarMinimizeBehavior
  rtl?: boolean
  material?: boolean
  custom?: boolean
  colors?: Theme['colors']
  kitColors?: boolean
}
const screen = { width: 402, height: 874 }
test.use({ ...phone, viewport: screen, screen, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)
test.beforeEach(async ({ page }) => {
  await page.addStyleTag({ url: './themes.css' })
})

async function adaptive(page: Page) {
  return page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const root = document.querySelector('main')!
    let state: Options = {}
    const log: number[] = []
    const host = ui.createScene<number>(root, event => {
      if ('action' in event) {
        log.push(event.action)
        draw({ ...state, selected: event.action })
      }
    })
    const body: View<number> = {
      kind: 'column',
      children: Array.from({ length: 80 }, (_, i) => ({ kind: 'text', text: 'Document ' + i })),
    }
    function draw(options: Options) {
      state = options
      const { count = 4, selected = 0, role, minimized, behavior, rtl, material, custom } = state
      document.documentElement.dir = rtl ? 'rtl' : 'ltr'
      const base: Tabs<number> = {
        kind: 'tabs',
        selected: String(selected),
        items: Array.from({ length: count }, (_, i) => ({
          id: String(i),
          label: 'Item ' + i,
          on: i,
          symbol: { icon: i === count - 1 && role === 'search' ? 'search' : 'home' },
          role: i === count - 1 ? role : undefined,
        })),
        content: { kind: 'page', title: 'Item ' + selected, body },
        minimized,
        minimizeBehavior: behavior,
        bottomBar: custom ? { labels: true } : undefined,
      }
      host.update({
        kind: 'themed',
        theme: {
          name: material ? 'material3' : 'hig',
          colors: options.colors,
          kitColors: options.kitColors,
        },
        base,
      })
    }
    draw({})
    return { draw, log, dispose: host.dispose, swap: host.swapSide }
  }, './index.js')
}

for (const side of [false, true]) {
  test.describe(side ? 'Duo' : 'Phone', () => {
    if (side) test.use({ ...duo, viewport: duo.screen })
    test('all 24 tab bar variants preserve distinct targets and the kit capsule sizes', async ({
      page,
    }) => {
      const model = await adaptive(page)
      const bar = page.getByRole('tablist')
      for (const count of [2, 3, 4, 5]) {
        for (const role of [undefined, 'prominent', 'search'] as const) {
          for (const minimized of [true, false]) {
            await model.evaluate((m, o) => m.draw(o), { count, role, minimized })
            const actual = await bar.evaluate(el => {
              const size = (node: Element) => {
                const b = node.getBoundingClientRect()
                return [Math.round(b.width), Math.round(b.height)]
              }
              const tabs = Array.from(el.querySelectorAll('.sl-tab:not([hidden])'))
              const targets = tabs.map(t => t.getBoundingClientRect())
              const cluster = el.querySelector('.sl-tab-cluster') ?? el
              const special = el.querySelector('[data-sl-role]')
              return {
                selectedInk: getComputedStyle(el.querySelector('[aria-selected=true] .sl-tab-symbol')!)
                  .color,
                group: size(cluster),
                special: special && size(special),
                bar: size(el),
                visible: tabs.length,
                noOverflow: [el, cluster].every(
                  t => t.scrollWidth <= t.clientWidth + 1 && t.scrollHeight <= t.clientHeight + 1,
                ),
                reachable: targets.every(
                  (r, i) =>
                    r.width >= 44 &&
                    r.height >= 44 &&
                    tabs[i].contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)),
                ),
                separate: targets.every((r, i) =>
                  targets.every(
                    (t, j) =>
                      i === j ||
                      Math.min(r.right, t.right) - Math.max(r.left, t.left) < 0.1 ||
                      Math.min(r.bottom, t.bottom) - Math.max(r.top, t.top) < 0.1,
                  ),
                ),
              }
            })
            const group = side
              ? [48, minimized ? 48 : role ? 50 * count - 40 : [110, 177, 210, 260][count - 2]]
              : minimized
                ? [48, 48]
                : [role ? [128, 244, 290, 290][count - 2] : [188, 274, 360, 360][count - 2], 62]
            expect(actual, JSON.stringify({ count, role, minimized })).toEqual({
              selectedInk: side && minimized && !role ? 'rgb(0, 0, 0)' : 'rgb(0, 136, 255)',
              group,
              special: role ? (side || minimized ? [48, 48] : [62, 62]) : null,
              bar: !role ? group : side ? [48, group[1] + 60] : minimized ? [346, 48] : [360, 62],
              visible: minimized ? (role ? 2 : 1) : count,
              reachable: true,
              separate: true,
              noOverflow: true,
            })
          }
        }
      }
    })

    test('detached tab keeps its own panel and a compact bar expands before navigating by arrows', async ({
      page,
    }) => {
      const host = await adaptive(page)
      await host.evaluate(m => m.draw({ selected: 1, minimized: true, role: 'search', rtl: true }))
      const bar = page.getByRole('tablist'),
        items = bar.getByRole('tab')
      const current = page.getByRole('tab', { name: 'Item 1' })
      await expect(items).toHaveCount(2)
      const search = page.getByRole('tab', { name: 'Item 3' })
      const a = (await current.boundingBox())!,
        b = (await search.boundingBox())!
      if (side) expect(b.y).toBeGreaterThan(a.y)
      else expect(b.x).toBeLessThan(a.x)
      await search.tap()
      await expect(search).toHaveAttribute('aria-selected', 'true')
      await expect(current).toBeVisible()
      await search.press(side ? 'ArrowUp' : 'ArrowRight')
      await expect(items).toHaveCount(4)
      await expect(items.nth(2)).toBeFocused()
      await expect(items.nth(2)).toHaveAttribute('aria-selected', 'true')
      await expect(page.getByRole('tabpanel')).toHaveAccessibleName('Item 2')
      expect(await host.evaluate(m => m.log)).toEqual([3, 2])
      await host.evaluate(m => m.draw({ selected: 2, minimized: false }))
      await host.evaluate(m => m.draw({ selected: 2, minimized: true }))
      await items.first().tap()
      await expect(items).toHaveCount(4)
      expect(await host.evaluate(m => m.log)).toEqual([3, 2])
      await host.evaluate(m => m.dispose())
      await expect(page.getByRole('tablist')).toHaveCount(0)
    })
  })
}

test('floating HIG tabs keep page text out of the labels even if the compositor skips blur', async ({
  page,
}) => {
  const host = await adaptive(page)
  const root = page.locator('.sl-tabs')
  const edge = () => root.evaluate(el => getComputedStyle(el, '::after').content)
  const label = page.getByRole('tab').nth(1).locator('.sl-tab-label')
  await host.evaluate(m => m.draw({ count: 3 }))
  await expect(root).toHaveAttribute('data-dock', 'bottom')
  // Simulate a compositor that parses the filter but paints the unblurred page.
  // Hide just the label ink and put a high-contrast band behind the second tab.
  const probe = await page.addStyleTag({
    content: `
      .sl-tab-bar { -webkit-backdrop-filter: none !important; backdrop-filter: none !important }
      .sl-tab-label { -webkit-text-fill-color: transparent }
      .sl-tab-panel { background: var(--band) !important }
      .sl-tab-panel > * { visibility: hidden }
    `,
  })
  for (const scheme of ['light', 'dark']) {
    await page.evaluate(theme => (document.documentElement.dataset.theme = theme), scheme)
    const sample = async (color: string) => {
      await root.evaluate((el, value) => el.style.setProperty('--band', value), color)
      return (await samplePixels(label, [2, 2]))[0]
    }
    const white = await sample('#fff')
    const black = await sample('#000')
    for (const [i, channel] of white.entries()) expect(Math.abs(channel - black[i])).toBeLessThan(10)
  }
  await probe.evaluate(el => {
    el.parentNode?.removeChild(el)
  })
  await expect(page.getByRole('tab').nth(1)).toBeVisible()
  await page.getByRole('tab').nth(1).tap()
  await expect(page.getByRole('tab').nth(1)).toHaveAttribute('aria-selected', 'true')
  await root.evaluate(el => el.setAttribute('data-keyboard', ''))
  expect(await edge()).toBe('none')
  await root.evaluate(el => el.removeAttribute('data-keyboard'))
  await host.evaluate(m => m.draw({ custom: true }))
  expect(await edge()).toBe('none')
  await host.evaluate(m => m.draw({ material: true }))
  expect(await edge()).toBe('none')
})

test('scroll minimization ignores small movements, restores on reversal, and releases custom and Material bars', async ({
  page,
}) => {
  const host = await adaptive(page)
  await host.evaluate(m => m.draw({ role: 'prominent', behavior: 'onScrollDown' }))
  const tabs = page.getByRole('tab')
  const scroll = page.getByRole('tabpanel').locator('.sl-page-scroll').first()
  const move = (n: number) =>
    scroll.evaluate(
      (el, x) =>
        new Promise<void>(resolve => {
          el.scrollTop = x
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
        }),
      n,
    )
  await move(5)
  await expect(tabs).toHaveCount(4)
  await move(240)
  await expect(tabs).toHaveCount(2)
  await move(235)
  await expect(tabs).toHaveCount(2)
  await move(182)
  await expect(tabs).toHaveCount(4)
  await host.evaluate(m => m.draw({ role: 'prominent', behavior: 'onScrollUp' }))
  await move(310)
  await expect(tabs).toHaveCount(4)
  await move(100)
  await expect(tabs).toHaveCount(2)
  await move(0)
  await expect(tabs).toHaveCount(4)
  await host.evaluate(m => m.draw({ role: 'search', minimized: true, custom: true }))
  await expect(tabs).toHaveCount(4)
  await expect(page.locator('.sl-tab-cluster')).toHaveCount(0)
  await host.evaluate(m => m.draw({ role: 'search', minimized: true, material: true }))
  await expect(tabs).toHaveCount(4)
  await move(260)
  await expect(tabs).toHaveCount(4)
  await host.evaluate(m => m.draw({ role: 'search', minimized: true }))
  await expect(tabs).toHaveCount(2)
  await host.evaluate(m => m.draw({ minimized: true, count: 1 }))
  await expect(tabs).toHaveCount(1)
  await expect(tabs).not.toHaveAttribute('aria-expanded', 'false')
})

test.describe('Duo window sides', () => {
  test.use({ viewport: { width: 469, height: 669 }, screen: { width: 951, height: 669 } })
  test('the highlight follows all three Duo slots and the retained tab after minimization', async ({
    page,
  }) => {
    const model = await adaptive(page)
    const draw = (options: Options) =>
      model.evaluate((m, o) => m.draw({ count: 3, kitColors: true, ...o }), options)
    const selection = () =>
      page.getByRole('tablist').evaluate(bar => {
        const group = bar.querySelector('.sl-tab-cluster') ?? bar
        const css = getComputedStyle(group, '::before')
        if (css.content === 'none' || css.content === 'normal') return null
        const matrix = new DOMMatrix(css.transform === 'none' ? undefined : css.transform)
        return [
          parseFloat(css.left) + matrix.e,
          parseFloat(css.top) + matrix.f,
          parseFloat(css.width),
          parseFloat(css.height),
        ]
      })
    const paint = () =>
      page.locator('.sl-tab[aria-selected=true] svg').evaluate(icon => {
        const ctx = document.createElement('canvas').getContext('2d')!
        ctx.fillStyle = getComputedStyle(icon).stroke
        ctx.fillRect(0, 0, 1, 1)
        return [...ctx.getImageData(0, 0, 1, 1).data]
      })
    for (const [selected, y, height] of [
      [0, 1, 64],
      [1, 57, 63.5],
      [2, 112.5, 63.5],
    ]) {
      await draw({ selected })
      expect(await selection()).toEqual([2, y, 44, height])
    }
    const compact = { minimized: true, selected: 1, rtl: true, role: 'search' } as const
    await draw(compact)
    expect(await selection()).toEqual([2, 2, 44, 44])
    const burn = await page.evaluate(
      () =>
        CSS.supports('color', 'if(style(--sl-accent): rgb(from currentcolor r g b); else: black)') &&
        !matchMedia('(prefers-reduced-transparency: reduce)').matches,
    )
    expect(await paint()).toEqual(burn ? [0, 84, 203, 255] : [0, 136, 255, 255])
    await model.evaluate(m => m.swap())
    await draw({ ...compact, role: 'prominent' })
    expect(await selection()).toEqual([2, 2, 44, 44])
    expect(await paint()).toEqual(burn ? [0, 87, 206, 255] : [0, 136, 255, 255])
    await draw({ ...compact, colors: { accent: [0xff2d55, 0xff375f] } })
    expect(await paint()).toEqual([255, 45, 85, 255])
    await draw({ ...compact, selected: 2 })
    expect(await selection()).toBeNull()
    await draw({ minimized: true })
    expect(await selection()).toBeNull()
    expect(await paint()).toEqual(burn ? [0, 0, 0, 255] : [26, 26, 26, 255])
    await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'))
    await draw(compact)
    expect(await paint()).toEqual([0, 145, 255, 255])
    await model.evaluate(m => m.dispose())
  })
  test('the single minimized symbol follows text on both edges and restores tint with a role', async ({
    page,
    browserName,
  }) => {
    await page.evaluate(() => Object.defineProperty(window, 'screenX', { value: 0, configurable: true }))
    const model = await adaptive(page)
    const symbol = page.locator('.sl-tab[aria-selected=true] .sl-tab-symbol')
    const draw = (role?: TabRole) =>
      model.evaluate(
        (m, role) =>
          m.draw({
            minimized: true,
            rtl: true,
            role,
            colors: { accent: [0xff2d55, 0xff375f] },
          }),
        role,
      )
    for (const left of [true, false]) {
      await draw()
      await expect.poll(() => symbol.evaluate(el => el.getBoundingClientRect().left < 100)).toBe(left)
      await expect(symbol).toHaveCSS('color', 'rgb(0, 0, 0)')
      await draw('prominent')
      await expect(symbol).toHaveCSS('color', 'rgb(255, 45, 85)')
      await page.evaluate(() => {
        document.documentElement.dataset.theme = 'dark'
      })
      await draw('search')
      await expect(symbol).toHaveCSS('color', 'rgb(255, 55, 95)')
      await draw()
      await expect(symbol).toHaveCSS('color', 'rgb(255, 255, 255)')
      await page.evaluate(() => {
        document.documentElement.dataset.theme = 'light'
      })
      await model.evaluate(m => m.swap())
    }
    await page.setViewportSize(screen)
    await expect(page.locator('main')).toHaveAttribute('data-dock', 'bottom')
    await expect(symbol).toHaveCSS('color', 'rgb(255, 45, 85)')
    await page.setViewportSize({ width: 469, height: 669 })
    await expect(symbol).toHaveCSS('color', 'rgb(0, 0, 0)')
    if (browserName === 'chromium') {
      await page.emulateMedia({ forcedColors: 'active' })
      await expect(page.getByRole('tab', { selected: true })).toHaveCSS('outline-style', 'solid')
      await expect(symbol).toHaveCSS('forced-color-adjust', 'auto')
    }
  })
  test('the selected stack and search destination follow the outer edge without changing their physical side in RTL', async ({
    page,
  }) => {
    await page.evaluate(() => Object.defineProperty(window, 'screenX', { value: 0, configurable: true }))
    const model = await adaptive(page)
    const bar = page.getByRole('tablist')
    for (const minimized of [false, true]) {
      await model.evaluate(
        (m, small) => m.draw({ role: 'search', count: 5, minimized: small, rtl: true }),
        minimized,
      )
      for (const left of [true, false]) {
        await expect.poll(() => bar.evaluate(el => el.getBoundingClientRect().left < 100)).toBe(left)
        const a = await page.getByRole('tab', { name: 'Item 0' }).boundingBox()
        const b = await page.getByRole('tab', { name: 'Item 4' }).boundingBox()
        expect(a!.x).toBeCloseTo(b!.x, 1)
        expect(a!.y + a!.height).toBeLessThan(b!.y)
        await model.evaluate(m => m.swap())
      }
    }
  })
})

test.describe('iPad top placement', () => {
  const wide = { width: 820, height: 1180 }
  test.use({ viewport: wide, screen: wide })
  async function setup(page: Page) {
    return page.evaluateHandle(async entry => {
      const ui: UI = await import(entry)
      const root = document.querySelector('main')!
      let selected = 0,
        extra = 2,
        large = false,
        fixed = false,
        icon = true
      const log: string[] = []
      const host = ui.createScene<string>(root, e => {
        if (!('action' in e)) return
        log.push(e.action)
        if (e.action.startsWith('t')) {
          selected = Number(e.action.slice(1))
          draw(extra, large, fixed, icon)
        }
      })
      function draw(n = 2, long = false, custom = false, sidebar = true) {
        extra = n
        large = long
        fixed = custom
        icon = sidebar
        const items: Tabs<string>['items'] = Array.from({ length: 6 }, (_, i) => ({
          id: String(i),
          label: i === 5 ? 'Search' : (long ? 'Длинное название раздела ' : 'Tab ') + (i + 1),
          on: 't' + i,
          symbol: { icon: i === 5 ? 'search' : 'home' },
          role: i === 5 ? 'search' : undefined,
        }))
        host.update({
          kind: 'themed',
          theme: { name: 'hig' },
          base: {
            kind: 'tabs',
            items,
            selected: String(selected),
            topBarOnWide: true,
            sidebarButton: sidebar ? ['Folders', 'folders'] : undefined,
            bottomBar: custom ? { labels: true } : undefined,
            content: {
              kind: 'page',
              title: 'Title',
              subtitle: 'Detail',
              titleDisplayMode: 'inlineLeading',
              toolbar: [
                { label: 'Back', on: 'back', symbol: { icon: 'back' }, placement: 'navigation' },
                ...Array.from({ length: n }, (_, i) => ({
                  label: 'Command ' + i,
                  on: 'c' + i,
                  symbol: { icon: 'plus' as const },
                  placement: 'primary' as const,
                  group: 'group' + i,
                })),
              ],
              body: { kind: 'field', label: 'Draft', on: 'edit', value: 'work' },
            },
          },
        })
      }
      draw()
      const field = root.querySelector('input')
      const group = root.querySelector('[role=tablist]')
      return {
        draw,
        log,
        same: () => field === root.querySelector('input') && group === root.querySelector('[role=tablist]'),
        dispose: host.dispose,
      }
    }, './index.js')
  }
  test('sidebar button is a separate command and the same tabs reflow across compact and wide windows', async ({
    page,
  }) => {
    const api = await setup(page)
    const top = page.locator('.sl-top-tabs'),
      bar = page.getByRole('tablist'),
      toggle = page.getByRole('button', { name: 'Folders' })
    const expectedWidth = await topStripWidth(top)
    await expect(top).toHaveCSS('height', '44px')
    await expect(toggle).toHaveCSS('width', '54px')
    await expect(toggle).toHaveCSS('height', '44px')
    const slot = toggle.locator(':scope > span')
    await expect(slot).toHaveCSS('width', '54px')
    await expect(slot).toHaveCSS('height', '36px')
    expect((await slot.boundingBox())!.y - (await toggle.boundingBox())!.y).toBe(4)
    await expect(bar.getByRole('button')).toHaveCount(0)
    await expect(bar.getByRole('tab')).toHaveCount(6)
    const search = bar.getByRole('tab', { name: 'Search' })
    await expect(search).toHaveCSS('width', '54px')
    const title = page.getByRole('heading')
    await expect(title).toHaveAccessibleDescription('Detail')
    const topBox = (await top.boundingBox())!
    expect(topBox.width).toBe(expectedWidth)
    const body = (await page.locator('.sl-page-body').boundingBox())!
    expect(body.y - topBox.y).toBe(98)
    expect((await page.getByRole('button', { name: 'Back' }).boundingBox())!.x).toBe(10)
    expect((await page.getByRole('button', { name: 'Command 0' }).boundingBox())!.x).toBeGreaterThan(
      topBox.x + topBox.width,
    )
    await toggle.tap()
    await expect(bar.getByRole('tab', { selected: true })).toHaveAccessibleName('Tab 1')
    expect(await api.evaluate(m => m.log)).toEqual(['folders'])
    const field = page.getByRole('textbox', { name: 'Draft' })
    await field.fill('unsaved')
    await page.setViewportSize(screen)
    await expect(top).toHaveCount(0)
    await expect(page.locator('.sl-tabs')).toHaveAttribute('data-dock', 'bottom')
    await expect(field).toHaveValue('unsaved')
    await expect(field).toBeFocused()
    await page.setViewportSize(wide)
    await expect(toggle).toBeVisible()
    await expect(field).toHaveValue('unsaved')
    expect(await api.evaluate(m => m.same())).toBe(true)
    await toggle.focus()
    await api.evaluate(m => m.draw(2, false, false, false))
    await expect(toggle).toHaveCount(0)
    await expect(bar.getByRole('tab', { selected: true })).toBeFocused()
    await api.evaluate(m => m.draw(2, false, true))
    await expect(top).toHaveCount(0)
    await expect(page.locator('.sl-tabs')).toHaveAttribute('data-sl-custom-tabs', '')
    await api.evaluate(m => m.dispose())
    await expect(bar).toHaveCount(0)
  })
  test('±4 padding edges hit one command and RTL keeps the 54×36 slot', async ({ page }) => {
    const api = await setup(page)
    for (const rtl of [false, true]) {
      await page.evaluate(rtl => (document.documentElement.dir = rtl ? 'rtl' : 'ltr'), rtl)
      const boxes = () =>
        page.locator('.sl-tab-sidebar').evaluate(el => {
          const b = el.getBoundingClientRect(),
            s = el.querySelector('span')!.getBoundingClientRect(),
            t = document.querySelector('.sl-top-tabs')!.getBoundingClientRect()
          return {
            button: [b.x, b.y, b.width, b.height],
            slot: [s.x, s.y, s.width, s.height],
            inStrip: [s.x - t.x, s.y - t.y, s.width, s.height],
            strip: t.width,
          }
        })
      await expect.poll(async () => (await boxes()).inStrip[0]).toBe(rtl ? (await boxes()).strip - 58 : 4)
      const info = await boxes()
      expect(info.button.slice(2)).toEqual([54, 44])
      expect(info.slot.slice(2)).toEqual([54, 36])
      expect(info.slot[1] - info.button[1]).toBe(4)
      expect(info.inStrip.slice(1)).toEqual([4, 54, 36])
      const [bx, by, bw, bh] = info.button,
        [sx, sy, sw, sh] = info.slot
      const points: [string, number, number, boolean][] = [
        ['slot center', bx + bw / 2, by + bh / 2, true],
        ['target top +0.5', bx + bw / 2, by + 0.5, true],
        ['target bottom -0.5', bx + bw / 2, by + bh - 0.5, true],
        ['padding +2', sx + sw / 2, sy - 2, true],
        ['padding -2', sx + sw / 2, sy + sh + 2, true],
        ['1pt above', bx + bw / 2, by - 1, false],
        ['1pt below', bx + bw / 2, by + bh + 1, false],
        ['1pt left', bx - 1, by + bh / 2, false],
        ['1pt right', bx + bw + 1, by + bh / 2, false],
        ['corner 2,2', bx + 2, by + 2, false],
      ]
      for (const [name, x, y, hit] of points) {
        const element = await page.evaluate(
          ([x, y]) => (document.elementFromPoint(x, y)?.closest('.sl-tab-sidebar') ? 'sidebar' : 'other'),
          [x, y],
        )
        expect(element === 'sidebar', `${rtl ? 'rtl ' : ''}${name}`).toBe(hit)
        await api.evaluate(m => {
          m.log.length = 0
        })
        // Mouse dispatch has no touch adjustment, so it checks the CSS box.
        await page.mouse.click(x, y)
        await expect.poll(() => api.evaluate(m => m.log.slice())).toEqual(hit ? ['folders'] : [])
      }
      await api.evaluate(m => {
        m.log.length = 0
      })
      await page.touchscreen.tap(sx + sw / 2, sy - 2)
      await expect.poll(() => api.evaluate(m => m.log.slice())).toEqual(['folders'])
    }
    await api.evaluate(m => m.dispose())
  })
  test('long labels scroll within the bar and dense page commands keep their own row', async ({ page }) => {
    const api = await setup(page)
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '24px'
      document.documentElement.dir = 'rtl'
    })
    await api.evaluate(m => m.draw(5, true))
    const top = page.locator('.sl-top-tabs'),
      list = page.getByRole('tablist'),
      tools = page.getByRole('toolbar')
    await expect(top).toHaveCSS('height', '54px')
    await expect(tools).toHaveAttribute('data-sl-own-row', '')
    expect(await list.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true)
    const group = (await top.boundingBox())!
    expect((await tools.boundingBox())!.y).toBeGreaterThanOrEqual(group.y + group.height)
    await list.getByRole('tab').first().press('End')
    const search = list.getByRole('tab', { name: 'Search' })
    await expect(search).toBeFocused()
    await expect(search).toHaveAttribute('aria-selected', 'true')
    await expect(search).toBeInViewport({ ratio: 1 })
    await page.getByRole('button', { name: 'Command 2' }).tap()
    expect(await api.evaluate(m => m.log)).toEqual(['t5', 'c2'])
    await api.evaluate(m => m.dispose())
    await expect(top).toHaveCount(0)
  })
})

test('refresh reconciles a surrounding theme without replaying the tab content', async ({ page }) => {
  const model = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const scope = ui.createThemeScope(document.documentElement)
    scope.update({ name: 'hig' })
    const scene = ui.createScene<number>(document.querySelector('main')!, () => {})
    scene.update({
      kind: 'tabs',
      selected: '0',
      minimized: true,
      items: [0, 1, 2].map(i => ({
        id: String(i),
        label: 'Item ' + i,
        symbol: { icon: i === 2 ? 'search' : 'home' },
        role: i === 2 ? 'search' : undefined,
        on: i,
      })),
      content: {
        kind: 'page',
        title: 'Edit',
        body: { kind: 'field', label: 'Draft', value: 'Initial', on: 3 },
      },
    })
    return {
      refresh(name: Theme['name']) {
        scope.update({ name })
        scene.refresh()
      },
    }
  }, './index.js')
  const tabs = page.getByRole('tab')
  const input = page.getByRole('textbox', { name: 'Draft' })
  const original = await input.elementHandle()
  await input.fill('Unsaved')
  await input.evaluate(el => (el as HTMLInputElement).setSelectionRange(1, 4))
  await expect(tabs).toHaveCount(2)
  for (const name of ['material3', 'hig', 'material3'] as const) {
    await model.evaluate((m, name) => m.refresh(name), name)
    const compact = name === 'hig'
    await expect(tabs).toHaveCount(compact ? 2 : 3)
    await expect(page.locator('.sl-tab-cluster')).toHaveCount(compact ? 1 : 0)
    await expect(page.getByRole('tab', { selected: true })).toHaveAccessibleName('Item 0')
    await expect(page.getByRole('tab', { name: 'Item 2' })).toBeVisible()
    await expect(input).toHaveValue('Unsaved')
    expect(
      await original!.evaluate(el => {
        const field = el as HTMLInputElement
        return [document.activeElement === field, field.selectionStart, field.selectionEnd]
      }),
    ).toEqual([true, 1, 4])
  }
})

async function statusOverTabs(page: Page) {
  const model = await adaptive(page)
  await page.evaluate(async entry => {
    const ui: UI = await import(entry)
    document.documentElement.style.fontSize = '32px'
    ui.toast('Выступление добавлено в план', { label: 'Отменить', run: () => {} }, 30000)
  }, './index.js')
  return model
}

async function clearOfTabs(page: Page) {
  return page.getByRole('status').evaluate(status => {
    const tabs = document.querySelector('[role=tablist]')!.getBoundingClientRect()
    const r = status.getBoundingClientRect()
    return {
      clear: r.bottom <= tabs.top || r.right <= tabs.left || r.left >= tabs.right || r.top >= tabs.bottom,
      visible: r.x >= -0.5 && r.right <= innerWidth + 0.5 && r.y >= 0 && r.bottom <= innerHeight,
      fits: status.scrollWidth <= status.clientWidth + 1,
    }
  })
}

test('a toast stays clear of bottom tabs across text scaling, theme and dock changes', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 600 })
  const host = await statusOverTabs(page)
  for (const options of [{}, { material: true }, { custom: true }]) {
    await host.evaluate((m, o) => m.draw({ count: 3, ...o }), options)
    await expect.poll(() => clearOfTabs(page)).toEqual({ clear: true, visible: true, fits: true })
  }
  await page.evaluate(() => (document.documentElement.style.fontSize = '16px'))
  await page.setViewportSize({ width: 820, height: 1180 })
  await host.evaluate(m => m.draw({ material: true, rtl: true }))
  await expect(page.locator('main')).toHaveAttribute('data-dock', 'leading')
  await expect.poll(() => clearOfTabs(page)).toEqual({ clear: true, visible: true, fits: true })
  await page.getByRole('button', { name: 'Отменить' }).click()
  await expect(page.getByRole('status')).toHaveCount(0)
})

test('large text reserves a scrollable panel above the notice and the tab bar', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 600 })
  const host = await statusOverTabs(page)
  const bounds = () =>
    page.getByRole('tabpanel').evaluate(panel => {
      const bar = document.querySelector('[role=tablist]')!.getBoundingClientRect()
      const toast = document.querySelector('.sl-toast')?.getBoundingClientRect()
      const content = panel.getBoundingClientRect()
      return {
        room: content.height > 120,
        clear: content.bottom <= (toast?.top ?? bar.top) + 0.5,
        reachable: !toast || toast.bottom <= bar.top,
      }
    })
  for (const material of [false, true]) {
    await host.evaluate((m, material) => m.draw({ count: 3, material }), material)
    await expect.poll(bounds).toEqual({ room: true, clear: true, reachable: true })
    const end = await page.getByText('Document 79', { exact: true }).evaluate(el => {
      el.scrollIntoView({ block: 'end' })
      return (
        el.getBoundingClientRect().bottom <=
        document.querySelector('.sl-toast')!.getBoundingClientRect().top
      )
    })
    expect(end).toBe(true)
  }
  const before = (await page.getByRole('tabpanel').boundingBox())!.height
  await page.getByRole('button', { name: 'Отменить' }).click()
  await expect.poll(bounds).toEqual({ room: true, clear: true, reachable: true })
  expect((await page.getByRole('tabpanel').boundingBox())!.height).toBeGreaterThan(before)
  await host.evaluate(m => m.draw({ count: 3 }))
  await page.evaluate(() => (document.documentElement.style.fontSize = '16px'))
  await expect(page.getByRole('tabpanel')).toHaveCSS('height', '600px')
})

test('long notices leave the action in view and wait while it has keyboard focus', async ({ page }) => {
  await page.clock.install()
  await page.setViewportSize({ width: 320, height: 600 })
  const host = await adaptive(page)
  for (const material of [false, true]) {
    await host.evaluate((m, material) => m.draw({ count: 3, material }), material)
    await page.evaluate(async entry => {
      const ui: UI = await import(entry)
      document.documentElement.style.fontSize = '32px'
      ui.toast('Проверьте подключение к сети. '.repeat(18), { label: 'Повторить', run() {} }, 3400)
    }, './index.js')
    const retry = page.getByRole('button', { name: 'Повторить' })
    const message = page.locator('.sl-toast > span')
    await expect(retry).toBeInViewport({ ratio: 1 })
    expect((await page.getByRole('tabpanel').boundingBox())!.height).toBeGreaterThan(120)
    await expect(message).toHaveAttribute('tabindex', '0')
    await message.focus()
    await page.clock.fastForward(5000)
    await expect(message).toBeFocused()
    await retry.focus()
    await page.clock.fastForward(5000)
    await expect(retry).toBeFocused()
    await page.getByRole('tab', { selected: true }).focus()
    await page.clock.fastForward(3500)
    await expect(page.getByRole('status')).toHaveCount(0)
  }
})

test.describe('Toast on Duo', () => {
  test.use({ viewport: { width: 469, height: 669 }, screen: { width: 951, height: 669 } })
  test('a toast clears either outer rail even with a long action', async ({ page }) => {
    await page.evaluate(() => Object.defineProperty(window, 'screenX', { value: 0, configurable: true }))
    const host = await statusOverTabs(page)
    await expect(page.locator('main')).toHaveAttribute('data-dock', 'side')
    for (const left of [true, false]) {
      await expect
        .poll(() => page.getByRole('tablist').evaluate(el => el.getBoundingClientRect().left < 100))
        .toBe(left)
      await expect.poll(() => clearOfTabs(page)).toEqual({ clear: true, visible: true, fits: true })
      if (left) await host.evaluate(m => m.swap())
    }
    await page.getByRole('button', { name: 'Отменить' }).tap()
    await expect(page.getByRole('status')).toHaveCount(0)
  })
})

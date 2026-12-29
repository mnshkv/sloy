import { test, expect, phone, duo, openRuntime } from './ui-fixtures'
import type { Page } from '@playwright/test'
import type { TabRole, TabBarMinimizeBehavior, View, Tabs } from '@sloy/ui'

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
      host.update({ kind: 'themed', theme: { name: material ? 'material3' : 'hig' }, base })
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
    await expect(top).toHaveCSS('width', '491px')
    await expect(top).toHaveCSS('height', '44px')
    await expect(toggle).toHaveCSS('width', '54px')
    await expect(bar.getByRole('button')).toHaveCount(0)
    await expect(bar.getByRole('tab')).toHaveCount(6)
    const search = bar.getByRole('tab', { name: 'Search' })
    await expect(search).toHaveCSS('width', '54px')
    const title = page.getByRole('heading')
    await expect(title).toHaveAccessibleDescription('Detail')
    const topBox = (await top.boundingBox())!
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

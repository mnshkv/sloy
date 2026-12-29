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

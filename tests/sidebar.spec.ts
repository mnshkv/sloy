import { test, expect, phone, openRuntime, action } from './ui-fixtures'
import type { Page } from '@playwright/test'
import type { UiEvent, View, SidebarStyle, Tool } from '@sloy/ui'
type UI = typeof import('@sloy/ui')
const size = { width: 320, height: 802 }
test.use({ ...phone, viewport: size, screen: size, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)
test.beforeEach(async ({ page }) => {
  await page.addStyleTag({ url: './themes.css' })
})

async function mount(page: Page) {
  return page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const events: UiEvent<string>[] = []
    const host = ui.createScene<string>(document.querySelector('main')!, event => events.push(event))
    type Options = {
      level?: number
      selected?: boolean
      branch?: boolean
      disabled?: boolean
      open?: boolean
      rtl?: boolean
      long?: boolean
      toolbar?: boolean
      style?: SidebarStyle
      id?: string
    }
    const draw = ({
      level = 0,
      selected = false,
      branch,
      disabled = false,
      open = true,
      rtl = false,
      long = false,
      toolbar = false,
      style = 'standard',
      id = 'v1',
    }: Options = {}) => {
      document.documentElement.dir = rtl ? 'rtl' : 'ltr'
      const item: View<string> = {
        kind: 'sidebarRow',
        title: 'Title',
        value: 'Detail',
        symbol: { icon: 'star' },
        on: 'open-' + id,
        selected,
        indentLevel: level,
        disclosure: branch === undefined ? undefined : ['Show albums', branch, 'branch-' + id],
      }
      const children: View<string>[] = [
        { kind: 'styled', style: { disabled }, body: item },
        {
          kind: 'disclosure',
          label: 'Section Heading',
          sidebarDetail: 'Detail',
          expanded: open,
          on: 'group',
          children: [{ kind: 'sidebarRow', title: 'Nested', value: '3', on: 'nested', indentLevel: 1 }],
        },
      ]
      const label = long ? 'Редактировать подборку' : 'Edit'
      const tools: Tool<string>[] = [
        { label, symbol: label, placement: 'navigation', on: 'edit' },
        { label: 'Add', symbol: { icon: 'plus' }, placement: 'bottom', group: 'a', on: 'add' },
        { label: 'Sidebar', symbol: { icon: 'sidebar' }, placement: 'bottom', group: 'b', on: 'side' },
      ]
      if (long)
        tools.push({
          label: 'Поделиться',
          symbol: 'Поделиться',
          placement: 'bottom',
          group: 'c',
          on: 'share',
        })
      host.update({
        kind: 'themed',
        theme: { name: 'hig', kitColors: true },
        base: {
          kind: 'page',
          sidebarStyle: style,
          title: '',
          body: { kind: 'column', children },
          toolbar: toolbar ? tools : [],
          search: toolbar ? { label: 'Search', value: '', on: 'search' } : undefined,
        },
      })
    }
    draw()
    return { draw, events, dispose: host.dispose }
  }, './index.js')
}

test('HIG Sidebar matches both window insets and all three row indentation levels', async ({ page }) => {
  const host = await mount(page)
  for (const [style, top] of [
    ['standard', 32],
    ['floating', 10],
  ] as const) {
    await host.evaluate((h, style) => h.draw({ toolbar: true, style }), style)
    const edit = action(page, 'Edit')
    const label = (await edit.locator('span').boundingBox())!
    const width = Math.max(60, label.width + 2 * 14)
    if (process.platform === 'darwin') expect(width).toBe(60)
    expect(await edit.boundingBox()).toEqual({ x: 10, y: top, width, height: 44 })
    expect(await action(page, 'Add').boundingBox()).toEqual({ x: 210, y: top, width: 44, height: 44 })
    expect(await action(page, 'Sidebar').boundingBox()).toEqual({ x: 266, y: top, width: 44, height: 44 })
    expect(await page.locator('.sl-search-field').boundingBox()).toEqual({
      x: 10,
      y: top + 54,
      width: 300,
      height: 44,
    })
    expect(await action(page, 'Title').boundingBox()).toEqual({
      x: 10,
      y: top + 118,
      width: 300,
      height: 44,
    })
    expect(await action(page, 'Section Heading').boundingBox()).toEqual({
      x: 10,
      y: top + 162,
      width: 300,
      height: 54,
    })
    expect((await action(page, 'Nested').boundingBox())!.y).toBe(top + 216)
  }
  const main = action(page, 'Title')
  for (const level of [0, 1, 2, 8])
    for (const state of ['regular', 'selected', 'disabled', 'branch']) {
      await host.evaluate(
        (h, [level, state]) =>
          h.draw({
            level,
            selected: state === 'selected',
            disabled: state === 'disabled',
            branch: state === 'branch' ? true : undefined,
          }),
        [level, state] as const,
      )
      const title = (await main.locator('.sl-row-title').boundingBox())!
      expect([title.x, title.y, title.height]).toEqual([58 + Math.min(2, level) * 20, 43, 22])
      const detail = (await main.locator('.sl-row-value').boundingBox())!
      expect(detail.x + detail.width).toBeCloseTo(state === 'branch' ? 276 : 294)
      expect(await main.getAttribute('aria-current')).toBe(state === 'selected' ? 'page' : null)
      expect(await main.isDisabled()).toBe(state === 'disabled')
      expect((await main.boundingBox())!.height).toBe(44)
    }
  await host.evaluate(h => h.dispose())
})

test('disclosure and selection have separate targets, bindings and keyboard focus', async ({ page }) => {
  const host = await mount(page)
  await host.evaluate(h => h.draw({ branch: false, rtl: true, selected: true, level: 2 }))
  const toggle = action(page, 'Show albums'),
    main = action(page, 'Title')
  await expect(main).toHaveAccessibleDescription('Detail')
  await expect(main).toHaveAttribute('aria-current', 'page')
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  expect(await toggle.boundingBox()).toEqual({ x: 10, y: 32, width: 44, height: 44 })
  const title = (await main.locator('.sl-row-title').boundingBox())!
  expect(title.x + title.width).toBeCloseTo(222)
  await toggle.tap()
  await host.evaluate(h => h.draw({ branch: true, rtl: true, id: 'v2' }))
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await main.press('Enter')
  await toggle.press('Space')
  expect(await host.evaluate(h => h.events)).toEqual([
    { toggle: ['branch-v1', true] },
    { action: 'open-v2' },
    { toggle: ['branch-v2', false] },
  ])
  await host.evaluate(h => h.draw())
  await expect(main).toBeFocused()
  await host.evaluate(h => h.draw({ disabled: true, branch: true }))
  await expect(toggle).toBeDisabled()
  await expect(main).toBeDisabled()
  const heading = action(page, 'Section Heading')
  await expect(heading).toHaveAccessibleDescription('Detail')
  await heading.press('Enter')
  expect(await host.evaluate(h => h.events.at(-1))).toEqual({ toggle: ['group', false] })
  await action(page, 'Nested').focus()
  await host.evaluate(h => h.draw({ open: false }))
  await expect(heading).toBeFocused()
  await expect(action(page, 'Nested')).toHaveCount(0)
  await host.evaluate(h => h.draw({ open: true }))
  await action(page, 'Nested').tap()
  expect(await host.evaluate(h => h.events.at(-1))).toEqual({ action: 'nested' })
  await host.evaluate(h => h.dispose())
})

test('localized toolbar labels join overflow and return after the window expands', async ({ page }) => {
  const host = await mount(page)
  await host.evaluate(h => h.draw({ long: true, toolbar: true }))
  const toolbar = page.getByRole('toolbar')
  await expect
    .poll(() => toolbar.evaluate(el => el.querySelectorAll('button:not([hidden])').length))
    .toBeLessThan(5)
  const hidden = await toolbar.evaluate(el =>
    [...el.querySelectorAll<HTMLButtonElement>('button[hidden]')]
      .filter(b => b.hasAttribute('data-placement'))
      .map(b => b.title),
  )
  expect(hidden.length).toBeGreaterThan(0)
  const fits = () =>
    toolbar.evaluate(el => {
      const b = el.getBoundingClientRect()
      return [...el.querySelectorAll('button:not([hidden])')].every(button => {
        const r = button.getBoundingClientRect()
        return r.left >= b.left - 1 && r.right <= b.right + 1
      })
    })
  expect(await fits()).toBe(true)
  await page.setViewportSize({ width: 640, height: 802 })
  for (const label of ['Редактировать подборку', 'Поделиться', 'Add', 'Sidebar'])
    await expect(action(page, label)).toBeVisible()
  expect(await fits()).toBe(true)
  await action(page, 'Поделиться').tap()
  expect(await host.evaluate(h => h.events.at(-1))).toEqual({ action: 'share' })
  await host.evaluate(h => h.dispose())
})

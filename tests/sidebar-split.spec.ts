import { expect, test, phone, duo, action, gesture, openRuntime, topStripWidth } from './ui-fixtures'
import type { Page } from '@playwright/test'
import type { SidebarSplit, Split, Scene, UiEvent } from '@sloy/ui'

test.use({ ...phone, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)
test.beforeEach(async ({ page }) => {
  await page.addStyleTag({ url: './themes.css' })
})
async function mount(page: Page) {
  return page.evaluateHandle(async entry => {
    const { createScene }: typeof import('@sloy/ui') = await import(entry)
    const events: UiEvent<string>[] = []
    const host = createScene<string>(document.querySelector('main')!, e => events.push(e), {
      externalBack: true,
    })
    const initial: SidebarSplit<string> = {
      kind: 'sidebarSplit',
      back: 'close',
      backLabel: 'All albums',
      sidebar: {
        title: 'Albums',
        sidebarStyle: 'standard',
        body: {
          kind: 'column',
          children: [
            { kind: 'sidebarRow', title: 'Trips', symbol: { icon: 'star' }, on: 'open' },
            ...Array.from({ length: 35 }, (_, i) => ({ kind: 'infoRow' as const, title: 'Album ' + i })),
          ],
        },
      },
      detail: { title: 'Trips', body: { kind: 'field', label: 'Where', value: 'Bolzano', on: 'edit' } },
    }
    function draw(
      next: Partial<SidebarSplit<string>> = {},
      container: 'root' | 'tab' | 'drawer' | 'home' = 'root',
      kitColors = true,
    ) {
      const pair: SidebarSplit<string> = { ...initial, ...next }
      const triple: Split<string> = {
        kind: 'split',
        sidebar: pair.sidebar,
        detail: pair.detail,
        current: 'content',
        showSidebar: true,
        dismiss: 'dismiss',
        back: 'back',
        content: { title: 'Library', body: { kind: 'button', text: 'Library', on: 'library' } },
      }
      const frame: Scene<string> =
        container === 'home'
          ? { kind: 'page', title: 'Home', body: { kind: 'text', text: 'Welcome' } }
          : container === 'root'
            ? pair
            : {
                kind: 'tabs',
                selected: 'photos',
                items: [{ label: 'Photos', symbol: { icon: 'star' }, id: 'photos', on: 'tab' }],
                content: container === 'tab' ? pair : triple,
              }
      host.update({ kind: 'themed', theme: { name: 'hig', kitColors }, base: frame })
    }
    draw()
    return { host, draw, events, initial }
  }, './index.js')
}
test('compact sidebar is the root, detail alone gets Back, swipe and an up-to-date payload', async ({
  page,
}) => {
  const h = await mount(page)
  const root = page.locator('main')
  await expect(root.locator('.sl-pane')).toHaveCount(2)
  await expect(root.locator('.sl-scrim')).toHaveCount(0)
  expect(await h.evaluate(s => s.host.handleBack())).toBe('unhandled')
  const open = action(page, 'Trips')
  await open.press('Enter')
  await h.evaluate(s => s.draw({ showDetail: true }))
  const close = action(page, 'All albums')
  await expect(close).toBeVisible()
  await expect(open).toHaveCount(0)
  await close.tap()
  await h.evaluate(s => s.draw())
  await expect(open).toBeFocused()
  await gesture(page.locator('[data-column=content]'), 248)
  expect(await h.evaluate(s => s.events)).toEqual([{ action: 'open' }, { action: 'close' }])
  await h.evaluate(s => s.draw({ showDetail: true, back: 'updated' }))
  await gesture(page.locator('[data-column=detail]'), 240)
  await expect.poll(() => h.evaluate(s => s.events.at(-1))).toEqual({ action: 'updated' })
  expect(await h.evaluate(s => s.host.handleBack())).toBe('handled')
  expect(await h.evaluate(s => s.events.length)).toBe(4)
  await h.evaluate(s =>
    s.draw({
      showDetail: true,
      detail: {
        ...s.initial.detail,
        toolbar: [{ placement: 'navigation', symbol: '×', label: 'Finish', on: 'finish' }],
      },
    }),
  )
  await expect(close).toHaveCount(0)
  await action(page, 'Finish').tap()
  expect(await h.evaluate(s => s.events.at(-1))).toEqual({ action: 'finish' })
})
test('the two-column frame retains live input, selection and independent sidebar scroll through a fold', async ({
  page,
}) => {
  await page.setViewportSize({ width: 720, height: 400 })
  const h = await mount(page)
  await h.evaluate(s => s.draw({ showDetail: true, windowed: true, active: true }))
  const root = page.locator('main')
  const leading = page.locator('[data-column=content]')
  const detail = page.locator('[data-column=detail]')
  await expect(leading).toHaveCSS('width', '320px')
  await expect(detail).toHaveCSS('width', '400px')
  await expect(root).toHaveCSS('border-radius', '34px')
  await expect(leading).toHaveCSS('background-color', 'rgb(220, 218, 219)')
  await expect(action(page, 'All albums')).toHaveCount(0)
  expect(await h.evaluate(s => s.host.handleBack())).toBe('unhandled')
  const list = leading.locator('.sl-page-scroll')
  await list.evaluate(e => (e.scrollTop = 180))
  const field = page.getByRole('textbox', { name: 'Where' })
  await field.focus()
  const before = await field.evaluateHandle(el => {
    ;(el as HTMLInputElement).setSelectionRange(1, 5)
    return el
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(root).toHaveAttribute('data-layout', 'stack')
  await expect(action(page, 'All albums')).toBeVisible()
  await expect(field).toBeFocused()
  await page.setViewportSize({ width: 1120, height: 740 })
  await expect(root).toHaveAttribute('data-layout', 'columns')
  await expect(action(page, 'All albums')).toHaveCount(0)
  await expect(field).toBeFocused()
  expect(
    await before.evaluate(el => [
      el === document.activeElement,
      (el as HTMLInputElement).selectionStart,
      (el as HTMLInputElement).selectionEnd,
    ]),
  ).toEqual([true, 1, 5])
  expect(await list.evaluate(e => e.scrollTop)).toBe(180)
  await h.evaluate(s => s.draw({ showDetail: true, windowed: true, active: false }))
  await expect(leading).toHaveCSS('background-color', 'rgb(238, 238, 239)')
  await h.evaluate(s => s.draw({ showDetail: true, windowed: true, active: true }, 'root', false))
  await expect(leading).toHaveCSS('background-color', 'rgb(219, 219, 220)')
  await h.evaluate(s => s.draw({ showDetail: true, windowed: true, active: false }, 'root', false))
  await expect(leading).toHaveCSS('background-color', 'rgb(238, 239, 240)')
  await h.evaluate(s => s.draw({ showDetail: true, sidebarWidth: 355, active: false }))
  await expect(leading).toHaveCSS('width', '355px')
  await expect(leading).toHaveCSS('background-color', 'rgb(238, 239, 240)')
  await expect(root).toHaveCSS('border-radius', '0px')
  await h.evaluate(s => s.draw({ sidebarWidth: 800 }))
  await expect(leading).toHaveCSS('width', '560px')
  await h.evaluate(s => s.draw({}, 'home'))
  await expect(root).not.toHaveAttribute('data-sl-sidebar-split', '')
  await expect(root).not.toHaveAttribute('data-sl-window-inactive', '')
  expect(await root.evaluate(el => el.style.getPropertyValue('--sl-pair-width'))).toBe('')
  expect(await h.evaluate(s => s.events)).toEqual([])
})
test('a retained tab can change between a paired and three-column split without leaving a back route', async ({
  page,
}) => {
  const h = await mount(page)
  await h.evaluate(s => s.draw({ showDetail: true }, 'tab'))
  await expect(action(page, 'All albums')).toBeVisible()
  expect(await h.evaluate(s => s.host.handleBack())).toBe('handled')
  await h.evaluate(s => s.draw({}, 'drawer'))
  await expect(page.locator('.sl-pane')).toHaveCount(3)
  await expect(page.locator('[data-sl-sidebar-split]')).toHaveCount(0)
  await action(page, 'Library').tap()
  await h.evaluate(s => s.draw({}, 'tab'))
  await expect(page.locator('.sl-pane')).toHaveCount(2)
  expect(await h.evaluate(s => s.host.handleBack())).toBe('unhandled')
  expect(await h.evaluate(s => s.events)).toEqual([{ action: 'close' }, { action: 'library' }])
})
test('wide tabs follow only the visible sidebar, preserving the search and row insets', async ({
  page,
}) => {
  const size = { width: 1210, height: 834 }
  await page.setViewportSize(size)
  const h = await mount(page)
  const tabs = await h.evaluateHandle(({ host, initial }) => {
    document.documentElement.style.setProperty('--sl-safe', '32px')
    function draw({ plain = false, width = 320, rtl = false } = {}) {
      document.documentElement.dir = rtl ? 'rtl' : 'ltr'
      const split: SidebarSplit<string> = {
        ...initial,
        sidebarWidth: width,
        active: true,
        sidebar: {
          ...initial.sidebar,
          title: '',
          search: { label: 'Search', value: '', on: 'search' },
          toolbar: [{ label: 'Edit', symbol: 'Edit', placement: 'navigation', on: 'edit' }],
          body: {
            kind: 'column',
            children: [
              { kind: 'sidebarRow', title: 'Trips', on: 'open', selected: true, value: '2' },
              { kind: 'sidebarRow', title: 'Work', on: 'work' },
            ],
          },
        },
        detail: {
          ...initial.detail,
          toolbar: [{ label: 'Add', symbol: { icon: 'star' }, placement: 'primary', on: 'add' }],
        },
      }
      host.update({
        kind: 'themed',
        theme: { name: 'hig', kitColors: true },
        base: {
          kind: 'tabs',
          topBarOnWide: true,
          sidebarButton: plain ? undefined : ['Sidebar', 'sidebar'],
          items: Array.from({ length: 6 }, (_, i) => ({
            id: String(i),
            on: String(i),
            label: 'Tab ' + i,
            symbol: { icon: i === 5 ? 'search' : 'home' },
            role: i === 5 ? 'search' : undefined,
          })),
          selected: plain ? '1' : '0',
          content: plain ? { kind: 'page', title: 'Plain', body: { kind: 'text', text: 'Plain' } } : split,
        },
      })
    }
    draw()
    return { draw }
  })
  const strip = page.locator('.sl-top-tabs')
  const sidebar = page.locator('.sl-tab-panel:not([hidden]) [data-column=content]')
  const rows = sidebar.locator('.sl-sidebar-row')
  await expect(sidebar).toHaveCSS('width', '320px')
  expect(await sidebar.boundingBox()).toEqual({ x: 0, y: 0, width: 320, height: 834 })
  await expect(page.locator('[data-column=detail]')).toHaveCSS('border-inline-start-width', '0px')
  expect(await sidebar.locator('.sl-search-field').boundingBox()).toEqual({
    x: 10,
    y: 86,
    width: 300,
    height: 44,
  })
  expect(await rows.first().boundingBox()).toEqual({ x: 10, y: 150, width: 300, height: 44 })
  expect((await rows.last().boundingBox())!.y).toBe(194)
  expect(
    await sidebar.evaluate(el => {
      // Engines serialize relative colors differently. Compare the sRGB result.
      const ink = document.createElement('canvas').getContext('2d')!
      return ['.sl-sidebar-row', '.sl-search-field', '.sl-row-value'].map((selector, i) => {
        const style = getComputedStyle(el.querySelector(selector)!)
        ink.fillStyle = i === 2 ? style.color : style.backgroundColor
        ink.fillRect(0, 0, 1, 1)
        return [...ink.getImageData(0, 0, 1, 1).data].slice(0, 3)
      })
    }),
  ).toEqual([
    [201, 201, 202],
    [197, 197, 200],
    [60, 60, 61],
  ])
  const expectedWidth = await topStripWidth(strip)
  expect(await strip.boundingBox()).toMatchObject({ y: 32, width: expectedWidth, height: 44 })
  // Splitting a fractional advance across two auto margins can leave a
  // half layout unit on one side. Integral widths still center exactly.
  const centeredAt = (target: number) =>
    expect
      .poll(async () => {
        const { x, width } = (await strip.boundingBox())!
        const error = Math.abs(x + width / 2 - target)
        return error <= (Number.isInteger(width) ? 0 : 1 / 128)
      })
      .toBe(true)
  await centeredAt(765)
  await tabs.evaluate(s => s.draw({ width: 400 }))
  await centeredAt(805)
  await tabs.evaluate(s => s.draw({ plain: true }))
  await centeredAt(605)
  await tabs.evaluate(s => s.draw({ width: 400, rtl: true }))
  await centeredAt(405)
  await page.setViewportSize({ width: 720, height: 900 })
  await expect(sidebar).toHaveCSS('width', '360px')
  await centeredAt(180)
  const bar = (await strip.boundingBox())!
  expect((await action(page, 'Add').boundingBox())!.y).toBeGreaterThanOrEqual(bar.y + bar.height)
  await page.setViewportSize(phone.viewport)
  await expect(strip).toHaveCount(0)
  await page.setViewportSize(size)
  await centeredAt(405)
})

test.describe('Duo', () => {
  test.use({ ...duo, viewport: duo.screen })
  test('the paired route owns one navigation command on either physical edge', async ({ page }) => {
    await page.evaluate(() => Object.defineProperty(window, 'screenX', { value: 0, configurable: true }))
    const h = await mount(page)
    await h.evaluate(s => s.draw({ showDetail: true }))
    const rail = page.locator('[data-column=detail] .sl-toolbar[aria-orientation=vertical]')
    const close = action(rail, 'All albums')
    await expect(close).toHaveCount(1)
    await expect(close).toBeVisible()
    expect((await close.boundingBox())!.x).toBeGreaterThan(350)
    // The outer display has no sibling. Move to an actual paired viewport.
    await h.evaluate(s => s.host.swapSide())
    await expect(page.locator('html')).not.toHaveAttribute('data-sl-window-side', /.+/)
    await page.setViewportSize({ width: 469, height: 669 })
    await expect(page.locator('html')).toHaveAttribute('data-sl-window-side', 'left')
    await expect.poll(async () => (await close.boundingBox())!.x).toBeLessThan(50)
    await h.evaluate(s => s.host.swapSide())
    await expect(page.locator('html')).toHaveAttribute('data-sl-window-side', 'right')
    await expect.poll(async () => (await close.boundingBox())!.x).toBeGreaterThan(350)
    await close.tap()
    expect(await h.evaluate(s => s.events)).toEqual([{ action: 'close' }])
  })
})

for (const owner of ['root', 'tab'] as const) {
  test(
    'folding a ' + owner + ' split preserves unacknowledged edits until the next model frame',
    async ({ page }) => {
      await page.setViewportSize({ width: 951, height: 587 })
      const session = await mount(page)
      const render = (value: string) =>
        session.evaluate(
          (s, { owner, value }) =>
            s.draw(
              {
                showDetail: true,
                detail: {
                  ...s.initial.detail,
                  titleDisplayMode: 'large',
                  search: { label: 'Search', value: '', on: 'filter' },
                  bottomBar: { kind: 'growingEditor', label: 'Draft', value, on: 'draft' },
                },
              },
              owner,
            ),
          { owner, value },
        )
      await render('ABCD')
      const back = action(page, 'All albums')
      const body = page.getByRole('textbox', { name: 'Where' })
      const search = page.getByRole('searchbox')
      const input = page.getByRole('textbox', { name: 'Draft' })
      await expect(back).toHaveCount(0)
      await expect(page.locator('.sl-title-threshold')).toHaveCount(0)
      await body.fill('Milano')
      await search.fill('Mi')
      await input.focus()
      await input.evaluate(el => (el as HTMLTextAreaElement).setSelectionRange(2, 3))
      await input.press('Backspace')
      await expect(input).toHaveValue('ABD')
      const before = await input.elementHandle()
      const events = await session.evaluate(s => s.events)
      expect(events.filter(e => 'input' in e && e.input[0] === 'draft')).toEqual([
        { input: ['draft', 'ABD'] },
      ])
      for (const small of [true, false]) {
        await page.setViewportSize(small ? { width: 466, height: 596 } : { width: 951, height: 587 })
        await expect(back).toHaveCount(small ? 1 : 0)
        expect(
          await before!.evaluate(el => {
            const field = el as HTMLTextAreaElement
            return [field === document.activeElement, field.value, field.selectionStart, field.selectionEnd]
          }),
        ).toEqual([true, 'ABD', 2, 2])
        await expect(body).toHaveValue('Milano')
        await expect(search).toHaveValue('Mi')
        expect(await session.evaluate(s => s.events)).toEqual(events)
      }
      await render('ABCD')
      await expect(input).toHaveValue('ABCD')
      await expect(body).toHaveValue('Bolzano')
      await expect(search).toHaveValue('')
      await session.evaluate(s => s.host.dispose())
    },
  )
}

test('detail toolbar follows the sidebar column with 10pt insets in LTR and RTL', async ({ page }) => {
  await page.setViewportSize({ width: 1210, height: 834 })
  await page.evaluate(() => document.documentElement.style.setProperty('--sl-safe', '32px'))
  const app = await page.evaluateHandle(async entry => {
    const ui: typeof import('@sloy/ui') = await import(entry)
    const host = ui.createScene<string>(document.querySelector('main')!, () => {})
    const draw = async (rtl: boolean) => {
      document.documentElement.dir = rtl ? 'rtl' : 'ltr'
      const item = (k: number) => ({
        kind: 'sidebarRow' as const,
        symbol: '⬚',
        title: 'Title',
        value: 'Detail',
        on: 'select' + k,
      })
      host.update({
        kind: 'themed',
        theme: { name: 'hig', kitColors: true },
        base: {
          kind: 'tabs',
          topBarOnWide: true,
          sidebarButton: ['Sidebar', 'side'],
          selected: '0',
          items: Array.from({ length: 6 }, (_, i) => ({
            id: String(i),
            label: i === 5 ? 'Search' : 'Tab ' + (i + 1),
            symbol: i === 5 ? ({ icon: 'search' } as const) : ({ icon: 'home' } as const),
            role: i === 5 ? ('search' as const) : undefined,
            on: String(i),
          })),
          content: {
            kind: 'sidebarSplit',
            active: true,
            back: 'back',
            sidebar: {
              sidebarStyle: 'standard',
              title: '',
              search: { label: 'Search', value: '', on: 'search' },
              toolbar: [{ label: 'Edit', symbol: 'Edit', placement: 'navigation', on: 'edit' }],
              body: { kind: 'column', children: [item(0)] },
            },
            detail: {
              title: 'Title',
              subtitle: 'Subtitle',
              titleDisplayMode: 'large',
              background: 'panel',
              body: { kind: 'column', children: [] },
              toolbar: [
                { label: 'Back', symbol: { icon: 'back' }, placement: 'navigation', on: 'back' },
                { label: 'Action 1', symbol: '⬚', placement: 'primary', on: 'action1', group: '1' },
                { label: 'Action 2', symbol: '⬚', placement: 'primary', on: 'action2', group: '2' },
              ],
            },
          },
        },
      })
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
    }
    const box = (selector: string) => {
      const el = document.querySelector(selector)
      if (!el) return null
      const b = el.getBoundingClientRect()
      return [b.x, b.y, b.width, b.height]
    }
    const measure = () => ({
      detail: box('[data-column=detail]'),
      toolbar: box('.sl-pane[data-column=detail] .sl-toolbar'),
      back: box('button[aria-label="Back"]'),
      end: box('button[aria-label="Action 2"]'),
    })
    return { draw, measure, dispose: () => host.dispose() }
  }, './index.js')
  await app.evaluate(m => m.draw(false))
  let data = await app.evaluate(m => m.measure())
  // Source asset: fixed 878pt toolbar in the 890pt column with 10pt inner
  // padding (trailing action at 1144). The component toolbar is fluid:
  // column - 20pt, keeping the same 10pt inset on both physical sides.
  expect(data.detail).toEqual([320, 0, 890, 834])
  expect(data.toolbar).toEqual([330, 32, 870, 44])
  expect(data.back).toEqual([330, 32, 44, 44])
  expect(data.end).toEqual([1156, 32, 44, 44])
  await page.setViewportSize({ width: 1100, height: 834 })
  await expect.poll(() => app.evaluate(m => m.measure().detail?.[2])).toBe(780)
  data = await app.evaluate(m => m.measure())
  expect(data.toolbar).toEqual([330, 32, 760, 44])
  expect(data.end).toEqual([1046, 32, 44, 44])
  await page.setViewportSize({ width: 1210, height: 834 })
  await app.evaluate(m => m.draw(true))
  data = await app.evaluate(m => m.measure())
  expect(data.detail).toEqual([0, 0, 890, 834])
  expect(data.toolbar).toEqual([10, 32, 870, 44])
  expect(data.back).toEqual([836, 32, 44, 44])
  expect(data.end).toEqual([10, 32, 44, 44])
  await app.evaluate(m => m.dispose())
})

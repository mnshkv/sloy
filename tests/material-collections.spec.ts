import { action, expect, openRuntime, phone, test } from './ui-fixtures'
import type { CardStyle, ListStyle, UiEvent, View, ViewLayout, ViewStyle } from '@sloy/ui'
import type { Locator, Page } from '@playwright/test'

type UI = typeof import('@sloy/ui')
test.use({ ...phone, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)
test.beforeEach(async ({ page }) => {
  await page.addStyleTag({ url: './themes.css' })
})

async function mount(page: Page, body: View<string>, width = 280) {
  return page.evaluateHandle(
    async ({ entry, body, width }) => {
      const ui: UI = await import(entry)
      const root = document.querySelector('main')!
      root.style.width = width + 'px'
      const theme = ui.createThemeScope(root)
      theme.update({ name: 'material3' })
      const events: UiEvent<string>[] = []
      const view = ui.createView<string>(root, event => events.push(event))
      view.update(body)
      return { root, theme, view, events, luminance: ui.colorLuminance }
    },
    { entry: './index.js', body, width },
  )
}

function typography(node: Locator) {
  return node.evaluate(el => {
    const s = getComputedStyle(el)
    return [s.fontWeight, s.fontSize, s.lineHeight, s.letterSpacing].map(parseFloat)
  })
}

test('standard and segmented lists match the six-item, single and multi-line variants', async ({
  page,
}) => {
  const model = await mount(page, { kind: 'list', children: [] })
  const samples = await model.evaluate(({ root, view }) => {
    const result = []
    for (const listStyle of [undefined, 'fullWidth', 'insetGrouped'] as const)
      for (const multi of [false, true]) {
        view.update({
          kind: 'styled',
          style: { listStyle },
          body: {
            kind: 'list',
            children: Array.from({ length: 6 }, (_, i) => ({
              kind: 'actionRow',
              title: 'Label ' + i,
              subtitle: multi ? 'Supporting text' : undefined,
              symbol: { icon: 'folder' },
              accessory: { icon: 'star' },
              value: '⌘C',
              on: String(i),
            })),
          },
        })
        const list = root.firstElementChild!
        const bounds = list.getBoundingClientRect()
        const rows = Array.from(list.children, el => {
          const b = el.getBoundingClientRect()
          return [b.x - bounds.x, b.y - bounds.y, b.width, b.height]
        })
        result.push([bounds.width, bounds.height, getComputedStyle(list).borderRadius, rows])
      }
    return result
  })
  const geometry = (height: number, gap: number) =>
    Array.from({ length: 6 }, (_, i) => [0, (height + gap) * i, 280, height])
  expect(samples).toEqual([
    [280, 312, '0px', geometry(52, 0)],
    [280, 384, '0px', geometry(64, 0)],
    [280, 312, '0px', geometry(52, 0)],
    [280, 384, '0px', geometry(64, 0)],
    [280, 322, '16px', geometry(52, 2)],
    [280, 394, '16px', geometry(64, 2)],
  ])
  const row = action(page, 'Label 0')
  await expect(row).toHaveAccessibleDescription('Supporting text ⌘C')
  await expect(row).toHaveCSS('background-color', 'rgb(254, 247, 255)')
  await expect(row).toHaveCSS('border-radius', '4px')
  expect(await row.locator('.sl-row-symbol svg').boundingBox()).toEqual({
    x: 16,
    y: 22,
    width: 20,
    height: 20,
  })
  expect(await row.locator('.sl-row-accessory svg').boundingBox()).toEqual({
    x: 244,
    y: 22,
    width: 20,
    height: 20,
  })
  expect((await row.locator('.sl-row-content').boundingBox())!.x).toBe(48)
  const trailing = (await row.locator('.sl-row-value').boundingBox())!
  expect(trailing.x + trailing.width).toBe(236)
  expect(await typography(row.locator('.sl-row-title'))).toEqual([400, 16, 24, 0.5])
  expect(await typography(row.locator('.sl-row-detail'))).toEqual([400, 14, 20, 0.25])
  expect(await typography(row.locator('.sl-row-value'))).toEqual([500, 14, 20, 0.1])
  await row.tap()
  expect(await model.evaluate(m => m.events)).toEqual([{ action: '0' }])
})

test('list separators keep their own height and mirror individual insets', async ({ page }) => {
  const list = (listStyle: ListStyle, custom = false): View<string> => ({
    kind: 'styled',
    style: { listStyle },
    body: {
      kind: 'list',
      children: [
        { kind: 'actionRow', title: 'First', on: 'first' },
        {
          kind: 'styled',
          style: { layout: custom ? { listRowInsets: [16, 0] } : undefined },
          body: { kind: 'divider', axis: 'horizontal' },
        },
        { kind: 'actionRow', title: 'Last', on: 'last' },
      ],
    },
  })
  const model = await mount(page, list('grouped'), 320)
  const line = page.getByRole('separator')
  await expect(line).toHaveAttribute('aria-orientation', 'horizontal')
  await expect(line).toHaveCSS('background-color', 'rgb(202, 196, 208)')
  expect(await line.boundingBox()).toEqual({ x: 16, y: 52, width: 288, height: 1 })
  await model.evaluate((m, v) => m.view.update(v), list('fullWidth'))
  expect(await line.boundingBox()).toEqual({ x: 0, y: 52, width: 320, height: 1 })
  await model.evaluate((m, v) => m.view.update(v), list('fullWidth', true))
  expect(await line.boundingBox()).toEqual({ x: 16, y: 52, width: 304, height: 1 })
  await model.evaluate(m => {
    m.root.dir = 'rtl'
  })
  expect(await line.boundingBox()).toEqual({ x: 0, y: 52, width: 304, height: 1 })
  expect((await action(page, 'Last').boundingBox())!.y).toBe(53)
})

test('a section retains one heading and a single native target per row across state changes', async ({
  page,
}) => {
  const section = (disabled: boolean): View<string> => ({
    kind: 'styled',
    style: { disabled, listStyle: 'insetGrouped' },
    body: {
      kind: 'section',
      title: 'Section Header',
      headerAction: ['Edit', 'edit'],
      children: [
        { kind: 'checkRow', title: 'Archive', state: 'mixed', on: 'archive' },
        { kind: 'switchRow', title: 'Sync', checked: true, subtitle: 'Wi-Fi', on: 'sync' },
        {
          kind: 'contentButton',
          row: true,
          selected: true,
          label: 'Open',
          on: 'open',
          body: { kind: 'text', text: 'Open' },
        },
      ],
    },
  })
  const model = await mount(page, section(false))
  const heading = page.getByRole('heading', { name: 'Section Header', level: 2 })
  await expect(heading).toHaveCount(1)
  expect(await typography(heading)).toEqual([500, 14, 20, 0.1])
  await expect(page.locator('.sl-section-header')).toHaveCSS('height', '56px')
  const check = page.getByRole('checkbox', { name: 'Archive' })
  await expect(check).toBeChecked({ indeterminate: true })
  const checkRow = page.locator('.sl-check-row')
  expect(await checkRow.boundingBox()).toEqual({ x: 0, y: 56, width: 280, height: 68 })
  expect(await check.boundingBox()).toEqual({ x: 31, y: 81, width: 18, height: 18 })
  expect((await checkRow.locator('.sl-row-title').boundingBox())!.x).toBe(76)
  const toggle = page.getByRole('switch', { name: 'Sync' })
  await expect(toggle).toHaveAccessibleDescription('Wi-Fi')
  expect(await toggle.boundingBox()).toEqual({ x: 212, y: 142, width: 52, height: 32 })
  const selected = action(page, 'Open')
  await expect(selected).toHaveAttribute('aria-current', 'page')
  await expect(selected).toHaveCSS('background-color', 'rgb(232, 222, 248)')
  await expect(selected).toHaveCSS('border-radius', '16px')
  expect(await typography(selected.locator('.sl-text'))).toEqual([400, 16, 24, 0.5])
  await action(page, 'Edit').tap()
  await checkRow.getByText('Archive').tap()
  await toggle.press('Space')
  await selected.press('Enter')
  await model.evaluate((m, body) => m.view.update(body), section(true))
  for (const control of [action(page, 'Edit'), check, toggle, selected])
    await expect(control).toBeDisabled()
  await expect(page.getByText('Wi-Fi')).toHaveCSS('color', 'rgb(29, 27, 32)')
  await expect(selected.locator('.sl-content-label')).toHaveCSS('opacity', '0.38')
  await selected.dispatchEvent('click')
  expect(await model.evaluate(m => m.events)).toEqual([
    { action: 'edit' },
    { toggle: ['archive', true] },
    { toggle: ['sync', false] },
    { action: 'open' },
  ])
})

test('full-width and inset sections keep mirrored insets, focus and large type inside a stack', async ({
  page,
}) => {
  const model = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const scene = ui.createScene<string>(document.querySelector('main')!, () => {})
    function draw(listStyle: ListStyle, leading?: number, long = false) {
      scene.update({
        kind: 'themed',
        theme: { name: 'material3' },
        base: {
          kind: 'stack',
          back: 'back',
          pages: [
            {
              id: 'root',
              page: {
                title: '',
                body: {
                  kind: 'styled',
                  style: { listStyle },
                  body: {
                    kind: 'column',
                    children: ['A', 'B'].map(title => ({
                      kind: 'section',
                      title,
                      children: [
                        { kind: 'infoRow', title: 'Title' },
                        {
                          kind: 'styled',
                          style: {
                            layout: { listRowInsets: leading === undefined ? undefined : [leading, 16] },
                          },
                          body: {
                            kind: 'actionRow',
                            title: 'Open ' + title,
                            subtitle: long ? 'Подпись'.repeat(20) : 'Subtitle',
                            on: 'go',
                          },
                        },
                      ],
                    })),
                  },
                },
              },
            },
          ],
        },
      })
    }
    draw('fullWidth', 36)
    return { draw }
  }, './index.js')
  const list = page.locator('.sl-form-body').first()
  const row = action(page, 'Open A')
  const header = page.getByRole('heading', { name: 'A', exact: true })
  expect(await typography(header)).toEqual([500, 14, 20, 0.1])
  await expect(header).toHaveCSS('padding', '18px 16px')
  await expect(header).toHaveCSS('height', '56px')
  expect((await list.boundingBox())!.x).toBe(0)
  expect((await list.boundingBox())!.width).toBe(390)
  expect((await row.boundingBox())!.x).toBe(36)
  expect((await row.boundingBox())!.width).toBe(338)
  await row.focus()
  await model.evaluate(m => m.draw('insetGrouped', 36))
  await expect(row).toBeFocused()
  expect((await list.boundingBox())!.x).toBe(16)
  expect((await list.boundingBox())!.height).toBe(118)
  expect((await row.boundingBox())!.x).toBe(52)
  await page.evaluate(() => (document.documentElement.dir = 'rtl'))
  expect((await row.boundingBox())!.x).toBe(32)
  await model.evaluate(m => m.draw('insetGrouped'))
  await expect(row).not.toHaveAttribute('data-sl-row-insets')
  await expect(row).toBeFocused()
  expect((await row.boundingBox())!.x).toBe(16)
  await page.setViewportSize({ width: 280, height: 720 })
  await page.evaluate(() => (document.documentElement.style.fontSize = '22px'))
  await model.evaluate(m => m.draw('insetGrouped', 4096, true))
  expect((await row.boundingBox())!.height).toBeGreaterThan(64)
  for (const el of [row, list, page.locator('.sl-page-scroll')])
    expect(await el.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
  await model.evaluate(m => m.draw('fullWidth'))
  await expect(list).toHaveCSS('border-radius', '0px')
  await expect(row).toBeFocused()
})

test('filter chips retain keyed focus and expose selection without hardcoding the font width', async ({
  page,
}) => {
  function filters(selected: boolean, reorder = false, long = false): View<string> {
    const items = [
      { id: '1', label: long ? 'Длинныйфильтр'.repeat(8) : 'Label', selected, on: 'tag' },
      { id: '2', label: 'Other', selected: false, disabled: true, on: 'other' },
      { id: '3', label: 'Locked', selected: true, disabled: true, on: 'locked' },
    ]
    return { kind: 'filterChips', label: 'Filters', items: reorder ? items.reverse() : items }
  }
  const model = await mount(page, filters(false), 360)
  const group = page.getByRole('group', { name: 'Filters' })
  const button = action(group, 'Label')
  const face = button.locator('span')
  const initial = (await button.boundingBox())!
  expect(initial.height).toBe(48)
  expect((await face.boundingBox())!.y).toBe(8)
  expect((await face.boundingBox())!.height).toBe(32)
  expect((await action(group, 'Other').boundingBox())!.x - initial.width).toBe(8)
  await expect(face).toHaveCSS('border-radius', '12px')
  await expect(face).toHaveCSS('padding', '6px 16px')
  await expect(face).toHaveCSS('color', 'rgb(73, 69, 79)')
  await expect(face).toHaveCSS('box-shadow', /rgb\(202, 196, 208\).*1px/)
  expect(await typography(face)).toEqual([500, 14, 20, 0.1])
  await expect(button).toHaveAttribute('aria-pressed', 'false')
  await button.press('Space')
  await model.evaluate((m, body) => m.view.update(body), filters(true))
  await expect(button).toHaveAttribute('aria-pressed', 'true')
  await expect(button).toBeFocused()
  await expect(face).toHaveCSS('color', 'rgb(74, 68, 89)')
  await expect(face).toHaveCSS('box-shadow', 'none')
  await expect(face).toHaveCSS('border-radius', '48px')
  await expect(face).toHaveCSS('padding-inline-start', '8px')
  expect((await button.boundingBox())!.width - initial.width).toBeCloseTo(14, 1)
  expect(
    await face.evaluate(el => {
      const check = getComputedStyle(el, '::before')
      return [
        parseFloat(check.marginLeft) + parseFloat(check.width) + parseFloat(check.marginRight),
        getComputedStyle(el).columnGap,
      ]
    }),
  ).toEqual([18, '4px'])
  await model.evaluate((m, body) => m.view.update(body), filters(true, true))
  await expect(button).toBeFocused()
  await button.press('Enter')
  for (const label of ['Other', 'Locked']) {
    const disabled = action(group, label)
    await expect(disabled).toBeDisabled()
    await expect(disabled).toHaveCSS('opacity', '1')
    await disabled.dispatchEvent('click')
  }
  expect(await model.evaluate(m => m.events)).toEqual([
    { toggle: ['tag', true] },
    { toggle: ['tag', false] },
  ])
  await model.evaluate(
    (m, body) => {
      m.root.dir = 'rtl'
      m.root.style.width = '184px'
      document.documentElement.style.fontSize = '22px'
      m.view.update(body)
    },
    filters(true, true, true),
  )
  const long = group.getByRole('button').last()
  await expect(long).toBeFocused()
  expect((await long.boundingBox())!.height).toBeGreaterThan(48)
  expect(await group.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
})

test('outlined card and large and small badges respect dark mode, overrides and theme boundaries', async ({
  page,
}) => {
  const model = await mount(
    page,
    {
      kind: 'column',
      children: [
        {
          kind: 'card',
          children: [
            { kind: 'heading', text: 'Title' },
            { kind: 'text', text: 'Subtitle' },
          ],
        },
        {
          kind: 'row',
          children: [
            { kind: 'badge', text: '3' },
            { kind: 'badge', text: '99+' },
            { kind: 'badge', text: '123456789' },
            { kind: 'badge', text: '' },
          ],
        },
        { kind: 'styled', style: { theme: { name: 'hig' } }, body: { kind: 'badge', text: 'HIG' } },
      ],
    },
    360,
  )
  const card = page.locator('.sl-card')
  await expect(card).toHaveCSS('padding', '16px')
  await expect(card).toHaveCSS('border-radius', '12px')
  await expect(card).toHaveCSS('background-color', 'rgb(254, 247, 255)')
  await expect(card).toHaveCSS('box-shadow', /rgb\(202, 196, 208\).*1px/)
  await expect(card).toHaveCSS('height', '76px')
  expect(await typography(card.getByRole('heading'))).toEqual([400, 16, 24, 0.5])
  expect(await typography(card.getByText('Subtitle'))).toEqual([400, 14, 20, 0.25])
  const badges = page.locator('.sl-row .sl-badge')
  const badge = badges.first()
  await expect(badge).toHaveCSS('background-color', 'rgb(179, 38, 30)')
  await expect(badge).toHaveCSS('color', 'rgb(255, 255, 255)')
  await expect(badge).toHaveCSS('width', '16px')
  await expect(badge).toHaveCSS('height', '16px')
  expect(await typography(badge)).toEqual([500, 11, 16, 0.5])
  expect((await badges.nth(1).boundingBox())!.width).toBeGreaterThan(16)
  await expect(badges.nth(1)).toHaveText('99+')
  await expect(badges.nth(2)).toHaveCSS('width', '34px')
  await expect(badges.nth(2)).toHaveText('123456789')
  expect((await badges.nth(2).boundingBox())!.height).toBeGreaterThan(16)
  expect(await badges.nth(2).evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await expect(badges.last()).toHaveCSS('width', '6px')
  await expect(badges.last()).toHaveCSS('height', '6px')
  await expect(page.getByText('HIG')).not.toHaveCSS('font-size', '11px')
  await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'))
  await expect(card).toHaveCSS('background-color', 'rgb(20, 18, 24)')
  await expect(badge).toHaveCSS('background-color', 'rgb(242, 184, 181)')
  await expect(badge).toHaveCSS('color', 'rgb(96, 20, 16)')
  await model.evaluate(m =>
    m.theme.update({
      name: 'material3',
      radius: 6,
      colors: { danger: [0x112233, 0x334455], background: [0xfefffd, 0x223344] },
    }),
  )
  await expect(card).toHaveCSS('border-radius', '6px')
  await expect(card).toHaveCSS('background-color', 'rgb(34, 51, 68)')
  await expect(badge).toHaveCSS('background-color', 'rgb(51, 68, 85)')
})

for (const profile of ['index', 'page', 'stack', 'stack-images']) {
  test(
    profile + ' reuses a horizontal card slot across style, theme and action changes',
    async ({ page }) => {
      if (profile !== 'index') {
        await page.reload()
        await page.locator('link[rel=stylesheet]').evaluate(link => link.remove())
        await page.addStyleTag({ url: './' + profile + '.css' })
        await page.addStyleTag({ url: profile === 'page' ? './page-themes.css' : './stack-themes.css' })
      }
      const model = await page.evaluateHandle(
        async entry => {
          const ui: typeof import('@sloy/ui/page') = await import(entry)
          const root = document.querySelector('main')!
          root.style.width = '360px'
          const events: UiEvent<string>[] = []
          const view = ui.createView<string>(root, event => events.push(event))
          // Mutate the same style object to exercise the host's primitive snapshots.
          const style: ViewStyle = {}
          function draw(cardStyle?: CardStyle, name = 'material3') {
            style.theme = { name }
            style.cardStyle = cardStyle
            view.update({
              kind: 'styled',
              style,
              body: {
                kind: 'card',
                children: [
                  {
                    kind: 'row',
                    children: [
                      {
                        kind: 'column',
                        children: [
                          { kind: 'heading', text: 'Header' },
                          { kind: 'text', text: 'Subhead' },
                        ],
                      },
                      { kind: 'button', text: 'Open', on: cardStyle ?? 'default' },
                    ],
                  },
                ],
              },
            })
          }
          draw('outlined')
          return { draw, events }
        },
        './' + profile + '.js',
      )
      const card = page.locator('main > .sl-card')
      const title = card.getByRole('heading', { name: 'Header' })
      const subtitle = card.getByText('Subhead')
      const button = action(card, 'Open')
      await button.focus()
      expect(await card.boundingBox()).toEqual({ x: 0, y: 0, width: 360, height: 80 })
      await expect(card).toHaveCSS('padding', '16px')
      await expect(card).toHaveCSS('border-radius', '12px')
      await expect(card).toHaveCSS('background-color', 'rgb(254, 247, 255)')
      await expect(card).toHaveCSS('box-shadow', /rgb\(202, 196, 208\).*1px/)
      await expect(card.locator('.sl-row')).toHaveCSS('column-gap', '16px')
      await expect(card.locator('.sl-column')).toHaveCSS('row-gap', '4px')
      expect(await typography(title)).toEqual([500, 16, 24, 0.15])
      expect(await typography(subtitle)).toEqual([400, 14, 20, 0.25])
      await expect(subtitle).toHaveCSS('color', 'rgb(29, 27, 32)')
      await model.evaluate(m => m.draw('elevated'))
      await expect(card).toHaveCSS('background-color', 'rgb(247, 242, 250)')
      await expect(card).toHaveCSS('box-shadow', /0\.15.*1px 3px 1px.*0\.3.*1px 2px/)
      await expect(button).toBeFocused()
      await button.press('Enter')
      await model.evaluate(m => m.draw('filled'))
      await expect(card).toHaveCSS('background-color', 'rgb(230, 224, 233)')
      await expect(card).toHaveCSS('box-shadow', 'none')
      await expect(button).toBeFocused()
      await model.evaluate(m => m.draw('elevated', 'hig'))
      await expect(card).toHaveCSS('background-color', 'rgb(255, 255, 255)')
      await expect(card).toHaveCSS('border-radius', '16px')
      await expect(card).toHaveCSS('box-shadow', 'none')
      await model.evaluate(m => m.draw())
      await expect(card).not.toHaveAttribute('data-sl-card-style')
      await expect(card).toHaveCSS('background-color', 'rgb(254, 247, 255)')
      await expect(card).toHaveCSS('box-shadow', /rgb\(202, 196, 208\).*1px/)
      await expect(button).toBeFocused()
      await button.press('Space')
      expect(await model.evaluate(m => m.events)).toEqual([{ action: 'elevated' }, { action: 'default' }])
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '22px'
        const main = document.querySelector('main')!
        main.style.width = '280px'
        main.dir = 'rtl'
      })
      expect((await card.boundingBox())!.height).toBeGreaterThan(80)
      expect((await button.boundingBox())!.x).toBeLessThan((await title.boundingBox())!.x)
      expect(await card.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
      await expect(button).toBeFocused()
    },
  )
}

test('card overrides win independently and clear without leaking into nested cards', async ({ page }) => {
  const draw = (cardStyle: CardStyle, layout?: ViewLayout): View<string> => ({
    kind: 'styled',
    style: { cardStyle, layout },
    body: {
      kind: 'card',
      children: [
        { kind: 'text', text: 'Body' },
        {
          kind: 'styled',
          style: { layout: { textStyle: 'title', foreground: 'danger' } },
          body: { kind: 'text', text: 'Custom' },
        },
        { kind: 'card', children: [{ kind: 'text', text: 'Nested' }] },
      ],
    },
  })
  const model = await mount(
    page,
    draw('elevated', { surface: 'accent', shadow: 'none', gap: 9, cornerRadius: 7 }),
  )
  await model.evaluate(m =>
    m.theme.update({ name: 'material3', spacing: 8, colors: { accent: [0x123456, 0xccddff] } }),
  )
  const card = page.locator('main > .sl-card')
  const body = card.getByText('Body')
  await expect(card).toHaveCSS('background-color', 'rgb(18, 52, 86)')
  await expect(card).toHaveCSS('box-shadow', 'none')
  await expect(card).toHaveCSS('border-radius', '7px')
  await expect(card).toHaveCSS('row-gap', '9px')
  await expect(card).toHaveCSS('padding', '8px')
  await expect(body).toHaveCSS('color', 'rgb(255, 255, 255)')
  await expect(card.getByText('Custom')).toHaveCSS('color', 'rgb(179, 38, 30)')
  await expect(card.getByText('Custom')).not.toHaveCSS('font-size', '14px')
  await expect(card.locator('.sl-card')).toHaveCSS('background-color', 'rgb(254, 247, 255)')
  await expect(card.locator('.sl-card')).toHaveCSS('box-shadow', /inset/)
  await model.evaluate(
    (m, v) => m.view.update(v),
    draw('outlined', {
      background: 'accent',
      foreground: 'onAccent',
      border: { width: 2, color: 'danger' },
    }),
  )
  await expect(card).toHaveCSS('border-top-width', '2px')
  await expect(card).toHaveCSS('border-top-style', 'solid')
  await expect(card).toHaveCSS('border-top-color', 'rgb(179, 38, 30)')
  await expect(card).toHaveCSS('box-shadow', 'none')
  await expect(body).toHaveCSS('color', 'rgb(255, 255, 255)')
  await model.evaluate((m, v) => m.view.update(v), draw('filled', { shadow: 'medium' }))
  await expect(card).toHaveCSS('box-shadow', /4px 12px/)
  await expect(card).toHaveCSS('background-color', 'rgb(230, 224, 233)')
  await expect(body).toHaveCSS('color', 'rgb(73, 69, 79)')
  await model.evaluate((m, v) => m.view.update(v), draw('outlined'))
  await model.evaluate(m => m.theme.update({ name: 'material3' }))
  await expect(card).toHaveCSS('box-shadow', /inset/)
  await expect(card).toHaveCSS('padding', '16px')
  await expect(card).toHaveCSS('border-radius', '12px')
  await expect(card).toHaveCSS('border-width', '0px')
})

test('all card surfaces preserve readable text in both schemes and increased contrast', async ({
  page,
}) => {
  const styles: CardStyle[] = ['outlined', 'elevated', 'filled']
  const model = await mount(page, {
    kind: 'column',
    children: styles.map(cardStyle => ({
      kind: 'styled',
      style: { cardStyle, layout: { width: 'fill' } },
      body: {
        kind: 'card',
        children: [
          { kind: 'heading', text: cardStyle },
          { kind: 'text', text: 'Supporting text' },
        ],
      },
    })),
  })
  for (const contrast of ['no-preference', 'more'] as const) {
    await page.emulateMedia({ contrast })
    for (const dark of [false, true]) {
      const values = await model.evaluate(({ root, luminance: relative }, dark) => {
        document.documentElement.dataset.theme = dark ? 'dark' : 'light'
        const luminance = (rgb: string) => {
          const [r, g, b] = rgb.match(/\d+/g)!.map(Number)
          return relative((r << 16) + (g << 8) + b) + 0.05
        }
        return Array.from(root.querySelectorAll('.sl-card'), el => {
          const background = getComputedStyle(el).backgroundColor
          const fill = luminance(background)
          const ratios = Array.from(el.children, c => {
            const ink = luminance(getComputedStyle(c).color)
            return Math.max(ink / fill, fill / ink)
          })
          return { background, ratios }
        })
      }, dark)
      expect(values).toHaveLength(3)
      for (const { ratios } of values) expect(Math.min(...ratios)).toBeGreaterThanOrEqual(4.5)
      if (dark && contrast === 'no-preference')
        expect(values.map(x => x.background)).toEqual([
          'rgb(20, 18, 24)',
          'rgb(29, 27, 32)',
          'rgb(54, 52, 59)',
        ])
    }
  }
  await page.emulateMedia({ forcedColors: 'active' })
  if (await page.evaluate(() => matchMedia('(forced-colors: active)').matches)) {
    for (const card of await page.locator('.sl-card').all())
      await expect(card).toHaveCSS('outline-style', 'solid')
  }
})

test.describe('pointer and keyboard state layers', () => {
  test.use({ hasTouch: false, isMobile: false })
  test('pressed ripples stay inside their targets and clear on release', async ({ page }) => {
    const model = await mount(page, {
      kind: 'column',
      children: [
        { kind: 'list', children: [{ kind: 'actionRow', title: 'Inbox', on: 'row' }] },
        {
          kind: 'filterChips',
          label: 'Filters',
          items: [
            { id: 'one', label: 'Label', on: 'on', selected: false },
            { id: 'two', label: 'Chosen', on: 'off', selected: true },
          ],
        },
      ],
    })
    const row = action(page, 'Inbox')
    // macOS can omit buttons from Tab traversal when Full Keyboard Access
    // is off. Activate the native controls directly with their keyboard keys.
    await row.press('Enter')
    await expect(row).toBeFocused()
    await expect(row).toHaveCSS('outline-style', 'solid')
    await expect(row).toHaveCSS('border-radius', '16px')
    await expect(row).toHaveCSS('background-image', 'none')
    await action(page, 'Label').press('Space')
    await expect(action(page, 'Label')).toBeFocused()
    for (const name of ['Inbox', 'Label', 'Chosen']) {
      const button = action(page, name)
      const face = name === 'Inbox' ? button : button.locator('span')
      const before = await face.boundingBox()
      await button.hover()
      await expect(face).toHaveCSS('background-image', 'none')
      await page.mouse.down()
      await expect(face).toHaveCSS('background-image', /radial-gradient/)
      await expect(button).toHaveCSS('opacity', '1')
      expect(await face.boundingBox()).toEqual(before)
      await page.mouse.up()
      await expect(face).toHaveCSS('background-image', 'none')
    }
    expect(await model.evaluate(m => m.events)).toEqual([
      { action: 'row' },
      { toggle: ['on', true] },
      { action: 'row' },
      { toggle: ['on', true] },
      { toggle: ['off', false] },
    ])
  })
})

test('filter chip faces size from text plus token padding and mirror the check slot', async ({ page }) => {
  const filter = (label: string): View<string> => ({
    kind: 'filterChips',
    label: 'Filters',
    items: [
      { id: 'off', label, selected: false, on: 'off' },
      { id: 'on', label, selected: true, on: 'on' },
    ],
  })
  const model = await mount(page, filter('Label'), 360)
  const measure = (label: string, dir: 'ltr' | 'rtl', dark: boolean) =>
    model.evaluate(
      (m, { label, dir, dark }) => {
        m.root.dir = dir
        document.documentElement.dataset.theme = dark ? 'dark' : 'light'
        m.view.update({
          kind: 'filterChips',
          label: 'Filters',
          items: [
            { id: 'off', label, selected: false, on: 'off' },
            { id: 'on', label, selected: true, on: 'on' },
          ],
        })
        const canvas = document.createElement('canvas').getContext('2d')!
        const rgb = (value: string) => {
          canvas.clearRect(0, 0, 1, 1)
          canvas.fillStyle = value
          canvas.fillRect(0, 0, 1, 1)
          return Array.from(canvas.getImageData(0, 0, 1, 1).data.slice(0, 3))
        }
        return Array.from(m.root.querySelectorAll('.sl-chips button > span'), face => {
          const style = getComputedStyle(face)
          const check = getComputedStyle(face, '::before')
          const node = Array.from(face.childNodes).find(
            node => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
          )!
          const range = new Range()
          range.selectNodeContents(node)
          const text = range.getBoundingClientRect()
          const box = face.getBoundingClientRect()
          const selected = face.parentElement!.getAttribute('aria-pressed') === 'true'
          const paddingStart = parseFloat(dir === 'rtl' ? style.paddingRight : style.paddingLeft)
          const paddingEnd = parseFloat(dir === 'rtl' ? style.paddingLeft : style.paddingRight)
          const slot = selected
            ? parseFloat(check.width) +
              parseFloat(check.marginLeft) +
              parseFloat(check.marginRight) +
              parseFloat(style.columnGap)
            : 0
          return {
            width: box.width,
            height: box.height,
            natural: box.width - (text.width + paddingStart + paddingEnd + slot),
            lead: (dir === 'rtl' ? box.right - text.right : text.x - box.x) - (paddingStart + slot),
            padding: [paddingStart, paddingEnd],
            slot,
            typography: [style.fontWeight, style.fontSize, style.lineHeight, style.letterSpacing].map(
              parseFloat,
            ),
            color: rgb(style.color),
            fill: rgb(style.backgroundColor),
            clipped: face.scrollWidth > face.clientWidth,
          }
        })
      },
      { label, dir, dark },
    )
  for (const dir of ['ltr', 'rtl'] as const) {
    const light = await measure('Label', dir, false)
    const dark = await measure('Label', dir, true)
    expect(dark.map(face => [face.width, face.height])).toEqual(
      light.map(face => [face.width, face.height]),
    )
    const [off, on] = light
    expect(off.padding).toEqual([16, 16])
    expect(on.padding).toEqual([8, 16])
    expect(on.slot).toBeCloseTo(22, 5)
    for (const face of light) {
      expect(face.typography).toEqual([500, 14, 20, 0.1])
      expect(face.height).toBe(32)
      expect(face.clipped).toBe(false)
      // 1/64 px: engine layout quantizes the fractional advance; padding and slot are exact tokens.
      expect(Math.abs(face.natural)).toBeLessThanOrEqual(1 / 64)
    }
    expect(Math.abs(on.lead)).toBeLessThanOrEqual(1 / 64)
    expect([off.color, on.color, on.fill]).toEqual([
      [73, 69, 79],
      [74, 68, 89],
      [232, 222, 248],
    ])
    expect([dark[0].color, dark[1].color, dark[1].fill]).toEqual([
      [202, 196, 208],
      [232, 222, 248],
      [74, 68, 88],
    ])
  }
  const base = await measure('Label', 'ltr', false)
  const localized = await measure('Filteroptionen', 'rtl', false)
  expect(localized[0].width).toBeGreaterThan(base[0].width)
  expect(Math.abs(localized[0].natural)).toBeLessThanOrEqual(1 / 64)
  expect(localized[0].clipped).toBe(false)
  await page.evaluate(() => (document.documentElement.style.fontSize = '22px'))
  const enlarged = await measure('Filteroptionen', 'rtl', true)
  for (const face of enlarged) {
    expect(face.height).toBeGreaterThan(32)
    expect(Math.abs(face.natural)).toBeLessThanOrEqual(1 / 64)
    expect(face.clipped).toBe(false)
  }
})

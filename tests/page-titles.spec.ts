import { test, expect, phone, duo, openRuntime } from './ui-fixtures'
import type { Page } from '@playwright/test'
import type { TitleDisplayMode, Tool, View } from '@sloy/ui'
type UI = typeof import('@sloy/ui')
const size = { width: 402, height: 874 }
test.use({ ...phone, viewport: size, screen: size, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)
test.beforeEach(async ({ page }) => {
  await page.addStyleTag({ url: './themes.css' })
})

async function titles(page: Page) {
  return page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const events: string[] = []
    const root = document.querySelector('main')!
    const host = ui.createScene<string>(root, e => {
      if ('action' in e) events.push(e.action)
    })
    const body: View<string> = {
      kind: 'column',
      children: [
        { kind: 'field', label: 'Draft', value: 'example', on: 'edit' },
        ...Array.from({ length: 60 }, (_, i) => ({ kind: 'text' as const, text: 'Paragraph ' + i })),
      ],
    }
    const draw = (mode?: TitleDisplayMode, subtitle = '', tail = 1, title = 'Title', rtl = false) => {
      document.documentElement.dir = rtl ? 'rtl' : 'ltr'
      const tools: Tool<string>[] = []
      if (mode !== 'inlineLarge' && tail >= 0)
        tools.push({ label: 'Back', on: 'back', placement: 'navigation', symbol: { icon: 'back' } })
      for (let i = 0; i < tail; i++)
        tools.push({
          label: 'Action ' + i,
          on: String(i),
          placement: mode === 'large' ? 'bottom' : mode === 'inlineLarge' ? 'confirmation' : 'primary',
          group: i === 0 ? 'single' : 'other',
          symbol: { icon: 'plus' },
        })
      host.update({
        kind: 'themed',
        theme: { name: 'hig', kitColors: true },
        base: {
          kind: 'page',
          title,
          subtitle,
          body,
          titleDisplayMode: mode,
          toolbar: tools,
        },
      })
    }
    draw('inline')
    const h1 = root.querySelector('h1')
    const field = root.querySelector('input')
    return {
      draw,
      same: () => h1 === root.querySelector('h1') && field === root.querySelector('input'),
      events,
      dispose: host.dispose,
    }
  }, './index.js')
}

test('five iPhone top bar variants share one heading and an independent subtitle', async ({ page }) => {
  const model = await titles(page)
  const name = page.locator('.sl-page-name'),
    frame = page.getByRole('heading', { level: 1 }),
    subtitle = page.locator('.sl-page-subtitle'),
    bar = page.getByRole('toolbar')
  for (const [mode, detail, commands, size, line, titleX, total] of [
    ['inlineLarge', '', 1, 34, 41, 16, 54],
    ['large', 'Subtitle', 4, 34, 41, 16, 125],
    ['inlineLeading', 'Subtitle', 1, 15, 20, 72, 54],
    ['inline', 'Subtitle', 1, 15, 20, null, 54],
    ['inline', '', 1, 17, 22, null, 54],
  ] as const) {
    await model.evaluate((m, [x, s, n]) => m.draw(x, s, n), [mode, detail, commands] as const)
    await expect(frame).toHaveCount(1)
    await expect(frame).toHaveAccessibleName('Title')
    await expect(frame).toHaveAccessibleDescription(detail)
    await expect(name).toHaveCSS('font-size', size + 'px')
    await expect(name).toHaveCSS('line-height', line + 'px')
    if (detail) {
      await expect(subtitle).toHaveCSS('font-size', mode === 'large' ? '15px' : '12px')
      await expect(subtitle).toHaveCSS('line-height', mode === 'large' ? '20px' : '16px')
    }
    const rect = await name.evaluate(el => {
      const range = document.createRange()
      range.selectNodeContents(el)
      const b = range.getBoundingClientRect()
      return { x: b.x, center: b.x + b.width / 2 }
    })
    if (titleX !== null) expect(rect.x, mode).toBeCloseTo(titleX, 0)
    else expect(rect.center, mode).toBeCloseTo(201, 0)
    const base = (await bar.boundingBox())!.y
    const start = (await page.locator('.sl-page-body').boundingBox())!.y
    expect(start - base, mode).toBeCloseTo(total, 0)
    expect(await model.evaluate(m => m.same())).toBe(true)
  }
})

test('unequal commands, RTL, dynamic text and subtitle edits leave the title and input intact', async ({
  page,
}) => {
  const model = await titles(page)
  const field = page.getByRole('textbox', { name: 'Draft' })
  await field.focus()
  await field.evaluate(el => (el as HTMLInputElement).setSelectionRange(2, 4))
  for (const rtl of [false, true]) {
    await model.evaluate((m, r) => m.draw('inline', 'Context', 3, 'Title', r), rtl)
    const name = page.locator('.sl-page-name')
    expect(
      await name.evaluate(el => {
        const b = el.getBoundingClientRect()
        return b.left + b.width / 2
      }),
    ).toBeCloseTo(201, 0)
    await expect(field).toBeFocused()
    await expect(field).toHaveJSProperty('selectionStart', 2)
    await expect(field).toHaveJSProperty('selectionEnd', 4)
  }
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '24px'
  })
  await page.setViewportSize({ width: 320, height: 650 })
  await model.evaluate(m =>
    m.draw('inlineLeading', 'Long context '.repeat(5), 6, 'A very long title '.repeat(6)),
  )
  await expect(page.getByRole('heading')).toHaveAccessibleDescription(/Long context/)
  await expect(page.locator('.sl-page-name')).toHaveCSS('font-size', '22.5px')
  const bar = page.getByRole('toolbar')
  expect(await bar.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  await expect(bar.getByRole('button', { name: 'Back' })).toBeInViewport({ ratio: 1 })
  await model.evaluate(m => m.draw('inlineLeading', '', 1, ''))
  await expect(page.locator('.sl-page-subtitle')).toHaveCount(0)
  await expect(page.getByRole('heading')).toHaveCount(0)
})

test('a scrolling large title folds into its toolbar without shifting the reading position', async ({
  page,
}) => {
  const model = await titles(page)
  await model.evaluate(m => m.draw('large', 'Details', 2))
  const bar = page.getByRole('toolbar'),
    scroll = page.locator('.sl-page-scroll')
  const body = page.locator('.sl-page-body')
  const y = (await body.boundingBox())!.y
  await scroll.evaluate(el => {
    el.scrollTop = 280
  })
  await expect(bar.getByRole('heading')).toHaveAccessibleName('Title')
  await expect(bar.getByRole('heading')).toHaveAccessibleDescription('Details')
  await expect(page.getByRole('heading')).toHaveCount(1)
  expect((await body.boundingBox())!.y).toBeCloseTo(y - 280, 0)
  await model.evaluate(m => m.draw('large', 'New detail', 2))
  await expect(bar.getByRole('heading')).toHaveAccessibleDescription('New detail')
  await scroll.evaluate(el => {
    el.scrollTop = 0
  })
  await expect(scroll.getByRole('heading')).toHaveAccessibleName('Title')
  expect((await body.boundingBox())!.y).toBeCloseTo(y, 0)
  await scroll.evaluate(el => {
    el.scrollTop = 200
  })
  await expect(bar.getByRole('heading')).toBeVisible()
  await model.evaluate(m => m.draw('inlineLeading', 'One', 2))
  await expect(bar.getByRole('heading')).toHaveAccessibleDescription('One')
  await expect(page.locator('.sl-title-threshold')).toHaveCount(0)
  await model.evaluate(m => m.draw('large', 'No controls', -1))
  await expect(scroll.getByRole('heading')).toHaveAccessibleDescription('No controls')
  await expect(bar).toHaveCount(0)
  expect(await model.evaluate(m => m.same())).toBe(true)
})

test.describe('Duo navigation type', () => {
  test.use({ ...duo, viewport: duo.screen })
  test('large and two-line headings clear the physical rail', async ({ page }) => {
    const model = await titles(page)
    const bar = page.getByRole('toolbar')
    await expect(bar).toHaveAttribute('aria-orientation', 'vertical')
    for (const mode of ['inlineLarge', 'large', 'inlineLeading', 'inline'] as const) {
      await model.evaluate((m, x) => m.draw(x, 'Context'), mode)
      const large = mode === 'large' || mode === 'inlineLarge'
      const n = page.locator('.sl-page-name')
      await expect(n).toHaveCSS('font-size', large ? '28px' : '15px')
      await expect(n).toHaveCSS('line-height', large ? '34px' : '20px')
      const b = (await page.getByRole('heading').boundingBox())!
      expect(b.x + b.width).toBeLessThan((await bar.boundingBox())!.x)
      await expect(page.locator('.sl-title-threshold')).toHaveCount(0)
    }
  })
})

test.describe('Duo inner portrait navigation', () => {
  const inner = { width: 600, height: 853 }
  test.use({ ...duo, screen: inner, viewport: inner })
  test('two-line and large titles align to their line boxes below the status area', async ({ page }) => {
    const model = await titles(page)
    const toolbar = page.getByRole('toolbar')
    await expect(toolbar).toHaveAttribute('aria-orientation', 'horizontal')
    for (const [mode, x, y, height, body] of [
      ['inlineLeading', 80, 31, 20, 82],
      ['large', 20, 82, 34, 146],
    ] as const) {
      await model.evaluate((m, value) => m.draw(value, 'Context', 3), mode)
      await expect(page.locator('.sl-page-name')).toBeVisible()
      const origin = (await page.locator('.sl-page').boundingBox())!
      const title = (await page.locator('.sl-page-name').boundingBox())!
      expect([title.x - origin.x, title.y - origin.y, title.height]).toEqual([x, y, height])
      expect((await page.locator('.sl-page-body').boundingBox())!.y - origin.y).toBe(body)
    }
  })
})

test.describe('wide column titles', () => {
  const tablet = { width: 820, height: 1180 }
  test.use({ viewport: tablet, screen: tablet })
  test('a wide column uses iPad title spacing and a narrow column goes back to the phone layout', async ({
    page,
  }) => {
    const model = await titles(page)
    await model.evaluate(m => m.draw('large', 'Details', 4))
    const measure = () =>
      page.evaluate(() => {
        const box = (q: string) => document.querySelector(q)!.getBoundingClientRect()
        const top = box('.sl-toolbar')
        return [
          top.x,
          box('.sl-page-title').x +
            parseFloat(getComputedStyle(document.querySelector('.sl-page-title')!).paddingLeft),
          box('.sl-page-body').y - top.y,
        ]
      })
    await expect.poll(measure).toEqual([10, 20, 131])
    await page.setViewportSize({ width: 402, height: 874 })
    await expect.poll(measure).toEqual([16, 16, 125])
    expect(await model.evaluate(m => m.same())).toBe(true)
  })
})

import { expect, test, phone, openRuntime } from './ui-fixtures'
import type { Page } from '@playwright/test'
import type { ColorPanel, Scene, UiEvent, View } from '@sloy/ui'

const phoneSize = { width: 402, height: 874 }
test.use({ ...phone, viewport: phoneSize, screen: phoneSize, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)
test.beforeEach(async ({ page }) => {
  await page.addStyleTag({ url: './themes.css' })
})
const colors: ColorPanel<string> = {
  kind: 'colorPanel',
  label: 'Colors',
  value: 0xaf52de,
  on: 'rgb',
  opacity: ['Opacity', 100, 'percent'],
}
const trigger = (page: Page) => page.locator('.sl-color-trigger')
const cell = (page: Page, name: string) => page.getByRole('gridcell', { name, exact: true })
async function mount(
  page: Page,
  initial: ColorPanel<string> = colors,
  placement: 'body' | 'sheet' | 'bottom' = 'body',
) {
  return page.evaluateHandle(
    async ({ entry, initial, placement }) => {
      const { createScene }: typeof import('@sloy/ui') = await import(entry)
      document.documentElement.lang = 'en-US'
      const events: UiEvent<string>[] = []
      const host = createScene<string>(document.querySelector('main')!, e => events.push(e), {
        externalBack: true,
      })
      function render(v: ColorPanel<string> | null, disabled = false, material = false) {
        let body: View<string> = v ?? { kind: 'text', text: 'Done' }
        if (disabled) body = { kind: 'styled', style: { disabled: true }, body }
        const base: Scene<string> = {
          kind: 'page',
          title: 'Drawing',
          body: placement === 'body' ? body : { kind: 'text', text: 'Root' },
          bottomBar:
            placement === 'bottom'
              ? {
                  kind: 'padding',
                  insets: [0, 0, 41, 0],
                  body: {
                    kind: 'styled',
                    style: { layout: { justify: 'center' } },
                    body: { kind: 'row', children: [body] },
                  },
                }
              : undefined,
        }
        host.update({
          kind: 'themed',
          theme: material ? { name: 'material3' } : { name: 'hig', kitColors: true },
          base:
            placement === 'sheet'
              ? {
                  kind: 'presented',
                  base,
                  sheet: { id: 'paint', title: 'Paint', cancel: 'dismiss', confirm: 'accept', body },
                }
              : base,
        })
      }
      render(initial)
      return { host, render, events }
    },
    { entry: './index.js', initial, placement },
  )
}
for (const width of [402, 1210]) {
  test(`Color Picker at ${width} keeps the grid and preview in the measured positions`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: width === 402 ? 874 : 834 })
    const h = await mount(page)
    const small = width === 402
    const popup = page.getByRole('dialog', { name: 'Colors' })
    await expect(page.locator('.sl-color-grid')).toHaveCount(0)
    await trigger(page).tap()
    await expect(popup).toBeVisible()
    const panel = page.locator('.sl-color-panel')
    await expect(panel).toHaveCSS('height', small ? '599px' : '618px')
    const boxes = await panel.evaluate(el => {
      const rect = el.getBoundingClientRect()
      return ['.sl-color-grid', '.sl-color-alpha', '.sl-color-percent', 'output', '.sl-color-dots'].map(
        s => {
          const r = el.querySelector(s)!.getBoundingClientRect()
          return [r.left - rect.left, r.top - rect.top, r.width, r.height]
        },
      )
    })
    expect(boxes).toEqual(
      small
        ? [
            [16, 97, 354, 296],
            [16, 393, 354, 95],
            [295, 432, 75, 34],
            [16, 508, 75, 75],
            [121, 508, 249, 75],
          ]
        : [
            [16, 109, 370, 296],
            [16, 405, 370, 95],
            [311, 444, 75, 34],
            [16, 527, 75, 75],
            [121, 520, 265, 82],
          ],
    )
    if (small) expect((await popup.boundingBox())?.y).toBe(267)
    await expect(popup.getByRole('gridcell')).toHaveCount(120)
    await expect(cell(page, '#fefffe')).toHaveCSS('background-color', 'rgb(254, 255, 254)')
    await expect(cell(page, '#be38f3')).toHaveCSS('background-color', 'rgb(190, 56, 243)')
    await cell(page, '#be38f3').tap()
    await expect(cell(page, '#be38f3')).toHaveAttribute('aria-selected', 'true')
    await expect(page.locator('output')).toHaveText('#be38f3 100%')
    await page.getByRole('button', { name: 'Close' }).tap()
    await expect(popup).toHaveCount(0)
    expect(await h.evaluate(h => h.events)).toEqual([{ input: ['rgb', '#be38f3'] }])
  })
}
test('the tablet color popover centers above the bottom well and reflows into the phone panel', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1210, height: 834 })
  await mount(page, colors, 'bottom')
  const well = trigger(page)
  const popup = page.getByRole('dialog', { name: 'Colors' })
  await well.tap()
  await expect(popup).toHaveAttribute('data-placement', 'above')
  await expect(popup).toHaveCSS('border-radius', '38px')
  expect(await well.boundingBox()).toEqual({ x: 583, y: 743, width: 44, height: 44 })
  expect(await popup.boundingBox()).toEqual({ x: 404, y: 59, width: 402, height: 618 })
  await expect(popup.locator('.sl-color-alpha input[type=range]')).toHaveCSS(
    'background-image',
    /12%.*87\.98\d*%/,
  )
  await cell(page, '#be38f3').tap()
  await page.setViewportSize({ width: 790, height: 740 })
  await expect.poll(() => popup.boundingBox()).toEqual({ x: 194, y: 8, width: 402, height: 618 })
  expect((await well.boundingBox())!.y).toBeGreaterThanOrEqual(8 + 618 + 13)
  await page.evaluate(() => document.documentElement.style.setProperty('--sl-safe', '32px'))
  await page.setViewportSize({ width: 760, height: 715 })
  await expect.poll(() => popup.boundingBox()).toEqual({ x: 179, y: 32, width: 402, height: 579 })
  expect(await popup.locator('.sl-color-panel').evaluate(el => el.scrollHeight > el.clientHeight)).toBe(
    true,
  )
  await page.setViewportSize(phoneSize)
  await expect(popup).toHaveCSS('border-radius', '34px')
  await expect.poll(() => popup.boundingBox()).toEqual({ x: 8, y: 267, width: 386, height: 599 })
  await expect(cell(page, '#be38f3')).toHaveAttribute('aria-selected', 'true')
})

test('a wide picker honors contrast and leaves Material controls aligned to their leading edge', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1210, height: 834 })
  const scene = await mount(page, colors, 'bottom')
  const popup = page.getByRole('dialog', { name: 'Colors' })
  await page.emulateMedia({ contrast: 'more' })
  await trigger(page).tap()
  await expect(popup).toHaveCSS('backdrop-filter', 'none')
  await expect(popup).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await page.getByRole('button', { name: 'Close' }).tap()
  await page.emulateMedia({ contrast: 'no-preference' })
  await scene.evaluate((h, v) => h.render(v, false, true), colors)
  await trigger(page).tap()
  await expect(popup).toBeVisible()
  expect((await popup.boundingBox())!.x).toBe((await trigger(page).boundingBox())!.x)
  expect(await popup.evaluate(el => getComputedStyle(el, '::after').content)).toBe('none')
})

test('the color arrow follows the scrolled well, staying inside rounded corners at either edge', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1210, height: 834 })
  await mount(page)
  const well = trigger(page)
  await well.evaluate(e => {
    const body = e.closest<HTMLElement>('.sl-page-body')!
    body.style.maxWidth = 'none'
    body.style.paddingBlock = '660px 800px'
    e.style.marginInline = 'auto'
  })
  await well.tap()
  const popup = page.getByRole('dialog', { name: 'Colors' })
  await expect(popup).toHaveAttribute('data-placement', 'above')
  const arrow = () =>
    popup.evaluate(el => {
      const s = getComputedStyle(el, '::after')
      return [el.getBoundingClientRect().left, parseFloat(s.left) + parseFloat(s.width) / 2]
    })
  await expect.poll(arrow).toEqual([404, 201])
  await well.evaluate(e => {
    const scroller = e.closest<HTMLElement>('.sl-page-scroll')!
    scroller.scrollTop = e.getBoundingClientRect().y - 100
  })
  await expect(popup).toHaveAttribute('data-placement', 'below')
  await expect.poll(async () => (await popup.boundingBox())!.y).toBe(157)
  await well.evaluate(e => {
    e.style.marginInline = '0 auto'
  })
  await expect.poll(arrow).toEqual([10, 72])
  await well.evaluate(e => {
    e.style.marginInline = 'auto 0'
  })
  await expect.poll(arrow).toEqual([798, 330])
  await page.getByRole('button', { name: 'Close' }).tap()
  await expect(popup).toHaveCount(0)
})

test('a drag, a subsequent arrow key and the opacity controls report only actual changes', async ({
  page,
}) => {
  const h = await mount(page)
  await trigger(page).press('Enter')
  const grid = page.getByRole('grid')
  const box = (await grid.boundingBox())!
  await page.mouse.move(box.x + 5, box.y + 5)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width - 3, box.y + 7)
  await page.mouse.up()
  await expect(cell(page, '#000000')).toHaveAttribute('aria-selected', 'true')
  await cell(page, '#000000').press('ArrowDown')
  await expect(cell(page, '#263e0f')).toBeFocused()
  await page.keyboard.press('Space')
  const percent = page.getByRole('textbox', { name: 'Opacity' })
  await percent.fill('122')
  await expect(percent).toHaveAttribute('aria-invalid', 'true')
  await percent.press('Enter')
  await expect(percent).toHaveValue('100')
  await percent.fill('45')
  await page.getByRole('slider', { name: 'Opacity' }).press('ArrowLeft')
  await expect(percent).toHaveValue('44')
  await expect(page.locator('output')).toHaveText('#263e0f 44%')
  expect(await h.evaluate(h => h.events)).toEqual(
    ['#fefffe', '#000000', '#263e0f', '45', '44'].map(v => ({
      input: [v[0] === '#' ? 'rgb' : 'percent', v],
    })),
  )
  await page.keyboard.press('Escape')
  await expect(trigger(page)).toBeFocused()
})

test('spectrum, RGB and HEX share the same binding and never submit incomplete values', async ({
  page,
}) => {
  const h = await mount(page, { ...colors, opacity: undefined })
  await trigger(page).tap()
  await expect(page.locator('.sl-color-alpha')).toBeHidden()
  const mode = page.getByRole('radio', { name: 'Grid' })
  await mode.press('ArrowRight')
  const wheel = page.locator('.sl-color-spectrum')
  await expect(wheel).toBeVisible()
  await wheel.tap({ position: { x: 177, y: 148 } })
  await expect(page.locator('output')).toHaveText('#00ffff')
  await page.getByRole('slider', { name: 'Hue' }).press('Home')
  await expect(page.locator('output')).toHaveText('#ff0000')
  await page.getByRole('radio', { name: 'Sliders' }).tap()
  const hex = page.getByRole('textbox', { name: 'HEX' })
  await expect(hex).toHaveValue('#ff0000')
  await hex.fill('#FF0')
  await expect(hex).toHaveAttribute('aria-invalid', 'true')
  await hex.press('Enter')
  await expect(hex).toHaveValue('#ff0000')
  await hex.fill('0088FF')
  const green = page.getByRole('textbox', { name: 'Green' })
  await expect(green).toHaveValue('136')
  await green.fill('64')
  await expect(hex).toHaveValue('#0040ff')
  await page.getByRole('slider', { name: 'Blue' }).press('ArrowLeft')
  await expect(hex).toHaveValue('#0040fe')
  const values = await h.evaluate(h => h.events)
  expect(values).toEqual(
    ['#00ffff', '#ff0000', '#0088ff', '#0040ff', '#0040fe'].map(v => ({ input: ['rgb', v] })),
  )
})
test('local swatches survive closing and externally stored swatches report the current action', async ({
  page,
}) => {
  const h = await mount(page, { ...colors, swatches: [] })
  const dots = page.locator('.sl-color-dots')
  await trigger(page).tap()
  await dots.getByRole('button', { name: 'Add color' }).tap()
  await page.keyboard.press('Escape')
  await trigger(page).tap()
  await expect(dots.getByRole('button', { name: '#af52de' })).toHaveAttribute('aria-pressed', 'true')
  await h.evaluate(
    (h, v) =>
      h.render({ ...v, swatches: [0x0088ff], on: 'pick', save: ['Save', 'new'], modes: ['G', 'S', 'RGB'] }),
    colors,
  )
  await expect(page.getByRole('radio', { name: 'RGB' })).toBeVisible()
  await expect(dots.getByRole('button')).toHaveCount(2)
  await dots.getByRole('button', { name: '#0088ff' }).tap()
  await dots.getByRole('button', { name: 'Save' }).tap()
  expect(await h.evaluate(h => h.events)).toEqual([{ input: ['pick', '#0088ff'] }, { action: 'new' }])
})
test('Back retires only the top picker inside a sheet and ignores detached controls', async ({ page }) => {
  const h = await mount(page, colors, 'sheet')
  const panel = page.locator('.sl-color-popup')
  await trigger(page).tap()
  const gridCell = await cell(page, '#be38f3').elementHandle()
  await h.evaluate((h, v) => h.render({ ...v, on: 'next', opacity: ['Alpha', 60, 'fade'] }), colors)
  await expect(page.getByRole('slider', { name: 'Alpha' })).toHaveValue('60')
  await cell(page, '#be38f3').tap()
  await page.getByRole('textbox', { name: 'Alpha' }).fill('20')
  expect(await h.evaluate(h => h.host.handleBack())).toBe('handled')
  await expect(panel).toHaveCount(0)
  await expect(page.locator('.sl-sheet')).toBeVisible()
  await trigger(page).tap()
  await h.evaluate((h, v) => h.render(v, true), colors)
  await expect(trigger(page)).toBeDisabled()
  await expect(panel).toHaveCount(0)
  await gridCell!.evaluate(b => (b as HTMLButtonElement).click())
  await h.evaluate((h, v) => h.render(v), colors)
  await trigger(page).tap()
  await h.evaluate(h => h.render(null))
  await expect(panel).toHaveCount(0)
  await h.evaluate(h => h.host.dispose())
  expect(await h.evaluate(h => h.events)).toEqual([
    { input: ['next', '#be38f3'] },
    { input: ['fade', '20'] },
  ])
})
test('small windows, large localized labels, RTL and a keyboard can scroll the panel within the viewport', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 480 })
  const h = await mount(page)
  await page.evaluate(() => {
    document.documentElement.lang = 'ru'
    document.documentElement.dir = 'rtl'
    document.documentElement.style.fontSize = '20px'
  })
  await h.evaluate(
    (h, v) =>
      h.render({ ...v, label: 'Цвета и оттенки', opacity: ['Непрозрачность', 100, 'alpha'] }, false, true),
    colors,
  )
  await trigger(page).tap()
  const panel = page.locator('.sl-color-panel')
  expect(
    await panel.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight > el.clientHeight),
  ).toBe(true)
  await page.getByRole('radio', { name: 'Ползунки' }).tap()
  await page.getByRole('textbox', { name: 'Красный' }).fill('12')
  await page.getByRole('textbox', { name: 'Непрозрачность' }).fill('25')
  await expect(panel.locator('output')).toHaveText('#0c52de 25%')
  await page.getByRole('button', { name: 'Закрыть' }).tap()
  await expect(panel).toHaveCount(0)
})

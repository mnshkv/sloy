import { expect, test, phone, openRuntime } from './ui-fixtures'
import type { Page } from '@playwright/test'
import type { Scene, Popover, Sheet, UiEvent, View } from '@sloy/ui'

const size = { width: 1210, height: 834 }
test.use({ ...phone, viewport: size, screen: size, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)
test.beforeEach(async ({ page }) => {
  await page.addStyleTag({ url: './themes.css' })
  await page.addStyleTag({
    content: '[data-sl-popover-anchor]{position:fixed;left:540px;top:348px;width:130px;height:48px}',
  })
})

async function mount(page: Page) {
  return page.evaluateHandle(async entry => {
    const { createScene }: typeof import('@sloy/ui') = await import(entry)
    const events: UiEvent<string>[] = []
    const host = createScene<string>(document.querySelector('main')!, e => events.push(e), {
      externalBack: true,
    })
    const name = 'book"] > * 📝'
    const source: View<string> = {
      kind: 'styled',
      style: { popoverAnchor: name },
      body: { kind: 'button', text: 'Edit', on: 'edit' },
    }
    const edit: Sheet<string> = {
      id: 'editor',
      title: 'Edit',
      detent: 'medium',
      cancel: 'cancel',
      confirm: 'save',
      body: { kind: 'field', label: 'Name', value: 'Draft', on: 'name' },
      popover: { anchor: name, width: 200, height: 200 },
    }
    function render(
      changes: Partial<Popover> = {},
      count = 1,
      options: Partial<Sheet<string>> = {},
      nested = false,
    ) {
      const base: Scene<string> = {
        kind: 'page',
        title: 'Books',
        body: { kind: 'column', children: Array(count).fill(source) },
      }
      const sheet = { ...edit, popover: { ...edit.popover!, ...changes }, ...options }
      host.update({
        kind: 'themed',
        theme: { name: 'hig', kitColors: true },
        base: {
          kind: 'presented',
          base,
          sheet: nested
            ? { id: 'parent', title: 'Settings', confirm: 'done', cancel: 'back', body: source, sheet }
            : sheet,
        },
      })
    }
    render()
    return { host, events, render }
  }, './index.js')
}

test('twelve placements on a regular display point to the source in both writing directions', async ({
  page,
}) => {
  const m = await mount(page)
  const dialog = page.getByRole('dialog')
  const field = dialog.getByRole('textbox')
  const handle = await field.elementHandle()
  await field.focus()
  await field.evaluate(el => (el as HTMLInputElement).setSelectionRange(1, 4))
  for (const rtl of [false, true]) {
    await page.evaluate(rtl => (document.documentElement.dir = rtl ? 'rtl' : 'ltr'), rtl)
    for (const edge of ['top', 'bottom', 'leading', 'trailing'] as const) {
      const side =
        edge === 'leading'
          ? rtl
            ? 'right'
            : 'left'
          : edge === 'trailing'
            ? rtl
              ? 'left'
              : 'right'
            : edge
      const horiz = side === 'top' || side === 'bottom'
      for (const alignment of ['start', 'center', 'end'] as const) {
        await m.evaluate((m, p) => m.render(p), { edge, alignment })
        const offset = alignment === 'center' ? 100 : (alignment === 'start') !== (horiz && rtl) ? 72 : 128
        await expect(dialog).toHaveAttribute('data-sl-popover', side)
        await expect
          .poll(() =>
            dialog.evaluate(e => parseFloat(getComputedStyle(e).getPropertyValue('--sl-popover-arrow'))),
          )
          .toBe(offset)
        const a = (await page.locator('[data-sl-popover-anchor]').boundingBox())!
        const [x, y] = [
          horiz ? a.x + a.width / 2 - offset : side === 'left' ? a.x + a.width + 13 : a.x - 213,
          horiz ? (side === 'top' ? a.y + a.height + 13 : a.y - 213) : a.y + a.height / 2 - offset,
        ]
        expect(await dialog.boundingBox()).toEqual({ x, y, width: 200, height: 200 })
        expect(
          await dialog.evaluate(e => {
            const s = getComputedStyle(e, '::after')
            return [
              s.width,
              s.height,
              s.clipPath.startsWith('path('),
              getComputedStyle(e).borderTopLeftRadius,
            ]
          }),
        ).toEqual(['56px', '13px', true, '38px'])
      }
    }
  }
  expect(
    await handle!.evaluate(e => [
      e === document.activeElement,
      (e as HTMLInputElement).selectionStart,
      (e as HTMLInputElement).selectionEnd,
    ]),
  ).toEqual([true, 1, 4])
  await dialog.locator('.sl-accept').tap()
  expect(await m.evaluate(m => m.events)).toEqual([{ action: 'save' }])
  await m.evaluate(m => m.host.dispose())
})

test('flips at an edge and reuses the form across compact, missing and duplicate sources', async ({
  page,
}) => {
  const m = await mount(page)
  const dialog = page.getByRole('dialog')
  const field = dialog.getByRole('textbox')
  await field.focus()
  const original = await field.elementHandle()
  await page.locator('[data-sl-popover-anchor]').evaluate(e => {
    ;(e as HTMLElement).style.top = '740px'
    window.dispatchEvent(new Event('scroll'))
  })
  await expect(dialog).toHaveAttribute('data-sl-popover', 'bottom')
  await page.setViewportSize({ width: 402, height: 874 })
  await expect(dialog).toHaveAttribute('data-detent', 'medium')
  expect(await dialog.boundingBox()).toEqual({ x: 6, y: 409, width: 390, height: 459 })
  await page.setViewportSize(size)
  await expect(dialog).toHaveAttribute('data-sl-popover', 'bottom')
  for (const n of [2, 0, 1]) {
    await m.evaluate((m, n) => m.render({}, n), n)
    await expect(dialog).toHaveAttribute('data-detent', n === 1 ? 'popover' : 'medium')
    expect(await original!.evaluate(el => el === document.activeElement)).toBe(true)
  }
  await m.evaluate(m => m.render({}, 1, { popover: undefined }))
  await expect(dialog).not.toHaveAttribute('data-sl-popover', /.+/)
  expect(await dialog.evaluate(el => el.style.getPropertyValue('--sl-popover-x'))).toBe('')
  await m.evaluate(m => m.host.dispose())
  await expect(dialog).toHaveCount(0)
})

async function keyboardViewport(page: Page, height: number, offsetTop = 0, scale = 1) {
  await page.evaluate(
    async ({ height, offsetTop, scale }) => {
      const vv = window.visualViewport!
      Object.defineProperties(vv, {
        width: { configurable: true, value: innerWidth / scale },
        scale: { configurable: true, value: scale },
        height: { configurable: true, value: height },
        offsetTop: { configurable: true, value: offsetTop },
      })
      vv.dispatchEvent(new Event('resize'))
      // Let both the viewport host and the anchored dialog settle.
      for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame)
    },
    { height, offsetTop, scale },
  )
}

test('@webkit-gtk a focused popover keeps its arrow when WebKit loses the keyboard height', async ({
  page,
}) => {
  const model = await mount(page)
  const dialog = page.getByRole('dialog')
  const field = dialog.getByRole('textbox')
  await field.focus()
  await keyboardViewport(page, 420)
  await expect(dialog).toHaveAttribute('data-sl-popover', 'bottom')
  const box = await dialog.boundingBox()
  for (const invalid of [-82, 0]) {
    await keyboardViewport(page, invalid)
    await expect(dialog).toHaveAttribute('data-sl-popover', 'bottom')
    expect(await dialog.boundingBox()).toEqual(box)
    await expect(field).toBeFocused()
  }
  await keyboardViewport(page, size.height)
  await expect(dialog).toHaveAttribute('data-sl-popover', 'top')
  await model.evaluate(m => m.host.dispose())
})

test('@webkit-gtk an editable popup stays clear of the keyboard, follows a pan and respects zoom', async ({
  page,
}) => {
  const model = await page.evaluateHandle(async entry => {
    const { popup, observeViewport }: typeof import('@sloy/ui') = await import(entry)
    const view = observeViewport(document.querySelector('main')!, () => {})
    const body = document.createElement('div')
    body.style.cssText = 'height:160px;width:200px'
    const field = document.createElement('input')
    body.append(field)
    const dialog = popup({ x: 280, y: 310 }, body, 'Search')
    field.focus()
    return { dialog, view }
  }, './index.js')
  const dialog = page.getByRole('dialog')
  await keyboardViewport(page, 420)
  const box = (await dialog.boundingBox())!
  expect(box.y + box.height).toBeLessThan(310)
  await keyboardViewport(page, -82)
  expect(await dialog.boundingBox()).toEqual(box)
  // A pan can arrive as a window scroll without another viewport resize.
  await page.evaluate(() => {
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 230 })
    window.dispatchEvent(new Event('scroll'))
  })
  await expect.poll(async () => (await dialog.boundingBox())!.y).toBeGreaterThan(310)
  await keyboardViewport(page, 290, 30, 2)
  const zoom = (await dialog.boundingBox())!
  expect(zoom.y).toBeGreaterThanOrEqual(30)
  expect(zoom.y + zoom.height).toBeLessThanOrEqual(320)
  await expect(dialog.getByRole('textbox')).toBeFocused()
  await model.evaluate(m => {
    m.dialog.close()
    m.view.dispose()
  })
})

test('popover inside another sheet resolves its parent, contains overflow and respects cancellation', async ({
  page,
}) => {
  const m = await mount(page)
  await m.evaluate(m =>
    m.render(
      { width: 320, height: 220 },
      1,
      {
        interactiveDismissDisabled: true,
        body: {
          kind: 'column',
          children: Array.from({ length: 30 }, (_, i) => ({ kind: 'text', text: 'Row ' + i })),
        },
      },
      true,
    ),
  )
  const dialog = page.locator('.sl-sheet').last()
  await expect(dialog).toHaveAttribute('data-sl-popover', /.+/)
  const scroll = dialog.locator('.sl-sheet-body')
  expect(await scroll.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeVisible()
  expect(await m.evaluate(m => m.events)).toEqual([])
  await dialog.locator('.sl-cancel').tap()
  expect(await m.evaluate(m => m.events)).toEqual([{ action: 'cancel' }])
  await m.evaluate(m => m.host.dispose())
  await expect(page.locator('.sl-sheet')).toHaveCount(0)
})

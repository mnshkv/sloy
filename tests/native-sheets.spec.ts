import { expect, test, phone, openRuntime } from './ui-fixtures'
import type { Locator, Page } from '@playwright/test'
import type { Scene, Sheet, UiEvent } from '@sloy/ui'

const size = { width: 402, height: 874 }
test.use({ ...phone, viewport: size, screen: size, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)
test.beforeEach(async ({ page }) => {
  await page.addStyleTag({ url: './themes.css' })
})

async function present(page: Page, initial: Partial<Sheet<string>> = {}) {
  return page.evaluateHandle(
    async ({ entry, initial }) => {
      const { createScene }: typeof import('@sloy/ui') = await import(entry)
      const events: UiEvent<string>[] = []
      const host = createScene<string>(document.querySelector('main')!, e => events.push(e), {
        externalBack: true,
      })
      const sheet: Sheet<string> = {
        id: 'editor',
        title: 'Draft',
        detent: 'large',
        cancel: 'close',
        confirm: 'save',
        cancelLabel: 'Cancel',
        confirmLabel: 'Save',
        body: {
          kind: 'column',
          children: [
            // At scrollTop=52 the caret must still be visible. WebKit
            // scrolls an obscured selection into view on the next frame.
            { kind: 'infoRow', title: 'Account' },
            { kind: 'formField', label: 'Name', value: 'Before', on: 'name' },
            ...Array.from({ length: 20 }, (_, i) => ({ kind: 'infoRow' as const, title: 'Row ' + i })),
          ],
        },
        ...initial,
      }
      function draw(changes: Partial<Sheet<string>> = {}, alert = false) {
        const base: Scene<string> = {
          kind: 'presented',
          base: { kind: 'page', title: 'Home', body: { kind: 'text', text: 'List' } },
          sheet: { ...sheet, ...changes },
        }
        host.update({
          kind: 'themed',
          theme: { name: 'hig', kitColors: true },
          base: alert
            ? {
                kind: 'alert',
                base,
                alert: { id: 'question', title: 'Continue?', message: '', dismiss: 'dismiss' },
              }
            : base,
        })
      }
      draw()
      return { host, draw, sheet, events }
    },
    { entry: './index.js', initial },
  )
}

const box = async (loc: Locator, relative?: Locator) => {
  const b = (await loc.boundingBox())!,
    r = await relative?.boundingBox()
  return [b.x - (r?.x || 0), b.y - (r?.y || 0), b.width, b.height].map(Math.round)
}

test('stacked sheets keep the parent editor, native focus and actions isolated under another form and an alert', async ({
  page,
}) => {
  const model = await present(page)
  const dialogs = page.locator('dialog.sl-sheet'),
    parent = dialogs.first()
  const field = parent.getByRole('textbox', { name: 'Name' })
  const saved = await field.elementHandle()
  await field.focus()
  await field.evaluate(el => (el as HTMLInputElement).setSelectionRange(1, 5))
  const scroll = parent.locator('.sl-sheet-body')
  await scroll.evaluate(el => (el.scrollTop = 52))
  expect(await scroll.evaluate(el => el.scrollTop)).toBe(52)
  const child: Sheet<string> = {
    id: 'picker',
    title: 'City',
    body: { kind: 'text', text: 'Choose a city' },
    cancel: 'back',
    confirm: 'apply',
    confirmLabel: 'Apply',
    detent: 'large',
    navigation: ['Previous', { icon: 'back' }, 'prev'],
    accessory: ['Share', { icon: 'share' }, 'share'],
  }
  await model.evaluate((m, sheet) => m.draw({ sheet }), child)
  await expect(dialogs).toHaveCount(2)
  await expect.poll(() => box(parent)).toEqual([16, 62, 370, 812])
  const top = dialogs.last()
  await expect.poll(() => box(top)).toEqual([0, 72, 402, 802])
  expect(await parent.evaluate(el => getComputedStyle(el, '::after').backgroundColor)).toBe(
    'rgba(0, 0, 0, 0.1)',
  )
  await expect(parent.locator('.sl-grabber')).toBeHidden()
  await expect(top.locator('.sl-grabber')).toBeVisible()
  await parent.locator('form').evaluate(form => (form as HTMLFormElement).requestSubmit())
  await parent.locator('.sl-cancel').evaluate(b => (b as HTMLButtonElement).click())
  expect(await model.evaluate(m => m.events)).toEqual([])
  await top.getByRole('button', { name: 'Previous' }).tap()
  await top.getByRole('button', { name: 'Share' }).tap()
  await model.evaluate(
    (m, sheet) =>
      m.draw({ sheet: { ...sheet, accessory: ['More', { icon: 'plus' }, 'more'], disabled: true } }, true),
    child,
  )
  await expect(page.locator('dialog')).toHaveCount(3)
  expect(await model.evaluate(m => m.host.handleBack())).toBe('handled')
  await expect(page.locator('dialog')).toHaveCount(2)
  await expect(top.getByRole('button', { name: 'Apply' })).toBeDisabled()
  await top.getByRole('button', { name: 'More' }).tap()
  expect(await model.evaluate(m => m.host.handleBack())).toBe('handled')
  await model.evaluate(m => m.draw())
  await expect(dialogs).toHaveCount(1)
  await expect.poll(() => box(parent)).toEqual([0, 62, 402, 812])
  await expect(field).toBeFocused()
  await expect(parent.locator('.sl-grabber')).toBeVisible()
  expect(
    await saved!.evaluate(el => {
      const input = el as HTMLInputElement
      return [input === document.activeElement, input.selectionStart, input.selectionEnd]
    }),
  ).toEqual([true, 1, 5])
  expect(await scroll.evaluate(el => el.scrollTop)).toBe(52)
  expect(await model.evaluate(m => m.events)).toEqual(
    ['prev', 'share', 'dismiss', 'more', 'back'].map(action => ({ action })),
  )
  await model.evaluate((m, sheet) => m.draw({ sheet }, true), child)
  await model.evaluate(m => m.host.dispose())
  await expect(page.locator('dialog')).toHaveCount(0)
  expect(await model.evaluate(m => m.events.length)).toBe(5)
})

test('a stacked sheet dims the previous panel once and keeps the whole backdrop tappable', async ({
  page,
}) => {
  const model = await present(page)
  const show = (backgroundDimmed: boolean) =>
    model.evaluate(
      (m, dimmed) =>
        m.draw({ sheet: { ...m.sheet, id: 'child', cancel: 'back', backgroundDimmed: dimmed } }),
      backgroundDimmed,
    )
  const colors = async () => {
    // The screen above both sheets and the visible strip of the parent
    // have different overlays. Sample the painted result through both.
    const png = await page.screenshot({
      animations: 'disabled',
      scale: 'css',
      clip: { x: 201, y: 0, width: 1, height: 72 },
    })
    return page.evaluate(async data => {
      const image = new Image()
      image.src = 'data:image/png;base64,' + data
      await image.decode()
      const ctx = document.createElement('canvas').getContext('2d')!
      ctx.drawImage(image, 0, 0)
      return [1, 66].map(y => Array.from(ctx.getImageData(0, y, 1, 1).data.slice(0, 3)))
    }, png.toString('base64'))
  }
  await show(false)
  const [screen, panel] = await colors()
  await show(true)
  const [stackedScreen, stackedPanel] = await colors()
  const parent = page.locator('dialog.sl-sheet').first()
  expect(await parent.evaluate(el => getComputedStyle(el, '::backdrop').backgroundColor)).toBe(
    'rgba(0, 0, 0, 0.2)',
  )
  // Compositing 20% black over #f2f2f7 produces (193.6, 193.6, 197.6).
  // Linux software compositors can truncate all three channels together.
  const reference = [194, 194, 198]
  if (process.platform === 'linux') expect([reference, [193, 193, 197]]).toContainEqual(screen)
  else expect(screen).toEqual(reference)
  expect(stackedScreen).toEqual(screen)
  for (const [i, channel] of stackedPanel.entries())
    expect(Math.abs(channel - panel[i] * 0.9)).toBeLessThanOrEqual(1)
  await page.touchscreen.tap(201, 20)
  await expect(page.locator('dialog.sl-sheet')).toHaveCount(1)
  expect(await model.evaluate(m => m.events)).toEqual([{ action: 'back' }])
  await model.evaluate(m => m.host.dispose())
})

test('cyclic JS presentations fail before replacing the active editor', async ({ page }) => {
  const model = await present(page)
  await expect(
    model.evaluate(m => {
      const child = { ...m.sheet }
      child.sheet = child
      m.draw({ sheet: child })
    }),
  ).rejects.toThrow(/Cyclic sheet/)
  await expect(page.getByRole('dialog')).toHaveCount(1)
  await page.getByRole('button', { name: 'Save' }).tap()
  expect(await model.evaluate(m => m.events)).toEqual([{ action: 'save' }])
})

for (const [name, w, h, x, y, width, height, left, top, okLeft, okTop] of [
  ['Outer portrait', 466, 678, 8, 314, 450, 356, 386, 16, 386, 76],
  ['Viewport without system strip', 382, 678, 8, 314, 366, 356, 302, 16, 302, 76],
  ['Outer landscape', 678, 466, 8, 8, 662, 458, 598, 24, 598, 84],
  ['Inner portrait', 669, 951, 8, 587, 653, 356, 16, 16, 589, 16],
  ['Inner landscape', 951, 669, 149, 305, 653, 356, 16, 16, 589, 16],
  ['iPad', 1194, 962, 129, 55, 936, 852, 10, 10, 882, 10],
] as const)
  test.describe(name, () => {
    const viewport = { width: w, height: h }
    test.use({ viewport, screen: w === 382 ? { width: 466, height: h } : viewport })
    test('detented header fits the usable screen and keeps the same controls above the keyboard', async ({
      page,
    }) => {
      const model = await present(page, {
        detent: 'medium',
        symbols: [{ icon: 'close' }, { icon: 'share' }],
        confirmationProminent: false,
      })
      const dialog = page.getByRole('dialog'),
        cancel = dialog.getByRole('button', { name: 'Cancel' }),
        save = dialog.getByRole('button', { name: 'Save' })
      await expect.poll(() => box(dialog)).toEqual([x, y, width, height])
      const side = w === 1194 ? 44 : 48
      expect(await box(cancel, dialog)).toEqual([left, top, side, side])
      expect(await box(save, dialog)).toEqual([okLeft, okTop, side, side])
      const input = dialog.getByRole('textbox')
      const handle = await input.elementHandle()
      await input.focus()
      await input.evaluate(el => (el as HTMLInputElement).setSelectionRange(2, 5))
      const visible = Math.min(312, h - 200)
      await page.evaluate(height => {
        Object.defineProperty(visualViewport!, 'height', { value: height, configurable: true })
        visualViewport!.dispatchEvent(new Event('resize'))
      }, visible)
      await expect(page.locator('html')).toHaveAttribute('data-sl-keyboard', '')
      await expect(input).toBeFocused()
      for (const button of [cancel, save]) {
        const [x, y, width, height] = await box(button)
        expect(x).toBeGreaterThanOrEqual(0)
        expect(x + width).toBeLessThanOrEqual(w)
        expect(y).toBeGreaterThanOrEqual(0)
        expect(y + height).toBeLessThanOrEqual(visible)
        if (w === 466) expect(x + width).toBeLessThanOrEqual(382)
      }
      await page.evaluate(() => {
        Reflect.deleteProperty(visualViewport!, 'height')
        visualViewport!.dispatchEvent(new Event('resize'))
      })
      await expect.poll(() => box(dialog)).toEqual([x, y, width, height])
      expect(
        await handle!.evaluate(el => {
          const input = el as HTMLInputElement
          return [document.activeElement === input, input.selectionStart, input.selectionEnd]
        }),
      ).toEqual([true, 2, 5])
      await save.tap()
      expect(await model.evaluate(m => m.events)).toEqual([{ action: 'save' }])
    })
  })

test('an undimmed inspector keeps the same modal, dismiss rules and editor', async ({ page }) => {
  const model = await present(page, { detent: 'medium', interactiveDismissDisabled: true })
  const dialog = page.getByRole('dialog')
  const backdrop = () => dialog.evaluate(el => getComputedStyle(el, '::backdrop').backgroundColor)
  expect(await box(dialog)).toEqual([6, 409, 390, 459])
  expect(await backdrop()).toBe('rgba(0, 0, 0, 0.2)')
  const field = await dialog.getByRole('textbox').elementHandle()
  await field!.focus()
  await model.evaluate(m => m.draw({ backgroundDimmed: false }))
  expect(await backdrop()).toBe('rgba(0, 0, 0, 0)')
  expect(await field!.evaluate(el => el === document.activeElement)).toBe(true)
  expect(await dialog.evaluate(el => el.matches(':modal'))).toBe(true)
  expect(await box(dialog)).toEqual([6, 409, 390, 459])
  await page.locator('.sl-page').evaluate(el => {
    el.addEventListener('click', () => el.setAttribute('data-tapped', ''))
  })
  await page.touchscreen.tap(100, 180)
  await page.keyboard.press('Escape')
  await expect(page.locator('.sl-page')).not.toHaveAttribute('data-tapped', '')
  await expect(dialog).toBeVisible()
  expect(await model.evaluate(m => m.events)).toEqual([])
  await model.evaluate(m => m.draw())
  expect(await backdrop()).toBe('rgba(0, 0, 0, 0.2)')
  expect(await field!.evaluate(el => el.isConnected)).toBe(true)
  await dialog.getByRole('button', { name: 'Cancel' }).tap()
  expect(await model.evaluate(m => m.events)).toEqual([{ action: 'close' }])
  await model.evaluate(m => m.host.dispose())
})

test.describe('iPad with an on-screen keyboard', () => {
  const viewport = { width: 1210, height: 834 }
  test.use({ viewport, screen: viewport })
  test('the sheet clears the status area and keyboard through panning and dismissal', async ({ page }) => {
    await page.evaluate(() => document.documentElement.style.setProperty('--sl-safe', '32px'))
    const model = await present(page)
    const dialog = page.getByRole('dialog')
    const initial = await box(dialog)
    const input = dialog.getByRole('textbox')
    await input.focus()
    for (const top of [0, 36]) {
      await page.evaluate(offsetTop => {
        Object.defineProperty(visualViewport!, 'height', { value: 406, configurable: true })
        Object.defineProperty(visualViewport!, 'offsetTop', { value: offsetTop, configurable: true })
        visualViewport!.dispatchEvent(new Event('resize'))
      }, top)
      await expect.poll(() => box(dialog)).toEqual([137, top + 32, 936, 355])
      await expect(dialog).toHaveCSS('border-top-left-radius', '38px')
      expect(await box(dialog.locator('.sl-sheet-head'), dialog)).toEqual([0, 0, 936, 64])
      expect(await box(dialog.locator('.sl-accept'), dialog)).toEqual([882, 10, 44, 44])
      await expect(input).toBeFocused()
      const field = (await input.boundingBox())!
      expect(field.y + field.height).toBeLessThanOrEqual(top + 387)
    }
    await page.evaluate(() => {
      Reflect.deleteProperty(visualViewport!, 'height')
      Reflect.deleteProperty(visualViewport!, 'offsetTop')
      visualViewport!.dispatchEvent(new Event('resize'))
    })
    await expect.poll(() => box(dialog)).toEqual(initial)
    await expect(dialog).toHaveCSS('border-top-left-radius', '32px')
    await expect(input).toBeFocused()
    await model.evaluate(m => m.host.dispose())
  })
})

test('HIG sheet uses a translucent panel on supported engines and a solid panel at higher contrast', async ({
  page,
}) => {
  const model = await present(page, { detent: 'medium' })
  const dialog = page.getByRole('dialog')
  const glass = await page.evaluate(
    () =>
      (CSS.supports('backdrop-filter', 'blur(1px)') ||
        CSS.supports('-webkit-backdrop-filter', 'blur(1px)')) &&
      !matchMedia(
        '(prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)',
      ).matches,
  )
  if (glass) {
    await expect(dialog).toHaveCSS('background-color', 'rgba(255, 255, 255, 0.7)')
    await expect(dialog).toHaveCSS('backdrop-filter', 'blur(16px)')
    await expect(dialog.locator('.sl-cancel')).toHaveCSS('backdrop-filter', 'blur(6px)')
  }
  await expect(dialog.locator(':focus-visible')).toHaveCount(0)
  await page.keyboard.press('Tab')
  // macOS WebKit tabs to the first field unless Full Keyboard Access is on.
  const keyboardTarget = dialog.locator(':is(button, input):focus-visible')
  await expect(keyboardTarget).toHaveCount(1)
  await expect(keyboardTarget).toHaveCSS('outline-style', 'solid')
  await page.emulateMedia({ contrast: 'more' })
  if (await page.evaluate(() => matchMedia('(prefers-contrast: more)').matches)) {
    await expect(dialog).toHaveCSS('backdrop-filter', 'none')
    await expect(dialog).toHaveCSS('background-color', 'rgb(255, 255, 255)')
    await expect(dialog).toHaveCSS('background-image', 'none')
    await expect(dialog.locator('.sl-cancel')).toHaveCSS('backdrop-filter', 'none')
  }
  await model.evaluate(m => m.draw({ detent: 'medium', destructive: true, confirmLabel: 'Erase' }))
  await expect(dialog.getByRole('button', { name: 'Erase' })).toHaveText('Erase')
})

test.describe('Duo inner display', () => {
  const viewport = { width: 951, height: 669 }
  test.use({ viewport, screen: viewport })
  test('sheet anchors to either physical pane in both directions, keeping the contents and toolbar live', async ({
    page,
  }) => {
    const model = await present(page, {
      detent: 'medium',
      titleDisplayMode: 'inlineLeading',
      subtitle: 'Subtitle',
      accessory: ['Share', { icon: 'share' }, 'share'],
    })
    const dialog = page.getByRole('dialog'),
      head = dialog.locator('.sl-sheet-head')
    const input = await dialog.getByRole('textbox').elementHandle()
    const modes = [
      ['inlineLeading', 74],
      ['inlineLarge', 76],
      ['large', 138],
    ] as const
    for (const dir of ['ltr', 'rtl']) {
      await page.evaluate(dir => (document.documentElement.dir = dir), dir)
      for (const presentationSide of ['left', 'right', 'full'] as const) {
        for (const [titleDisplayMode, height] of modes) {
          await model.evaluate((m, changes) => m.draw(changes), { presentationSide, titleDisplayMode })
          expect(await box(dialog)).toEqual(
            presentationSide === 'full'
              ? [149, 305, 653, 356]
              : [presentationSide === 'left' ? 8 : 475, 305, 468, 356],
          )
          expect((await box(head))[3]).toBe(height)
          const cancel = await box(dialog.locator('.sl-cancel'), dialog)
          const save = await box(dialog.locator('.sl-accept'), dialog)
          expect(cancel[0] < save[0]).toBe(dir === 'ltr')
          expect(await input!.evaluate(el => el.isConnected)).toBe(true)
        }
      }
    }
    await head.getByRole('button', { name: 'Share' }).tap()
    expect(await model.evaluate(m => m.events)).toEqual([{ action: 'share' }])
    await model.evaluate(m => m.host.dispose())
    await expect(page.locator('html')).not.toHaveAttribute('data-sl-duo', /.+/)
  })
})

const duoDetents = [
  ['Duo inner folded', 951, 669, 'left', [149, 561, 653, 80], [8, 305, 468, 356], [8, 82, 468, 587]],
  ['Duo inner open', 951, 669, 'full', [149, 561, 653, 80], [149, 305, 653, 356], [149, 82, 653, 587]],
  ['Duo portrait', 669, 951, 'full', [28, 843, 613, 80], [8, 587, 653, 356], [8, 82, 653, 869]],
  ['Duo outside landscape', 678, 466, 'full', [114, 358, 410, 80], [8, 8, 662, 458], [8, 8, 662, 458]],
  ['Duo outside portrait', 466, 678, 'full', [28, 568, 410, 80], [8, 314, 450, 356], [8, 8, 450, 670]],
] as const
for (const [name, width, height, presentationSide, small, medium, large] of duoDetents) {
  test.describe(name, () => {
    const viewport = { width, height }
    test.use({ viewport, screen: viewport })
    test('four sheet presentations share one editor and match the display geometry', async ({ page }) => {
      const model = await present(page, { detent: 'small', presentationSide })
      const dlg = page.getByRole('dialog')
      const body = dlg.locator('.sl-sheet-body')
      const field = await body.locator('input').elementHandle()
      const expand = dlg.getByRole('button', { name: 'Draft' })
      await expect(expand).toHaveAttribute('aria-expanded', 'false')
      await expect(body).toBeHidden()
      expect(await box(dlg)).toEqual(small)
      expect(await box(dlg.locator('.sl-cancel'), dlg)).toEqual([16, 16, 48, 48])
      expect(await box(dlg.locator('.sl-accept'), dlg)).toEqual([small[2] - 64, 16, 48, 48])
      for (const button of [expand, dlg.locator('.sl-cancel'), dlg.locator('.sl-accept')]) {
        const [x, y, w, h] = await box(button, dlg)
        expect(x).toBeGreaterThanOrEqual(0)
        expect(y).toBeGreaterThanOrEqual(0)
        expect(x + w).toBeLessThanOrEqual(small[2])
        expect(y + h).toBeLessThanOrEqual(small[3])
      }
      await expand.tap()
      await expect(body).toBeVisible()
      await expect(expand).toHaveAttribute('aria-expanded', 'true')
      expect(await box(dlg)).toEqual(medium)
      await model.evaluate(m => m.draw({ title: 'Draft 2' }))
      await expect(body).toBeVisible()
      await dlg.locator('.sl-sheet-toggle').press('Space')
      await expect(body).toBeHidden()
      for (const [detent, rect] of [
        ['medium', medium],
        ['large', large],
        ['fullScreen', [0, 0, width, height]],
      ] as const) {
        await model.evaluate((m, detent) => m.draw({ detent }), detent)
        await expect(body).toBeVisible()
        expect(await box(dlg)).toEqual(rect)
        if (detent === 'fullScreen') {
          const top = width === 951 ? 119 : width === 466 ? 169 : 24
          const vertical = width !== 669
          expect(await box(dlg.locator('.sl-cancel'))).toEqual([vertical ? width - 72 : 20, top, 48, 48])
          expect(await box(dlg.locator('.sl-accept'))).toEqual([
            vertical ? width - 72 : width - 182,
            top + (vertical ? 60 : 0),
            48,
            48,
          ])
        }
        expect(await field!.evaluate(node => node.isConnected)).toBe(true)
        await expect(dlg.locator('.sl-sheet-toggle')).toHaveCount(0)
      }
      await dlg.locator('.sl-accept').tap()
      expect(await model.evaluate(m => m.events)).toEqual([{ action: 'save' }])
      await model.evaluate(m => m.host.dispose())
    })
  })
}

test('small sheet expands on a pull without dismissing, and a full screen editor resists pull-down', async ({
  page,
}) => {
  const model = await present(page, { detent: 'small', interactiveDismissDisabled: true })
  const dlg = page.getByRole('dialog'),
    title = dlg.locator('h2')
  const pull = async (dy: number) => {
    const rect = (await title.boundingBox())!
    const [x, y] = [rect.x + rect.width / 2, rect.y + rect.height / 2]
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x, y + dy, { steps: 8 })
    await page.mouse.up()
  }
  await pull(-60)
  await expect(dlg).toHaveAttribute('data-detent', 'medium')
  await pull(145)
  await expect(dlg).toHaveAttribute('data-detent', 'small')
  await model.evaluate(m => m.draw({ detent: 'fullScreen', interactiveDismissDisabled: false }))
  await pull(160)
  await expect(dlg).toBeVisible()
  expect(await model.evaluate(m => m.events)).toEqual([])
  await dlg.getByRole('button', { name: 'Cancel' }).tap()
  expect(await model.evaluate(m => m.events)).toEqual([{ action: 'close' }])
  await model.evaluate(m => m.host.dispose())
})

test('a short sheet above a content-sized parent hides the blocked handle and restores it on close', async ({
  page,
}) => {
  const model = await present(page, { detent: undefined })
  const dialogs = page.locator('dialog.sl-sheet')
  const parent = dialogs.first()
  await expect(dialogs).toHaveCount(1)
  await expect(parent).not.toHaveAttribute('data-detent', /.+/)
  const handle = await parent.elementHandle()
  const initial = await box(parent)
  await expect(parent.locator('.sl-grabber')).toBeVisible()
  const child: Sheet<string> = {
    id: 'picker',
    title: 'City',
    body: { kind: 'text', text: 'Choose a city' },
    cancel: 'back',
    confirm: 'apply',
    confirmLabel: 'Apply',
  }
  await model.evaluate((m, sheet) => m.draw({ sheet }), child)
  await expect(dialogs).toHaveCount(2)
  await expect(parent).toHaveAttribute('data-under-sheet', '')
  const top = dialogs.last()
  const [parentBox, childBox] = [await box(parent), await box(top)]
  // The child is shorter, so the parent's top edge and its handle remain exposed.
  expect(parentBox[1]).toBeLessThan(childBox[1])
  expect(parentBox[3]).toBeGreaterThan(childBox[3])
  const handleBottom = await parent.locator('.sl-grabber').evaluate(el => el.getBoundingClientRect().bottom)
  expect(Math.round(handleBottom)).toBeLessThanOrEqual(childBox[1])
  await expect(parent.locator('.sl-grabber')).toBeHidden()
  await expect(top.locator('.sl-grabber')).toBeVisible()
  await model.evaluate(m => m.draw())
  await expect(dialogs).toHaveCount(1)
  await expect(parent).not.toHaveAttribute('data-under-sheet', /.+/)
  expect(await handle!.evaluate(el => el.isConnected)).toBe(true)
  expect(await box(parent)).toEqual(initial)
  await expect(parent.locator('.sl-grabber')).toBeVisible()
  await model.evaluate(m => m.host.dispose())
})

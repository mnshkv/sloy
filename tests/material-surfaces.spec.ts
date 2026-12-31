import type { Locator, Page } from '@playwright/test'
import type { Alert, Scene, Sheet, UiEvent, View } from '@sloy/ui'
import {
  action,
  cssRgb,
  expect,
  forcedColorPalettes,
  mix,
  near,
  openRuntime,
  pageBackground,
  samplePagePixels,
  samplePixels,
  test,
} from './ui-fixtures'

test.use({ viewport: { width: 412, height: 916 }, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)
test.beforeEach(async ({ page }) => {
  await page.addStyleTag({ url: './themes.css' })
})

async function mount(page: Page, axis: 'horizontal' | 'vertical' = 'horizontal') {
  return page.evaluateHandle(
    async ({ entry, axis }) => {
      const ui: typeof import('@sloy/ui') = await import(entry)
      const events: UiEvent<string>[] = []
      const host = ui.createScene<string>(document.querySelector('main')!, event => events.push(event), {
        axis: () => axis,
      })
      const home: Scene<string> = {
        kind: 'page',
        title: 'Plan',
        body: { kind: 'button', text: 'Open', on: 'open' },
      }
      const show = (base: Exclude<Scene<string>, { kind: 'themed' }>, name = 'material3') =>
        host.update({ kind: 'themed', theme: { name }, base })
      const view = (body: View<string>, name?: string) => show({ ...home, body }, name)
      const prompt = (changes: Partial<Alert<string>> = {}, name?: string) =>
        show(
          {
            kind: 'alert',
            base: home,
            alert: {
              id: 'ask',
              title: 'Сохранить план?',
              message: 'Его можно изменить позже.',
              dismiss: 'cancel',
              action: { label: 'Сохранить', on: 'save' },
              ...changes,
            },
          },
          name,
        )
      const sheet = (changes: Partial<Sheet<string>> = {}) =>
        show({
          kind: 'presented',
          base: home,
          sheet: {
            id: 'plan',
            title: 'Title',
            detent: 'medium',
            cancel: 'dismiss',
            confirm: 'save',
            body: { kind: 'formField', label: 'Name', value: 'Draft', on: 'edit' },
            ...changes,
          },
        })
      show(home)
      return { ui, events, prompt, sheet, view }
    },
    { entry: './index.js', axis },
  )
}

async function face(button: Locator) {
  return button.evaluate(el => {
    const s = getComputedStyle(el, '::before')
    return [s.left, s.top, s.width, s.height, s.borderTopLeftRadius, s.backgroundColor]
  })
}

// macOS WebKit uses Option+Tab to include buttons in keyboard traversal.
const tabKey = (browser: string) =>
  browser === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab'

test('Basic dialog keeps its 40px button faces, 48px targets and tab order across theme changes', async ({
  page,
  browserName,
}) => {
  const app = await mount(page)
  await action(page, 'Open').focus()
  await app.evaluate(m => m.prompt())
  const dialog = page.getByRole('alertdialog')
  const cancel = action(dialog, 'Отмена')
  const save = action(dialog, 'Сохранить')
  await expect(cancel).toBeFocused()
  await expect(dialog).toHaveCSS('width', '312px')
  await expect(dialog).toHaveCSS('height', '180px')
  await expect(dialog).toHaveCSS('border-radius', '28px')
  await expect(dialog).toHaveCSS('box-shadow', 'none')
  await expect(dialog).toHaveCSS('background-color', 'rgb(236, 230, 240)')
  await expect(dialog.getByRole('heading')).toHaveCSS('line-height', '32px')
  await expect(dialog.locator('p')).toHaveCSS('letter-spacing', '0.25px')
  await expect(save).toHaveCSS('padding-inline-start', '16px')
  await expect(save).toHaveCSS('color', 'rgb(103, 80, 164)')
  expect(
    await dialog.evaluate(el => {
      const box = el.getBoundingClientRect()
      const [first, last] = Array.from(el.querySelectorAll('button'), b => b.getBoundingClientRect())
      const text = el.querySelector('p')!.getBoundingClientRect()
      return [
        text.left - box.left,
        text.top - box.top,
        text.height,
        last.top - box.top,
        last.height,
        last.left - first.right,
        box.right - last.right,
      ].map(Math.round)
    }),
  ).toEqual([24, 72, 20, 112, 48, 8, 24])
  expect((await face(save)).slice(3, 5)).toEqual(['40px', '100px'])
  await page.keyboard.press(tabKey(browserName))
  await expect(save).toBeFocused()
  const original = await save.elementHandle()
  await app.evaluate(m => m.prompt({}, 'hig'))
  await expect(dialog).toHaveCSS('width', '300px')
  await app.evaluate(m => {
    document.documentElement.dataset.theme = 'dark'
    m.prompt()
  })
  expect(await original!.evaluate(el => el === document.activeElement)).toBe(true)
  await expect(dialog).toHaveCSS('background-color', 'rgb(43, 41, 48)')
  await expect(save).toHaveCSS('color', 'rgb(208, 188, 255)')
  await page.keyboard.press('Enter')
  expect(await app.evaluate(m => m.events)).toEqual([{ action: 'save' }])
})

test('a long description scrolls between the heading and actions, and editable prompts keep their selection', async ({
  page,
  browserName,
}) => {
  await page.setViewportSize({ width: 320, height: 344 })
  const app = await mount(page)
  await app.evaluate(m => {
    document.documentElement.style.fontSize = '20px'
    m.prompt({ title: 'Save?', message: 'x'.repeat(800) })
  })
  const dialog = page.getByRole('alertdialog')
  const description = dialog.locator('p')
  const buttons = dialog.locator('.sl-confirm-actions')
  const before = await buttons.boundingBox()
  expect(
    await description.evaluate(el => {
      el.scrollTop = el.scrollHeight
      return el.scrollTop > 0 && el.scrollWidth === el.clientWidth
    }),
  ).toBe(true)
  expect(await buttons.boundingBox()).toEqual(before)
  await expect(buttons).toBeInViewport()
  await expect(dialog.getByRole('heading')).toBeInViewport()
  await app.evaluate(m =>
    m.prompt({
      id: 'edit',
      title: 'x'.repeat(50),
      fields: [{ label: 'Name', value: 'Draft', on: 'edit' }],
      action: { label: 'y'.repeat(80), on: 'save', disabled: true },
      dismissLabel: 'Cancel',
    }),
  )
  const input = dialog.getByRole('textbox')
  await expect(input).toBeFocused()
  await input.evaluate((el: HTMLInputElement) => el.setSelectionRange(1, 4))
  await app.evaluate(() => (document.documentElement.dataset.theme = 'dark'))
  await expect(dialog.locator('.sl-alert-fields label')).toHaveCSS('background-color', 'rgb(43, 41, 48)')
  expect(
    await input.evaluate((el: HTMLInputElement) => [
      el === document.activeElement,
      el.selectionStart,
      el.selectionEnd,
    ]),
  ).toEqual([true, 1, 4])
  expect(await dialog.evaluate(el => el.scrollWidth === el.clientWidth)).toBe(true)
  await input.press(tabKey(browserName))
  await expect(action(dialog, 'Cancel')).toBeFocused()
  await expect(action(dialog, 'Cancel')).toBeInViewport()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  expect(await app.evaluate(m => m.events)).toEqual([{ action: 'cancel' }])
})

test('standalone confirmation uses the same state layer and returns the chosen result', async ({
  page,
}) => {
  const app = await mount(page)
  const pending = app.evaluate(m => m.ui.confirmAction('Confirm', 'Continue?', 'OK', false))
  const dialog = page.getByRole('dialog')
  const ok = action(dialog, 'OK')
  await expect(dialog).toHaveCSS('height', '180px')
  await ok.hover()
  await page.mouse.down()
  expect((await face(ok)).slice(3, 5)).toEqual(['40px', '8px'])
  await expect(ok).toHaveCSS('opacity', '1')
  await page.mouse.up()
  expect(await pending).toBe(true)
  await expect(dialog).toHaveCount(0)
})

test('Menu Standard resolves focus, hover and the pressed ellipse over the live surface', async ({
  page,
}) => {
  const app = await mount(page)
  await app.evaluate(m =>
    m.view({
      kind: 'menu',
      label: 'Options',
      items: [
        { label: 'New', on: 'new' },
        { label: 'Share', on: 'share' },
      ],
    }),
  )
  const first = page.getByRole('menuitem', { name: 'New' })
  const next = page.getByRole('menuitem', { name: 'Share' })
  for (const dark of [false, true]) {
    await page.locator('html').evaluate((el, dark) => {
      el.dataset.theme = dark ? 'dark' : 'light'
    }, dark)
    await action(page, 'Options').press('ArrowDown')
    await expect(first).toBeFocused()
    const surface = dark ? [29, 27, 32] : [247, 242, 250]
    const focus = dark ? [49, 47, 52] : [225, 221, 228]
    const hover = dark ? [45, 43, 48] : [230, 225, 233]
    const pressed = dark ? [64, 61, 67] : [210, 205, 213]
    const ring = dark ? [208, 188, 255] : [103, 80, 164]
    expect(await samplePixels(first, [2, 24], [10, 24])).toEqual([ring, focus])
    await next.hover()
    expect(await samplePixels(next, [2, 24], [10, 24])).toEqual([surface, hover])
    await page.mouse.down()
    expect(await samplePixels(next, [10, 24], [150, 36])).toEqual([hover, pressed])
    await page.mouse.up()
    await expect(next).toHaveCount(0)
    await page.mouse.move(0, 0)
  }
})

test('Menu Standard has six full-width targets and inset state layers, and skips disabled items', async ({
  page,
}) => {
  const app = await mount(page)
  await app.evaluate(m =>
    m.view({
      kind: 'menu',
      label: 'Options',
      items: [
        { label: 'New', symbol: { icon: 'plus' }, on: 'new' },
        { label: 'Locked', disabled: true, on: 'locked' },
        { label: 'Pinned', selected: true, symbol: { icon: 'pin' }, on: 'pin' },
        { label: 'Rename', on: 'rename' },
        { label: 'Share', on: 'share' },
        { label: 'Sort', on: 'sort' },
      ],
    }),
  )
  const trigger = action(page, 'Options')
  await trigger.press('ArrowDown')
  const popup = page.getByRole('dialog')
  const menu = page.getByRole('menu')
  const first = menu.getByRole('menuitem', { name: 'New' })
  const checked = menu.getByRole('menuitemcheckbox', { name: 'Pinned' })
  await expect(first).toBeFocused()
  await expect(popup).toHaveCSS('border-radius', '16px')
  await expect(popup).toHaveCSS('background-color', 'rgb(247, 242, 250)')
  await expect(menu).toHaveCSS('width', '208px')
  await expect(menu).toHaveCSS('height', '292px')
  await expect(first.locator('svg')).toHaveCSS('width', '20px')
  await expect(first.locator('.sl-menu-text')).toHaveCSS('line-height', '20px')
  await expect(first).toHaveCSS('column-gap', '8px')
  await expect(first).toHaveCSS('padding-inline-start', '16px')
  await expect(menu.getByRole('menuitem', { name: 'Locked' })).toHaveCSS('opacity', '0.38')
  expect(
    await menu.locator('button').evaluateAll(rows => rows.map(r => [r.clientWidth, r.clientHeight])),
  ).toEqual(Array(6).fill([208, 48]))
  expect((await face(first)).slice(0, 5)).toEqual(['4px', '2px', '200px', '44px', '4px'])
  expect(await face(checked)).toEqual(['4px', '2px', '200px', '44px', '12px', 'rgb(255, 216, 228)'])
  await page.keyboard.press('ArrowDown')
  await expect(checked).toBeFocused()
  await page.locator('html').evaluate(el => (el.dataset.theme = 'dark'))
  await expect(checked).toBeFocused()
  await expect(checked).toHaveCSS('color', 'rgb(255, 216, 228)')
  expect((await face(checked)).at(-1)).toBe('rgb(99, 59, 72)')
  await expect(popup).toHaveCSS('background-color', 'rgb(29, 27, 32)')
  await page.emulateMedia({ contrast: 'more' })
  await expect(checked).toHaveCSS('color', 'rgb(0, 0, 0)')
  expect((await face(checked)).at(-1)).toBe('rgb(255, 183, 205)')
  await page.locator('html').evaluate(el => (el.dataset.theme = 'light'))
  await expect(popup).toHaveCSS('background-color', 'rgb(248, 242, 250)')
  await expect(checked).toHaveCSS('color', 'rgb(255, 255, 255)')
  expect((await face(checked)).at(-1)).toBe('rgb(107, 47, 69)')
  await expect(checked).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(popup).toHaveCount(0)
  await expect(trigger).toBeFocused()
  expect(await app.evaluate(m => m.events)).toEqual([{ action: 'pin' }])
})

test('@webkit-gtk narrow RTL menus keep names and keyboard navigation', async ({ page }) => {
  const app = await mount(page)
  const label = 'Подробности'.repeat(28)
  await app.evaluate(
    (m, label) =>
      m.view({
        kind: 'menu',
        label: 'Options',
        items: [
          { label, on: 'details', shortcut: { key: 'd' } },
          { label: 'Edit', on: 'edit' },
          { label: 'Move', on: 'move' },
          { label: 'Sort', on: 'sort' },
          { label: 'Share', on: 'share', menuStyle: { section: '' } },
          { label: 'Archive', on: 'archive' },
          { label: 'Copy', on: 'copy' },
          { label: 'Print', on: 'print', menuStyle: { path: [{ title: 'More' }] } },
        ],
      }),
    label,
  )
  const trigger = action(page, 'Options')
  await trigger.press('ArrowDown')
  const dialog = page.getByRole('dialog')
  const item = page.getByRole('menuitem', { name: label })
  await expect(item).toBeFocused()
  await expect(item.locator('.sl-menu-text')).toHaveCSS('text-overflow', 'ellipsis')
  await expect(dialog.locator('hr')).toHaveCSS('height', '2px')
  await expect(dialog).toHaveCSS('height', '394px')
  await page.setViewportSize({ width: 236, height: 304 })
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '22px'
    document.documentElement.dir = 'rtl'
  })
  await page.keyboard.press('End')
  const more = page.getByRole('menuitem', { name: 'More' })
  await expect(more).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  const print = page.getByRole('menuitem', { name: 'Print' })
  await expect(print).toBeFocused()
  await expect(print).toBeInViewport()
  // A further resize (for example when a keyboard appears) has no new
  // keydown that could bring the active item back into view.
  await page.setViewportSize({ width: 236, height: 196 })
  await expect(print).toBeInViewport({ ratio: 0.95 })
  await expect(print).toBeFocused()
  expect(await dialog.evaluate(el => el.scrollWidth === el.clientWidth)).toBe(true)
  await page.keyboard.press('Escape')
  await expect(more).toBeFocused()
  await page.keyboard.press('Home')
  await expect(item).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(trigger).toBeFocused()
  expect(await app.evaluate(m => m.events)).toEqual([])
})

test('modal bottom sheet keeps the handle clear of form controls during keyboard resize and drag', async ({
  page,
}) => {
  const app = await mount(page)
  await app.evaluate(m => m.sheet())
  const sheet = page.getByRole('dialog')
  const grip = sheet.locator('.sl-grabber')
  await expect(sheet).toHaveCSS('width', '412px')
  await expect(sheet).toHaveCSS('height', '480px')
  await expect(sheet).toHaveCSS('border-top-left-radius', '28px')
  await expect(sheet).toHaveCSS('border-bottom-left-radius', '0px')
  await expect(sheet).toHaveCSS('background-color', 'rgb(247, 242, 250)')
  await expect(grip).toHaveCSS('height', '36px')
  expect((await face(grip)).slice(2)).toEqual(['32px', '4px', '100px', 'rgb(121, 116, 126)'])
  const bounds = (await grip.boundingBox())!
  expect(bounds.x + bounds.width / 2).toBe(206)
  expect(bounds.y + bounds.height / 2).toBe(454)
  expect((await sheet.getByRole('heading').boundingBox())!.y).toBeGreaterThanOrEqual(
    bounds.y + bounds.height,
  )
  const input = sheet.getByRole('textbox')
  await input.focus()
  await app.evaluate(() => {
    const html = document.documentElement
    html.dataset.theme = 'dark'
    html.dataset.slKeyboard = ''
    html.style.setProperty('--sl-height', '400px')
    html.style.setProperty('--sl-covered', '516px')
  })
  await expect(sheet).toHaveCSS('background-color', 'rgb(29, 27, 32)')
  await expect(sheet.locator('.sl-form-field label')).toHaveCSS('background-color', 'rgb(29, 27, 32)')
  expect((await face(grip)).at(-1)).toBe('rgb(147, 143, 153)')
  await expect(input).toBeFocused()
  expect((await input.boundingBox())!.y).toBeLessThan(400)
  await app.evaluate(() => {
    const html = document.documentElement
    delete html.dataset.slKeyboard
    html.style.removeProperty('--sl-height')
    html.style.removeProperty('--sl-covered')
  })
  await grip.hover()
  await page.mouse.down()
  await page.mouse.move(206, 630, { steps: 4 })
  await page.mouse.up()
  await expect(sheet).toHaveCount(0)
  expect(await app.evaluate(m => m.events)).toEqual([{ action: 'dismiss' }])
})

test('the vertical sheet grid keeps its collapsed title and both commands accessible below the handle', async ({
  page,
}) => {
  const app = await mount(page, 'vertical')
  await app.evaluate(m => m.sheet({ detent: 'small' }))
  const sheet = page.getByRole('dialog')
  const grip = sheet.locator('.sl-grabber')
  const expand = action(sheet, 'Title')
  await expect(expand).toHaveAttribute('aria-expanded', 'false')
  const bar = (await grip.boundingBox())!
  expect((await expand.boundingBox())!.y).toBeGreaterThanOrEqual(bar.y + bar.height)
  await expect(sheet.locator('.sl-cancel')).toBeInViewport({ ratio: 1 })
  await expect(sheet.locator('.sl-accept')).toBeInViewport({ ratio: 1 })
  await expand.press('Enter')
  await expect(expand).toHaveAttribute('aria-expanded', 'true')
  await expect(sheet.getByRole('textbox')).toBeVisible()
  await app.evaluate(m => m.sheet({ interactiveDismissDisabled: true }))
  await expect(grip).toBeHidden()
  await app.evaluate(m => m.sheet({ detent: 'fullScreen' }))
  await expect(grip).toBeHidden()
  await expect(sheet).toHaveCSS('border-radius', '0px')
  expect(await sheet.boundingBox()).toEqual({ x: 0, y: 0, width: 412, height: 916 })
  expect(await app.evaluate(m => m.events)).toEqual([])
})

test('Snackbar uses inverse colors, wraps long actions and keeps a keyboard-usable button', async ({
  page,
}) => {
  const app = await mount(page)
  await app.evaluate(m =>
    m.view({
      kind: 'snackbar',
      message: 'Archived',
      item: { id: 'undo', label: 'Undo', on: 'undo' },
    }),
  )
  const bar = page.locator('.sl-snackbar')
  await expect(bar).toHaveCSS('width', '344px')
  await expect(bar).toHaveCSS('height', '48px')
  await expect(bar).toHaveCSS('border-radius', '4px')
  await expect(bar).toHaveCSS('background-color', 'rgb(50, 47, 53)')
  await expect(bar.getByRole('status')).toHaveCSS('color', 'rgb(245, 239, 247)')
  const undo = action(bar, 'Undo')
  await expect(undo).toHaveCSS('color', 'rgb(208, 188, 255)')
  await expect(undo).toHaveCSS('height', '40px')
  expect(
    await undo.evaluate(el => {
      const { left, top, width } = el.getBoundingClientRect()
      return [-3, 43].every(y => document.elementFromPoint(left + width / 2, top + y) === el)
    }),
  ).toBe(true)
  await undo.focus()
  await app.evaluate(m => {
    document.documentElement.dataset.theme = 'dark'
    m.view({
      kind: 'snackbar',
      message: 'Archived',
      item: { id: 'undo', label: 'Restore all archived documents', on: 'restore' },
    })
  })
  await expect(bar).toHaveCSS('background-color', 'rgb(230, 224, 233)')
  const button = bar.getByRole('button')
  await expect(button).toBeFocused()
  await expect(button).toHaveCSS('color', 'rgb(103, 80, 164)')
  await page.emulateMedia({ contrast: 'more' })
  await expect(button).toHaveCSS('color', 'rgb(47, 32, 86)')
  await expect(bar.getByRole('status')).toHaveCSS('color', 'rgb(0, 0, 0)')
  const text = (await bar.getByRole('status').boundingBox())!
  expect((await button.boundingBox())!.y).toBeGreaterThan(text.y + text.height)
  await page.keyboard.press('Enter')
  expect(await app.evaluate(m => m.events)).toEqual([{ action: 'restore' }])
  await app.evaluate(m => m.ui.toast('Done'))
  await expect(page.locator('.sl-toast')).toHaveCSS('height', '48px')
})

test('Basic dialog buttons grow from their fractional label advances in both schemes', async ({ page }) => {
  const app = await mount(page)
  async function measure(dismissLabel: string, saveLabel: string) {
    await app.evaluate(
      (m, labels) => m.prompt({ dismissLabel: labels[0], action: { label: labels[1], on: 'save' } }),
      [dismissLabel, saveLabel],
    )
    return page.getByRole('alertdialog').evaluate(el =>
      Array.from(el.querySelectorAll('button'), button => {
        const range = new Range()
        range.selectNodeContents(button)
        const text = range.getBoundingClientRect()
        const box = button.getBoundingClientRect()
        const style = getComputedStyle(button)
        const start = parseFloat(style.paddingLeft)
        const end = parseFloat(style.paddingRight)
        return {
          label: button.textContent ?? '',
          width: box.width,
          height: box.height,
          natural: box.width - (text.width + start + end),
          typography: [style.fontWeight, style.fontSize, style.lineHeight, style.letterSpacing].map(
            parseFloat,
          ),
          clipped:
            button.scrollWidth > button.clientWidth ||
            text.left < box.left + start - 1 / 64 ||
            text.right > box.right - end + 1 / 64,
        }
      }),
    )
  }
  for (const [dismissLabel, saveLabel] of [
    ['Отмена', 'Сохранить'],
    ['Abbrechen', 'Speichern'],
  ]) {
    const rows: Record<string, Awaited<ReturnType<typeof measure>>> = {}
    for (const theme of ['light', 'dark'] as const) {
      await page.locator('html').evaluate((el, theme) => (el.dataset.theme = theme), theme)
      rows[theme] = await measure(dismissLabel, saveLabel)
      expect(rows[theme]).toHaveLength(2)
      expect(rows[theme].map(button => button.label).sort()).toEqual([dismissLabel, saveLabel].sort())
      for (const button of rows[theme]) {
        expect(button.typography).toEqual([500, 14, 20, 0.1])
        expect(button.height).toBe(48)
        expect(button.clipped).toBe(false)
        // 1/64 px: engine layout quantizes the fractional glyph advance into the button box.
        expect(Math.abs(button.natural)).toBeLessThanOrEqual(1 / 64)
      }
    }
    expect(rows.dark.map(button => [button.width, button.height])).toEqual(
      rows.light.map(button => [button.width, button.height]),
    )
  }
})

test('Basic dialog and Menu Standard mirror their pressed layers in RTL in both schemes', async ({
  page,
}) => {
  const app = await mount(page)
  const setPage = (dir: 'ltr' | 'rtl', theme: 'light' | 'dark') =>
    page.locator('html').evaluate(
      (el, value) => {
        el.setAttribute('dir', value.dir)
        el.dataset.theme = value.theme
      },
      { dir, theme },
    )
  async function pressDialog(dir: 'ltr' | 'rtl', theme: 'light' | 'dark') {
    await setPage(dir, theme)
    await app.evaluate(m => m.prompt({ dismissLabel: 'Cancel', action: { label: 'Save', on: 'save' } }))
    const save = action(page.getByRole('alertdialog'), 'Save')
    const box = (await save.boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    const gradient = await save.evaluate(el =>
      getComputedStyle(el, '::before').backgroundImage.replace(/\s+/g, ''),
    )
    const pixels = await samplePixels(save, [8, 24], [Math.ceil(box.width) - 9, 24])
    await page.mouse.up()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('alertdialog')).toHaveCount(0)
    return { gradient, pixels }
  }
  async function pressMenu(dir: 'ltr' | 'rtl', theme: 'light' | 'dark') {
    await setPage(dir, theme)
    await app.evaluate(m =>
      m.view({
        kind: 'menu',
        label: 'Options',
        items: [
          { label: 'New', on: 'new' },
          { label: 'Share', on: 'share' },
        ],
      }),
    )
    await action(page, 'Options').press('ArrowDown')
    const item = page.getByRole('menuitem', { name: 'New' })
    await expect(item).toBeFocused()
    const box = (await item.boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    const clipPath = await item.evaluate(el => getComputedStyle(el, '::after').clipPath.replace(/\s+/g, ''))
    const pixels = await samplePixels(item, [12, 24], [Math.floor(box.width) - 13, 24])
    await page.mouse.up()
    await expect(item).toHaveCount(0)
    await page.mouse.move(0, 0)
    return { clipPath, pixels }
  }
  const luminance = (rgb: number[]) => 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]
  for (const theme of ['light', 'dark'] as const) {
    const hover = theme === 'dark' ? [45, 43, 48] : [230, 225, 233]
    const pressed = theme === 'dark' ? [64, 61, 67] : [210, 205, 213]
    const menuLtr = await pressMenu('ltr', theme)
    const menuRtl = await pressMenu('rtl', theme)
    expect(menuLtr.clipPath).toContain('at82%100%')
    expect(menuRtl.clipPath).toContain('at18%100%')
    expect(menuLtr.pixels).toEqual([hover, pressed])
    expect(menuRtl.pixels).toEqual([pressed, hover])
    const dialogLtr = await pressDialog('ltr', theme)
    const dialogRtl = await pressDialog('rtl', theme)
    expect(dialogLtr.gradient).toMatch(/at82%100%/)
    expect(dialogRtl.gradient).toMatch(/at18%100%/)
    // The gradient inside stop is dithered by up to one sRGB step between mirror directions, so the
    // physical contrast direction is checked: light pressed ink is darker, dark pressed ink is lighter.
    // Measured mirror deltas: light WebKit [213,204,227] vs [213,205,227], Chromium [213,203,228] vs
    // [212,203,227]; dark WebKit [72,67,83] vs [71,66,83], Chromium [71,66,84] vs [70,65,83].
    for (const dir of ['ltr', 'rtl'] as const) {
      const pixels = dir === 'ltr' ? dialogLtr.pixels : dialogRtl.pixels
      const pressedSide = dir === 'rtl' ? pixels[0] : pixels[1]
      const baseSide = dir === 'rtl' ? pixels[1] : pixels[0]
      const contrast = luminance(pressedSide) - luminance(baseSide)
      if (theme === 'light') expect(contrast).toBeLessThan(-8)
      else expect(contrast).toBeGreaterThan(8)
    }
  }
})

test('Material 3 mobile sheets keep the handle and scrim in forced colors', async ({ page }) => {
  const app = await mount(page)
  for await (const palette of forcedColorPalettes(page)) {
    for (const detent of ['medium', 'none'] as const) {
      await app.evaluate((m, detent) => m.sheet(detent === 'medium' ? {} : { detent: undefined }), detent)
      const dialog = page.getByRole('dialog')
      const grip = dialog.locator('.sl-grabber')
      await expect(grip).toBeVisible()
      const info = await dialog.evaluate(el => {
        const grabber = el.querySelector('.sl-grabber')!
        const grip = getComputedStyle(grabber, '::before')
        const head = getComputedStyle(el.querySelector('.sl-sheet-head')!)
        const box = grabber.getBoundingClientRect()
        return {
          detent: el.dataset.detent ?? null,
          headPaddingTop: head.paddingTop,
          handleBackground: grip.backgroundColor,
          center: [box.x + box.width / 2, box.y + box.height / 2] as [number, number],
        }
      })
      expect(info.detent).toBe(detent === 'medium' ? 'medium' : null)
      expect(info.headPaddingTop).toBe('36px')
      expect(info.handleBackground).toBe(cssRgb(palette.text))
      const background = await pageBackground(page)
      const [corner, handle] = await samplePagePixels(page, [[4, 4], info.center])
      expect(handle).toEqual(palette.text)
      expect(near(corner, mix(background, palette.text, 0.32))).toBe(true)
      expect(corner).not.toEqual(palette.canvas)
    }
    for (const [changes, attribute, value] of [
      [{ detent: 'medium', interactiveDismissDisabled: true } as const, 'data-dismiss-disabled', ''],
      [{ detent: 'fullScreen' } as const, 'data-detent', 'fullScreen'],
    ] as const) {
      await app.evaluate((m, changes) => m.sheet(changes), changes)
      const dialog = page.getByRole('dialog')
      await expect(dialog).toBeVisible()
      await expect(dialog).toHaveAttribute(attribute, value)
      await expect(dialog.locator('.sl-grabber')).toBeHidden()
      expect(await dialog.locator('.sl-sheet-head').evaluate(el => getComputedStyle(el).paddingTop)).toBe(
        '8px',
      )
    }
  }
})

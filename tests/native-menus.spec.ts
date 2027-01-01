import { test, expect, phone, openRuntime, action, samplePixels } from './ui-fixtures'
import type { Locator, Page } from '@playwright/test'
import type { ActionItem, View } from '@sloy/ui'
type UI = typeof import('@sloy/ui')
const size = { width: 402, height: 874 }
test.use({ ...phone, viewport: size, screen: size, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)
test.beforeEach(async ({ page }) => {
  await page.addStyleTag({ url: './themes.css' })
})
async function mount(page: Page) {
  return page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const events: string[] = []
    const host = ui.createScene<string>(document.querySelector('main')!, e => {
      if ('action' in e) events.push(e.action)
    })
    type Options = {
      id?: number
      rtl?: boolean
      parent?: string
      panel?: 'leading' | 'trailing'
      previewWidth?: number
      material?: boolean
      kitColors?: boolean
      nestedTitle?: string
      disabled?: boolean
      expanded?: boolean
    }
    const draw = ({
      id = 1,
      rtl = false,
      parent = 'Sort',
      panel,
      previewWidth,
      material,
      kitColors = true,
      nestedTitle,
      disabled,
      expanded,
    }: Options = {}) => {
      document.documentElement.dir = rtl ? 'rtl' : 'ltr'
      const head = { title: parent, symbol: { icon: 'sort' as const } }
      const path = [head, { title: 'Time' }]
      const controls: ActionItem<string>[] = ['Copy', 'Share', 'Erase'].map((label, i) => ({
        label,
        id: label,
        on: label,
        symbol: { icon: 'star' },
        destructive: i === 2,
        menuStyle: { control: true },
        selected: i === 0 ? true : undefined,
      }))
      const commands: ActionItem<string>[] = [
        { id: 'open', label: 'Label', on: 'open', symbol: { icon: 'star' }, menuStyle: { section: '' } },
        { id: 'locked', label: 'Disabled Action', on: 'locked', disabled: true, symbol: { icon: 'pin' } },
        {
          id: 'remove',
          label: 'Destructive Action',
          on: 'remove',
          destructive: true,
          symbol: { icon: 'trash' },
        },
      ]
      const sort: ActionItem<string>[] = [
        {
          id: 'name',
          label: 'By name',
          on: 'name',
          disabled: true,
          menuStyle: { path: [head], section: panel ? '' : 'Order' },
        },
        {
          id: 'new',
          label: 'Newest',
          on: 'new-' + id,
          disabled,
          selected: false,
          menuStyle: { path, subtitle: 'Recent first', expanded, section: nestedTitle },
          shortcut: { key: 'j' },
        },
        { id: 'old', label: 'Oldest', on: 'old-' + id, disabled, selected: true, menuStyle: { path } },
      ]
      const items = [...controls, ...commands, ...sort]
      const tree: View<string> = panel
        ? {
            kind: 'actions',
            label: 'Options',
            items,
            body: { kind: 'button', text: 'Document', on: 'read' },
            panel: {
              alignment: panel,
              preview: {
                kind: 'styled',
                style: { layout: { height: 161, width: previewWidth } },
                body: { kind: 'button', text: 'Preview', on: 'bad' },
              },
            },
          }
        : { kind: 'menu', label: 'Options', items }
      host.update({
        kind: 'themed',
        theme: material ? { name: 'material3' } : { name: 'hig', kitColors },
        base: {
          kind: 'page',
          title: '',
          body: { kind: 'styled', style: { controlSize: 'small' }, body: tree },
        },
      })
    }
    draw()
    return { draw, events, dispose: host.dispose }
  }, './index.js')
}

// The dark heading and disabled label use the same source ink. Only the
// heading adds that ink to the glass, so computed color alone misses a regression.
async function headingInk(heading: Locator, mode: 'light' | 'dark') {
  const png = await heading.screenshot({ scale: 'css' })
  return heading.page().evaluate(
    async ({ data, mode }) => {
      const image = new Image()
      image.src = 'data:image/png;base64,' + data
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.width
      canvas.height = image.height
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(image, 0, 0)
      const pixels = ctx.getImageData(0, 0, image.width, image.height).data
      const pick = mode === 'dark' ? Math.max : Math.min
      let ink = pixels[0]
      for (let i = 4; i < pixels.length; i += 4) ink = pick(ink, pixels[i])
      return ink
    },
    { data: png.toString('base64'), mode },
  )
}

test('HIG section titles blend on menu glass and leave disabled rows and contrast modes independent', async ({
  page,
  browserName,
}) => {
  const host = await mount(page)
  const trigger = action(page, 'Options')
  await trigger.press('ArrowDown')
  const menu = page.getByRole('menu', { name: 'Options' })
  const title = menu.locator(':scope > .sl-menu-section')
  const disabled = menu.getByRole('menuitem', { name: 'Disabled Action' })
  await expect(title).toHaveCSS('color', 'rgb(191, 191, 191)')
  await expect(title).toHaveCSS('letter-spacing', 'normal')
  await expect(disabled).toHaveCSS('color', 'rgb(191, 191, 191)')
  const burn = await page.evaluate(() => {
    document.documentElement.style.setProperty('--sl-glass-panel-fill', '#c8c8c8')
    return CSS.supports('mix-blend-mode', 'plus-darker')
  })
  const mode = burn ? 'plus-darker' : 'multiply'
  await expect(title).toHaveCSS('mix-blend-mode', mode)
  // WebKitGTK can parse plus-darker without painting it. Compare the ink
  // with an independent solid swatch on the same glass in that compositor.
  const lightInk = await headingInk(title, 'light')
  await title.evaluate((el, blend) => {
    const swatch = document.createElement('div')
    swatch.setAttribute('data-test-ink', '')
    swatch.style.cssText = 'height:8px;width:8px;background:#bfbfbf;mix-blend-mode:' + blend
    el.after(swatch)
  }, mode)
  const swatch = menu.locator('[data-test-ink]')
  const [[reference]] = await samplePixels(swatch, [4, 4])
  await swatch.evaluate(el => el.remove())
  // Linear Burn subtracts 64 from 200. Multiply scales 200 by 191/255.
  const gtk = process.platform === 'linux' && browserName === 'webkit'
  if (gtk && burn && reference === 191)
    test.info().annotations.push({ type: 'WebKitGTK', description: 'plus-darker painted as normal' })
  else expect(reference).toBeCloseTo(burn ? 136 : 150, -1)
  expect(lightInk).toBeCloseTo(gtk ? reference : burn ? 136 : 150, -1)
  await page.evaluate(() => {
    const html = document.documentElement
    html.dataset.theme = 'dark'
    html.style.setProperty('--sl-glass-panel-fill', '#1a1a1a')
  })
  await expect(title).toHaveCSS('mix-blend-mode', 'plus-lighter')
  await expect(disabled).toHaveCSS('color', 'rgb(64, 64, 64)')
  await expect(disabled).toHaveCSS('mix-blend-mode', 'normal')
  // 26 + 64 = 90. Font rasterization may partially cover the brightest pixel.
  expect(await headingInk(title, 'dark')).toBeCloseTo(90, -1)
  await page.emulateMedia({ contrast: 'more' })
  await expect(title).toHaveCSS('mix-blend-mode', 'normal')
  expect(await headingInk(title, 'dark')).toBeGreaterThan(175)
  await page.emulateMedia({ contrast: 'no-preference' })
  if (browserName === 'chromium') {
    await page.emulateMedia({ forcedColors: 'active' })
    await expect(title).toHaveCSS('mix-blend-mode', 'normal')
    await expect(title).toHaveCSS('forced-color-adjust', 'auto')
    await page.emulateMedia({ forcedColors: 'none' })
  }
  await host.evaluate(h => h.draw({ kitColors: false }))
  await expect(title).toHaveCSS('mix-blend-mode', 'normal')
  await expect(title).toHaveCSS('color', 'rgb(138, 138, 138)')
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await host.evaluate(h => h.dispose())
})

test('iPad submenu section titles keep their ink and keyboard focus when the flyout moves inline', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1210, height: 834 })
  const host = await mount(page)
  await host.evaluate(h => h.draw({ nestedTitle: 'Section Title' }))
  await page.evaluate(() => {
    const html = document.documentElement
    html.dataset.theme = 'dark'
    html.style.setProperty('--sl-glass-panel-fill', '#1a1a1a')
  })
  await action(page, 'Options').press('ArrowDown')
  await page.keyboard.press('End')
  await page.keyboard.press('ArrowRight')
  const child = page.getByRole('menu', { name: 'Sort' })
  const title = child.getByText('Section Title', { exact: true })
  const time = child.getByRole('menuitem', { name: 'Time' })
  await expect(child).toHaveAttribute('popover', 'manual')
  await expect(time).toBeFocused()
  await expect(title).toHaveCSS('mix-blend-mode', 'plus-lighter')
  expect(await headingInk(title, 'dark')).toBeCloseTo(90, -1)
  await page.setViewportSize(size)
  await expect(child).not.toHaveAttribute('popover')
  await expect(time).toBeFocused()
  await page.evaluate(() => {
    const html = document.documentElement
    html.style.removeProperty('--sl-glass-panel-fill')
    html.dataset.theme = 'light'
  })
  await expect(title).toHaveCSS('color', 'rgb(191, 191, 191)')
  await expect(time).toBeFocused()
  await host.evaluate(h => h.dispose())
})

test('phone menu separators keep their light stroke in both appearances and respect forced colors', async ({
  page,
  browserName,
}) => {
  await mount(page)
  await action(page, 'Options').tap()
  const divider = page.getByRole('menu', { name: 'Options' }).locator('hr').first()
  for (const mode of ['light', 'dark']) {
    await page.locator('html').evaluate((root, mode) => root.setAttribute('data-theme', mode), mode)
    await expect(divider).toHaveCSS('height', '1px')
    await expect(divider).toHaveCSS('margin', '10px 8px')
    await expect(divider).toHaveCSS('background-color', 'rgb(230, 230, 230)')
  }
  if (browserName === 'chromium') {
    await page.emulateMedia({ forcedColors: 'active' })
    await expect(divider).toHaveCSS('forced-color-adjust', 'auto')
    await expect(divider).toHaveCSS('border-top-width', '1px')
    await expect(divider).toHaveCSS('height', '1px')
    expect(
      await divider.evaluate(el => {
        const style = getComputedStyle(el)
        return style.borderTopColor !== style.backgroundColor
      }),
    ).toBe(true)
  }
})

test('menu groups, native shortcuts and two levels of keyboard navigation use the current action', async ({
  page,
}) => {
  const host = await mount(page)
  const trigger = action(page, 'Options')
  await trigger.press('ArrowDown')
  const menu = page.getByRole('menu', { name: 'Options' })
  const copy = menu.getByRole('menuitemcheckbox', { name: 'Copy' })
  await expect(copy).toBeFocused()
  await expect(copy).toHaveCSS('height', '56px')
  await expect(menu).toHaveCSS('width', '238px')
  await expect(menu.locator('.sl-menu-section')).toHaveCSS('height', '29px')
  expect(await menu.locator('hr').count()).toBe(2)
  await expect(menu.getByRole('menuitem', { name: 'Label' })).toHaveCSS('height', '40px')
  await expect(menu.getByRole('menuitem', { name: 'Disabled Action' })).toHaveCSS(
    'color',
    'rgb(191, 191, 191)',
  )
  await expect(menu.getByRole('menuitem', { name: 'Destructive Action' })).toHaveCSS(
    'color',
    'rgb(255, 56, 60)',
  )
  await page.keyboard.press('ArrowRight')
  await expect(menu.getByRole('menuitem', { name: 'Share' })).toBeFocused()
  await page.keyboard.press('End')
  const parent = menu.getByRole('menuitem', { name: 'Sort' })
  await expect(parent).toBeFocused()
  await page.keyboard.press('ArrowRight')
  const child = menu.getByRole('menuitem', { name: 'Time' })
  await expect(child).toBeFocused()
  await page.keyboard.press('ArrowRight')
  const newest = menu.getByRole('menuitemcheckbox', { name: 'Newest' })
  await expect(newest).toBeFocused()
  await expect(newest).toHaveAccessibleDescription('Recent first')
  await expect(menu.getByRole('menuitemcheckbox', { name: 'Oldest' })).toHaveAttribute(
    'aria-checked',
    'true',
  )
  expect(await page.locator('dialog').count()).toBe(1)
  await page.keyboard.press('Escape')
  await expect(child).toBeFocused()
  await expect(child).toHaveAttribute('aria-expanded', 'false')
  await page.keyboard.press('ArrowLeft')
  await expect(parent).toBeFocused()
  await expect(menu).toBeVisible()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await expect(newest).toBeFocused()
  await host.evaluate(h => h.draw({ id: 2 }))
  await expect(newest).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(menu).toHaveCount(0)
  expect(await host.evaluate(h => h.events)).toEqual(['new-2'])
  await trigger.focus()
  const apple = await page.evaluate(() => /Mac|iPhone|iPad|iPod/.test(navigator.platform))
  await page.keyboard.press(apple ? 'Meta+j' : 'Control+j')
  expect(await host.evaluate(h => h.events)).toEqual(['new-2', 'new-2'])
  await host.evaluate(h => h.dispose())
})

test('RTL submenu disclosure, disabled branches and removal never dispatch stale actions', async ({
  page,
}) => {
  const host = await mount(page)
  await host.evaluate(h => h.draw({ rtl: true, material: true }))
  const trigger = action(page, 'Options')
  await trigger.press('ArrowUp')
  const parent = page.getByRole('menuitem', { name: 'Sort' })
  await expect(parent).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  const entry = page.getByRole('menuitemcheckbox', { name: 'Newest' })
  await expect(entry).toBeFocused()
  const stale = await entry.elementHandle()
  await host.evaluate(h => h.draw({ disabled: true, parent: 'Order by' }))
  await expect(page.getByRole('menu')).toHaveCount(0)
  await stale!.evaluate(el => (el as HTMLButtonElement).click())
  await trigger.tap()
  await expect(page.getByRole('menuitem', { name: 'Order by' })).toBeDisabled()
  await page.keyboard.press('Escape')
  expect(await host.evaluate(h => h.events)).toEqual([])
  await host.evaluate(h => h.dispose())
})

test('a detached contextual preview stays modal and follows logical edges on rotation', async ({
  page,
}) => {
  const host = await mount(page)
  for (const width of [402, 820]) {
    await page.setViewportSize({ width, height: 874 })
    for (const rtl of [false, true])
      for (const panel of ['trailing', 'leading'] as const) {
        await host.evaluate((h, o) => h.draw(o), { panel, rtl })
        await action(page, 'Options').tap()
        const preview = page.locator('.sl-menu-preview')
        const menu = page.getByRole('menu', { name: 'Options' })
        const p = (await preview.boundingBox())!,
          m = (await menu.boundingBox())!
        expect([p.width, p.height, m.width, m.height]).toEqual([351, 161, 250, 278])
        const left = (panel === 'leading') !== rtl
        expect(m.x - p.x).toBe(width === 402 ? (left ? 0 : 101) : left ? -266 : 367)
        expect(m.y - p.y).toBe(width === 402 ? 177 : 0)
        await expect(preview).toHaveAttribute('inert', '')
        await expect(page.getByRole('button', { name: 'Preview' })).toHaveCount(0)
        expect(
          await page.locator('dialog').evaluate(el => getComputedStyle(el, '::backdrop').backgroundColor),
        ).toBe('rgba(0, 0, 0, 0.23)')
        await page.keyboard.press('Escape')
        await expect(menu).toHaveCount(0)
      }
  }
  await host.evaluate(h => h.draw({ panel: 'leading' }))
  await action(page, 'Options').tap()
  await page.setViewportSize({ width: 320, height: 330 })
  const dialog = page.locator('dialog')
  await expect
    .poll(() =>
      dialog.evaluate(el => el.scrollHeight > el.clientHeight && el.scrollWidth === el.clientWidth),
    )
    .toBe(true)
  await page.getByRole('menuitem', { name: 'Sort' }).tap()
  await page.getByRole('menuitem', { name: 'Time' }).tap()
  await page.getByRole('menuitemcheckbox', { name: 'Oldest' }).tap()
  expect(await host.evaluate(h => h.events)).toEqual(['old-1'])
  await host.evaluate(h => h.dispose())
})

test('an already expanded disabled path remains readable without allowing activation', async ({ page }) => {
  const host = await mount(page)
  await host.evaluate(h => h.draw({ disabled: true, expanded: true }))
  await action(page, 'Options').tap()
  const entry = page.getByRole('menuitemcheckbox', { name: 'Newest' })
  await expect(entry).toBeVisible()
  await expect(entry).toBeDisabled()
  await expect(page.getByRole('menuitem', { name: 'Sort' })).toBeDisabled()
  await expect(page.getByRole('menuitem', { name: 'Time' })).toHaveAttribute('aria-expanded', 'true')
  await entry.evaluate(el => (el as HTMLButtonElement).click())
  expect(await host.evaluate(h => h.events)).toEqual([])
  await page.keyboard.press('Escape')
  await expect(entry).toBeHidden()
  await expect(page.getByRole('menu', { name: 'Options' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
  await host.evaluate(h => h.dispose())
})

test('iPad submenu keeps one modal and current keyboard focus through rotation and nested Back', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1210, height: 834 })
  const host = await mount(page)
  const menu = page.getByRole('menu', { name: 'Options' })
  const sort = menu.getByRole('menuitem', { name: 'Sort' })
  const child = page.getByRole('menu', { name: 'Sort' })
  const time = child.getByRole('menuitem', { name: 'Time' })
  const newest = menu.getByRole('menuitemcheckbox', { name: 'Newest' })
  for (const rtl of [false, true]) {
    await host.evaluate((h, rtl) => h.draw({ rtl }), rtl)
    const trigger = action(page, 'Options')
    await trigger.press('ArrowDown')
    await page.keyboard.press('End')
    await expect(sort).toBeFocused()
    await expect(sort).toHaveCSS('font-size', '15px')
    await expect(sort).toHaveCSS('height', '40px')
    await expect(menu).toHaveCSS('width', '250px')
    const forward = rtl ? 'ArrowLeft' : 'ArrowRight'
    await page.keyboard.press(forward)
    await expect(time).toBeFocused()
    await expect(child).toHaveAttribute('popover', 'manual')
    const initial = (await menu.boundingBox())!
    const position = (await child.boundingBox())!
    expect(position.width).toBe(250)
    expect(position.x - initial.x).toBe(rtl ? -242 : 242)
    expect(position.y - (await sort.boundingBox())!.y).toBe(-10)
    await page.keyboard.press(forward)
    await expect(newest).toBeFocused()
    await page.setViewportSize(size)
    await expect(child).not.toHaveAttribute('popover')
    await expect(newest).toBeFocused()
    await expect(menu).toHaveCSS('width', '238px')
    await page.setViewportSize({ width: 1210, height: 834 })
    await expect(child).toHaveAttribute('popover', 'manual')
    await expect(newest).toBeFocused()
    await expect(page.locator('dialog')).toHaveCount(1)
    await page.keyboard.press('Escape')
    await expect(time).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(sort).toBeFocused()
    await expect(child).toBeHidden()
    await page.keyboard.press('Escape')
    await expect(trigger).toBeFocused()
  }
  expect(await host.evaluate(h => h.events)).toEqual([])
  await host.evaluate(h => h.dispose())
})

test('the iPad flyout stays inside a short viewport, follows scrolling and falls back in place', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 265 })
  const host = await mount(page)
  await host.evaluate(h => h.draw({ expanded: true }))
  const trigger = action(page, 'Options')
  const child = page.getByRole('menu', { name: 'Sort' })
  const check = async () => {
    const b = (await child.boundingBox())!
    expect(b.y).toBeGreaterThanOrEqual(10)
    expect(b.y + b.height).toBeLessThanOrEqual(255)
  }
  await trigger.tap()
  await expect(child).toHaveAttribute('popover', 'manual')
  await check()
  await page.locator('dialog').evaluate(el => {
    el.scrollTop = el.scrollHeight
  })
  await check()
  await page.getByRole('menuitemcheckbox', { name: 'Newest' }).tap()
  await expect(page.locator('[popover]')).toHaveCount(0)
  expect(await host.evaluate(h => h.events)).toEqual(['new-1'])
  await page.evaluate(() =>
    Object.defineProperty(HTMLElement.prototype, 'showPopover', { value: undefined, configurable: true }),
  )
  await trigger.tap()
  await expect(child).not.toHaveAttribute('popover')
  await child.getByRole('menuitemcheckbox', { name: 'Oldest' }).tap()
  expect(await host.evaluate(h => h.events)).toEqual(['new-1', 'old-1'])
  await host.evaluate(h => h.dispose())
})

test('a detached preview honors explicit frame widths without overflowing the current window', async ({
  page,
}) => {
  const host = await mount(page)
  await host.evaluate(h => h.draw({ panel: 'leading', previewWidth: 370 }))
  await action(page, 'Options').tap()
  const preview = page.locator('.sl-menu-preview')
  const dialog = page.locator('dialog')
  await expect(preview).toHaveCSS('width', '370px')
  await page.setViewportSize({ width: 320, height: 660 })
  await expect(preview).toHaveCSS('width', '300px')
  await expect(preview.locator(':scope > *')).toHaveCSS('width', '300px')
  await page.setViewportSize({ width: 834, height: 834 })
  await expect(dialog).toHaveCSS('width', '636px')
  await host.evaluate(h => h.draw({ panel: 'leading', previewWidth: 600 }))
  await expect(dialog).toHaveCSS('width', '600px')
  await expect(preview).toHaveCSS('width', '600px')
  await expect(page.getByRole('menu', { name: 'Options' })).toHaveCSS('width', '250px')
  await host.evaluate(h => h.draw({ panel: 'leading' }))
  await expect(dialog).toHaveCSS('width', '617px')
  await expect(preview).toHaveCSS('width', '351px')
  await page.keyboard.press('Escape')
  await host.evaluate(h => h.dispose())
})

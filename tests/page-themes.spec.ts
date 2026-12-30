import { duo, expect, openRuntime, phone, test } from './ui-fixtures'

type UI = typeof import('@sloy/ui')
test.use({ ...duo, reducedMotion: 'reduce', contrast: 'no-preference', forcedColors: 'none' })
test.beforeEach(openRuntime)

test('HIG keeps the original secondary label for kit colors and honors explicit overrides', async ({
  page,
}) => {
  await page.addStyleTag({ url: './page-themes.css' })
  const scope = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const theme = ui.createThemeScope(document.documentElement)
    document.querySelector('main')!.style.color = 'var(--sl-muted)'
    ui.bindAppearance('light')
    theme.update({ name: 'hig', kitColors: true })
    return theme
  }, './index.js')
  const label = page.locator('main')
  await expect(label).toHaveCSS('color', 'rgba(60, 60, 67, 0.6)')
  await page.emulateMedia({ contrast: 'more' })
  if (await page.evaluate(() => matchMedia('(prefers-contrast: more)').matches))
    await expect(label).not.toHaveCSS('color', 'rgba(60, 60, 67, 0.6)')
  await page.emulateMedia({ contrast: 'no-preference' })
  await scope.evaluate(theme =>
    theme.update({ name: 'hig', kitColors: true, colors: { muted: [0x123456, 0xabcdef] } }),
  )
  await expect(label).toHaveCSS('color', 'rgb(18, 52, 86)')
  await scope.evaluate(theme => theme.update({ name: 'hig' }))
  await expect(label).toHaveCSS('color', 'rgba(60, 60, 67, 0.75)')
})

test('buttons and secondary labels stay readable on day and night surfaces and accept named CSS', async ({
  page,
}) => {
  await page.addStyleTag({ url: './themes.css' })
  const measurements = await page.evaluate(async entry => {
    const ui: UI = await import(entry)
    const scope = ui.createThemeScope(document.documentElement)
    const color = ui.bindAppearance('light')
    const main = document.querySelector('main')!
    main.classList.add('sl-sheet-content')
    const view = ui.createView(main, () => {})
    const variants = ['prominent', 'bordered', 'plain', 'tinted', 'destructive'] as const
    const buttons = variants.map(buttonStyle => ({
      kind: 'styled' as const,
      style: { name: buttonStyle, buttonStyle },
      body: { kind: 'button' as const, text: 'Применить', on: null },
    }))
    view.update({ kind: 'column', children: buttons })
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    const luminance = (css: string, background: string) => {
      // Resolve transparent and color-mix() backgrounds in the browser's
      // own color pipeline, rather than assuming a serialization format.
      ctx.clearRect(0, 0, 1, 1)
      for (const value of [background, css]) {
        ctx.fillStyle = value
        ctx.fillRect(0, 0, 1, 1)
      }
      const [r, g, b] = Array.from(ctx.getImageData(0, 0, 1, 1).data)
        .map(x => x / 255)
        .map(x => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4))
      return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05
    }
    const values = []
    const labels = []
    const surface = ui.h('div')
    surface.style.color = 'var(--sl-muted)'
    document.body.append(surface)
    for (const name of ['', 'material3', 'hig'])
      for (const scheme of ['light', 'dark'] as const) {
        scope.update({ name })
        color.setMode(scheme)
        for (const token of ['--sl-soft', '--sl-panel']) {
          surface.style.backgroundColor = 'var(' + token + ')'
          const background = getComputedStyle(surface).backgroundColor
          const text = luminance(getComputedStyle(surface).color, background)
          const base = luminance(background, background)
          labels.push({
            which: [name, scheme, token].join('/'),
            contrast: Math.max(text / base, base / text),
          })
          for (const button of main.querySelectorAll('button')) {
            const styles = getComputedStyle(button)
            const ink = luminance(styles.color, background)
            const fill = luminance(styles.backgroundColor, background)
            values.push({
              which: [name, scheme, token, button.dataset.slStyle].join('/'),
              contrast: Math.max(ink / fill, fill / ink),
              height: button.getBoundingClientRect().height,
            })
          }
        }
      }
    surface.remove()
    color.dispose()
    scope.dispose()
    return { buttons: values, labels }
  }, './index.js')
  expect(measurements.labels).toHaveLength(12)
  for (const label of measurements.labels) expect(label.contrast, label.which).toBeGreaterThanOrEqual(4.5)
  expect(measurements.buttons).toHaveLength(60)
  for (const value of measurements.buttons) {
    expect(value.contrast, value.which).toBeGreaterThanOrEqual(4.5)
    expect(value.height, value.which).toBeGreaterThanOrEqual(44)
  }
  await page.addStyleTag({
    content:
      '[data-sl-style="prominent"]{--sl-button-fill:#123456;--sl-button-ink:#fff;--sl-button-radius:4px;--sl-button-weight:700}',
  })
  const submit = page.locator('[data-sl-style=prominent]')
  await expect(submit).toHaveCSS('background-color', 'rgb(18, 52, 86)')
  await expect(submit).toHaveCSS('border-radius', '4px')
  await expect(submit).toHaveCSS('font-weight', '700')
  await expect(page.locator('[data-sl-style=plain]')).not.toHaveCSS('border-radius', '4px')
})

test.describe('Material 3 and HIG navigation colors', () => {
  test.use(phone)
  test('light, dark, increased contrast and custom role pairs repaint in place', async ({ page }) => {
    await page.addStyleTag({ url: './themes.css' })
    const state = await page.evaluateHandle(async entry => {
      const ui: UI = await import(entry)
      const root = document.querySelector('main')!
      const host = ui.createScene<string>(root, () => {})
      const render = (custom = false, name = 'material3') =>
        host.update({
          kind: 'themed',
          theme: {
            name,
            colors: custom
              ? {
                  secondaryContainer: [0x162235, 0xeffafe],
                  danger: [0xfedcba, 0x010201],
                }
              : undefined,
          },
          base: {
            kind: 'tabs',
            selected: 'a',
            items: [
              { id: 'a', label: 'Главная', symbol: { icon: 'home' }, on: 'a' },
              { id: 'b', label: 'Профиль', symbol: { icon: 'person' }, on: 'b', badge: '2' },
            ],
            content: {
              kind: 'page',
              title: 'Страница',
              body: {
                kind: 'column',
                children: [
                  { kind: 'field', label: 'Имя', value: 'Катя', on: 'user' },
                  { kind: 'switch', label: 'Звук', checked: true, on: 'sound' },
                ],
              },
            },
          },
        })
      render()
      return { render, dispose: host.dispose }
    }, './index.js')
    const glyph = page.getByRole('tab', { name: 'Главная' }).locator('.sl-tab-symbol')
    const badge = page.getByRole('tab', { name: 'Профиль, 2' }).locator('.sl-tab-badge')
    await expect(glyph).toHaveAttribute('aria-hidden', 'true')
    await expect(badge).toHaveAttribute('aria-hidden', 'true')
    const bar = page.getByRole('tablist')
    const field = page.getByRole('textbox', { name: 'Имя' })
    const control = page.getByRole('switch')
    const node = await field.elementHandle()
    await field.focus()
    await field.evaluate(el => (el as HTMLInputElement).setSelectionRange(1, 3))
    const scheme = (name: string) => page.evaluate(n => (document.documentElement.dataset.theme = n), name)
    const checkBadge = async (danger: string, onDanger: string) => {
      await expect(badge).toHaveCSS('background-color', danger)
      await expect(badge).toHaveCSS('color', onDanger)
    }
    const checkPair = async (surface: string, ink: string, danger: string, onDanger: string) => {
      await expect(glyph).toHaveCSS('background-color', surface)
      await expect(glyph).toHaveCSS('color', ink)
      await checkBadge(danger, onDanger)
    }
    await expect(bar).toHaveCSS('height', '64px')
    await expect(glyph).toHaveCSS('width', '56px')
    await expect(glyph).toHaveCSS('height', '32px')
    await expect(control).toHaveCSS('width', '52px')
    await expect(control).toHaveCSS('height', '32px')
    await checkPair('rgb(232, 222, 248)', 'rgb(74, 68, 89)', 'rgb(179, 38, 30)', 'rgb(255, 255, 255)')
    await scheme('dark')
    await checkPair('rgb(74, 68, 88)', 'rgb(232, 222, 248)', 'rgb(242, 184, 181)', 'rgb(96, 20, 16)')
    await page.emulateMedia({ contrast: 'more' })
    await checkPair('rgb(211, 193, 255)', 'rgb(0, 0, 0)', 'rgb(255, 249, 249)', 'rgb(0, 0, 0)')
    await scheme('light')
    await checkPair('rgb(73, 57, 113)', 'rgb(255, 255, 255)', 'rgb(68, 15, 14)', 'rgb(255, 255, 255)')
    await state.evaluate(s => s.render(true))
    await checkPair('rgb(22, 34, 53)', 'rgb(255, 255, 255)', 'rgb(254, 220, 186)', 'rgb(0, 0, 0)')
    await scheme('dark')
    await checkPair('rgb(239, 250, 254)', 'rgb(0, 0, 0)', 'rgb(1, 2, 1)', 'rgb(255, 255, 255)')
    await state.evaluate(s => s.render(false, 'hig'))
    await expect(control).toHaveCSS('width', '64px')
    await expect(bar).toHaveCSS('height', '62px')
    await checkBadge('rgb(255, 97, 101)', 'rgb(0, 0, 0)')
    await page.emulateMedia({ contrast: 'no-preference' })
    await checkBadge('rgb(255, 66, 69)', 'rgb(0, 0, 0)')
    await scheme('light')
    await checkBadge('rgb(255, 56, 60)', 'rgb(0, 0, 0)')
    await state.evaluate(s => s.render(true, 'hig'))
    await checkBadge('rgb(254, 220, 186)', 'rgb(0, 0, 0)')
    await scheme('dark')
    await checkBadge('rgb(1, 2, 1)', 'rgb(255, 255, 255)')
    await state.evaluate(s => s.render())
    await expect(bar).toHaveCSS('height', '64px')
    expect(
      await node!.evaluate(el => {
        const input = el as HTMLInputElement
        return [document.activeElement === el, input.selectionStart, input.selectionEnd]
      }),
    ).toEqual([true, 1, 3])
    await page.setViewportSize({ width: 1050, height: 820 })
    await expect(bar).toHaveAttribute('aria-orientation', 'vertical')
    await expect(bar).toHaveCSS('width', '96px')
    await state.evaluate(s => s.dispose())
  })
})

import { duo, expect, openRuntime, test } from './ui-fixtures'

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

import { expect, openRuntime, phone, styleQueriesSupported, test } from './ui-fixtures'
import type { ButtonStyle, ControlSize, View } from '@sloy/ui'

type UI = typeof import('@sloy/ui')
test.use({ ...phone, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)
test.beforeEach(async ({ page }) => {
  await page.addStyleTag({ url: './themes.css' })
})

test('HIG content and glass buttons preserve the Asset dimensions, paints and target across roles', async ({
  page,
}) => {
  const args = ['./index.js', await page.evaluate(styleQueriesSupported)] as const
  const result = await page.evaluate(async ([entry, tracks]) => {
    const ui: UI = await import(entry)
    const root = document.documentElement
    const scope = ui.createThemeScope(root)
    scope.update({ name: 'hig', kitColors: true })
    const appearance = ui.bindAppearance('light')
    const main = document.querySelector('main')!
    const view = ui.createView<string>(main, () => {})
    type Spec = {
      size: Extract<ControlSize, 'small' | 'medium' | 'large'>
      type: 'button' | 'iconButton' | 'actionButton'
      style: Extract<ButtonStyle, 'prominent' | 'bordered' | 'plain'>
      glass: boolean
      destructive: boolean
      disabled: boolean
    }
    const matrix: Spec[] = []
    for (const size of ['small', 'medium', 'large'] as const)
      for (const type of ['button', 'iconButton', 'actionButton'] as const)
        for (const style of ['prominent', 'bordered', 'plain'] as const)
          for (const destructive of [true, false])
            for (const disabled of [false, true]) {
              const spec = { size, type, style, destructive, disabled }
              matrix.push({ ...spec, glass: false })
              if (
                style !== 'bordered' &&
                (type === 'button' || (type === 'iconButton' && size === 'large'))
              )
                matrix.push({ ...spec, glass: true })
            }

    function make({ style, size, glass, type, disabled, destructive }: Spec, index: number): View<string> {
      const label = glass ? 'Label' : 'Play'
      const on = String(index)
      const symbol = { icon: 'done' } as const
      const content: View<string> =
        type === 'button'
          ? { kind: type, on, text: label }
          : type === 'iconButton'
            ? { kind: type, on, label, symbol }
            : { kind: type, item: { id: on, label, on, symbol } }
      const body: View<string> = {
        kind: 'styled',
        body: content,
        style: {
          buttonRole: destructive ? 'destructive' : 'normal',
          controlSize: size,
          buttonStyle: glass ? undefined : style,
          disabled,
        },
      }
      return glass ? { kind: 'glass', material: { prominent: style === 'prominent' }, body } : body
    }
    view.update({ kind: 'column', children: matrix.map(make) })
    // Composite onto a known surface. Direct unpremultiplication loses
    // several channels of precision for the 12% tertiary fill.
    const pixel = document.createElement('canvas').getContext('2d')!
    const paint = (value: string) => {
      pixel.fillStyle = 'white'
      pixel.fillRect(0, 0, 1, 1)
      pixel.fillStyle = value
      pixel.fillRect(0, 0, 1, 1)
      return Array.from(pixel.getImageData(0, 0, 1, 1).data)
    }
    const errors: unknown[] = []
    const nodes = Array.from(main.querySelectorAll('button'))
    for (const dark of [false, true]) {
      appearance.setMode(dark ? 'dark' : 'light')
      nodes.forEach((button, i) => {
        const spec = matrix[i]
        const { size, type, style, destructive, disabled, glass } = spec
        const face = button.closest('.sl-glass')?.querySelector('sloy-glass') ?? button
        const box = face.getBoundingClientRect()
        const f = getComputedStyle(face)
        const css = getComputedStyle(button)
        const target = button.getBoundingClientRect()
        const check = (name: string, actual: number, expected: number, delta = 0) => {
          if (!(Math.abs(actual - expected) <= delta)) errors.push({ dark, spec, name, actual, expected })
        }
        const ink = (name: string, actual: string, expected: string, tolerance = 1) => {
          const reference = paint(expected)
          if (paint(actual).some((c, j) => Math.abs(c - reference[j]) > tolerance))
            errors.push({ dark, spec, name, actual, expected })
        }
        const height = { small: 28, medium: 34, large: 50 }[size]
        check(
          'height',
          box.height - parseFloat(f.borderBlockStartWidth) - parseFloat(f.borderBlockEndWidth),
          height,
        )
        check('target', Math.min(44, target.height, target.width), 44)
        check('disabled', Number(button.disabled), Number(disabled))
        check('opacity', Number(css.opacity), glass && disabled ? 0.5 : 1)
        if (type === 'iconButton') {
          check(
            'diameter',
            box.width - parseFloat(f.borderInlineStartWidth) - parseFloat(f.borderInlineEndWidth),
            height,
          )
          if (!glass) {
            const glyph = button.querySelector('.sl-glyph')!
            const slot = glyph.getBoundingClientRect()
            check('glyph line', parseFloat(getComputedStyle(glyph).lineHeight), size === 'large' ? 22 : 20)
            check('glyph center X', slot.x + slot.width / 2, target.x + target.width / 2)
            check('glyph center Y', slot.y + slot.height / 2, target.y + target.height / 2)
          }
        } else {
          const padding = { small: 10, medium: glass ? 12 : 14, large: 20 }[size]
          check('start', parseFloat(css.paddingInlineStart), padding)
          check('end', parseFloat(css.paddingInlineEnd), padding)
          if (type === 'actionButton') {
            check(
              'symbol',
              button.querySelector('.sl-icon')!.getBoundingClientRect().width,
              size === 'large' ? 15 : 14,
            )
            check('gap', parseFloat(css.columnGap), size === 'small' ? 3 : 4)
          }
        }
        const title = size === 'large' || (glass && size === 'medium') ? 17 : 15
        check('font', parseFloat(css.fontSize), type === 'iconButton' && glass ? 19 : title)
        const glassLabel = glass && type === 'button'
        check('weight', Number(css.fontWeight), glassLabel ? 510 : glass ? 590 : 400)
        check('line', parseFloat(css.lineHeight), glassLabel ? 18 : size === 'large' ? 22 : 20)
        if (glassLabel && tracks)
          check('tracking', parseFloat(css.letterSpacing), title === 17 ? 0.43 : 0.23)
        // Content Area titles keep the natural advance of the system font's
        // optical tracking, which is the tracking of the kit itself.
        if (!glass && type !== 'iconButton')
          check('content tracking', css.letterSpacing === 'normal' ? 1 : 0, 1)
        const accent = destructive ? (dark ? '#ff4245' : '#ff383c') : dark ? '#0091ff' : '#0088ff'
        const prominent = style === 'prominent'
        const vibrant = dark ? '#f5f5f5' : '#1a1a1a'
        const tertiary = dark ? 'rgba(235,235,245,.3)' : 'rgba(60,60,67,.3)'
        const fill = dark ? 'rgba(118,118,128,.24)' : 'rgba(118,118,128,.12)'
        if (!glass || !disabled) {
          ink(
            'label',
            css.color,
            disabled ? tertiary : prominent ? '#fff' : glass && !destructive ? vibrant : accent,
          )
        }
        if (prominent && !disabled) ink('prominent', f.backgroundColor, accent)
        else if (!glass && destructive && !disabled && style === 'bordered')
          ink('destructive fill', f.backgroundColor, accent + '24', 0)
        else if (!glass) ink('fill', f.backgroundColor, style === 'plain' ? 'transparent' : fill)
      })
    }
    return { count: nodes.length, errors: errors.slice(0, 4) }
  }, args)
  expect(result).toEqual({ count: 140, errors: [] })
})

test('HIG text symbols keep their slots and glass labels respect direction and app typography', async ({
  page,
}) => {
  await page.evaluate(async entry => {
    const ui: UI = await import(entry)
    ui.createThemeScope(document.documentElement).update({ name: 'hig' })
    const glass = (body: View<string>) => ({ kind: 'glass' as const, material: {}, body })
    ui.createView<string>(document.querySelector('main')!, () => {}).update({
      kind: 'column',
      children: [
        { kind: 'actionButton', item: { id: 'add', on: 'add', label: 'Добавить', symbol: '+' } },
        {
          kind: 'styled',
          style: { controlSize: 'small' },
          body: { kind: 'iconButton', on: 'play', label: 'Пуск', symbol: '▶︎' },
        },
        glass({ kind: 'iconButton', on: 'ok', label: 'Готово', symbol: '✓' }),
        {
          kind: 'styled',
          style: { controlSize: 'medium' },
          body: glass({ kind: 'button', on: 'next', text: 'Далее' }),
        },
        glass({
          kind: 'styled',
          style: { controlSize: 'small', layout: { width: 180 } },
          body: { kind: 'button', on: 'settings', text: 'Перейти к настройкам' },
        }),
      ],
    })
  }, './index.js')
  const tracks = await page.evaluate(styleQueriesSupported)
  await expect(page.getByText('+')).toHaveCSS('min-inline-size', '15px')
  await expect(page.getByText('+')).toHaveCSS('letter-spacing', 'normal')
  const action = page.getByRole('button', { name: 'Добавить' })
  const play = page.getByRole('button', { name: 'Пуск' })
  await expect(play.locator('.sl-glyph')).toHaveCSS('line-height', '20px')
  await expect(play.locator('.sl-glyph')).toHaveCSS('letter-spacing', 'normal')
  expect(
    await play.evaluate(el => {
      const slot = el.querySelector('.sl-glyph')!.getBoundingClientRect()
      const hit = el.getBoundingClientRect()
      return [slot.x - hit.x, slot.y - hit.y, slot.width, slot.height, hit.width, hit.height]
    }),
  ).toEqual([8, 8, 28, 28, 44, 44])
  const glyph = page.getByText('✓')
  await expect(glyph).toHaveCSS('font-size', '19px')
  await expect(glyph).toHaveCSS('line-height', '22px')
  const label = page.getByRole('button', { name: 'Далее' })
  const root = page.locator('html')
  await root.evaluate(el => el.style.setProperty('--sl-font-size', '32px'))
  await expect(label).toHaveCSS('font-size', '34px')
  await expect(label).toHaveCSS('letter-spacing', tracks ? '0.86px' : 'normal')
  await expect(action).toHaveCSS('letter-spacing', 'normal')
  await expect(label).toHaveCSS('height', '62px')
  const wrapped = page.getByRole('button', { name: 'Перейти к настройкам' })
  await expect(wrapped).toHaveCSS('width', '180px')
  const layout = await wrapped.evaluate(button => {
    const face = button.closest('.sl-glass')!.querySelector('sloy-glass')!
    const range = document.createRange()
    range.selectNodeContents(button)
    const lines = new Set(Array.from(range.getClientRects(), rect => rect.top)).size
    const height = face.getBoundingClientRect().height
    return { lines, height, radius: parseFloat(getComputedStyle(face).borderTopLeftRadius) }
  })
  expect(layout.lines).toBeGreaterThan(1)
  expect(layout.height).toBe(36 * layout.lines + 10)
  expect(layout.radius).toBeLessThanOrEqual(34)
  await root.evaluate(el => el.setAttribute('dir', 'rtl'))
  await expect(label).toHaveCSS('letter-spacing', 'normal')
  await expect(action).toHaveCSS('letter-spacing', 'normal')
  await root.evaluate(el => {
    el.setAttribute('dir', 'ltr')
    el.style.setProperty('--sl-font', 'monospace')
  })
  await expect(label).toHaveCSS('letter-spacing', 'normal')
  await expect(action).toHaveCSS('letter-spacing', 'normal')
  await root.evaluate(el => el.style.removeProperty('--sl-font'))
  await page.addStyleTag({ content: 'button { letter-spacing: 2px }' })
  await expect(label).toHaveCSS('letter-spacing', '2px')
  await expect(action).toHaveCSS('letter-spacing', '2px')
})

test('opt-in kit colors restore the host theme and yield to accessible and custom color pairs', async ({
  page,
}) => {
  const state = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const main = document.querySelector('main')!
    const scope = ui.createThemeScope(main)
    const view = ui.createView<string>(main, () => {})
    ui.bindAppearance('light')
    const draw = (role: boolean) =>
      view.update({
        kind: 'styled',
        style: { buttonStyle: 'prominent', buttonRole: role ? 'destructive' : undefined },
        body: { kind: 'button', text: 'Delete', on: 'delete' },
      })
    scope.update({ name: 'hig', kitColors: true })
    draw(true)
    return { scope, draw }
  }, './index.js')
  const button = page.getByRole('button', { name: 'Delete' })
  await button.focus()
  await expect(button).toHaveCSS('background-color', 'rgb(255, 56, 60)')
  await expect(button).toHaveCSS('color', 'rgb(255, 255, 255)')
  await state.evaluate(s =>
    s.scope.update({ name: 'hig', kitColors: true, colors: { danger: [0xffff00, 0x0000ff] } }),
  )
  await expect(button).toHaveCSS('color', 'rgb(0, 0, 0)')
  await state.evaluate(s => s.scope.update({ name: 'hig', kitColors: true }))
  await page.emulateMedia({ contrast: 'more' })
  if (await page.evaluate(() => matchMedia('(prefers-contrast: more)').matches)) {
    await expect(button).toHaveCSS('background-color', 'rgb(233, 21, 45)')
  }
  await page.emulateMedia({ contrast: 'no-preference' })
  await state.evaluate(s => s.draw(false))
  await expect(button).toHaveCSS('background-color', 'rgb(0, 136, 255)')
  await expect(button).not.toHaveAttribute('data-sl-button-role')
  await state.evaluate(s => s.scope.update({ name: 'hig' }))
  await expect(button).toHaveCSS('color', 'rgb(0, 0, 0)')
  await state.evaluate(s => s.scope.update({ name: 'material3', kitColors: true }))
  await expect(button).toHaveCSS('background-color', 'rgb(103, 80, 164)')
  await expect(page.locator('main')).not.toHaveAttribute('data-sl-kit-colors')
  await state.evaluate(s => {
    s.scope.update({ name: 'hig', kitColors: true })
    s.scope.update()
  })
  await expect(page.locator('main')).not.toHaveAttribute('data-sl-kit-colors')
  await expect(page.locator('main')).not.toHaveAttribute('data-sl-theme')
  await expect(button).toBeFocused()
})

test('quick actions keep the asset geometry, labels, current command, and focus across mode changes', async ({
  page,
}) => {
  const app = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const appearance = ui.bindAppearance('light')
    const scope = ui.createThemeScope(document.documentElement)
    scope.update({ name: 'hig', kitColors: true })
    const events: string[] = []
    const view = ui.createView<string>(document.querySelector('main')!, e => {
      'action' in e && events.push(e.action)
    })
    function draw(dark: boolean, destructive: boolean, disabled = false, caption = 'Label') {
      appearance.setMode(dark ? 'dark' : 'light')
      view.update({
        kind: 'quickAction',
        item: {
          id: 'star',
          label: caption,
          on: dark ? 'next' : 'first',
          selected: dark,
          symbol: { icon: 'star' },
          shortcut: { key: 's' },
          destructive,
          disabled,
        },
      })
    }
    draw(false, false)
    return { events, draw }
  }, './index.js')
  const action = page.getByRole('button', { name: 'Label' })
  await expect(action).toHaveCSS('width', '70px')
  await expect(action).toHaveCSS('height', '57px')
  await expect(action).toHaveCSS('color', 'rgb(26, 26, 26)')
  await expect(action).toHaveAttribute('aria-pressed', 'false')
  expect(
    await action.evaluate(el => {
      const root = el.getBoundingClientRect()
      const icon = el.firstElementChild!.getBoundingClientRect()
      const title = el.lastElementChild!.getBoundingClientRect()
      return [icon.x - root.x, icon.y - root.y, icon.width, icon.height, title.y - root.y, title.height]
    }),
  ).toEqual([4, 6, 62, 22, 33, 18])
  await action.tap()
  await action.focus()
  await app.evaluate(h => h.draw(false, true))
  await expect(action).toBeFocused()
  await expect(action).toHaveCSS('color', 'rgb(255, 56, 60)')
  await app.evaluate(h => h.draw(true, true))
  await expect(action).toHaveCSS('color', 'rgb(255, 66, 69)')
  await expect(action).toHaveAttribute('aria-pressed', 'true')
  await action.press('Enter')
  await app.evaluate(h => h.draw(true, false, true))
  await expect(action).toHaveCSS('color', 'rgb(245, 245, 245)')
  await expect(action).toBeDisabled()
  await action.dispatchEvent('click')
  expect(await app.evaluate(h => h.events)).toEqual(['first', 'next'])
  await app.evaluate(h => h.draw(false, false, false, 'Закрепить в избранном'))
  const localized = page.getByRole('button', { name: 'Закрепить в избранном' })
  await expect(localized).toBeEnabled()
  expect(await localized.evaluate(el => el.clientHeight > 57 && el.scrollWidth <= el.clientWidth)).toBe(
    true,
  )
})

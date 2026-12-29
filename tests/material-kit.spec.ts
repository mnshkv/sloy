import { expect, openRuntime, phone, test } from './ui-fixtures'
import type { ButtonStyle, FieldStyle, Theme, UiEvent, View } from '@sloy/ui'

type UI = typeof import('@sloy/ui')

test.use({ ...phone, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)
test.beforeEach(async ({ page }) => {
  await page.addStyleTag({ url: './themes.css' })
})

test('Material Round buttons use the five face sizes, independent hit targets and HIG fallback', async ({
  page,
}) => {
  const state = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const main = document.querySelector('main')!
    const theme = ui.createThemeScope(main)
    const events: UiEvent<string>[] = []
    const host = ui.createView<string>(main, e => events.push(e))
    const sizes = ['extraSmall', 'small', 'medium', 'large', 'extraLarge'] as const
    const draw = (name: Theme['name'], buttonStyle: ButtonStyle, disabled = false, reset = false) => {
      theme.update({ name })
      const children: View<string>[] = []
      for (const kind of ['button', 'actionButton', 'iconButton'] as const)
        for (const size of sizes) {
          const symbol = { icon: 'done' } as const
          const on = kind + size
          const label = 'Save'
          children.push({
            kind: 'styled',
            style: { buttonStyle, controlSize: reset ? undefined : size, disabled },
            body:
              kind === 'button'
                ? { kind, text: label, on }
                : kind === 'actionButton'
                  ? { kind, item: { id: on, label, symbol, on } }
                  : { kind, label, symbol, on },
          })
        }
      host.update({ kind: 'column', children })
    }
    draw('material3', 'prominent')
    return { draw, events }
  }, './index.js')
  const buttons = page.locator('.sl-button')
  const sizes = () =>
    buttons.evaluateAll(nodes =>
      nodes.map(el => {
        const box = el.getBoundingClientRect()
        const css = getComputedStyle(el)
        const symbol = el.querySelector('.sl-icon')
        return [
          box.height,
          box.height - parseFloat(css.borderBlockStartWidth) - parseFloat(css.borderBlockEndWidth),
          parseFloat(css.paddingInlineStart),
          parseFloat(css.fontSize),
          symbol?.getBoundingClientRect().width ?? 0,
          el.classList.contains('sl-icon-button') ? box.width : parseFloat(css.columnGap) || 0,
        ]
      }),
    )
  const text = [
    [48, 32, 12, 14, 0, 0],
    [48, 40, 16, 14, 0, 0],
    [56, 56, 24, 16, 0, 0],
    [96, 96, 48, 24, 0, 0],
    [136, 136, 64, 32, 0, 0],
  ]
  const icons = [
    [48, 32, 0, 14, 20, 48],
    [48, 40, 0, 14, 24, 48],
    [56, 56, 0, 16, 24, 56],
    [96, 96, 0, 24, 32, 96],
    [136, 136, 0, 32, 40, 136],
  ]
  const actions = text.map((v, i) => [...v.slice(0, 4), [20, 20, 24, 32, 40][i], [4, 8, 8, 12, 16][i]])
  for (const style of ['prominent', 'bordered', 'plain', 'tinted', 'elevated'] as const) {
    await state.evaluate((s, style) => s.draw('material3', style), style)
    expect(await sizes(), style).toEqual([...text, ...actions, ...icons])
  }
  const first = buttons.first()
  await expect(first).toHaveCSS('background-color', 'rgb(247, 242, 250)')
  await expect(first).toHaveCSS('color', 'rgb(103, 80, 164)')
  expect(await first.evaluate(el => getComputedStyle(el, '::before').boxShadow)).toContain('1px 3px 1px')
  await first.tap({ position: { x: 12, y: 2 } })
  expect(await state.evaluate(s => s.events)).toEqual([{ action: 'buttonextraSmall' }])
  await first.focus()
  await state.evaluate(s => s.draw('hig', 'prominent'))
  await expect(first).toBeFocused()
  const fallback = await sizes()
  for (const offset of [0, 5, 10]) {
    expect(fallback[offset]).toEqual(fallback[offset + 1])
    expect(fallback[offset + 4]).toEqual(fallback[offset + 3])
    expect(fallback[offset][1]).toBe(28)
    expect(fallback[offset + 4][1]).toBe(50)
  }
  await state.evaluate(s => s.draw('material3', 'elevated', true))
  await expect(first).toBeDisabled()
  await expect(first).toHaveCSS('opacity', '1')
  expect(await first.evaluate(el => getComputedStyle(el, '::before').boxShadow)).toBe('none')
  await state.evaluate(s => s.draw('material3', 'tinted', false, true))
  await expect(page.locator('[data-sl-extra-size],[data-sl-control-size]')).toHaveCount(0)
  expect((await sizes())[0]).toEqual(text[1])
})

test('button radius respects explicit themes, nested presets and local CSS', async ({ page }) => {
  const state = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const main = document.querySelector('main')!
    const scope = ui.createThemeScope(main)
    const view = ui.createView<string>(main, () => {})
    view.update({
      kind: 'column',
      children: ['Save', 'Nested', 'Custom'].map((text, i): View<string> => ({
        kind: 'styled',
        style: { buttonStyle: 'elevated', theme: i === 1 ? { name: 'material3' } : undefined },
        body: { kind: 'button', text, on: text },
      })),
    })
    const buttons = main.querySelectorAll('button')
    buttons[2].style.setProperty('--sl-button-radius', '7px')
    return (theme: Theme) => {
      scope.update(theme)
      return Array.from(buttons, el => getComputedStyle(el).borderRadius)
    }
  }, './index.js')
  const preset = await state.evaluate(draw => draw({ name: 'material3' }))
  expect(preset[0]).toBe(preset[1])
  for (const radius of [24, 25, 0]) {
    expect(await state.evaluate((draw, radius) => draw({ name: 'material3', radius }), radius)).toEqual([
      radius + 'px',
      preset[1],
      '7px',
    ])
  }
  expect(await state.evaluate(draw => draw({ name: 'material3' }))).toEqual(preset)
  expect(await state.evaluate(draw => draw({ name: 'hig', radius: 16 }))).toEqual([
    '16px',
    preset[1],
    '7px',
  ])
})

test('Material field labels, placeholders, supporting text and active indicators share the native editor', async ({
  page,
}) => {
  const state = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const main = document.querySelector('main')!
    main.style.width = '210px'
    main.style.marginTop = '20px'
    const input = ui.createView<string>(main, () => {})
    const draw = (
      fieldStyle?: FieldStyle,
      value = '',
      placeholder?: string,
      error?: string,
      disabled = false,
      hide = false,
    ) => {
      input.update({
        kind: 'styled',
        style: { theme: { name: 'material3' }, labelsHidden: hide },
        body: {
          kind: 'formField',
          label: 'Title',
          value,
          fieldStyle,
          placeholder,
          error,
          disabled,
          on: 'edit',
          clearButton: 'Clear',
          hint: 'Example',
        },
      })
    }
    draw()
    return { draw }
  }, './index.js')
  const field = page.getByRole('textbox', { name: 'Title' })
  const label = page.locator('label')
  const detail = page.locator('.sl-field-detail')
  const measure = () =>
    field.evaluate(el => {
      const box = el.getBoundingClientRect()
      const css = getComputedStyle(el)
      const label = el.previousElementSibling!.getBoundingClientRect()
      const l = getComputedStyle(el.previousElementSibling!)
      const helper = el.nextElementSibling!.getBoundingClientRect()
      return {
        box: [box.width, box.height],
        label: [label.x + parseFloat(l.paddingLeft) - box.x, label.y - box.y, label.height],
        helper: [helper.x - box.x, helper.y - box.y, helper.height],
        text: [
          parseFloat(css.paddingLeft) + parseFloat(css.borderLeftWidth),
          parseFloat(css.paddingTop) + parseFloat(css.borderTopWidth),
        ],
      }
    })
  const outline = { box: [210, 56], label: [16, -8, 16], helper: [16, 60, 16], text: [16, 16] }
  expect(await measure()).toEqual({ ...outline, label: [16, 16, 24] })
  await field.focus()
  expect(await measure()).toEqual(outline)
  await expect(field).toHaveCSS('border-top-width', '3px')
  await expect(label).toHaveCSS('color', 'rgb(103, 80, 164)')
  await field.fill('Note')
  await field.blur()
  expect(await measure()).toEqual(outline)
  await state.evaluate(s => s.draw('filled', '', 'Placeholder'))
  await expect(field).toHaveAttribute('placeholder', 'Placeholder')
  const filled = { ...outline, label: [16, 8, 16], text: [16, 24] }
  expect(await measure()).toEqual(filled)
  await expect(field).toHaveCSS('background-color', 'rgb(230, 224, 233)')
  await field.focus()
  await expect(field).toHaveCSS('border-top-width', '0px')
  expect(await field.evaluate(el => getComputedStyle(el).boxShadow)).toContain('-3px')
  await state.evaluate(s => s.draw('filled', 'Note', undefined, 'Invalid'))
  expect(await measure()).toEqual(filled)
  await expect(field).toHaveAttribute('aria-invalid', 'true')
  await expect(detail).toHaveText('Invalid')
  await expect(label).toHaveCSS('color', 'rgb(179, 38, 30)')
  await expect(page.getByRole('button', { name: 'Clear' })).toHaveCSS('width', '48px')
  await page.getByRole('button', { name: 'Clear' }).tap()
  await expect(field).toBeFocused()
  await expect(field).toHaveValue('')
  await field.blur()
  expect((await measure()).label).toEqual([16, 16, 24])
  await state.evaluate(s => s.draw('filled', 'Note', undefined, undefined, false, true))
  await expect(label).toHaveCSS('width', '1px')
  expect((await measure()).text).toEqual([16, 16])
  await state.evaluate(s => s.draw('outlined', 'Note', undefined, undefined, true))
  await expect(field).toBeDisabled()
  await expect(field).toHaveCSS('opacity', '1')
  await expect(detail).toHaveText('Example')
  await state.evaluate(s => s.draw(undefined, 'Note'))
  await expect(page.locator('[data-sl-field-style]')).toHaveCount(0)
  expect(await measure()).toEqual(outline)
})

test('retained page, section and direct themes restore list modifiers without interrupting IME or selection', async ({
  page,
}) => {
  const app = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const events: UiEvent<string>[] = []
    const host = ui.createScene<string>(document.querySelector('main')!, e => events.push(e))
    const draw = (material: 'page' | 'group' | 'control' | 'none', value = 'Alpha beta') => {
      const local = material === 'control' ? { name: 'material3' } : undefined
      const hidden = material === 'group' ? true : undefined
      const children: View<string>[] = [
        {
          kind: 'styled',
          style: { theme: local, labelsHidden: local ? false : undefined },
          body: {
            kind: 'formField',
            fieldStyle: 'filled',
            label: 'Status',
            value,
            on: 'edit',
            clearButton: 'Clear',
          },
        },
        {
          kind: 'styled',
          style: { theme: local, buttonStyle: 'elevated', controlSize: 'extraSmall' },
          body: { kind: 'button', text: 'Save', on: 'save' },
        },
        {
          kind: 'styled',
          style: { theme: local, controlSize: 'extraLarge' },
          body: { kind: 'slider', label: 'Time', value: 2, min: 0, max: 4, on: 'slide' },
        },
        {
          kind: 'styled',
          style: { valueLabelHidden: hidden ? false : undefined },
          body: { kind: 'progress', label: 'Progress', value: 1, total: 2 },
        },
      ]
      host.update({
        kind: 'themed',
        theme: { name: material === 'page' ? 'material3' : 'hig' },
        base: {
          kind: 'page',
          title: 'Controls',
          body: {
            kind: 'styled',
            style: {
              theme: material === 'group' ? { name: 'material3' } : undefined,
              listStyle:
                material === 'group' ? 'insetGrouped' : material === 'control' ? 'fullWidth' : undefined,
              labelsHidden: material === 'control' ? true : undefined,
              valueLabelHidden: hidden,
            },
            body: { kind: 'section', title: 'Inputs', children },
          },
        },
      })
    }
    draw('page')
    return { draw, events }
  }, './index.js')
  const field = page.getByRole('textbox', { name: 'Status' })
  const section = page.locator('.sl-form-section')
  const button = page.getByRole('button', { name: 'Save' })
  const slider = page.locator('.sl-slider > span:nth-child(2)')
  const progress = page.locator('.sl-progress .sl-labeled > span:last-child')
  await field.focus()
  await field.evaluate((el: HTMLInputElement) => el.setSelectionRange(1, 6, 'backward'))
  const native = await field.elementHandle()
  for (const target of ['group', 'control', 'none', 'page'] as const) {
    await app.evaluate((a, t) => a.draw(t), target)
    expect(await native?.evaluate(el => el === document.activeElement)).toBe(true)
    expect(
      await field.evaluate((el: HTMLInputElement) => [
        el.selectionStart,
        el.selectionEnd,
        el.selectionDirection,
      ]),
    ).toEqual([1, 6, 'backward'])
    expect(await section.getAttribute('data-sl-list-style')).toBe(
      target === 'group' ? 'insetGrouped' : target === 'control' ? 'fullWidth' : null,
    )
    expect(await slider.evaluate(el => getComputedStyle(el).clipPath !== 'none')).toBe(
      target === 'group' || target === 'control',
    )
    expect(await progress.evaluate(el => getComputedStyle(el).clipPath !== 'none')).toBe(false)
    await expect(field).toHaveCSS('min-height', target === 'none' ? '52px' : '56px')
    await expect(button).toHaveCSS('border-top-width', '8px')
    await expect(button).toHaveCSS('font-size', target === 'none' ? '15px' : '14px')
    await expect(page.locator('.sl-form-field > label')).not.toHaveCSS('width', '1px')
  }
  await expect(
    page.locator('[data-sl-list-style],[data-sl-value-label-hidden],[data-sl-labels-hidden]'),
  ).toHaveCount(0)
  await field.evaluate((el: HTMLInputElement) => {
    el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    el.value = '入力中'
    el.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true }))
    el.setSelectionRange(2, 3)
  })
  await app.evaluate(a => a.draw('none'))
  await app.evaluate(a => a.draw('control'))
  await expect(field).toHaveValue('入力中')
  expect(await field.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([
    2, 3,
  ])
  expect(await app.evaluate(a => a.events)).toEqual([])
  await field.evaluate(el => el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true })))
  expect(await app.evaluate(a => a.events)).toEqual([{ input: ['edit', '入力中'] }])
  await app.evaluate(a => a.draw('page', '入力中'))
  await expect(field).toBeFocused()
  await expect(field).toHaveValue('入力中')
})

for (const compact of [false, true]) {
  test(
    (compact ? 'Page' : 'Full') +
      ' search keeps the query focused across independent leading and trailing commands',
    async ({ page }) => {
      if (compact) {
        await page.reload()
        await page.locator('link[rel=stylesheet]').evaluate(link => link.remove())
        await page.addStyleTag({ url: './page.css' })
        await page.addStyleTag({ url: './page-themes.css' })
      }
      const state = await page.evaluateHandle(
        async entry => {
          const ui: typeof import('@sloy/ui/page') = await import(entry)
          const main = document.querySelector('main')!
          const events: UiEvent<string>[] = []
          const host = ui.createScene<string>(main, e => events.push(e))
          const draw = (name: 'hig' | 'material3', value: string, leading = true, disabled = false) => {
            host.update({
              kind: 'themed',
              theme: { name },
              base: {
                kind: 'page',
                title: 'Search',
                body: {
                  kind: 'column',
                  children: [
                    {
                      kind: 'styled',
                      style: { requestFocus: 'ready', disabled },
                      body: {
                        kind: 'searchField',
                        label: 'Query',
                        value,
                        on: 'query',
                        submit: 'submit',
                        leadingAction: leading ? ['Folders', { icon: 'sidebar' }, 'folders'] : undefined,
                        accessory: ['Filters', { icon: 'filter' }, 'filters'],
                      },
                    },
                    { kind: 'field', label: 'City', value: '', on: 'city' },
                    {
                      kind: 'styled',
                      style: { buttonStyle: 'elevated', controlSize: 'extraLarge' },
                      body: { kind: 'button', text: 'Add', on: 'add' },
                    },
                    {
                      kind: 'styled',
                      style: { controlSize: 'extraSmall' },
                      body: { kind: 'slider', min: 0, max: 100, value: 50, label: 'Time', on: 'time' },
                    },
                  ],
                },
              },
            })
          }
          draw('material3', '')
          return { draw, events }
        },
        compact ? './page.js' : './index.js',
      )
      const bar = page.locator('.sl-inline-search .sl-search-field')
      const query = page.getByRole('searchbox', { name: 'Query' })
      const editor = page.getByRole('textbox', { name: 'City' })
      await expect(editor).toHaveCSS('min-height', '56px')
      await expect(editor).toHaveAttribute('placeholder', 'City')
      const leading = page.getByRole('button', { name: 'Folders' })
      const trailing = page.getByRole('button', { name: 'Filters' })
      await expect(query).toBeFocused()
      await expect(page.getByRole('button', { name: 'Add' })).toHaveCSS('height', '136px')
      const measure = () =>
        bar.evaluate(el => {
          const box = el.getBoundingClientRect()
          const items = [...el.querySelectorAll('button:not([hidden]),input')].map(n => {
            const rect = n.getBoundingClientRect()
            return [rect.x - box.x, rect.y - box.y, rect.width, rect.height].map(Math.round)
          })
          return { size: [box.width, box.height], items }
        })
      // Normalize the component's available width without affecting its height.
      await bar.evaluate((el: HTMLElement) => (el.style.width = '360px'))
      expect(await measure()).toEqual({
        size: [360, 56],
        items: [
          [4, 4, 48, 48],
          [56, 4, 248, 48],
          [308, 4, 48, 48],
        ],
      })
      for (const action of [leading, trailing]) {
        await expect(action.locator('.sl-icon')).toHaveCSS('width', '24px')
        await action.tap()
      }
      expect(await state.evaluate(s => s.events)).toEqual([{ action: 'folders' }, { action: 'filters' }])
      await query.fill('City')
      await expect(trailing).toHaveCount(0)
      await expect(leading).toBeVisible()
      await expect(bar.locator('.sl-search-clear')).toBeVisible()
      await query.evaluate((el: HTMLInputElement) => el.setSelectionRange(1, 3))
      const original = await query.elementHandle()
      await state.evaluate(s => s.draw('hig', 'City'))
      await expect(query).toBeFocused()
      await expect(editor).toHaveCSS('min-height', '52px')
      await expect(page.getByRole('button', { name: 'Add' })).toHaveCSS('height', '50px')
      await state.evaluate(s => s.draw('material3', 'City', false))
      await expect(leading).toHaveCount(0)
      await expect(bar.locator('.sl-search-icon')).toBeVisible()
      expect((await measure()).items[0]).toEqual([56, 4, 248, 48])
      await state.evaluate(s => s.draw('material3', 'City'))
      expect(await original?.evaluate(el => el === document.activeElement)).toBe(true)
      expect(await query.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([
        1, 3,
      ])
      await bar.evaluate(el => el.setAttribute('dir', 'rtl'))
      expect((await measure()).items).toEqual([
        [308, 4, 48, 48],
        [56, 4, 248, 48],
        [4, 4, 48, 48],
      ])
      await leading.tap()
      await query.press('Escape')
      await expect(query).toHaveValue('')
      await expect(trailing).toBeVisible()
      await query.fill('Berlin')
      await query.press('Enter')
      expect(await state.evaluate(s => s.events.slice(2))).toEqual([
        { input: ['query', 'City'] },
        { action: 'folders' },
        { input: ['query', ''] },
        { input: ['query', 'Berlin'] },
        { action: 'submit' },
      ])
      await state.evaluate(s => s.draw('material3', '', true, true))
      await expect(leading).toBeDisabled()
      await expect(trailing).toBeDisabled()
      await expect(query).toBeDisabled()
    },
  )
}

test('Material checkbox hit areas center an intrinsic HStack and shrink together in a narrow slot', async ({
  page,
}) => {
  const model = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const main = document.querySelector('main')!
    main.style.cssText = 'display:grid;place-items:center'
    const theme = ui.createThemeScope(main)
    const host = ui.createView<string>(main, () => {})
    return (width: number, rtl: boolean, inherited: boolean, name: Theme['name']) => {
      main.style.width = width + 'px'
      main.setAttribute('dir', rtl ? 'rtl' : 'ltr')
      theme.update({ name })
      host.update({
        kind: 'styled',
        style: { labelsHidden: inherited || undefined, layout: { gap: 18 } },
        body: {
          kind: 'row',
          children: ['First', 'Second'].map((label, index): View<string> => ({
            kind: 'styled',
            style: { labelsHidden: inherited ? undefined : true },
            body: { kind: 'toggle', checked: index === 0, label, on: label },
          })),
        },
      })
      const row = main.querySelector('.sl-row')!
      const left = main.getBoundingClientRect().left
      return [
        row.getBoundingClientRect().width,
        ...Array.from(row.children, el => {
          const box = el.getBoundingClientRect()
          const mark = el.querySelector('input')!.getBoundingClientRect()
          return [box.left - left, box.width, box.height, mark.left - box.left]
        }),
      ]
    }
  }, './index.js')
  expect(await model.evaluate(draw => draw(344, false, false, 'material3'))).toEqual([
    114,
    [115, 48, 48, 15],
    [181, 48, 48, 15],
  ])
  await expect(page.getByRole('checkbox', { name: 'First' })).toBeChecked()
  expect(await model.evaluate(draw => draw(344, true, true, 'material3'))).toEqual([
    114,
    [181, 48, 48, 15],
    [115, 48, 48, 15],
  ])
  expect(await model.evaluate(draw => draw(82, true, false, 'material3'))).toEqual([
    82,
    [50, 32, 48, 7],
    [0, 32, 48, 7],
  ])
  await model.evaluate(draw => draw(344, false, false, 'hig'))
  await expect(page.locator('.sl-toggle').first()).toHaveCSS('width', '44px')
})

test('Material selection, sliders and progress retain their hit areas, direction and state on reused nodes', async ({
  page,
}) => {
  const model = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const host = ui.createView<string>(document.querySelector('main')!, () => {})
    const draw = (disabled = false, value = 50) => {
      const sizes = ['extraSmall', 'small', 'medium', 'large', 'extraLarge'] as const
      const children: View<string>[] = [
        {
          kind: 'styled',
          style: { labelsHidden: true },
          body: { kind: 'toggle', checked: true, label: 'Agree', on: 'check' },
        },
        {
          kind: 'styled',
          style: { labelsHidden: true },
          body: { kind: 'switch', checked: true, label: 'Enabled', on: 'switch' },
        },
        {
          kind: 'segmented',
          label: 'Mode',
          options: [
            ['all', 'Все'],
            ['am', 'Утро'],
            ['pm', 'Вечер'],
          ],
          value: 'all',
          on: 'segment',
        },
        {
          kind: 'radioGroup',
          label: 'Order',
          options: [
            { value: 'abc', label: 'Name' },
            { value: 'time', label: 'Time' },
          ],
          value: 'abc',
          on: 'order',
        },
        { kind: 'progress', label: 'Download', value, total: 100 },
        { kind: 'activityIndicator', label: 'Wait' },
      ]
      for (const controlSize of sizes)
        children.push({
          kind: 'styled',
          style: { controlSize, labelsHidden: true },
          body: { kind: 'slider', label: controlSize, value, min: 0, max: 100, on: 'slide' },
        })
      host.update({
        kind: 'styled',
        style: { theme: { name: 'material3' }, disabled },
        body: { kind: 'column', children },
      })
    }
    draw()
    return { draw }
  }, './index.js')
  const check = page.getByRole('checkbox', { name: 'Agree' })
  const toggle = page.getByRole('switch', { name: 'Enabled' })
  await expect(check).toHaveCSS('width', '18px')
  await expect(page.locator('.sl-toggle')).toHaveCSS('width', '48px')
  await expect(toggle).toHaveCSS('width', '52px')
  await expect(toggle).toHaveCSS('height', '32px')
  const knob = () =>
    toggle.evaluate(el => {
      const css = getComputedStyle(el, '::before')
      const matrix = new DOMMatrixReadOnly(css.transform)
      return [Math.round(matrix.m11 * parseFloat(css.width)), Math.round(matrix.m41)]
    })
  expect(await knob()).toEqual([24, 20])
  const bounds = (await toggle.boundingBox())!
  await page.mouse.move(bounds.x + 30, bounds.y + 16)
  await page.mouse.down()
  expect(await knob()).toEqual([28, 20])
  await page.mouse.up()
  expect(await knob()).toEqual([16, 0])
  await toggle.tap()
  await expect(toggle).toBeChecked()
  await page.evaluate(() => (document.documentElement.dir = 'rtl'))
  // A touch can leave the label :active for a frame after the checked state changes.
  await expect.poll(knob).toEqual([24, -20])
  const segments = page.locator('.sl-segmented')
  await segments.evaluate((el: HTMLElement) => (el.style.width = '310px'))
  await expect(segments).toHaveCSS('height', '48px')
  expect(
    await segments
      .locator('button')
      .first()
      .evaluate(el => getComputedStyle(el, '::before').content),
  ).not.toBe('none')
  const choice = page.getByRole('radio', { name: 'Name' })
  await expect(choice).toHaveCSS('height', '48px')
  expect(await choice.evaluate(el => getComputedStyle(el, '::after').width)).toBe('40px')
  expect(
    await page.getByRole('slider').evaluateAll(elements =>
      elements.map(el => {
        const css = getComputedStyle(el)
        return [
          parseFloat(css.getPropertyValue('--sl-track-height')),
          parseFloat(css.getPropertyValue('--sl-thumb-height')),
          parseFloat(css.height),
        ]
      }),
    ),
  ).toEqual([
    [16, 44, 48],
    [24, 44, 48],
    [40, 52, 52],
    [56, 68, 68],
    [96, 108, 108],
  ])
  await expect(page.locator('.sl-spinner')).toHaveCSS('border-bottom-color', 'rgb(232, 222, 248)')
  const track = page.locator('.sl-progress .sl-track')
  await track.evaluate((el: HTMLElement) => (el.style.width = '300px'))
  const rest = () =>
    track.evaluate(el => {
      const css = getComputedStyle(el, '::before')
      return [css.backgroundColor, Math.round(new DOMMatrixReadOnly(css.transform).m41)]
    })
  expect(await rest()).toEqual(['rgb(232, 222, 248)', -154])
  await page.evaluate(() => (document.documentElement.dir = 'ltr'))
  expect(await rest()).toEqual(['rgb(232, 222, 248)', 154])
  await model.evaluate(s => s.draw(true, 0))
  await expect(toggle).toBeDisabled()
  await expect(check).toHaveCSS('opacity', '0.38')
  await expect(choice).toBeDisabled()
  expect(await rest()).toEqual(['rgb(232, 222, 248)', 0])
})

test('the Material slider indicator follows the native thumb and clears after a cancelled or disabled drag', async ({
  page,
  browserName,
}) => {
  const model = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const main = document.querySelector('main')!
    main.style.padding = '72px 16px 0'
    const source = ui.createThemeScope(main)
    const host = ui.createView<string>(main, () => {})
    function draw(name = 'material3', disabled = false, hidden = false) {
      source.update({ name })
      host.update({
        kind: 'styled',
        style: { listStyle: 'insetGrouped' },
        body: {
          kind: 'section',
          title: 'Scale',
          children: [
            {
              kind: 'styled',
              style: { disabled, valueLabelHidden: hidden },
              body: {
                kind: 'slider',
                label: 'Volume',
                value: 0,
                min: -25,
                max: 75,
                on: 'slide',
                symbols: [{ icon: 'home' }, { icon: 'plus' }],
              },
            },
          ],
        },
      })
    }
    draw()
    return { draw, dispose: () => host.dispose() }
  }, './index.js')
  const range = page.getByRole('slider', { name: 'Volume' })
  const native = await range.elementHandle()
  const value = page.locator('.sl-slider > span:nth-child(2)')
  const tip = () => value.evaluate(el => getComputedStyle(el, '::after').content)
  await range.focus()
  await range.press('ArrowRight')
  await expect(range).toHaveValue('1')
  await expect(value).toHaveText('1')
  expect(await tip()).toBe('none')
  const box = (await range.boundingBox())!
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await expect(range).toHaveValue('25')
  await expect.poll(tip).toBe('"25"')
  await expect(value).toHaveAttribute('aria-hidden', 'true')
  // A stationary pointer keeps the indicator even after WebKit drops :active.
  await page.evaluate(
    () =>
      new Promise<void>(done =>
        requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
      ),
  )
  expect(await tip()).toBe('"25"')
  expect(await value.evaluate(el => getComputedStyle(el, '::after').fontSize)).toBe('14px')
  await expect(page.locator('.sl-form-body')).toHaveCSS('overflow', 'visible')
  // WebKit can report a max-content pseudo-element as auto. Sample its
  // actual inverse-surface pixels, including any clipping by the section.
  const frame = await page.screenshot({
    scale: 'css',
    clip: { x: box.x, y: box.y - 90, width: box.width, height: 90 },
  })
  const [width, height] = await page.evaluate(async data => {
    const image = new Image()
    image.src = 'data:image/png;base64,' + data
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(image, 0, 0)
    const pixels = ctx.getImageData(0, 0, image.width, image.height).data
    const xs = new Set<number>(),
      ys = new Set<number>()
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] !== 50 || pixels[i + 1] !== 47 || pixels[i + 2] !== 53) continue
      xs.add((i / 4) % image.width)
      ys.add(Math.floor(i / 4 / image.width))
    }
    return [xs.size, ys.size]
  }, frame.toString('base64'))
  expect(width).toBeGreaterThanOrEqual(48)
  expect(height).toBe(44)
  expect(await tip()).toBe('"25"')
  for (const end of [-1, 1]) {
    await page.mouse.move(x + end * box.width, y)
    const expected = end < 0 ? '-25' : '75'
    await expect(range).toHaveValue(expected)
    await expect.poll(tip).toBe(JSON.stringify(expected))
  }
  await model.evaluate(s => s.draw('hig'))
  expect(await tip()).toBe('none')
  await model.evaluate(s => s.draw('material3', true))
  expect(await tip()).toBe('none')
  await model.evaluate(s => s.draw())
  expect(await tip()).toBe('none')
  await page.mouse.up()
  await model.evaluate(s => s.draw('material3', false, true))
  await expect(value).toHaveCSS('width', '1px')
  await model.evaluate(s => s.draw())
  await page.evaluate(() => (document.documentElement.dir = 'rtl'))
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(box.x - 1, y)
  await expect(range).toHaveValue('75')
  await expect.poll(tip).toBe('"75"')
  await page.mouse.up()
  expect(await tip()).toBe('none')
  await page.touchscreen.tap(x, y)
  await expect.poll(tip).toBe('none')
  if (browserName === 'chromium') {
    const touch = await page.context().newCDPSession(page)
    try {
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
      await touch.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] })
      await expect.poll(tip).toBe('none')
    } finally {
      await touch.detach()
    }
  }
  expect(await native?.evaluate(el => el === document.querySelector('.sl-slider input'))).toBe(true)
  await page.mouse.move(x, y)
  // A synchronous disable/enable must not revive a press on the retained input.
  await page.mouse.down()
  await expect.poll(tip).not.toBe('none')
  await model.evaluate(s => {
    s.draw('material3', true)
    s.draw()
  })
  expect(await tip()).toBe('none')
  await page.mouse.up()
  await page.mouse.down()
  await expect.poll(tip).not.toBe('none')
  await range.focus()
  await expect(range).toBeFocused()
  await range.blur()
  expect(await tip()).toBe('none')
  await page.mouse.up()
  await page.mouse.down()
  await expect.poll(tip).not.toBe('none')
  await model.evaluate(s => s.dispose())
  expect(await native!.evaluate(el => el.hasAttribute('data-sl-pressed'))).toBe(false)
  await page.mouse.up()
})

test('floating labels follow Material card surfaces, RTL, custom colors and text scaling', async ({
  page,
}) => {
  const result = await page.evaluate(async entry => {
    const ui: UI = await import(entry)
    const root = document.documentElement
    root.dir = 'rtl'
    root.style.fontSize = '20px'
    const appearance = ui.bindAppearance('light')
    const main = document.querySelector('main')!
    main.style.cssText = 'width:256px;margin:24px auto'
    const scope = ui.createThemeScope(main)
    scope.update({ name: 'material3', controlHeight: 80, colors: { accent: [0x123456, 0x78abcd] } })
    const host = ui.createView<string>(main, () => {})
    const title = 'اسم طويل جداً لا يجب أن يلامس زر مسح النص عند تحرير الحقل'
    const collect = (cardStyle: 'elevated' | 'filled' | 'outlined', fieldStyle: FieldStyle) => {
      host.update({
        kind: 'styled',
        style: { cardStyle },
        body: {
          kind: 'card',
          children: [
            { kind: 'formField', fieldStyle, label: title, value: 'ب', on: 'edit', clearButton: 'Clear' },
          ],
        },
      })
      const card = main.querySelector('.sl-card')!
      const label = card.querySelector('label')!
      const input = card.querySelector('input')!
      input.focus()
      const slot = label.getBoundingClientRect()
      const box = input.getBoundingClientRect()
      const clear = card.querySelector('.sl-field-clear')!.getBoundingClientRect()
      return {
        color: getComputedStyle(label).color,
        surface:
          fieldStyle === 'filled'
            ? getComputedStyle(label).backgroundColor === 'rgba(0, 0, 0, 0)'
            : getComputedStyle(label).backgroundColor === getComputedStyle(card).backgroundColor,
        width: main.scrollWidth <= main.clientWidth,
        clear: slot.left >= clear.right || slot.bottom <= clear.top + 12,
        geometry: [Math.round(box.right - slot.right), slot.y - box.y, slot.height, box.height],
      }
    }
    const light = collect('elevated', 'outlined')
    appearance.setMode('dark')
    return [
      light,
      collect('outlined', 'outlined'),
      collect('filled', 'outlined'),
      collect('filled', 'filled'),
    ]
  }, './index.js')
  for (const [i, row] of result.entries()) {
    expect(row).toEqual({
      color: i === 0 ? 'rgb(18, 52, 86)' : 'rgb(120, 171, 205)',
      surface: true,
      width: true,
      clear: true,
      geometry: [12, i === 3 ? 15 : -10, 20, 80],
    })
  }
})

test('Material outlined labels fit the first visible row and use the ink of the nearest card', async ({
  page,
}) => {
  const app = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const scene = ui.createScene<string>(document.querySelector('main')!, () => {})
    const appearance = ui.bindAppearance('light')
    function draw(value: string, card?: 'normal' | 'accent') {
      const field: View<string> = { kind: 'formField', label: 'Name', value, on: 'name', hint: 'Full name' }
      scene.update({
        kind: 'themed',
        theme: { name: 'material3' },
        base: {
          kind: 'page',
          title: 'Profile',
          titleDisplayMode: 'inline',
          toolbar: [{ placement: 'navigation', label: 'Back', on: 'back', symbol: { icon: 'back' } }],
          body: card
            ? {
                kind: 'styled',
                style: { layout: { surface: card === 'accent' ? 'accent' : undefined } },
                body: { kind: 'card', children: [field] },
              }
            : field,
        },
      })
    }
    draw('Alpha')
    return { draw, dark: () => appearance.setMode('dark') }
  }, './index.js')
  const label = page.locator('label')
  const field = page.getByRole('textbox', { name: 'Name' })
  const first = await field.boundingBox()
  const scroll = (await page.locator('.sl-page-scroll').boundingBox())!
  await expect(field).toHaveAccessibleDescription('Full name')
  expect((await label.boundingBox())!.y).toBeGreaterThanOrEqual(scroll.y)
  await app.evaluate(m => m.draw(''))
  expect(await field.boundingBox()).toEqual(first)
  await field.focus()
  expect(await field.boundingBox()).toEqual(first)
  expect((await label.boundingBox())!.y).toBeGreaterThanOrEqual(scroll.y)
  const card = page.locator('.sl-card')
  for (const dark of [false, true]) {
    if (dark) await app.evaluate(m => m.dark())
    for (const surface of ['normal', 'accent', 'normal'] as const) {
      await app.evaluate((m, name) => m.draw('Alpha', name), surface)
      await label.click()
      await expect(field).toBeFocused()
      const ink =
        surface === 'accent'
          ? dark
            ? 'rgb(56, 30, 114)'
            : 'rgb(255, 255, 255)'
          : dark
            ? 'rgb(208, 188, 255)'
            : 'rgb(103, 80, 164)'
      const background = await card.evaluate(el => getComputedStyle(el).backgroundColor)
      expect(ink).not.toBe(background)
      await expect(label).toHaveCSS('background-color', background)
      await expect(label).toHaveCSS('color', ink)
      await expect(field).toHaveCSS('border-top-color', ink)
      if (surface === 'accent') {
        await expect(field).toHaveCSS('color', ink)
        await expect(page.getByText('Full name')).toHaveCSS('color', ink)
        await field.blur()
        await expect(label).toHaveCSS('color', ink)
      }
    }
  }
})

test('Material toggles distinguish on, off, momentary and disabled buttons and return to HIG', async ({
  page,
}) => {
  const model = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const main = document.querySelector('main')!
    const scope = ui.createThemeScope(main)
    const view = ui.createView<string>(main, () => {})
    const draw = (pressed?: boolean, disabled = false, name: Theme['name'] = 'material3') => {
      scope.update({ name })
      const children: View<string>[] = []
      for (const icon of [false, true]) {
        const styles: (ButtonStyle | undefined)[] = [
          'prominent',
          'bordered',
          'tinted',
          icon ? 'plain' : 'elevated',
          undefined,
        ]
        for (const buttonStyle of styles) {
          const label = (icon ? 'Icon ' : 'Text ') + (buttonStyle ?? 'default')
          children.push({
            kind: 'styled',
            style: { buttonStyle, disabled, controlSize: 'small' },
            body: icon
              ? { kind: 'iconButton', label, symbol: { icon: 'done' }, pressed, on: label }
              : { kind: 'button', text: label, pressed, on: label },
          })
        }
      }
      view.update({ kind: 'column', children })
    }
    draw(true, false, 'hig')
    return { draw }
  }, './index.js')
  const all = page.getByRole('button')
  const first = all.first()
  const bordered = all.nth(1)
  const palette = () =>
    all.evaluateAll(nodes =>
      nodes.map(el => {
        const style = getComputedStyle(el)
        return [style.backgroundColor, style.color]
      }),
    )
  const face = () =>
    all.evaluateAll(nodes =>
      nodes.map(el => {
        const s = getComputedStyle(el)
        return parseFloat(s.borderTopLeftRadius) - parseFloat(s.borderInlineStartWidth)
      }),
    )
  const hig = await palette()
  const native = await first.elementHandle()
  await first.focus()
  await model.evaluate(m => m.draw(true))
  await expect(page.getByRole('button', { pressed: true })).toHaveCount(10)
  const primary = ['rgb(103, 80, 164)', 'rgb(255, 255, 255)']
  const inverse = ['rgb(50, 47, 53)', 'rgb(245, 239, 247)']
  const secondary = ['rgb(98, 91, 113)', primary[1]]
  const standard = ['rgba(0, 0, 0, 0)', primary[0]]
  expect(await palette()).toEqual([
    primary,
    inverse,
    secondary,
    primary,
    primary,
    primary,
    inverse,
    secondary,
    standard,
    standard,
  ])
  expect(await face()).toEqual(Array(10).fill(12))
  await expect(first).toBeFocused()
  const box = (await bordered.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await expect.poll(async () => (await face())[1]).toBe(8)
  await expect(bordered).toHaveAttribute('aria-pressed', 'true')
  await page.mouse.up()
  expect((await face())[1]).toBe(12)
  await model.evaluate(m => m.draw(true, true))
  await expect(bordered).toBeDisabled()
  await expect(bordered).toHaveCSS('box-shadow', 'none')
  expect(await face()).toEqual(Array(10).fill(12))
  const disabled = await palette()
  expect(disabled[1]).toEqual(disabled[0])
  expect(disabled[1]).not.toEqual(inverse)
  expect(disabled[9][0]).toBe(standard[0])
  await model.evaluate(m => m.draw(false))
  const neutral = 'rgb(73, 69, 79)'
  const idle = [
    ['rgb(243, 237, 247)', neutral],
    [standard[0], neutral],
    ['rgb(232, 222, 248)', 'rgb(74, 68, 89)'],
  ]
  expect(await palette()).toEqual([
    ...idle,
    ['rgb(247, 242, 250)', primary[0]],
    idle[0],
    ...idle,
    idle[1],
    idle[1],
  ])
  await expect(page.getByRole('button', { pressed: false })).toHaveCount(10)
  await model.evaluate(m => m.draw())
  await expect(page.locator('[aria-pressed]')).toHaveCount(0)
  expect((await palette())[0]).toEqual(primary)
  await model.evaluate(m => m.draw(true, false, 'hig'))
  expect(await palette()).toEqual(hig)
  expect(await native!.evaluate(el => el === document.querySelector('button'))).toBe(true)
})

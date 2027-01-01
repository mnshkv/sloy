import { test, expect, phone, openRuntime } from './ui-fixtures'
import type { Page, Locator } from '@playwright/test'
import type { View, UiEvent, ControlSize } from '@sloy/ui'

type UI = typeof import('@sloy/ui')

// Measurements of the published iOS and iPadOS 27 / Material 3 Design Kit
// instances. Assert the rendered faces separately from their larger targets.
test.use({ ...phone, viewport: { width: 402, height: 874 }, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)
test.beforeEach(async ({ page }) => {
  await page.addStyleTag({ url: './themes.css' })
  await page.evaluate(() => {
    document.documentElement.dataset.slTheme = 'hig'
    document.querySelector('main')!.style.padding = '16px'
  })
})

test('content button presets change the face without shrinking the target or replacing the control', async ({
  page,
}) => {
  const model = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const events: UiEvent<string>[] = []
    const view = ui.createView<string>(document.querySelector('main')!, event => events.push(event))
    const html = document.documentElement
    const draw = (theme: string, disabled = false, reset = false) => {
      html.dataset.slTheme = theme
      const sizes: ControlSize[] = ['small', 'medium', 'large']
      view.update({
        kind: 'column',
        children: sizes.map((size): View<string> => ({
          kind: 'styled',
          style: { buttonStyle: 'prominent', controlSize: reset ? undefined : size, disabled },
          body: { kind: 'button', text: size, on: size },
        })),
      })
    }
    draw('hig')
    return { draw, events: () => events }
  }, './index.js')
  const buttons = page.getByRole('button')
  const metrics = () =>
    buttons.evaluateAll(nodes =>
      nodes.map(n => {
        const style = getComputedStyle(n),
          height = n.getBoundingClientRect().height
        return [
          height,
          height - parseFloat(style.borderTopWidth) - parseFloat(style.borderBottomWidth),
          parseFloat(style.paddingInlineStart),
          parseFloat(style.fontSize),
        ]
      }),
    )
  expect(await metrics()).toEqual([
    [44, 28, 10, 15],
    [44, 34, 14, 15],
    [50, 50, 20, 17],
  ])
  // Measure the actual painted band. A competing background shorthand
  // can reset background-clip while the CSS box dimensions stay correct.
  const painted = []
  for (const button of await buttons.all()) {
    const frame = await button.screenshot({ scale: 'css' })
    painted.push(
      await page.evaluate(async data => {
        const image = new Image()
        image.src = 'data:image/png;base64,' + data
        await image.decode()
        const canvas = document.createElement('canvas')
        canvas.width = image.width
        canvas.height = image.height
        const ctx = canvas.getContext('2d')!
        ctx.drawImage(image, 0, 0)
        const pixels = ctx.getImageData(0, 0, image.width, image.height).data
        const rows = []
        for (let y = 0; y < image.height; y++) {
          const i = 4 * (image.width * y + Math.floor(image.width / 2))
          if (pixels[i] < 50 && pixels[i + 2] > 200) rows.push(y)
        }
        return rows.at(-1)! - rows[0] + 1
      }, frame.toString('base64')),
    )
  }
  expect(painted).toEqual([28, 34, 50])
  await buttons.first().tap({ position: { x: 20, y: 2 } })
  expect(await model.evaluate(s => s.events())).toEqual([{ action: 'small' }])
  await buttons.nth(1).focus()
  const original = await buttons.nth(1).elementHandle()
  await model.evaluate(s => s.draw('material3'))
  await expect(buttons.nth(1)).toBeFocused()
  expect(await original?.evaluate(el => el === document.activeElement)).toBe(true)
  expect(await metrics()).toEqual([
    [48, 40, 16, 14],
    [56, 56, 24, 16],
    [96, 96, 48, 24],
  ])
  await model.evaluate(s => s.draw('hig', true, true))
  await expect(buttons.nth(1)).toBeDisabled()
  await expect(page.locator('[data-sl-control-size]')).toHaveCount(0)
  expect((await metrics())[1]).toEqual([50, 50, 20, 17])
  await expect(buttons.first()).toHaveCSS('color', 'rgba(60, 60, 67, 0.3)')
  await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'))
  await expect(buttons.first()).toHaveCSS('color', 'rgba(235, 235, 245, 0.3)')
})

test('toggle and slider faces enlarge under the finger and keep their native input', async ({ page }) => {
  const state = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const events: UiEvent<string>[] = []
    const view = ui.createView<string>(document.querySelector('main')!, e => events.push(e))
    const draw = (checked: boolean, disabled = false) =>
      view.update({
        kind: 'column',
        children: [
          {
            kind: 'styled',
            style: { disabled },
            body: { kind: 'switch', label: 'Wi-Fi', checked, on: 'wifi' },
          },
          { kind: 'slider', label: 'Значение', min: 0, max: 100, value: 50, on: 'val' },
          { kind: 'stepper', label: 'Мест', min: 1, max: 4, value: 2, on: 'places' },
        ],
      })
    draw(true)
    return { draw, events: () => events }
  }, './index.js')
  const toggle = page.getByRole('switch')
  const knob = () =>
    toggle.evaluate(el => {
      const css = getComputedStyle(el, '::before')
      const [x = 1, y = x] = css.scale === 'none' ? [] : css.scale.split(' ').map(Number)
      return [
        parseFloat(css.width) * (x || 1),
        parseFloat(css.height) * (y || x || 1),
        parseFloat(css.translate) || 0,
      ].map(Math.round)
    })
  const knobFace = () =>
    toggle.evaluate(el => {
      const face = getComputedStyle(el, '::before'),
        box = el.getBoundingClientRect(),
        control = getComputedStyle(el)
      const originX = box.left + parseFloat(control.borderLeftWidth) + parseFloat(control.paddingLeft)
      const originY = box.top + parseFloat(control.borderTopWidth) + parseFloat(control.paddingTop)
      const [tx = 0, ty = 0] = face.translate === 'none' ? [] : face.translate.split(' ').map(parseFloat)
      return {
        size: [face.width, face.height],
        scale: face.scale,
        margins: [face.marginLeft, face.marginTop],
        center: [
          originX + tx + parseFloat(face.marginLeft) + parseFloat(face.width) / 2,
          originY + ty + parseFloat(face.marginTop) + parseFloat(face.height) / 2,
        ],
      }
    })
  await expect(toggle).toHaveCSS('width', '64px')
  await expect(toggle).toHaveCSS('height', '28px')
  expect(await knob()).toEqual([38, 24, 22])
  const rest = await knobFace()
  expect(rest.size).toEqual(['38px', '24px'])
  const box = (await toggle.boundingBox())!
  await page.mouse.move(box.x + 40, box.y + 14)
  await page.mouse.down()
  expect(await knob()).toEqual([58, 38, 22])
  // Exact box geometry instead of a six-digit serialized scale matrix.
  const pressed = await knobFace()
  expect(pressed).toMatchObject({
    size: ['58px', '38px'],
    scale: 'none',
    margins: ['-10px', '-7px'],
  })
  expect(pressed.center[0]).toBeCloseTo(rest.center[0], 6)
  expect(pressed.center[1]).toBeCloseTo(rest.center[1], 6)
  expect(await toggle.evaluate(el => getComputedStyle(el, '::before').backgroundColor)).toBe(
    'rgba(255, 255, 255, 0.09)',
  )
  await page.mouse.up()
  expect(await state.evaluate(s => s.events())).toEqual([{ toggle: ['wifi', false] }])
  await state.evaluate(s => s.draw(false))
  expect(await knob()).toEqual([38, 24, 0])
  await expect(toggle).toHaveCSS('background-color', 'rgba(60, 60, 67, 0.3)')
  await page.evaluate(() => (document.documentElement.dir = 'rtl'))
  await state.evaluate(s => s.draw(true, true))
  await expect(toggle).toBeDisabled()
  await expect(toggle).toHaveCSS('opacity', '0.5')
  expect(await knob()).toEqual([38, 24, -22])
  const stepper = page.locator('.sl-stepper-controls')
  await expect(stepper).toHaveCSS('width', '92px')
  expect(
    await stepper.evaluate(el => [
      getComputedStyle(el, '::before').height,
      getComputedStyle(el, '::after').height,
    ]),
  ).toEqual(['32px', '24px'])
  expect(
    await stepper
      .getByRole('button')
      .evaluateAll(ns => ns.map(n => [n.clientWidth, n.getBoundingClientRect().height])),
  ).toEqual([
    [46, 44],
    [46, 44],
  ])
  const range = page.getByRole('slider')
  const rect = (await range.boundingBox())!
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2)
  await page.mouse.down()
  await expect(range).toHaveAttribute('data-sl-pressed', '')
  // WebKit doesn't expose computed styles on the internal thumb. Resolve
  // the very same length/scale expressions on a box outside the range.
  const lens = await range.evaluate(async el => {
    await new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok)))
    const css = getComputedStyle(el)
    const box = document.createElement('div')
    box.style.position = 'fixed'
    box.style.width = css.getPropertyValue('--sl-thumb-width')
    box.style.height = css.getPropertyValue('--sl-thumb-height')
    box.style.scale = css.getPropertyValue('--sl-thumb-scale')
    document.body.append(box)
    const bounds = box.getBoundingClientRect()
    box.remove()
    return [bounds.width, bounds.height]
  })
  expect(lens[0]).toBeCloseTo(58)
  expect(lens[1]).toBeCloseTo(38)
  await page.mouse.up()
  await expect(range).not.toHaveAttribute('data-sl-pressed')
  // Horizontal keys in RTL follow each engine's native range conventions.
  await range.press('ArrowUp')
  await expect(range).toHaveValue('51')
})

test('the glass slider releases on cancellation and cannot carry its press into another theme', async ({
  page,
}) => {
  const state = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const main = document.querySelector('main')!
    const scope = ui.createThemeScope(main)
    const view = ui.createView<string>(main, () => {})
    const draw = (disabled = false) =>
      view.update({
        kind: 'styled',
        style: { disabled },
        body: { kind: 'slider', label: 'Volume', min: -10, max: 10, value: -5, step: 1, on: 'volume' },
      })
    draw()
    return { draw, scope, dispose: view.dispose }
  }, './index.js')
  const slider = page.getByRole('slider')
  const input = (await slider.elementHandle())!
  const press = () =>
    slider.dispatchEvent('pointerdown', { pointerId: 17, pointerType: 'touch', isPrimary: true, button: 0 })
  await press()
  await expect(slider).toHaveAttribute('data-sl-pressed', '')
  await slider.dispatchEvent('pointercancel', { pointerId: 22 })
  await expect(slider).toHaveAttribute('data-sl-pressed', '')
  await slider.dispatchEvent('pointercancel', { pointerId: 17 })
  await expect(slider).not.toHaveAttribute('data-sl-pressed')
  await press()
  await state.evaluate(s => {
    s.draw(true)
    s.draw()
  })
  await expect(slider).not.toHaveAttribute('data-sl-pressed')
  await press()
  await state.evaluate(s => s.scope.update({ name: 'material3' }))
  await expect(slider).not.toHaveAttribute('data-sl-pressed')
  await state.evaluate(s => s.scope.update({ name: 'hig' }))
  await expect(slider).toHaveValue('-5')
  await press()
  await expect(slider).toHaveAttribute('data-sl-pressed', '')
  await state.evaluate(s => s.dispose())
  expect(await input.evaluate(el => el.hasAttribute('data-sl-pressed'))).toBe(false)
})

test('segmented control and activity indicator use the selected size in both directions', async ({
  page,
}) => {
  const model = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const view = ui.createView<string>(document.querySelector('main')!, () => {})
    function show(controlSize: ControlSize, dir: string) {
      document.documentElement.dir = dir
      view.update({
        kind: 'column',
        children: [
          {
            kind: 'styled',
            style: { controlSize },
            body: {
              kind: 'segmented',
              label: 'Неделя',
              value: '3',
              on: 'choose',
              options: ['Пн', 'Вт', 'Ср', 'Чт', 'Пт'].map((s, i) => [String(i), s]),
            },
          },
          {
            kind: 'styled',
            style: { controlSize },
            body: { kind: 'activityIndicator', label: 'Загрузка' },
          },
        ],
      })
      document.querySelector<HTMLElement>('[role=radiogroup]')!.style.width = '100%'
    }
    return { show }
  }, './index.js')
  for (const [size, height, spinner] of [
    ['small', 32, 14],
    ['medium', 32, 20],
    ['large', 50, 35],
  ] as const)
    for (const dir of ['ltr', 'rtl']) {
      await model.evaluate((s, [size, dir]) => s.show(size, dir), [size, dir] as const)
      await expect(page.locator('.sl-spinner')).toHaveCSS('width', spinner + 'px')
      const metrics = await page.getByRole('radiogroup').evaluate(el => {
        const track = getComputedStyle(el, '::after')
        const thumb = getComputedStyle(el, '::before')
        const selected = el.querySelector('[aria-checked=true]')!.getBoundingClientRect()
        const rect = el.getBoundingClientRect()
        const center =
          rect.left +
          parseFloat(thumb.left) +
          new DOMMatrix(thumb.transform).m41 +
          parseFloat(thumb.width) / 2
        return {
          width: rect.width,
          track: parseFloat(track.height),
          w: parseFloat(thumb.width),
          h: parseFloat(thumb.height),
          aligned: Math.abs(center - selected.x - selected.width / 2) < 0.5,
          target: selected.height,
        }
      })
      expect(metrics).toEqual({
        width: 370,
        track: height,
        w: 70,
        h: height - 4,
        aligned: true,
        target: Math.max(44, height),
      })
    }
})

test('the field clear accessory preserves focus, the model binding, IME and protected values', async ({
  page,
}) => {
  const model = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const events: UiEvent<string>[] = []
    const view = ui.createView<string>(document.querySelector('main')!, event => events.push(event))
    const draw = (props: Partial<import('@sloy/ui').FormField<string>> = {}) =>
      view.update({
        kind: 'formField',
        label: 'Имя',
        placeholder: 'Как к вам обращаться?',
        clearButton: 'Очистить имя',
        value: 'Иван',
        on: 'name',
        hint: 'Как в документе',
        ...props,
      })
    draw()
    return { draw, events: () => events.splice(0) }
  }, './index.js')
  const input = page.getByRole('textbox', { name: 'Имя', exact: true })
  const clear = page.locator('.sl-field-clear')
  const original = await input.elementHandle()
  await expect(input).toHaveAccessibleDescription('Как в документе')
  await expect(input).toHaveCSS('height', '52px')
  await expect(clear).toBeHidden()
  await input.tap()
  await expect(clear).toBeVisible()
  await expect(clear).toHaveAccessibleName('Очистить имя')
  const box = (await clear.boundingBox())!
  const rect = (await input.boundingBox())!
  expect([box.width, box.height, box.y - rect.y, rect.x + rect.width - box.x - box.width]).toEqual([
    44, 44, 4, 4,
  ])
  await clear.tap()
  await expect(input).toBeFocused()
  await expect(input).toHaveValue('')
  await expect(clear).toBeHidden()
  expect(await model.evaluate(s => s.events())).toEqual([{ input: ['name', ''] }])
  await input.fill('Я')
  await expect(clear).toBeVisible()
  await input.evaluate(el => el.dispatchEvent(new CompositionEvent('compositionstart')))
  await input.press('Escape')
  await clear.evaluate(el => (el as HTMLButtonElement).click())
  await expect(input).toHaveValue('Я')
  await input.evaluate(el => el.dispatchEvent(new CompositionEvent('compositionend')))
  await input.press('Escape')
  await expect(input).toBeFocused()
  expect(await model.evaluate(s => s.events())).toEqual([{ input: ['name', 'Я'] }, { input: ['name', ''] }])
  await page.evaluate(() => (document.documentElement.dir = 'rtl'))
  await model.evaluate(s => s.draw({ on: 'changed', error: 'Требуется имя', clearButton: 'Стереть' }))
  await expect(input).toHaveAccessibleDescription('Требуется имя')
  await expect(clear).toHaveAccessibleName('Стереть')
  expect((await clear.boundingBox())!.x - (await input.boundingBox())!.x).toBe(4)
  await clear.focus()
  await clear.press('Enter')
  await expect(input).toBeFocused()
  expect(await model.evaluate(s => s.events())).toEqual([{ input: ['changed', ''] }])
  for (const props of [{ readOnly: true }, { disabled: true }, { clearButton: '' }]) {
    await model.evaluate((s, p) => s.draw(p), props)
    await expect(clear).toBeHidden()
    await expect(input).toHaveValue('Иван')
  }
  await expect(clear).toHaveCount(0)
  expect(await original!.evaluate(n => n === document.querySelector('input'))).toBe(true)
  expect(await model.evaluate(s => s.events())).toEqual([])
})

test('grouped rows, section title, field and search retain measured geometry and expand with text', async ({
  page,
}) => {
  const model = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const view = ui.createScene<string>(document.querySelector('main')!, () => {})
    const draw = (subtitle = 'Subtitle') =>
      view.update({
        kind: 'page',
        title: 'Настройки',
        body: {
          kind: 'column',
          children: [
            {
              kind: 'section',
              title: 'Section title',
              children: [
                { kind: 'infoRow', title: 'Title', value: 'Detail' },
                {
                  kind: 'actionRow',
                  title: 'Title',
                  subtitle,
                  value: 'Detail',
                  navigation: true,
                  on: 'row',
                },
                { kind: 'switchRow', title: 'Wi-Fi', checked: true, on: 'wifi' },
                { kind: 'button', text: 'Action', on: 'go' },
                { kind: 'field', label: 'Text', value: '', on: 'text' },
              ],
            },
            { kind: 'searchField', label: 'Поиск', value: '', on: 'q' },
          ],
        },
      })
    draw()
    return { draw }
  }, './index.js')
  const heading = page.getByRole('heading', { name: 'Section title' })
  await expect(heading).toHaveCSS('height', '39px')
  const dimensions = () =>
    page.locator('.sl-form-body > *').evaluateAll(rows => rows.map(el => el.getBoundingClientRect().height))
  expect(await dimensions()).toEqual([52, 68, 52, 52, 52])
  await expect(page.locator('.sl-row-title').first()).toHaveCSS('font-size', '17px')
  await expect(page.locator('.sl-row-detail').nth(1)).toHaveCSS('line-height', '20px')
  const search = page.getByRole('searchbox')
  await expect(search).toHaveCSS('font-size', '17px')
  await expect(search).toHaveCSS('height', '44px')
  const searchRect = await page.locator('.sl-search-field').boundingBox()
  expect((await search.boundingBox())!.x - searchRect!.x).toBe(40)
  await page.setViewportSize({ width: 320, height: 760 })
  await page.evaluate(() => (document.documentElement.style.fontSize = '22px'))
  await model.evaluate(s => s.draw('Длинный подзаголовок в несколько строк '.repeat(4)))
  expect((await dimensions())[1]).toBeGreaterThan(68)
  expect(await page.locator('.sl-form-body').evaluate(n => n.scrollWidth <= n.clientWidth)).toBe(true)
})

test('page control keeps one range, aligns the visible dots and maps touch, keyboard and RTL to indexes', async ({
  page,
}) => {
  const model = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const events: UiEvent<string>[] = []
    const view = ui.createView<string>(document.querySelector('main')!, event => events.push(event))
    const draw = (pages: number, value: number, disabled = false) => {
      view.update({
        kind: 'styled',
        style: { disabled },
        body: { kind: 'pageControl', pages, value, label: 'Слайды', on: 'page-' + pages },
      })
    }
    draw(6, 2)
    return { draw, events: () => events.splice(0) }
  }, './index.js')
  const group = page.locator('.sl-page-control')
  const range = page.getByRole('slider', { name: 'Слайды' })
  const dots = group.locator('> span > span')
  const original = await range.elementHandle()
  const check = async (count: number, width: number, index: number) => {
    const r = (await group.boundingBox())!
    expect([r.width, r.height]).toEqual([width, 44])
    await expect(dots).toHaveCount(count)
    await expect(dots.nth(index)).toHaveAttribute('data-current', '')
    const rail = (await group.locator('>span').boundingBox())!
    expect([rail.width, rail.height]).toEqual([width, 24])
  }
  await check(6, 112, 2)
  await expect(range).toHaveAttribute('aria-valuetext', '3 / 6')
  await dots.nth(4).evaluate(el => el.scrollIntoView({ block: 'center' }))
  const hit = async (i: number) => {
    const r = (await dots.nth(i).boundingBox())!
    await page.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2)
  }
  await hit(4)
  await expect(range).toHaveValue('4')
  await expect(dots.nth(4)).toHaveAttribute('data-current', '')
  expect(await model.evaluate(s => s.events())).toEqual([{ input: ['page-6', '4'] }])
  await range.press('Home')
  await expect(range).toHaveValue('0')
  await expect(group).toHaveCSS('outline-style', 'solid')
  await range.press('End')
  await expect(range).toHaveValue('5')
  await model.evaluate(s => s.draw(7, 3))
  await check(7, 140, 3)
  await expect(range).toBeFocused()
  await model.evaluate(s => s.draw(8, 7))
  await check(8, 140, 7)
  await expect(dots.first()).toHaveCSS('width', '6px')
  await model.evaluate(s => {
    s.events()
    s.draw(12000, 6000)
  })
  await check(9, 156, 4)
  await expect(range).toHaveAttribute('aria-valuetext', '6001 / 12000')
  await hit(6)
  await expect(range).toHaveValue('6002')
  expect(await model.evaluate(s => s.events())).toEqual([{ input: ['page-12000', '6002'] }])
  await page.evaluate(() => (document.documentElement.dir = 'rtl'))
  await model.evaluate(s => s.draw(12000, 6002))
  await hit(2)
  await expect(range).toHaveValue('6000')
  await range.press('End')
  await expect(range).toHaveAttribute('aria-valuetext', '12000 / 12000')
  await expect(dots.last()).toHaveAttribute('data-current', '')
  await model.evaluate(s => s.draw(12000, 5, true))
  await expect(range).toBeDisabled()
  await model.evaluate(s => s.draw(1, 20))
  await expect(range).toBeDisabled()
  await expect(range).toHaveValue('0')
  await model.evaluate(s => s.draw(0, 2))
  await expect(group).toBeHidden()
  await model.evaluate(s => s.draw(7, 30))
  await expect(range).toBeEnabled()
  await expect(range).toHaveValue('6')
  expect(await original!.evaluate(el => el === document.querySelector('.sl-page-control input'))).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth)).toBe(true)
})

test('page control paints Ultrathin only behind the standalone HIG dots', async ({ page, browserName }) => {
  const model = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const main = document.querySelector('main')!
    document.documentElement.dataset.theme = 'light'
    document.documentElement.style.background = '#2864b4'
    main.style.cssText = 'display:grid; place-items:center; min-height:100dvh; background:#2864b4'
    const view = ui.createView<string>(main, () => {})
    const control: View<string> = { kind: 'pageControl', pages: 6, value: 2, label: 'Слайды', on: 'page' }
    view.update(control)
    return () =>
      view.update({ kind: 'bottomToolbar', label: 'Tools', leading: [], center: [control], trailing: [] })
  }, './index.js')
  const group = page.locator('.sl-page-control')
  const strip = group.locator('> span')
  const glass = await page.evaluate(
    () =>
      (CSS.supports('backdrop-filter', 'blur(1px)') ||
        CSS.supports('-webkit-backdrop-filter', 'blur(1px)')) &&
      !matchMedia(
        '(prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)',
      ).matches,
  )
  if (glass) {
    await expect(strip).toHaveCSS('backdrop-filter', 'blur(100px)')
    expect(
      await strip.evaluate(el => {
        const ink = getComputedStyle(el, '::before')
        return [ink.backgroundColor, ink.mixBlendMode]
      }),
    ).toEqual(['rgba(255, 255, 255, 0.03)', 'color-dodge'])
    // Composite the two white fills (7% normal, 3% dodge) or 2% black over the same blue.
    for (const dark of [false, true]) {
      await page.evaluate(d => (document.documentElement.dataset.theme = d ? 'dark' : 'light'), dark)
      await expect(strip).toHaveCSS(
        'background-color',
        dark ? 'rgba(0, 0, 0, 0.02)' : 'rgba(255, 255, 255, 0.07)',
      )
      const frame = await group.screenshot({ scale: 'css' })
      const [top, band, dot, bottom] = await page.evaluate(async data => {
        const image = new Image()
        image.src = 'data:image/png;base64,' + data
        await image.decode()
        const ctx = document.createElement('canvas').getContext('2d')!
        ctx.drawImage(image, 0, 0)
        const rgb = (x: number, y: number) => [...ctx.getImageData(x, y, 1, 1).data.slice(0, 3)]
        return [rgb(56, 4), rgb(56, 14), rgb(48, 22), rgb(56, 39)]
      }, frame.toString('base64'))
      expect(top).toEqual([40, 100, 180])
      expect(bottom).toEqual(top)
      expect(dot).toEqual(dark ? [255, 255, 255] : [0, 0, 0])
      const expected = dark ? [39, 98, 176] : [61, 115, 187]
      band.forEach((channel, i) => expect(Math.abs(channel - expected[i])).toBeLessThanOrEqual(2))
    }
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = 'light'))
  const solid = async () => {
    await expect(strip).toHaveCSS('backdrop-filter', 'none')
    await expect(strip).toHaveCSS('background-color', 'rgb(255, 255, 255)')
    expect(await strip.evaluate(el => getComputedStyle(el, '::before').content)).toBe('none')
  }
  await page.emulateMedia({ contrast: 'more' })
  await solid()
  await page.emulateMedia({ contrast: 'no-preference' })
  if (browserName === 'chromium') {
    const session = await page.context().newCDPSession(page)
    await session.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }],
    })
    await solid()
    await session.detach()
  }
  await page.evaluate(() => (document.documentElement.dataset.slTheme = 'material3'))
  await expect(strip).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(strip).toHaveCSS('backdrop-filter', 'none')
  await page.evaluate(() => (document.documentElement.dataset.slTheme = 'hig'))
  await model.evaluate(showToolbar => showToolbar())
  await expect(group).toHaveCSS('height', '48px')
  if (glass) await expect(group).not.toHaveCSS('backdrop-filter', 'none')
  await expect(strip).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(strip).toHaveCSS('backdrop-filter', 'none')
})

test('color picker uses the two asset diameters without changing the native field or its exact value', async ({
  page,
}) => {
  const model = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const events: UiEvent<string>[] = []
    const view = ui.createView<string>(document.querySelector('main')!, evt => events.push(evt))
    const draw = (controlSize: ControlSize) =>
      view.update({
        kind: 'styled',
        style: { controlSize },
        body: { kind: 'colorPicker', label: 'Оттенок', value: 0xaf52de, on: 'tint' },
      })
    draw('medium')
    return { draw, events: () => events }
  }, './index.js')
  const swatch = page.locator('input[type=color]')
  const spec = () =>
    swatch.evaluate(n => {
      const s = getComputedStyle(n)
      const size = n.getBoundingClientRect().width
      return [
        size,
        size - 2 * parseFloat(s.borderTopWidth),
        size - 2 * (parseFloat(s.borderTopWidth) + parseFloat(s.paddingTop)),
        s.backgroundImage.includes('conic-gradient'),
      ]
    })
  expect(await spec()).toEqual([44, 36, 26, true])
  await model.evaluate(s => s.draw('small'))
  expect(await spec()).toEqual([44, 28, 18, true])
  await expect(swatch).toHaveValue('#af52de')
  await page.locator('input[type=text]').fill('#FF61CA')
  expect(await model.evaluate(s => s.events())).toEqual([{ input: ['tint', '#ff61ca'] }])
})

test('Header and Grouped Table Footer keep their own actions, measurements and identity outside row indexes', async ({
  page,
}) => {
  const model = await page.evaluateHandle(async entry => {
    const { createView }: UI = await import(entry)
    const main = document.querySelector('main')!
    const events: UiEvent<string>[] = []
    main.style.height = '420px'
    main.style.overflow = 'auto'
    const view = createView<string>(main, e => events.push(e), { scrollRoot: main })
    const render = (mode: 'plain' | 'rich' | 'disabled' | 'changed' | 'wideText' | 'virtual') => {
      const rich = mode !== 'plain',
        long = mode === 'wideText',
        windowed = mode === 'virtual'
      view.update({
        kind: 'styled',
        style: { disabled: mode === 'disabled' },
        body: {
          kind: 'section',
          title: long ? 'A'.repeat(160) : 'Header',
          headerAction: rich
            ? [
                long ? 'Очень длинный текст действия '.repeat(4) : 'Action',
                mode === 'changed' ? 'updated' : 'header',
              ]
            : undefined,
          footer: rich ? (long ? 'Long'.repeat(60) : 'Footer text') : undefined,
          rowHeight: windowed ? 52 : undefined,
          children: windowed
            ? Array.from({ length: 500 }, (_, i) => ({
                kind: 'keyed' as const,
                key: String(i),
                body: { kind: 'button' as const, text: 'Item ' + i, on: String(i) },
              }))
            : [{ kind: 'field', label: 'Title', value: 'Editing', on: 'text' }],
        },
      })
    }
    render('plain')
    return { render, events: () => events }
  }, './index.js')
  const field = page.getByRole('textbox')
  await field.focus()
  const input = await field.evaluateHandle((el: HTMLInputElement) => {
    el.setSelectionRange(1, 4)
    return el
  })
  await model.evaluate(m => m.render('rich'))
  const heading = page.getByRole('heading', { name: 'Header', exact: true })
  const action = page.getByRole('button', { name: 'Action' })
  await expect(heading).toHaveCSS('font-size', '20px')
  await expect(heading).toHaveCSS('height', '45px')
  await expect(action).toHaveCSS('height', '44px')
  await expect(action).toHaveCSS('font-size', '15px')
  await expect(page.getByText('Footer text')).toHaveCSS('height', '32px')
  await model.evaluate(m => m.render('plain'))
  await expect(action).toHaveCount(0)
  await expect(heading).toHaveCSS('height', '39px')
  expect(
    await input.evaluate(el => [el === document.activeElement, el.selectionStart, el.selectionEnd]),
  ).toEqual([true, 1, 4])
  await model.evaluate(m => m.render('disabled'))
  await expect(action).toBeDisabled()
  await expect(field).toBeDisabled()
  await model.evaluate(m => m.render('changed'))
  await action.tap()
  expect(await model.evaluate(m => m.events())).toEqual([{ action: 'updated' }])
  await page.evaluate(() => (document.documentElement.dir = 'rtl'))
  expect((await action.boundingBox())!.x).toBeLessThan((await heading.boundingBox())!.x)
  await page.setViewportSize({ width: 320, height: 580 })
  await model.evaluate(m => m.render('wideText'))
  expect(await page.locator('section').evaluate(n => n.scrollWidth === n.clientWidth)).toBe(true)
  await model.evaluate(m => m.render('virtual'))
  const mounted = page.getByRole('listitem')
  await expect(mounted.first()).toHaveAttribute('aria-posinset', '1')
  await expect(mounted.first()).toHaveAttribute('aria-setsize', '500')
  expect(await mounted.count()).toBeLessThan(500)
  await action.tap()
  await page.getByRole('button', { name: 'Item 0', exact: true }).tap()
  expect(await model.evaluate(m => m.events())).toEqual([
    { action: 'updated' },
    { action: 'header' },
    { action: '0' },
  ])
})

test('a trailing row accessory stays between the detail and the disclosure in either direction', async ({
  page,
}) => {
  const model = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const main = document.querySelector('main')!
    main.style.width = '332px'
    const events: UiEvent<string>[] = []
    const view = ui.createView<string>(main, e => events.push(e))
    const draw = (show: boolean, rtl = false) => {
      main.dir = rtl ? 'rtl' : 'ltr'
      const accessory = show ? ({ icon: 'star' } as const) : undefined
      view.update({
        kind: 'section',
        title: 'Places',
        children: [
          { kind: 'actionRow', navigation: true, title: 'Title', value: 'Detail', accessory, on: 'open' },
          {
            kind: 'actionRow',
            navigation: true,
            title: 'Second',
            value: 'Detail',
            subtitle: 'Subtitle',
            on: 'edit',
          },
          { kind: 'switchRow', title: 'Alerts', checked: false, accessory, on: 'alert' },
        ],
      })
    }
    draw(true)
    return { draw, events: () => events }
  }, './index.js')
  const row = page.getByRole('button', { name: 'Title', exact: true })
  const control = page.getByRole('switch', { name: 'Alerts' })
  const mark = row.locator('.sl-row-accessory')
  await expect(row).toHaveAccessibleDescription('Detail')
  await expect(row).toHaveCSS('height', '52px')
  await expect(page.getByRole('button', { name: 'Second' })).toHaveCSS('height', '68px')
  await expect(mark).toHaveAttribute('aria-hidden', 'true')
  const measure = () =>
    row.evaluate(el => {
      const box = el.getBoundingClientRect()
      const value = el.querySelector('.sl-row-value')!.getBoundingClientRect()
      const icon = el.querySelector('.sl-row-accessory')!.getBoundingClientRect()
      return [
        icon.width,
        icon.height,
        Math.max(value.left - icon.right, icon.left - value.right),
        Math.min(box.right - icon.right, icon.left - box.left),
      ]
    })
  expect(await measure()).toEqual([22, 22, 16, 24])
  await mark.tap()
  const original = await control.elementHandle()
  await control.focus()
  await model.evaluate(s => s.draw(false))
  await expect(page.locator('.sl-row-accessory')).toHaveCount(0)
  await model.evaluate(s => s.draw(true, true))
  expect(await measure()).toEqual([22, 22, 16, 24])
  expect(await original!.evaluate(n => document.activeElement === n)).toBe(true)
  await control.press('Space')
  expect(await model.evaluate(s => s.events())).toEqual([{ action: 'open' }, { toggle: ['alert', true] }])
})

test('slider endpoints, stops and values use the same native range across RTL, steps and symbol changes', async ({
  page,
}) => {
  const state = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const main = document.querySelector('main')!
    main.style.cssText = 'width:400px;padding:0'
    const events: UiEvent<string>[] = []
    const view = ui.createView<string>(main, e => events.push(e))
    const draw = (step = 25, rtl = false, symbols = true, disabled = false) => {
      main.dir = rtl ? 'rtl' : 'ltr'
      view.update({
        kind: 'section',
        title: '',
        children: [
          {
            kind: 'styled',
            style: { labelsHidden: true, disabled },
            body: {
              kind: 'slider',
              label: 'Volume',
              min: 0,
              max: 100,
              value: 50,
              step,
              on: 'volume',
              symbols: symbols ? ['−', { icon: 'plus' }] : undefined,
              ticks: true,
            },
          },
        ],
      })
    }
    draw()
    return { draw, events: () => events }
  }, './index.js')
  const range = page.getByRole('slider', { name: 'Volume' })
  const row = page.locator('.sl-slider')
  const shape = () =>
    row.evaluate(el => {
      const { left, height, width } = el.getBoundingClientRect()
      return [
        left,
        width,
        height,
        ...Array.from(el.querySelectorAll('.sl-slider-symbol,input'), n => {
          const b = n.getBoundingClientRect()
          return [b.left - left, b.width]
        }),
      ]
    })
  expect(await shape()).toEqual([16, 368, 52, [0, 32], [336, 32], [44, 280]])
  const ticks = () =>
    range.evaluate(el => getComputedStyle(el).backgroundImage.match(/radial-gradient/g)?.length ?? 0)
  expect(await ticks()).toBe(5)
  await range.press('ArrowRight')
  await expect(range).toHaveValue('75')
  await expect(row.locator(':scope > span').nth(1)).toHaveText('75')
  expect(await state.evaluate(s => s.events())).toEqual([{ input: ['volume', '75'] }])
  const handle = await range.elementHandle()
  await state.evaluate(s => s.draw(30, true))
  await expect(range).toHaveAttribute('max', '90')
  await expect(range).toHaveValue('60')
  expect(await ticks()).toBe(4)
  expect(await shape()).toEqual([16, 368, 52, [336, 32], [0, 32], [44, 280]])
  await state.evaluate(s => s.draw(1, false, false))
  expect(await ticks()).toBe(0)
  expect(await shape()).toEqual([16, 368, 52, [0, 368]])
  expect(await handle!.evaluate(el => document.activeElement === el)).toBe(true)
  // The transparent pressed thumb exposes the track, including the 19px
  // either side of native travel. Read its centre line in CSS pixels.
  for (const rtl of [false, true]) {
    await state.evaluate((s, rtl) => s.draw(25, rtl), rtl)
    const box = (await range.boundingBox())!
    const y = box.y + box.height / 2
    await page.mouse.move(box.x + box.width / 2, y)
    await page.mouse.down()
    expect(await row.locator('canvas').count()).toBe(0)
    for (const kit of [false, true]) {
      await page.evaluate(kit => document.documentElement.toggleAttribute('data-sl-kit-colors', kit), kit)
      // The kit Fill layer's rounded end extends the visible ink by 4, 2
      // and 1pt at the quarter marks; only the pressed kit lens reveals
      // it. The native range always reports the actual stop.
      const stops = kit ? [0, 74, 142, 211, 280] : [0, 70, 140, 210, 280]
      for (const [index, width] of stops.entries()) {
        const value = index * 25
        await page.mouse.move(box.x + 1 + (box.width - 2) * ((rtl ? 100 - value : value) / 100), y)
        await expect(range).toHaveValue(String(value))
        const frame = await page.screenshot({
          scale: 'css',
          clip: { x: box.x, y, width: box.width, height: 1 },
        })
        const sample = await page.evaluate(async data => {
          const image = new Image()
          image.src = 'data:image/png;base64,' + data
          await image.decode()
          const canvas = document.createElement('canvas')
          canvas.width = image.width
          const ctx = canvas.getContext('2d')!
          ctx.drawImage(image, 0, 0)
          const pixels = ctx.getImageData(0, 0, image.width, 1).data
          const rgb = (x: number) => [pixels[x * 4], pixels[x * 4 + 1], pixels[x * 4 + 2]]
          return {
            fill: Array.from({ length: image.width }, (_, x) => pixels[x * 4 + 2] - pixels[x * 4] > 80),
            past: [rgb(143), rgb(136)],
            rest: [rgb(200), rgb(79)],
          }
        }, frame.toString('base64'))
        const fill = sample.fill
        if (rtl) fill.reverse()
        expect(fill, JSON.stringify({ rtl, kit, value })).toEqual(
          Array.from({ length: 280 }, (_, i) => i < width),
        )
        if (kit && value === 50) {
          // One point past the Fill layer end stays neutral gray: the lens
          // shows the real track, not a fabricated blue tint halo.
          const [past, rest] = rtl ? [sample.past[1], sample.rest[1]] : [sample.past[0], sample.rest[0]]
          expect(
            Math.max(...past) - Math.min(...past),
            JSON.stringify({ rtl, past, rest }),
          ).toBeLessThanOrEqual(5)
          for (const [i, channel] of past.entries())
            expect(Math.abs(channel - rest[i]), JSON.stringify({ rtl, past, rest })).toBeLessThanOrEqual(6)
          // Glass volume along the column 6pt right of the thumb centre:
          // a soft neutral top inner band, a bright bottom interior and a
          // light blurred-outline shadow instead of a heavy filled one.
          const column = await page.screenshot({
            scale: 'css',
            clip: { x: box.x + 146, y: y - 20, width: 1, height: 49 },
          })
          const shades = await page.evaluate(async data => {
            const image = new Image()
            image.src = 'data:image/png;base64,' + data
            await image.decode()
            const canvas = document.createElement('canvas')
            canvas.width = image.width
            canvas.height = image.height
            const ctx = canvas.getContext('2d')!
            ctx.drawImage(image, 0, 0)
            return Array.from({ length: image.height }, (_, row) =>
              Array.from(ctx.getImageData(0, row, 1, 1).data.slice(0, 3)),
            )
          }, column.toString('base64'))
          const at = (dy: number) => shades[dy + 20]
          const neutral = (pixel: number[]) => Math.max(...pixel) - Math.min(...pixel) <= 5
          expect(shades.length).toBe(49)
          expect(neutral(at(-11)), JSON.stringify(at(-11))).toBe(true)
          expect(at(-11)[1]).toBeGreaterThanOrEqual(222)
          expect(at(-11)[1]).toBeLessThanOrEqual(242)
          expect(at(-17)[1] - at(-11)[1]).toBeGreaterThanOrEqual(6)
          expect(at(14)[1]).toBeGreaterThanOrEqual(250)
          expect(neutral(at(20)), JSON.stringify(at(20))).toBe(true)
          expect(at(20)[1]).toBeGreaterThanOrEqual(236)
          expect(at(25)[1]).toBeGreaterThanOrEqual(240)
        }
      }
    }
    await page.mouse.up()
    await page.evaluate(() => document.documentElement.removeAttribute('data-sl-kit-colors'))
  }
  await state.evaluate(s => s.draw(25, false, true, true))
  await expect(range).toBeDisabled()
  await expect(range).toHaveCSS('opacity', '0.5')
  await expect(row.locator('.sl-slider-symbol').first()).toHaveCSS('opacity', '0.5')
  await page.evaluate(() => (document.documentElement.dataset.slTheme = 'material3'))
  expect(await ticks()).toBe(0)
  await expect(range).toHaveAttribute('aria-label', 'Volume')
})

test('compact control groups preserve names, nested label preferences, hints and editable field focus', async ({
  page,
}) => {
  const state = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const main = document.querySelector('main')!
    main.style.padding = '0'
    const view = ui.createView<string>(main, () => {})
    const draw = (hidden?: boolean) =>
      view.update({
        kind: 'styled',
        style: { labelsHidden: hidden },
        body: {
          kind: 'section',
          title: '',
          children: [
            { kind: 'switch', label: 'Wi-Fi', checked: true, on: 'wifi' },
            {
              kind: 'styled',
              style: { labelsHidden: false },
              body: { kind: 'switch', label: 'Cellular', checked: false, on: 'data' },
            },
            { kind: 'toggle', label: 'Check', checked: false, on: 'check' },
            { kind: 'stepper', label: 'Quantity', value: 3, min: 1, max: 4, on: 'step' },
            { kind: 'progress', label: 'Sync', value: 6, total: 10 },
            { kind: 'activityIndicator', label: 'Loading' },
            { kind: 'datePicker', label: 'Day', mode: 'date', value: '2026-04-01', on: 'day' },
            {
              kind: 'formField',
              label: 'Name',
              value: 'Anna',
              hint: 'Public name',
              on: 'name',
              clearButton: 'Clear',
            },
            { kind: 'picker', label: 'Mode', value: 'auto', options: [['auto', 'Automatic']], on: 'mode' },
            { kind: 'colorPicker', label: 'Tint', value: 0x0088ff, on: 'tint' },
          ],
        },
      })
    draw(true)
    return { draw }
  }, './index.js')
  await expect(page.getByRole('switch', { name: 'Wi-Fi' })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: 'Check' })).toBeEnabled()
  await expect(page.getByRole('combobox', { name: 'Mode' })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Quantity' })).toHaveCSS('width', '92px')
  await expect(page.getByRole('progressbar', { name: 'Loading' })).toBeVisible()
  await expect(page.getByRole('progressbar', { name: 'Sync' })).toHaveCSS('height', '44px')
  await expect(page.getByLabel('Day')).toHaveValue('2026-04-01')
  await expect(page.locator('input[type=color]')).toHaveAccessibleName('Tint')
  const label = page.getByText('Wi-Fi', { exact: true })
  await expect(label).toHaveCSS('clip-path', 'inset(50%)')
  await expect(page.getByText('Cellular', { exact: true })).toHaveCSS('clip-path', 'none')
  const field = page.getByRole('textbox', { name: 'Name', exact: true })
  await field.focus()
  await expect(field).toHaveAccessibleDescription('Public name')
  await expect(page.getByText('Public name')).toBeVisible()
  await expect(field).toHaveCSS('height', '52px')
  const clear = page.getByRole('button', { name: 'Clear' })
  const center = async () =>
    [await field.boundingBox(), await clear.boundingBox()].map(box => box!.y + box!.height / 2)
  const a = await center()
  expect(a[0]).toBe(a[1])
  await state.evaluate(s => s.draw())
  await expect(label).toHaveCSS('clip-path', 'none')
  await expect(field).toBeFocused()
  await state.evaluate(s => s.draw(true))
  await clear.tap()
  await expect(field).toHaveValue('')
  await expect(field).toBeFocused()
})

test('sidebar search gives Clear and its custom action one trailing slot and never submits IME edits', async ({
  page,
}) => {
  const model = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const main = document.querySelector('main')!
    main.style.cssText = 'width:200px;padding:0'
    const events: UiEvent<string>[] = []
    const view = ui.createView<string>(main, e => events.push(e), { clearSearchLabel: 'Clear' })
    const draw = (name = 'Filters', disabled = false, value = '') =>
      view.update({
        kind: 'styled',
        style: { disabled },
        body: {
          kind: 'searchField',
          label: 'Search',
          value,
          on: 'query',
          submit: 'find',
          accessory: name ? [name, { icon: 'filter' }, name] : undefined,
        },
      })
    draw()
    return { draw, events: () => events.splice(0) }
  }, './index.js')
  const input = page.getByRole('searchbox', { name: 'Search' })
  const clear = page.getByRole('button', { name: 'Clear' })
  const filters = page.getByRole('button', { name: 'Filters' })
  const button = await filters.elementHandle()
  const original = await input.elementHandle()
  const symbol = filters.locator('.sl-icon')
  await expect(page.locator('.sl-search-field')).toHaveCSS('height', '44px')
  expect((await input.boundingBox())!.x).toBe(40)
  expect((await symbol.boundingBox())!.x).toBe(172)
  await expect(filters).toHaveCSS('width', '44px')
  await filters.tap()
  expect(await model.evaluate(x => x.events())).toEqual([{ action: 'Filters' }])
  await input.focus()
  await input.evaluate(el => {
    const i = el as HTMLInputElement
    i.dispatchEvent(new CompositionEvent('compositionstart'))
    i.value = '文'
    i.dispatchEvent(new InputEvent('input', { isComposing: true }))
    i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true }))
  })
  await expect(clear).toBeVisible()
  await expect(filters).toHaveCount(0)
  await button!.evaluate(n => (n as HTMLButtonElement).click())
  expect(await model.evaluate(x => x.events())).toEqual([])
  await input.evaluate(el => el.dispatchEvent(new CompositionEvent('compositionend')))
  expect(await model.evaluate(x => x.events())).toEqual([{ input: ['query', '文'] }])
  await clear.tap()
  await expect(input).toBeFocused()
  await expect(filters).toBeVisible()
  await model.evaluate(x => x.draw('Updated', true))
  await expect(page.getByRole('button', { name: 'Updated' })).toBeDisabled()
  await model.evaluate(x => x.draw('Updated'))
  await button!.press('Enter')
  expect(await model.evaluate(x => x.events())).toEqual([{ input: ['query', ''] }, { action: 'Updated' }])
  await model.evaluate(x => x.draw(''))
  await button!.evaluate(n => (n as HTMLButtonElement).click())
  await expect(page.getByRole('button')).toHaveCount(0)
  expect(await original!.evaluate(n => n.isConnected)).toBe(true)
  expect(await model.evaluate(x => x.events())).toEqual([])
})

test('color well paints four faces, announces its name and commits a selected black only once', async ({
  page,
}) => {
  const state = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const events: UiEvent<string>[] = []
    const view = ui.createView<string>(document.querySelector('main')!, e => events.push(e))
    const draw = (controlSize: ControlSize, value?: number, disabled = false) =>
      view.update({
        kind: 'styled',
        style: { controlSize, disabled },
        body: { kind: 'colorWell', label: 'Tint', value, on: controlSize },
      })
    draw('small')
    return { draw, events: () => events.splice(0) }
  }, './index.js')
  const well = page.locator('input[type=color]')
  await expect(page.locator('input')).toHaveCount(1)
  await expect(well).toHaveAccessibleName('Tint')
  const choose = (value: string) =>
    well.evaluate((el, value) => {
      const input = el as HTMLInputElement
      input.value = value
      input.dispatchEvent(new Event('input'))
      input.dispatchEvent(new Event('change'))
    }, value)
  const shape = () =>
    well.evaluate(el => {
      const c = getComputedStyle(el)
      const { width, height } = el.getBoundingClientRect()
      return [
        width,
        height,
        width - 2 * parseFloat(c.borderLeftWidth),
        c.backgroundImage.includes('conic-gradient'),
        c.backgroundImage.includes('radial-gradient'),
      ]
    })
  await well.focus()
  const original = await well.elementHandle()
  for (const size of ['small', 'large'] as const) {
    await state.evaluate((s, n) => s.draw(n), size)
    await expect(well).toHaveAttribute('data-sl-empty', '')
    const width = size === 'small' ? 28 : 36
    expect(await shape()).toEqual([44, 44, width, true, true])
    await choose('#000000')
    await choose('#000000')
    expect(await state.evaluate(s => s.events())).toEqual([{ input: [size, '#000000'] }])
    await state.evaluate((s, n) => s.draw(n, 0xaf52de), size)
    await expect(well).toHaveValue('#af52de')
    await expect(well).not.toHaveAttribute('data-sl-empty')
    expect(await shape()).toEqual([44, 44, width, true, false])
  }
  expect(await original!.evaluate(n => n === document.activeElement)).toBe(true)
  await state.evaluate(s => s.draw('small', 0, true))
  await expect(well).toBeDisabled()
  await choose('#0088ff')
  expect(await state.evaluate(s => s.events())).toEqual([])
})
test('compact popup button uses the native options and mirrored disclosure without a second label', async ({
  page,
}) => {
  const state = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const events: UiEvent<string>[] = []
    const view = ui.createView<string>(document.querySelector('main')!, e => events.push(e))
    const draw = (disabled = false, labelsHidden = true) =>
      view.update({
        kind: 'styled',
        style: { disabled, labelsHidden },
        body: {
          kind: 'picker',
          label: 'Mode',
          options: [
            ['one', 'Label'],
            ['two', 'Other'],
          ],
          value: 'one',
          on: 'mode',
        },
      })
    draw()
    return { draw, events: () => events }
  }, './index.js')
  const popup = page.getByRole('combobox', { name: 'Mode' })
  await expect(popup).toHaveCSS('height', '44px')
  await expect(popup).toHaveCSS('font-size', '18px')
  await expect(popup).toHaveCSS('padding-inline-end', '17px')
  await popup.selectOption('two')
  expect(await state.evaluate(s => s.events())).toEqual([{ input: ['mode', 'two'] }])
  await page.evaluate(() => (document.documentElement.dir = 'rtl'))
  await state.evaluate(s => s.draw(true))
  await expect(popup).toBeDisabled()
  await expect(popup).toHaveCSS('color', 'rgba(60, 60, 67, 0.3)')
  expect(await popup.evaluate(el => getComputedStyle(el.parentElement!, '::before').left)).toBe('3px')
  await state.evaluate(s => s.draw(false, false))
  await expect(page.getByText('Mode', { exact: true })).toHaveCSS('clip-path', 'none')
})

test('a control can itself be the theme root and switch presets without losing edits or focus', async ({
  page,
}) => {
  const state = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const main = document.querySelector('main')!
    const root = document.documentElement
    let text = 'Name'
    const view = ui.createView<string>(main, event => {
      if ('input' in event) text = event.input[1]
    })
    const draw = (name?: string) => {
      root.dataset.slTheme = name === 'hig' ? 'material3' : 'hig'
      const theme = name ? { name } : undefined
      function controls(direct: boolean): View<string> {
        function apply(
          body: Extract<View<string>, { kind: 'styled' }>['body'],
          style: import('@sloy/ui').ViewStyle = {},
        ): View<string> {
          return { kind: 'styled', style: { ...style, theme: direct ? theme : undefined }, body }
        }
        return {
          kind: 'styled',
          style: { theme: direct ? undefined : theme },
          body: {
            kind: 'column',
            children: [
              apply(
                { kind: 'button', text: 'Play', on: 'play' },
                { controlSize: 'small', buttonStyle: 'prominent' },
              ),
              apply({ kind: 'switch', label: 'Sync', checked: true, on: 'sync' }),
              apply({ kind: 'field', label: 'Name', value: text, on: 'name' }),
              apply(
                { kind: 'slider', label: 'Volume', min: 0, max: 100, value: 50, on: 'volume' },
                { labelsHidden: true },
              ),
              apply({ kind: 'colorWell', label: 'Color', value: 0xaf52de, on: 'color' }),
              apply({
                kind: 'segmented',
                label: 'Period',
                value: 'a',
                options: [
                  ['a', 'All'],
                  ['b', 'Day'],
                ],
                on: 'period',
              }),
            ],
          },
        }
      }
      view.update({ kind: 'row', children: [controls(true), controls(false)] })
    }
    draw('hig')
    const shapes = () =>
      Array.from(main.querySelectorAll('.sl-column'), col =>
        Array.from(
          col.querySelectorAll(
            '.sl-button,.sl-switch input, input.sl-field,.sl-slider,.sl-color-well,.sl-segmented',
          ),
          el => {
            const s = getComputedStyle(el)
            return [s.height, s.borderTopWidth, s.backgroundColor, s.fontSize, s.paddingBlockStart]
          },
        ),
      )
    return { draw, shapes }
  }, './index.js')
  const field = page.getByRole('textbox', { name: 'Name' }).first()
  const groupedField = page.getByRole('textbox', { name: 'Name' }).last()
  const original = await field.elementHandle()
  await field.fill('Встреча')
  await field.evaluate(el => (el as HTMLInputElement).setSelectionRange(1, 4))
  for (const name of ['hig', 'material3', undefined]) {
    await state.evaluate((s, n) => s.draw(n), name)
    const [direct, group] = await state.evaluate(s => s.shapes())
    expect(direct).toHaveLength(6)
    expect(direct[1][0]).toBe(name === 'material3' ? '32px' : '28px')
    if (name !== 'material3') expect(direct[3][0]).toBe('52px')
    await expect(field).toHaveValue('Встреча')
    expect(await original!.evaluate(n => n === document.activeElement)).toBe(true)
    expect(
      await field.evaluate(el => [
        (el as HTMLInputElement).selectionStart,
        (el as HTMLInputElement).selectionEnd,
      ]),
    ).toEqual([1, 4])
    // Compare like states. Material thickens the focused stroke inwards,
    // keeping the outer height and the position of the text unchanged.
    await groupedField.focus()
    const [resting, focused] = await state.evaluate(s => s.shapes())
    expect(direct).toEqual(focused)
    expect(group).toEqual(resting)
    expect(direct[2][0]).toEqual(group[2][0])
    if (name === 'material3') {
      expect([direct[2][1], group[2][1]]).toEqual(['3px', '1px'])
      for (const row of [direct[2], group[2]]) expect(parseFloat(row[1]) + parseFloat(row[4])).toBe(16)
    }
    await field.focus()
  }
  await expect(page.locator('main [data-sl-theme]')).toHaveCount(0)
})

test('HIG section styles keep one heading and keep grouped destructive actions on the row background', async ({
  page,
}) => {
  const model = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const main = document.querySelector('main')!
    main.style.cssText = 'padding:0;width:300px'
    const theme = ui.createThemeScope(document.documentElement)
    theme.update({ name: 'hig', kitColors: true })
    const view = ui.createView<string>(main, () => {})
    const draw = (headerStyle?: import('@sloy/ui').SectionHeaderStyle, extra = false) =>
      view.update({
        kind: 'section',
        title: 'Header',
        headerStyle,
        footer: 'Footer text',
        supertitle: extra ? 'Photos' : undefined,
        subtitle: extra ? 'Albums' : undefined,
        children: [
          { kind: 'button', text: 'Action', on: 'open' },
          {
            kind: 'styled',
            style: { buttonRole: 'destructive' },
            body: { kind: 'button', text: 'Remove', on: 'delete' },
          },
          {
            kind: 'styled',
            style: { buttonRole: 'destructive', disabled: true },
            body: { kind: 'button', text: 'Disabled', on: 'none' },
          },
        ],
      })
    draw()
    return { draw }
  }, './index.js')
  const h = page.getByRole('heading', { name: 'Header', exact: true })
  const original = await h.elementHandle()
  const action = page.getByRole('button', { name: 'Action' })
  await expect(h).toHaveCSS('height', '39px')
  await action.focus()
  for (const [style, height] of [
    ['nested', 42],
    ['prominent', 45],
    ['extraProminent', 48],
  ] as const) {
    await model.evaluate((s, v) => s.draw(v), style)
    await expect(h).toHaveCSS('height', String(height) + 'px')
    await expect(action).toBeFocused()
  }
  await model.evaluate(s => s.draw('extraProminent', true))
  await expect(h).toHaveAccessibleName('Header')
  await expect(page.locator('.sl-section-header')).toHaveCSS('height', '90px')
  await expect(page.locator('.sl-section-footer')).toHaveCSS('height', '32px')
  await expect(page.getByRole('button')).toHaveCount(3)
  for (const [label, color] of [
    ['Action', 'rgb(0, 136, 255)'],
    ['Remove', 'rgb(255, 56, 60)'],
    ['Disabled', 'rgb(174, 174, 178)'],
  ]) {
    const button = page.getByRole('button', { name: label })
    await expect(button).toHaveCSS('color', color)
    await expect(button).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await expect(button).toHaveCSS('height', '52px')
  }
  await model.evaluate(s => s.draw())
  await expect(page.locator('.sl-section-header')).toHaveCount(0)
  expect(await original!.evaluate(n => n.isConnected)).toBe(true)
  await expect(action).toBeFocused()
})

test('native date and time keep their local values inside scalable 34px faces', async ({ page }) => {
  const state = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const events: UiEvent<string>[] = []
    const view = ui.createView<string>(document.querySelector('main')!, e => events.push(e))
    const draw = (lang: string, large = false) => {
      document.documentElement.lang = lang
      document.documentElement.style.fontSize = large ? '24px' : '16px'
      view.update({
        kind: 'styled',
        style: { labelsHidden: true },
        body: {
          kind: 'column',
          children: [
            {
              kind: 'datePicker',
              mode: 'date',
              label: 'Date',
              value: '2026-04-01',
              min: '2025-01-01',
              max: '2028-01-01',
              on: 'date',
            },
            { kind: 'datePicker', mode: 'time', label: 'Time', value: '09:41', on: 'time' },
            {
              kind: 'datePicker',
              mode: 'datetime-local',
              label: 'Start',
              value: '2026-04-01T09:41',
              on: 'start',
            },
          ],
        },
      })
    }
    draw('en-US')
    return { draw, events: () => events }
  }, './index.js')
  const faces = () =>
    page.locator('.sl-date-picker input').evaluateAll(inputs =>
      inputs.map(n => {
        const c = getComputedStyle(n)
        const { height } = n.getBoundingClientRect()
        return [height, height - parseFloat(c.borderTopWidth) - parseFloat(c.borderBottomWidth)]
      }),
    )
  const previews = page.locator('sloy-date-field > span')
  await expect(previews).toHaveText(['Apr 1, 2026', '9:41 AM', ''])
  await expect(previews.first()).toHaveAttribute('aria-hidden', 'true')
  await expect(previews.first()).toHaveCSS('padding', '6px 11px')
  await expect(previews.first()).toHaveCSS('font-size', '17px')
  await expect(previews.first()).toHaveCSS('line-height', '22px')
  // The localized value keeps the font's own word spacing. The engine lays
  // out the same glyphs with no author letter or word spacing, and both
  // faces must be exactly that wide, whatever words the locale produces.
  for (const widths of await previews.evaluateAll(nodes =>
    nodes.slice(0, 2).map(node => {
      const css = getComputedStyle(node)
      const range = document.createRange()
      range.selectNodeContents(node)
      const reference = document.createElement('span')
      reference.textContent = node.textContent
      reference.style.cssText = `position:absolute;visibility:hidden;white-space:pre;font-family:${css.fontFamily};font-size:${css.fontSize};font-weight:${css.fontWeight};font-style:${css.fontStyle};font-kerning:${css.fontKerning};font-optical-sizing:${css.fontOpticalSizing};letter-spacing:normal;word-spacing:normal`
      // Outside the field, so that the face rule does not pad the reference.
      document.body.append(reference)
      const natural = reference.getBoundingClientRect().width
      reference.remove()
      return [range.getBoundingClientRect().width, natural]
    }),
  ))
    expect(Math.abs(widths[0] - widths[1])).toBeLessThan(0.02)
  await expect(page.getByLabel('Start')).toHaveCSS('opacity', '1')
  const date = page.getByLabel('Date', { exact: true })
  const time = page.getByLabel('Time', { exact: true })
  await expect(date).toHaveAccessibleName('Date')
  await expect(time).toHaveAccessibleName('Time')
  for (const field of [date, time]) {
    expect(
      await field.evaluate(el => {
        const { x, y, width, height } = el.getBoundingClientRect()
        return [2, height / 2, height - 2].every(
          dy => document.elementFromPoint(x + width / 2, y + dy) === el,
        )
      }),
    ).toBe(true)
  }
  const initial = (await date.boundingBox())!
  await page.touchscreen.tap(initial.x + initial.width / 2, initial.y + 2)
  await expect(date).toBeFocused()
  // The picker can open out of process. Its :open state is not guaranteed
  // to reflect the request in the first frame after the tap.
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
  await expect(previews.first()).toBeVisible()
  expect((await date.boundingBox())!.width).toBe(initial.width)
  await page.keyboard.press('Escape')
  await time.focus()
  await expect(previews.first()).toBeVisible()
  await expect(previews.nth(1)).toBeHidden()
  await expect(time).toHaveCSS('opacity', '1')
  await date.focus()
  await expect(previews.first()).toBeHidden()
  await expect(date).toHaveCSS('opacity', '1')
  await page.locator('main').evaluate(el => {
    el.setAttribute('tabindex', '-1')
    el.focus()
  })
  for (const locale of ['en-US', 'ru-RU', 'de-DE']) {
    await state.evaluate((s, locale) => s.draw(locale), locale)
    expect(await faces()).toEqual([
      [44, 34],
      [44, 34],
      [44, 34],
    ])
    await expect(page.getByLabel('Start')).toHaveValue('2026-04-01T09:41')
    await expect(page.getByLabel('Date')).toHaveAttribute('min', '2025-01-01')
  }
  await state.evaluate(s => s.draw('ru-RU', true))
  expect(await faces()).toEqual([
    [55, 45],
    [55, 45],
    [55, 45],
  ])
  expect((await date.boundingBox())!.width).toBeGreaterThan(initial.width)
  await expect(previews.nth(1)).toHaveText('09:41')
  await time.focus()
  await expect(previews.nth(1)).toBeHidden()
  await expect(time).toHaveCSS('opacity', '1')
  await time.fill('23:49')
  await date.focus()
  await expect(previews.nth(1)).toBeVisible()
  await expect(previews.nth(1)).toHaveText('23:49')
  expect(await state.evaluate(s => s.events())).toEqual([{ input: ['time', '23:49'] }])
})

test('compact date fields follow their nearest language and preserve the native editor across updates', async ({
  page,
}) => {
  const state = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const main = document.querySelector('main')!
    document.documentElement.lang = 'ru-RU'
    main.lang = 'en-US'
    main.tabIndex = -1
    const events: UiEvent<string>[] = []
    const view = ui.createView<string>(main, event => events.push(event))
    const draw = (value: string, disabled = false, on = 'day') =>
      view.update({
        kind: 'styled',
        style: { labelsHidden: true, disabled },
        body: {
          kind: 'datePicker',
          label: 'Day',
          mode: 'date',
          value,
          min: '2024-02-29',
          max: '2026-12-31',
          on,
        },
      })
    draw('2024-02-29')
    return { draw, events }
  }, './index.js')
  const input = page.getByLabel('Day')
  const original = (await input.elementHandle())!
  const preview = page.locator('sloy-date-field > span')
  await expect(preview).toHaveText('Feb 29, 2024')
  await page.locator('main').evaluate(n => {
    n.setAttribute('lang', 'en-GB')
    n.setAttribute('dir', 'rtl')
  })
  await expect(preview).toHaveText('29 Feb 2024')
  await page.locator('main').evaluate(n => n.removeAttribute('lang'))
  await expect(preview).toHaveText(/29 февр?\.? 2024/)
  await page.evaluate(() => (document.documentElement.lang = 'en-US'))
  await expect(preview).toHaveText('Feb 29, 2024')
  await input.focus()
  await state.evaluate(s => s.draw('2024-02-29', false, 'new'))
  expect(await original.evaluate(n => n === document.activeElement)).toBe(true)
  await input.fill('2026-12-31')
  await page.locator('main').focus()
  await expect(preview).toBeVisible()
  await expect(preview).toHaveText('Dec 31, 2026')
  expect(await state.evaluate(s => s.events)).toEqual([{ input: ['new', '2026-12-31'] }])
  await state.evaluate(s => s.draw('2024-02-28'))
  expect(await input.evaluate((n: HTMLInputElement) => n.validity.rangeUnderflow)).toBe(true)
  await expect(input).toHaveCSS('opacity', '1')
  await expect(input).toHaveCSS('outline-style', 'solid')
  await state.evaluate(s => s.draw(''))
  await expect(input).toHaveValue('')
  await expect(preview).toBeHidden()
  await state.evaluate(s => s.draw('2026-04-01', true))
  await expect(input).toBeDisabled()
  await expect(preview).toHaveText('Apr 1, 2026')
  const disabled = (await input.boundingBox())!
  await page.touchscreen.tap(disabled.x + disabled.width / 2, disabled.y + disabled.height / 2)
  await expect(input).not.toBeFocused()
  await state.evaluate(s => s.draw('2026-04-01'))
  await input.focus()
  await expect(input).toHaveCSS('opacity', '1')
  await expect(preview).toBeHidden()
  await page.locator('main').focus()
  await page.evaluate(() => (document.documentElement.dataset.slTheme = 'material3'))
  await expect(input).toHaveCSS('height', '48px')
  await expect(input).toHaveCSS('opacity', '1')
  await expect(preview).toBeHidden()
  await page.evaluate(() => (document.documentElement.dataset.slTheme = 'hig'))
  await expect(preview).toBeVisible()
  expect(await original.evaluate(n => n.isConnected)).toBe(true)
})

test('compact date fields leave room for keyboard editing and adjacent actions in a narrow row', async ({
  page,
}) => {
  const state = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const main = document.querySelector('main')!
    main.style.cssText = 'width:272px;padding:0'
    main.lang = 'en-US'
    main.tabIndex = -1
    const events: UiEvent<string>[] = []
    const view = ui.createView<string>(main, event => events.push(event))
    const draw = (empty = false, wrap?: boolean) =>
      view.update({
        kind: 'styled',
        style: { labelsHidden: true, layout: { gap: 6, wrap } },
        body: {
          kind: 'row',
          children: [
            {
              kind: 'datePicker',
              mode: 'date',
              label: 'Date',
              value: empty ? '' : '2026-09-30',
              on: 'day',
            },
            { kind: 'datePicker', mode: 'time', label: 'Time', value: empty ? '' : '23:59', on: 'time' },
            { kind: 'button', text: 'Next', on: 'next' },
          ],
        },
      })
    draw()
    main.focus()
    return { draw, events }
  }, './index.js')
  const row = page.locator('.sl-row')
  const date = page.getByLabel('Date')
  const next = page.getByRole('button', { name: 'Next' })
  await page.keyboard.press('Tab')
  await expect(date).toBeFocused()
  await expect(date).toHaveCSS('opacity', '1')
  await expect(page.locator('sloy-date-field > span').first()).toBeHidden()
  for (const empty of [false, true]) {
    if (empty) {
      await page.evaluate(() => (document.documentElement.style.fontSize = '24px'))
      await state.evaluate(s => s.draw(true))
    }
    const bounds = (await row.boundingBox())!
    for (const item of [date, page.getByLabel('Time'), next]) {
      const { x, width, height } = (await item.boundingBox())!
      expect(x).toBeGreaterThanOrEqual(bounds.x)
      expect(x + width).toBeLessThanOrEqual(bounds.x + bounds.width)
      expect(height).toBeGreaterThanOrEqual(44)
    }
    expect((await next.boundingBox())!.y).toBeGreaterThan((await date.boundingBox())!.y)
  }
  await next.tap()
  expect(await state.evaluate(s => s.events)).toEqual([{ action: 'next' }])
  await state.evaluate(s => s.draw(false, false))
  await expect(row).toHaveCSS('flex-wrap', 'nowrap')
})

test('a direct tap in a grouped text field keeps the insertion caret while keyboard focus has a ring', async ({
  page,
}) => {
  await page.evaluate(async entry => {
    const ui: UI = await import(entry)
    const view = ui.createView<string>(document.querySelector('main')!, () => {})
    view.update({
      kind: 'section',
      title: '',
      children: [
        {
          kind: 'styled',
          style: { labelsHidden: true },
          body: { kind: 'formField', label: 'Name', value: 'Value', on: 'name', clearButton: 'Clear' },
        },
        { kind: 'formField', label: 'Next', value: '', on: 'next' },
      ],
    })
  }, './index.js')
  const input = page.getByRole('textbox', { name: 'Name' })
  const clear = page.getByRole('button', { name: 'Clear' })
  await input.tap()
  await expect(input).toBeFocused()
  await expect(input).toHaveCSS('outline-style', 'none')
  await expect(clear).toHaveCSS('width', '44px')
  const glyph = await clear.locator('span').boundingBox(),
    field = await input.boundingBox()
  expect(field!.x + field!.width - glyph!.x - glyph!.width / 2).toBe(10)
  // WebKit can skip buttons when full keyboard access is disabled.
  const next = page.getByRole('textbox', { name: 'Next' })
  await next.focus()
  await next.press('Shift+Tab')
  if (await clear.evaluate(el => el === document.activeElement)) await clear.press('Shift+Tab')
  await expect(input).toBeFocused()
  await expect(input).toHaveCSS('outline-style', 'solid')
})

async function mountPaintedSwitch(page: Page) {
  const state = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const view = ui.createView<string>(document.querySelector('main')!, () => {})
    const draw = (checked: boolean) => view.update({ kind: 'switch', label: 'Wi-Fi', checked, on: 'wifi' })
    draw(true)
    return { draw }
  }, './index.js')
  // Paint the whole knob solid red so its real drawn bounds can be scanned;
  // computed margins for ::before differ between engines in RTL.
  await page.addStyleTag({
    content:
      '.sl-switch input::before { background: rgb(255 0 0) !important; box-shadow: none !important }',
  })
  return { state, toggle: page.getByRole('switch') }
}

async function paintedRedKnob(page: Page, toggle: Locator) {
  const box = (await toggle.boundingBox())!
  const pad = 16
  const clip = {
    x: Math.floor(box.x - pad),
    y: Math.floor(box.y - pad),
    width: Math.ceil(box.width + pad * 2),
    height: Math.ceil(box.height + pad * 2),
  }
  const frame = await page.screenshot({ clip, scale: 'css', animations: 'disabled' })
  return page.evaluate(
    async ({ data, clip }) => {
      const image = new Image()
      image.src = 'data:image/png;base64,' + data
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.width
      canvas.height = image.height
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(image, 0, 0)
      const pixels = ctx.getImageData(0, 0, image.width, image.height)
      let left = Infinity,
        right = -Infinity,
        top = Infinity,
        bottom = -Infinity
      for (let y = 0; y < image.height; y++)
        for (let x = 0; x < image.width; x++) {
          const i = 4 * (y * image.width + x)
          if (pixels.data[i] > 200 && pixels.data[i + 1] < 80 && pixels.data[i + 2] < 80) {
            left = Math.min(left, x)
            right = Math.max(right, x)
            top = Math.min(top, y)
            bottom = Math.max(bottom, y)
          }
        }
      if (!Number.isFinite(left)) return null
      return {
        width: right - left + 1,
        height: bottom - top + 1,
        centerX: clip.x + (left + right + 1) / 2,
        centerY: clip.y + (top + bottom + 1) / 2,
      }
    },
    { data: frame.toString('base64'), clip },
  )
}

async function settleFrame(page: Page) {
  await page.evaluate(
    () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  )
}

test('pressed HIG switch grows around its painted centre in both directions', async ({ page }) => {
  const { state, toggle } = await mountPaintedSwitch(page)
  for (const dir of ['ltr', 'rtl'] as const) {
    await page.evaluate(dir => (document.documentElement.dir = dir), dir)
    for (const checked of [true, false]) {
      await state.evaluate((s, checked) => s.draw(checked), checked)
      await settleFrame(page)
      const rest = await paintedRedKnob(page, toggle)
      expect(rest).toMatchObject({ width: 38, height: 24 })
      const box = (await toggle.boundingBox())!
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      await page.mouse.down()
      const pressed = await paintedRedKnob(page, toggle)
      await page.mouse.up()
      expect(pressed).toMatchObject({ width: 58, height: 38 })
      expect(Math.abs(pressed!.centerX - rest!.centerX)).toBeLessThanOrEqual(0.5)
      expect(Math.abs(pressed!.centerY - rest!.centerY)).toBeLessThanOrEqual(0.5)
    }
  }
})

test.describe('desktop HIG switch', () => {
  test.use({
    viewport: { width: 1024, height: 768 },
    screen: { width: 1024, height: 768 },
    hasTouch: false,
    isMobile: false,
  })

  test('pressed HIG switch keeps its compact face and centre on fine pointers', async ({ page }) => {
    const { state, toggle } = await mountPaintedSwitch(page)
    await expect(toggle).toHaveCSS('width', '54px')
    await expect(toggle).toHaveCSS('height', '24px')
    for (const dir of ['ltr', 'rtl'] as const) {
      await page.evaluate(dir => (document.documentElement.dir = dir), dir)
      for (const checked of [true, false]) {
        await state.evaluate((s, checked) => s.draw(checked), checked)
        await settleFrame(page)
        const rest = await paintedRedKnob(page, toggle)
        expect(rest).toMatchObject({ width: 32, height: 20 })
        const box = (await toggle.boundingBox())!
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
        await page.mouse.down()
        const pressed = await paintedRedKnob(page, toggle)
        await page.mouse.up()
        expect(pressed).not.toBeNull()
        expect(Math.abs(pressed!.width - (32 * 58) / 38)).toBeLessThanOrEqual(1)
        expect(Math.abs(pressed!.height - (20 * 38) / 24)).toBeLessThanOrEqual(1)
        expect(Math.abs(pressed!.centerX - rest!.centerX)).toBeLessThanOrEqual(0.5)
        expect(Math.abs(pressed!.centerY - rest!.centerY)).toBeLessThanOrEqual(0.5)
      }
    }
  })
})

import type { Page } from '@playwright/test'
import { test, expect, phone, openRuntime } from './ui-fixtures'
import type { View, UiEvent, Glass } from '@sloy/ui'

type UI = typeof import('@sloy/ui')
type Shaders = typeof import('@sloy/ui/shaders')

test.use({ ...phone, deviceScaleFactor: 3, reducedMotion: 'no-preference' })
test.beforeEach(openRuntime)
test.beforeEach(async ({ page }) => {
  await page.addStyleTag({ url: './themes.css' })
  await page.evaluate(() => {
    document.body.dataset.slTheme = 'hig'
  })
})

async function requireWebGL(page: Page) {
  const supported = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2')
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
    return !!gl
  })
  test.skip(!supported, 'WebGL2 is disabled in this browser')
}

test('glass stays live HTML before loading shaders, on WebGL failure and when toggling material', async ({
  page,
}) => {
  const model = await page.evaluateHandle(async () => {
    const entry = './index.js'
    let attempts = 0
    HTMLCanvasElement.prototype.getContext = () => {
      attempts++
      throw new Error('WebGL blocked')
    }
    const ui: UI = await import(entry)
    const sent: UiEvent<string>[] = []
    const view = ui.createView<string>(document.querySelector('main')!, event => sent.push(event))
    const update = (material?: Glass) => {
      const glass = (body: View<string>): View<string> => ({ kind: 'glass', material, body })
      view.update({
        kind: 'column',
        children: [
          glass({ kind: 'field', label: 'Название', value: 'Письмо', on: 'name', submit: 'confirm' }),
          glass({ kind: 'button', text: 'Готово', on: 'save' }),
          glass({
            kind: 'styled',
            style: { buttonStyle: 'prominent' },
            body: { kind: 'button', text: 'Открыть', on: 'open' },
          }),
        ],
      })
    }
    update({ tint: 'accent', interactive: true, radius: 24 })
    const enable = async () => {
      const file = './shaders.js'
      const shaders: Shaders = await import(file)
      return shaders.enableLiquidGlass()
    }
    return { update, sent: () => sent, enable, attempts: () => attempts }
  })
  const button = page.getByRole('button', { name: 'Готово' })
  const field = page.getByRole('textbox')
  await expect(button).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(page.getByRole('button', { name: 'Открыть' })).not.toHaveCSS(
    'background-color',
    'rgba(0, 0, 0, 0)',
  )
  await expect(page.locator('sloy-glass[aria-hidden=true]')).toHaveCount(3)
  await expect(page.locator('sloy-glass').first()).toHaveCSS('pointer-events', 'none')
  expect(await model.evaluate(m => m.attempts())).toBe(0)
  expect(await page.evaluate(() => !!customElements.get('sloy-glass'))).toBe(false)
  await field.focus()
  const original = await field.evaluateHandle((input: HTMLInputElement) => {
    input.setSelectionRange(2, 5)
    return input
  })
  const renderer = await model.evaluateHandle(m => m.enable())
  await expect.poll(() => model.evaluate(m => m.attempts())).toBe(1)
  await model.evaluate(m => m.update())
  await expect(page.locator('sloy-glass[hidden]')).toHaveCount(3)
  await expect(button).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await model.evaluate(m => m.update({ clear: true, radius: 30 }))
  await expect(field).toBeFocused()
  expect(
    await original.evaluate(el => [el === document.activeElement, el.selectionStart, el.selectionEnd]),
  ).toEqual([true, 2, 5])
  await field.press('Enter')
  await button.tap()
  expect(await model.evaluate(m => m.sent())).toEqual([{ action: 'confirm' }, { action: 'save' }])
  await expect(page.locator('canvas')).toHaveCount(0)
  expect(await model.evaluate(m => m.attempts())).toBe(1)
  await renderer.evaluate(r => r.dispose())
})

test('an optical edge bends a local image while the center, real label and focus stay put', async ({
  page,
}) => {
  await requireWebGL(page)
  const model = await page.evaluateHandle(async () => {
    const entry = './index.js',
      file = './shaders.js'
    const ui: UI = await import(entry)
    const shaders: Shaders = await import(file)
    const sent: UiEvent<string>[] = []
    const view = ui.createView<string>(document.querySelector('main')!, e => sent.push(e))
    const make = (color: string) =>
      'data:image/svg+xml,' +
      encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="140"><rect width="300" height="140" fill="' +
          color +
          '"/><rect width="300" height="46" fill="#ff231c"/></svg>',
      )
    const update = (
      refraction: number,
      color = '#1b4aff',
      radius = 32,
      prominent = false,
      disabled = false,
    ) => {
      view.update({
        kind: 'styled',
        style: { layout: { width: 300 } },
        body: {
          kind: 'overlay',
          anchor: 'center',
          body: { kind: 'image', source: make(color), fit: 'cover', height: 140, alt: 'Обложка' },
          layer: {
            kind: 'styled',
            style: { layout: { width: 180, height: 64 } },
            body: {
              kind: 'glass',
              material: {
                refraction,
                clear: !prominent,
                prominent,
                radius,
                tint: 'accent',
                interactive: true,
              },
              body: {
                kind: 'styled',
                style: { disabled },
                body: { kind: 'button', text: 'Ответить', on: 'reply' },
              },
            },
          },
        },
      })
    }
    update(0)
    const host = shaders.enableLiquidGlass()
    const sample = (y: number) => {
      // Only the functional test reads pixels. The renderer never reads the page.
      const canvas = document.querySelector('sloy-glass canvas') as HTMLCanvasElement
      const ctx = canvas.getContext('2d')!
      return Array.from(
        ctx.getImageData(Math.floor(canvas.width / 2), Math.floor((y * canvas.height) / 64), 1, 1).data,
      )
    }
    return { update, sample, sent: () => sent, dispose: () => host.dispose() }
  })
  const lens = page.locator('sloy-glass')
  const reply = page.getByRole('button', { name: 'Ответить' })
  await expect(lens).toHaveAttribute('data-sampled', '')
  // The coating and its pseudo-elements must stay behind the entire label.
  await expect(lens).toHaveCSS('z-index', '0')
  await expect(lens).toHaveCSS('backdrop-filter', 'none')
  await expect(reply).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  const original = await reply.boundingBox()
  const edge = await model.evaluate(m => m.sample(2))
  const center = await model.evaluate(m => m.sample(32))
  expect(edge[0]).toBeGreaterThan(edge[2] + 90)
  expect(center[2]).toBeGreaterThan(220)
  await reply.focus()
  await model.evaluate(m => m.update(100))
  await expect.poll(() => model.evaluate(m => m.sample(2)[2])).toBeGreaterThan(185)
  expect(await model.evaluate(m => m.sample(32))).toEqual(center)
  await expect(reply).toBeFocused()
  expect(await reply.boundingBox()).toEqual(original)
  await model.evaluate(m => m.update(85, '#05ea78', 12))
  await expect(lens).toHaveCSS('border-top-left-radius', '12px')
  await expect.poll(() => model.evaluate(m => m.sample(32)[1])).toBeGreaterThan(210)
  // Changing only the disabled state swaps the opaque backing for
  // translucent glass. The active lens must re-evaluate its image source.
  await model.evaluate(m => m.update(70, '#05ea78', 12, true))
  await expect(lens).not.toHaveAttribute('data-sampled', '')
  await expect.poll(() => model.evaluate(m => m.sample(32)[3])).toBe(0)
  await model.evaluate(m => m.update(70, '#05ea78', 12, true, true))
  await expect(lens).toHaveAttribute('data-sampled', '')
  await expect(reply).toBeDisabled()
  await model.evaluate(m => m.update(70, '#05ea78', 12, true))
  await expect(lens).not.toHaveAttribute('data-sampled', '')
  await expect(reply).toBeEnabled()
  await reply.tap()
  expect(await model.evaluate(m => m.sent())).toEqual([{ action: 'reply' }])
  await model.evaluate(m => m.dispose())
  await expect(lens).not.toHaveAttribute('data-ready', '')
  await expect(lens.locator('canvas')).toHaveCount(0)
})
test('one context serves visible lenses, idles and releases resources across motion, modal and page changes', async ({
  page,
}) => {
  await requireWebGL(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const model = await page.evaluateHandle(async () => {
    const entry = './index.js',
      file = './shaders.js'
    const ui: UI = await import(entry)
    const shaders: Shaders = await import(file)
    const main = document.querySelector('main')!
    const view = ui.createView<string>(main, () => {})
    const connection = Object.assign(new EventTarget(), { saveData: false })
    Object.defineProperty(navigator, 'connection', { value: connection, configurable: true })
    const original = HTMLCanvasElement.prototype.getContext
    const contexts: WebGL2RenderingContext[] = []
    let draws = 0
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
      const ctx = Reflect.apply(original, this, args)
      if (ctx instanceof WebGL2RenderingContext) {
        contexts.push(ctx)
        const draw = ctx.drawArrays.bind(ctx)
        ctx.drawArrays = (...args) => {
          draws++
          draw(...args)
        }
      }
      return ctx
    } as typeof original
    const glass = (text: string): View<string> => ({
      kind: 'glass',
      material: { interactive: true },
      body: { kind: 'button', text, on: text },
    })
    const enable = () => shaders.enableLiquidGlass({ maxPixels: 9000, maxSurfaces: 2 })
    let host = enable()
    view.update({ kind: 'column', children: [glass('Первый'), glass('Второй'), glass('Третий')] })
    const modal = document.createElement('dialog')
    document.body.append(modal)
    const tick = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
    const idle = async () => {
      await tick()
      await tick()
      const before = draws
      for (let i = 0; i < 4; i++) await tick()
      return before === draws
    }
    return {
      count: () => contexts.length,
      idle,
      draws: () => draws,
      save: (value: boolean) => {
        connection.saveData = value
        connection.dispatchEvent(new Event('change'))
      },
      modal: (value: boolean) => (value ? modal.showModal() : modal.close()),
      show: (value: boolean) => window.dispatchEvent(new Event(value ? 'pageshow' : 'pagehide')),
      inert: (value: boolean) => {
        main.inert = value
      },
      detach: () => {
        view.dispose()
        main.replaceChildren()
      },
      dispose: () => host.dispose(),
      start: () => {
        host = enable()
      },
      loss: () => contexts[0].getExtension('WEBGL_lose_context'),
      size: () => contexts[0].canvas.width * contexts[0].canvas.height,
    }
  })
  const canvases = page.locator('sloy-glass > canvas')
  const first = page.locator('.sl-glass').first()
  await expect(page.getByRole('button')).toHaveCount(3)
  expect(await model.evaluate(m => m.idle())).toBe(true)
  expect(await model.evaluate(m => m.count())).toBe(0)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect(canvases).toHaveCount(2)
  await expect(page.locator('.sl-glass').last().locator('canvas')).toHaveCount(0)
  expect(await model.evaluate(m => m.count())).toBe(1)
  expect(await model.evaluate(m => m.size())).toBeLessThanOrEqual(9000)
  expect(
    await canvases.evaluateAll((nodes: HTMLCanvasElement[]) =>
      nodes.reduce((n, c) => n + c.width * c.height, 0),
    ),
  ).toBeLessThanOrEqual(9000)
  await expect.poll(() => model.evaluate(m => m.idle())).toBe(true)
  const before = await model.evaluate(m => m.draws())
  await first
    .getByRole('button')
    .dispatchEvent('pointerdown', { pointerType: 'touch', isPrimary: true, clientX: 24, clientY: 15 })
  await expect.poll(() => model.evaluate(m => m.draws())).toBeGreaterThan(before)
  await first.getByRole('button').dispatchEvent('pointercancel', { pointerType: 'touch', isPrimary: true })
  await expect.poll(() => model.evaluate(m => m.idle())).toBe(true)
  await first.evaluate(el => el.setAttribute('hidden', ''))
  await expect(page.locator('.sl-glass').last().locator('canvas')).toBeVisible()
  await expect(canvases).toHaveCount(2)
  for (const key of ['modal', 'inert', 'save'] as const) {
    await model.evaluate((m, k) => m[k](true), key)
    await expect(canvases).toHaveCount(0)
    await model.evaluate((m, k) => m[k](false), key)
    await expect(canvases).toHaveCount(2)
  }
  await model.evaluate(m => m.show(false))
  await expect(canvases).toHaveCount(0)
  await model.evaluate(m => m.show(true))
  await expect(canvases).toHaveCount(2)
  const ext = await model.evaluateHandle(m => m.loss())
  if (await ext.evaluate(h => !!h)) {
    await ext.evaluate(h => h!.loseContext())
    await expect(canvases).toHaveCount(0)
    await ext.evaluate(h => h!.restoreContext())
    await expect(canvases).toHaveCount(2)
  }
  expect(await model.evaluate(m => m.count())).toBe(1)
  await model.evaluate(m => m.dispose())
  await expect(canvases).toHaveCount(0)
  await model.evaluate(m => m.start())
  await expect(canvases).toHaveCount(2)
  expect(await model.evaluate(m => m.count())).toBe(2)
  await model.evaluate(m => m.detach())
  await expect(canvases).toHaveCount(0)
  expect(await model.evaluate(m => m.idle())).toBe(true)
  await model.evaluate(m => m.dispose())
})

test('a lens follows the animated field, static palette, dark theme, resize and an unsampleable layer', async ({
  page,
}) => {
  await requireWebGL(page)
  const model = await page.evaluateHandle(async () => {
    const entry = './index.js',
      file = './shaders.js'
    const ui: UI = await import(entry)
    const shaders: Shaders = await import(file)
    const view = ui.createView<string>(document.querySelector('main')!, () => {})
    const update = (animated: boolean, color = 0, plain = false, material = true) => {
      const layer: View<string> = {
        kind: 'glass',
        material: material ? { radius: 24, tint: 'accent', clear: true } : undefined,
        body: { kind: 'button', text: 'Выбрать', on: 'select' },
      }
      const mesh: View<string> = {
        kind: 'meshGradient',
        colors: color ? [color, color, color, color] : [0xff3b30, 0x007aff, 0x34c759, 0xffdc11],
        animated,
        height: 170,
      }
      view.update({
        kind: 'styled',
        style: { layout: { width: 'fill' } },
        body: {
          kind: 'zStack',
          anchor: 'center',
          children: [
            plain
              ? {
                  kind: 'styled',
                  style: { layout: { height: 170, width: 'fill' } },
                  body: { kind: 'text', text: 'Текст под стеклом' },
                }
              : mesh,
            { kind: 'padding', insets: [12, 12, 12, 12], body: layer },
          ],
        },
      })
    }
    update(true)
    const host = shaders.enableShaders()
    const sample = () => {
      const canvas = document.querySelector('sloy-glass canvas') as HTMLCanvasElement
      return Array.from(
        canvas
          .getContext('2d')!
          .getImageData(Math.floor(canvas.width * 0.45), Math.floor(canvas.height / 2), 1, 1).data,
      )
    }
    return { update, sample, dispose: () => host.dispose() }
  })
  const lens = page.locator('sloy-glass')
  await expect(page.locator('sloy-mesh canvas')).toBeVisible()
  await expect(lens).toHaveAttribute('data-sampled', '')
  const before = await model.evaluate(m => m.sample())
  await expect.poll(() => model.evaluate(m => m.sample())).not.toEqual(before)
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.evaluate(() => {
    document.body.dataset.slTheme = 'material3'
  })
  await page.setViewportSize({ width: 320, height: 570 })
  await model.evaluate(m => m.update(false, 0x12ed66))
  await expect(page.locator('sloy-mesh canvas')).toHaveCount(0)
  await expect.poll(() => model.evaluate(m => m.sample())).toEqual([18, 237, 102, 255])
  await model.evaluate(m => m.update(false, 0x4a7bff))
  await expect.poll(() => model.evaluate(m => m.sample())).toEqual([74, 123, 255, 255])
  await model.evaluate(m => m.update(false, 0, true))
  await expect(lens).not.toHaveAttribute('data-sampled', '')
  await expect(lens.locator('canvas')).toBeVisible()
  expect((await model.evaluate(m => m.sample()))[3]).toBeLessThan(25)
  await expect(page.getByText('Текст под стеклом')).toBeVisible()
  await model.evaluate(m => m.update(false, 0, true, false))
  await expect(lens).toBeHidden()
  await expect(lens.locator('canvas')).toHaveCount(0)
  await model.evaluate(m => m.dispose())
})
test('letterboxing and cross-origin images fall back without a second request, local cover can recover', async ({
  page,
}) => {
  await requireWebGL(page)
  const stripe =
    '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="160"><rect width="40" height="160" fill="#328adc"/></svg>'
  let requests = 0
  const remote = 'https://pictures.invalid/sloy-glass.svg'
  await page.route(remote, route => {
    requests++
    return route.fulfill({ contentType: 'image/svg+xml', body: stripe })
  })
  const model = await page.evaluateHandle(
    async ({ stripe, remote }) => {
      const entry = './index.js',
        file = './shaders.js'
      const ui: UI = await import(entry)
      const shaders: Shaders = await import(file)
      const view = ui.createView<string>(document.querySelector('main')!, () => {})
      const url = URL.createObjectURL(new Blob([stripe], { type: 'image/svg+xml' }))
      const update = (mode: 'contain' | 'cover' | 'remote') => {
        view.update({
          kind: 'styled',
          style: { layout: { width: 'fill' } },
          body: {
            kind: 'overlay',
            anchor: 'center',
            body: {
              kind: 'image',
              source: mode === 'remote' ? remote : url,
              fit: mode === 'contain' ? 'contain' : 'cover',
              height: 160,
              alt: 'Снимок',
            },
            layer: {
              kind: 'glass',
              material: { clear: true },
              body: { kind: 'button', text: 'Фотография', on: 'photo' },
            },
          },
        })
      }
      const host = shaders.enableShaders({ mesh: false })
      update('cover')
      return {
        update,
        dispose: () => {
          host.dispose()
          URL.revokeObjectURL(url)
        },
      }
    },
    { stripe, remote },
  )
  const lens = page.locator('sloy-glass')
  await expect(lens).toHaveAttribute('data-sampled', '')
  await model.evaluate(m => m.update('contain'))
  await expect(lens).not.toHaveAttribute('data-sampled', '')
  await expect(lens.locator('canvas')).toBeVisible()
  await model.evaluate(m => m.update('cover'))
  await expect(lens).toHaveAttribute('data-sampled', '')
  await model.evaluate(m => m.update('remote'))
  await expect(page.locator('.sl-image[data-loaded] img')).toHaveAttribute('src', remote)
  await expect(lens).not.toHaveAttribute('data-sampled', '')
  await expect(lens).toHaveAttribute('data-ready', '')
  expect(requests).toBe(1)
  await model.evaluate(m => m.update('cover'))
  await expect(lens).toHaveAttribute('data-sampled', '')
  await model.evaluate(m => m.dispose())
})

test('contrast suppresses the lens and its highlights while preserving the focused action', async ({
  page,
}) => {
  await requireWebGL(page)
  const host = await page.evaluateHandle(async () => {
    const entry = './index.js',
      file = './shaders.js'
    const ui: UI = await import(entry)
    const shaders: Shaders = await import(file)
    const view = ui.createView<string>(document.querySelector('main')!, () => {})
    view.update({
      kind: 'glass',
      material: { interactive: true, clear: true, radius: 999 },
      body: { kind: 'button', text: 'Сохранить', on: 'save' },
    })
    return shaders.enableLiquidGlass()
  })
  const button = page.getByRole('button', { name: 'Сохранить' })
  const lens = page.locator('sloy-glass')
  await expect(lens.locator('canvas')).toBeVisible()
  await button.focus()
  await page.emulateMedia({ contrast: 'more' })
  await expect(lens.locator('canvas')).toHaveCount(0)
  await expect(lens).toHaveCSS('backdrop-filter', 'none')
  const [background, mark] = await lens.evaluate(el => [
    getComputedStyle(el).backgroundColor,
    getComputedStyle(el, '::before').display,
  ])
  expect(background).toMatch(/^rgb\(/)
  expect(mark).toBe('none')
  await expect(button).toBeFocused()
  await page.emulateMedia({ contrast: 'no-preference' })
  await expect(lens.locator('canvas')).toBeVisible()
  await expect(button).toBeFocused()
  await host.evaluate(h => h.dispose())
})

for (const direction of ['ltr', 'rtl'] as const) {
  test(
    'selection glass moves behind live tabs and keeps measured insets in ' + direction,
    async ({ page }) => {
      const model = await page.evaluateHandle(async direction => {
        const entry = './index.js',
          file = './shaders.js'
        const ui: UI = await import(entry)
        const shaders: Shaders = await import(file)
        document.documentElement.dir = direction
        const root = document.querySelector('main')!
        let selected = '1',
          visible = true,
          count = 3
        const actions: string[] = []
        const scene = ui.createScene<string>(root, event => {
          if ('action' in event) {
            selected = event.action
            actions.push(selected)
            render()
          }
        })
        function render() {
          scene.update({
            kind: 'tabs',
            selected,
            items: Array.from({ length: count }, (_, index) => ({
              id: String(index + 1),
              label: 'Раздел ' + (index + 1),
              on: String(index + 1),
              symbol: { icon: 'home' as const },
            })),
            bottomBar: {
              buttonSize: 64,
              iconSize: 24,
              gap: 12,
              padding: 12,
              labels: true,
              selectionGlass: visible ? { interactive: true, tint: 'accent', radius: 30 } : undefined,
            },
            content: {
              kind: 'page',
              title: 'Раздел ' + selected,
              body: { kind: 'text', text: 'Панель ' + selected },
            },
          })
        }
        render()
        const marker = root.querySelector('.sl-tab-selection')
        const host = shaders.enableLiquidGlass()
        const aligned = () => {
          const button = root.querySelector('[role=tab][aria-selected=true]')!
          const box = button.getBoundingClientRect(),
            glass = marker!.getBoundingClientRect()
          return (
            marker === root.querySelector('.sl-tab-selection') &&
            Math.abs(box.x - glass.x) <= 1 &&
            Math.abs(box.y - glass.y) <= 1 &&
            Math.abs(box.width - glass.width) <= 1 &&
            Math.abs(box.height - glass.height) <= 1
          )
        }
        return {
          aligned,
          actions: () => actions,
          toggle: () => {
            visible = !visible
            render()
          },
          expand: () => {
            count = 9
            render()
          },
          dispose: () => {
            scene.dispose()
            host.dispose()
          },
        }
      }, direction)
      const marker = page.locator('.sl-tab-selection')
      const current = page.getByRole('tab', { selected: true })
      const bar = page.getByRole('tablist')
      await expect(marker).toHaveAttribute('aria-hidden', 'true')
      await expect(marker).toHaveCSS('pointer-events', 'none')
      await expect(page.getByRole('tab')).toHaveCount(3)
      await expect.poll(() => model.evaluate(m => m.aligned())).toBe(true)
      const height = await bar.evaluate(el => el.getBoundingClientRect().height)
      await current.press(direction === 'rtl' ? 'ArrowLeft' : 'ArrowRight')
      await expect(current).toHaveAccessibleName('Раздел 2')
      await expect(current).toBeFocused()
      await expect(marker).toHaveCSS('transition-property', 'translate')
      await expect.poll(() => model.evaluate(m => m.aligned())).toBe(true)
      await page.getByRole('tab', { name: 'Раздел 3' }).tap()
      await expect.poll(() => model.evaluate(m => m.aligned())).toBe(true)
      expect(await model.evaluate(m => m.actions())).toEqual(['2', '3'])
      expect(await bar.evaluate(el => el.getBoundingClientRect().height)).toBe(height)
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.setViewportSize({ width: 320, height: 510 })
      await model.evaluate(m => m.expand())
      await current.press('End')
      await expect(current).toHaveAccessibleName('Раздел 9')
      await expect(marker).toHaveCSS('transition-duration', '0s')
      await expect.poll(() => model.evaluate(m => m.aligned())).toBe(true)
      await expect(current).toBeInViewport()
      await expect(marker).toBeInViewport()
      await expect(page.locator('sloy-glass canvas')).toHaveCount(0)
      await page.setViewportSize({ width: 690, height: 380 })
      await expect.poll(() => model.evaluate(m => m.aligned())).toBe(true)
      await model.evaluate(m => m.toggle())
      await expect(marker).toHaveCount(0)
      await expect(current).toBeFocused()
      await expect(page.getByRole('tab')).toHaveCount(9)
      await model.evaluate(m => m.dispose())
    },
  )
}

test('glass uses the kit faces, independent touch targets and theme roles in either modifier order', async ({
  page,
}) => {
  const model = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const events: UiEvent<string>[] = []
    const view = ui.createView<string>(document.querySelector('main')!, event => events.push(event))
    const draw = (mode: 'primary' | 'warning' | 'disabled' | 'regular' | 'none') => {
      const panel = (body: View<string>, material?: Glass) => ({ kind: 'glass' as const, material, body })
      const label = (text: string) => ({ kind: 'button' as const, text, on: text })
      const sized = (
        body: ReturnType<typeof panel | typeof label>,
        controlSize: 'small' | 'medium' | 'large',
      ): View<string> => ({ kind: 'styled', style: { controlSize }, body })
      const action: Glass | undefined =
        mode === 'none'
          ? undefined
          : {
              prominent: mode !== 'regular',
              interactive: true,
              tint: mode === 'warning' ? 'danger' : undefined,
            }
      view.update({
        kind: 'column',
        children: [
          panel(sized(label('Small'), 'small'), {}),
          sized(panel(label('Medium'), {}), 'medium'),
          panel(
            {
              kind: 'styled',
              style: { disabled: mode === 'disabled', controlSize: 'large' },
              body: label('Large'),
            },
            action,
          ),
          panel({ kind: 'iconButton', label: 'Done', symbol: { icon: 'done' }, on: 'done' }, {}),
          panel({ kind: 'text', text: 'Panel' }, {}),
          panel({ kind: 'text', text: 'Clear' }, { clear: true }),
        ],
      })
    }
    draw('primary')
    return { draw, events: () => events }
  }, './index.js')
  const lenses = page.locator('sloy-glass')
  const rows = await lenses.evaluateAll(nodes =>
    nodes.map(n => {
      const s = getComputedStyle(n)
      const control = n.parentElement!.querySelector('button')
      const { width, height } = n.getBoundingClientRect()
      return [
        n.getAttribute('data-refraction'),
        control
          ? Math.min(width / 2, height / 2, parseFloat(s.borderTopLeftRadius))
          : s.borderTopLeftRadius,
        s.getPropertyValue('--sl-lens-blur').trim(),
        Number(s.getPropertyValue('--sl-lens-light')),
        ...(control
          ? [
              height,
              control.getBoundingClientRect().height,
              getComputedStyle(control).paddingInlineStart,
              getComputedStyle(control).fontSize,
            ]
          : []),
      ]
    }),
  )
  expect(rows).toEqual([
    ['70', 14, '6px', 0.25, 28, 44, '10px', '15px'],
    ['70', 17, '6px', 0.25, 34, 44, '12px', '17px'],
    ['70', 25, '6px', 0.25, 50, 50, '20px', '17px'],
    ['70', 25, '6px', 0.25, 50, 50, '0px', '19px'],
    ['70', '34px', '16px', 0.25],
    ['70', '23px', '6px', 0.4],
  ])
  const icon = page.getByRole('button', { name: 'Done' })
  await expect(icon).toHaveCSS('width', '50px')
  const button = page.getByRole('button', { name: 'Large' })
  const lens = lenses.nth(2)
  const node = await button.elementHandle()
  await button.focus()
  await expect(lens).toHaveCSS('background-color', 'rgb(0, 136, 255)')
  await expect(button).toHaveCSS('color', 'rgb(0, 0, 0)')
  await model.evaluate(m => m.draw('warning'))
  await expect(lens).toHaveCSS('background-color', 'rgb(255, 56, 60)')
  await expect(button).toHaveCSS('color', 'rgb(0, 0, 0)')
  await expect(button).toBeFocused()
  await model.evaluate(m => m.draw('disabled'))
  await expect(button).toBeDisabled()
  await expect(lens).not.toHaveCSS('background-color', 'rgb(0, 136, 255)')
  await model.evaluate(m => m.draw('regular'))
  await expect(page.locator('[data-prominent]')).toHaveCount(0)
  await expect(button).toHaveCSS('color', 'rgb(26, 26, 26)')
  await button.focus()
  await model.evaluate(m => m.draw('none'))
  await expect(lens).toBeHidden()
  expect(await node!.evaluate(el => el === document.activeElement)).toBe(true)
  await button.press('Enter')
  await icon.tap()
  expect(await model.evaluate(m => m.events())).toEqual([{ action: 'Large' }, { action: 'done' }])
})

test('the optical profile is independent of hit testing, disabled state and shader admission', async ({
  page,
}) => {
  await requireWebGL(page)
  const model = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const shaders = './shaders.js'
    const { enableLiquidGlass }: Shaders = await import(shaders)
    const events: UiEvent<string>[] = []
    const host = ui.createView<string>(document.querySelector('main')!, e => events.push(e))
    const surface = (material: Glass, id: string): View<string> => ({
      kind: 'styled',
      style: { layout: { width: 48, height: 48 } },
      body: { kind: 'glass', material, body: { kind: 'text', text: id } },
    })
    function render(first: Glass) {
      host.update({
        kind: 'column',
        children: [
          surface(first, '1'),
          surface({ size: 'large' }, '2'),
          {
            kind: 'glass',
            material: { prominent: true, active: false },
            body: { kind: 'button', text: 'Open', on: 'open' },
          },
        ],
      })
    }
    render({ size: 'small', active: false })
    const fx = enableLiquidGlass({ maxSurfaces: 1 })
    return {
      render,
      events,
      dispose: () => {
        fx.dispose()
        host.dispose()
      },
    }
  }, './index.js')
  const lenses = page.locator('sloy-glass')
  const first = lenses.nth(0),
    second = lenses.nth(1)
  await expect(first).toHaveCSS('background-color', 'rgba(116, 116, 128, 0.08)')
  await expect(first).toHaveCSS('border-radius', '100px')
  await expect(first.locator('canvas')).toHaveCount(0)
  await expect(second.locator('canvas')).toBeVisible()
  const button = page.getByRole('button', { name: 'Open' })
  await button.tap()
  expect(await model.evaluate(m => m.events)).toEqual([{ action: 'open' }])
  const state = () =>
    first.evaluate(el => {
      const css = getComputedStyle(el)
      return [
        css.getPropertyValue('--sl-lens-blur').trim(),
        css.getPropertyValue('--sl-lens-light').trim(),
        css.borderTopLeftRadius,
      ]
    })
  await model.evaluate(m => m.render({ size: 'small', interactive: true }))
  await expect(first.locator('canvas')).toBeVisible()
  await expect(second.locator('canvas')).toHaveCount(0)
  await expect(first).toHaveAttribute('data-interactive', '')
  expect(await state()).toEqual(['6px', '0.25', '1000px'])
  const image = await first.locator('canvas').elementHandle()
  for (const size of ['medium', 'large'] as const) {
    await model.evaluate((m, size) => m.render({ size }), size)
    expect(await state()).toEqual(['16px', '0.25', '34px'])
    expect(await image!.evaluate(el => el.isConnected)).toBe(true)
  }
  await model.evaluate(m => m.render({ clear: true }))
  expect(await state()).toEqual(['6px', '0.4', '23px'])
  await model.evaluate(m => m.render({ active: false, prominent: true, interactive: true }))
  await expect(first).not.toHaveAttribute('data-interactive', '')
  await expect(first.locator('canvas')).toHaveCount(0)
  await expect(second.locator('canvas')).toBeVisible()
  await model.evaluate(m => m.dispose())
})

test('an overlay follows the natural width of media, never the alt label or an empty mesh', async ({
  page,
}) => {
  const result = await page.evaluate(async entry => {
    const ui: UI = await import(entry)
    const root = document.querySelector('main')!
    root.style.width = '320px'
    const host = ui.createView<string>(root, () => {})
    const image: View<string> = {
      kind: 'image',
      height: 196,
      source:
        'data:image/svg+xml,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20width=%22900%22%20height=%22520%22/%3E',
      fit: 'cover',
      alt: 'Coast',
    }
    const mesh: View<string> = {
      kind: 'meshGradient',
      height: 154,
      animated: false,
      colors: [0x291a63, 0x0088ff, 0xf45a97, 0xffc07a],
    }
    function measure(body: View<string>, overlay = true) {
      host.update({
        kind: 'overlay',
        anchor: 'center',
        body,
        layer: overlay
          ? {
              kind: 'styled',
              style: { layout: { width: 160, height: 160 } },
              body: { kind: 'glass', material: {}, body: { kind: 'text', text: '' } },
            }
          : undefined,
      })
      const container = root.firstElementChild!,
        base = container.firstElementChild!
      return [
        container.clientWidth,
        base.clientWidth,
        container.querySelector('sloy-glass')?.clientWidth ?? 0,
      ]
    }
    return [
      measure(image),
      measure({ ...image, alt: '' }),
      measure(mesh, false),
      measure(mesh),
      measure({ kind: 'styled', style: { layout: { width: 128 } }, body: image }),
      measure({ kind: 'iconButton', label: 'Photo', symbol: { icon: 'photo' }, on: 'open' }, false),
      measure({
        kind: 'styled',
        style: { layout: { width: 184 } },
        body: { kind: 'button', text: 'Open', on: 'open' },
      }),
    ]
  }, './index.js')
  expect(result.slice(0, 5)).toEqual([
    [320, 320, 160],
    [320, 320, 160],
    [320, 320, 0],
    [320, 320, 160],
    [128, 128, 128],
  ])
  expect(result[5][0]).toBeLessThan(100)
  expect(result[5][0]).toBe(result[5][1])
  expect(result[6]).toEqual([184, 184, 160])
})

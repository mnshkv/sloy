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
    const update = (refraction: number, color = '#1b4aff', radius = 32) => {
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
              material: { refraction, clear: true, radius, tint: 'accent', interactive: true },
              body: { kind: 'button', text: 'Ответить', on: 'reply' },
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

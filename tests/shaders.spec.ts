import { test, expect, phone, openRuntime } from './ui-fixtures'
import type { DisplaySettings, View } from '@sloy/ui'

type UI = typeof import('@sloy/ui')
type Shaders = typeof import('@sloy/ui/shaders')

test.use({ ...phone, deviceScaleFactor: 3, reducedMotion: 'no-preference' })
test.beforeEach(openRuntime)

test('a CSS mesh works without the shader module and when WebGL is blocked', async ({ page }) => {
  const model = await page.evaluateHandle(async () => {
    const entry = './index.js'
    const ui: UI = await import(entry)
    const view = ui.createView(document.querySelector('main')!, () => {})
    const enabled: boolean[] = []
    const stop = ui.watchDisplay(value => enabled.push(value.meshEnabled))
    let contexts = 0
    HTMLCanvasElement.prototype.getContext = () => {
      contexts++
      throw new Error('blocked')
    }
    view.update({ kind: 'meshGradient', colors: [0, 1, 2, 3], height: 100, animated: true })
    const enable = async () => {
      const entry = './shaders.js'
      const shaders: Shaders = await import(entry)
      return shaders.enableMeshGradients()
    }
    return { enable, count: () => contexts, enabled: () => enabled, stop }
  })
  const mesh = page.locator('sloy-mesh')
  await expect(mesh).toHaveCSS('background-image', /radial-gradient/)
  await expect(mesh).toHaveAttribute('data-colors', '#000000#000001#000002#000003')
  expect(await model.evaluate(m => m.count())).toEqual(0)
  const renderer = await model.evaluateHandle(m => m.enable())
  await expect.poll(() => model.evaluate(m => m.count())).toEqual(1)
  await expect.poll(() => model.evaluate(m => m.enabled())).toEqual([false, true, false])
  await model.evaluate(m => m.stop())
  await page.setViewportSize({ width: 340, height: 720 })
  await expect(mesh).toHaveCSS('background-image', /radial-gradient/)
  await expect(page.locator('canvas')).toHaveCount(0)
  expect(await model.evaluate(m => m.count())).toEqual(1)
  await renderer.evaluate(r => r.dispose())
})

test('one surface follows visible meshes and stops for dialogs, inert panels, motion settings and teardown', async ({
  page,
}) => {
  const supported = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2')
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
    return Boolean(gl)
  })
  test.skip(!supported, 'WebGL2 is disabled in this browser')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const model = await page.evaluateHandle(async () => {
    const entry = './index.js',
      module = './shaders.js'
    const ui: UI = await import(entry)
    const shaders: Shaders = await import(module)
    const main = document.querySelector('main')!
    const view = ui.createView(main, () => {})
    const update = (animated = true, color = 0xff0000) => {
      const mesh = (active: boolean): View<unknown> => ({
        kind: 'meshGradient',
        height: 260,
        colors: [color, color, color, color],
        animated: active,
      })
      view.update({ kind: 'column', children: [mesh(animated), mesh(true)] })
    }
    let draws = 0
    let pixel: number[] = []
    let check = true
    let first: HTMLCanvasElement | null = null
    let transferred = false
    const enable = () =>
      shaders.enableMeshGradients({
        maxPixels: 16000,
        onFrame() {
          draws++
          const canvas = document.querySelector('canvas')!
          first ??= canvas
          transferred = first === canvas
          if (check) {
            const gl = canvas.getContext('webgl2')!
            const bytes = new Uint8Array(4)
            // Only in this test. The renderer itself must never read pixels back.
            gl.readPixels(5, 5, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, bytes)
            pixel = Array.from(bytes)
            check = false
          }
        },
      })
    const app = enable()
    update()
    const change = () => {
      check = true
      update(true, 0x00ff00)
    }
    const close = () => app.dispose()
    const offscreen = (value: boolean) => {
      main.style.transform = value ? 'translateY(200vh)' : ''
    }
    const hide = (value: boolean) => {
      main.inert = value
    }
    const dialog = document.createElement('dialog')
    document.body.append(dialog)
    const modal = (value: boolean) => (value ? dialog.showModal() : dialog.close())
    const tick = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
    const stopped = async () => {
      const before = draws
      for (let i = 0; i < 5; i++) await tick()
      return draws === before
    }
    return {
      update,
      change,
      pixel: () => pixel,
      transferred: () => transferred,
      hide,
      modal,
      close,
      enable,
      offscreen,
      stopped,
      dispose: () => view.dispose(),
    }
  })
  const meshes = page.locator('sloy-mesh')
  await expect(meshes).toHaveCount(2)
  const canvas = page.locator('canvas')
  const stopped = async () => {
    await expect(canvas).toHaveCount(0)
    expect(await model.evaluate(m => m.stopped())).toBe(true)
  }
  await stopped()
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect(meshes.first().locator('canvas')).toBeVisible()
  await expect(canvas).toHaveCount(1)
  await expect.poll(() => model.evaluate(m => m.pixel())).toEqual([255, 0, 0, 255])
  const pixels = await canvas.evaluate((el: HTMLCanvasElement) => el.width * el.height)
  expect(pixels).toBeGreaterThan(15000)
  expect(pixels).toBeLessThanOrEqual(16000)
  await model.evaluate(m => m.change())
  await expect.poll(() => model.evaluate(m => m.pixel())).toEqual([0, 255, 0, 255])
  await model.evaluate(m => m.update(false))
  await expect(meshes.last().locator('canvas')).toBeVisible()
  await expect(canvas).toHaveCount(1)
  expect(await model.evaluate(m => m.transferred())).toBe(true)
  for (const cause of ['modal', 'hide', 'offscreen'] as const) {
    await model.evaluate((m, c) => m[c](true), cause)
    await stopped()
    await model.evaluate((m, c) => m[c](false), cause)
    await expect(canvas).toBeVisible()
  }
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await stopped()
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect(canvas).toBeVisible()
  await model.evaluate(m => m.close())
  await stopped()
  await model.evaluate(m => {
    m.enable()
  })
  await expect(canvas).toBeVisible()
  await model.evaluate(m => m.dispose())
  await stopped()
})

test('resumes after context loss, and obeys data saving and page suspension', async ({ page }) => {
  const host = await page.evaluateHandle(async () => {
    const entry = './index.js',
      module = './shaders.js'
    const { createView, watchDisplay }: UI = await import(entry)
    const { enableMeshGradients }: Shaders = await import(module)
    const connection = Object.assign(new EventTarget(), { saveData: true })
    Object.defineProperty(navigator, 'connection', { value: connection })
    const view = createView(document.querySelector('main')!, () => {})
    view.update({ kind: 'meshGradient', height: 120, colors: [1, 2, 3, 4], animated: true })
    let count = 0
    const original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
      count++
      return Reflect.apply(original, this, args)
    } as typeof original
    let frames = 0
    const snapshots: DisplaySettings[] = []
    const stop = watchDisplay(value => snapshots.push(value))
    const renderer = enableMeshGradients({
      onFrame() {
        frames++
      },
    })
    const save = (on: boolean) => {
      connection.saveData = on
      connection.dispatchEvent(new Event('change'))
    }
    return {
      save,
      enabled: () => snapshots.at(-1)?.meshEnabled,
      stop,
      count: () => count,
      frames: () => frames,
      dispose() {
        renderer.dispose()
        view.dispose()
      },
    }
  })
  const mesh = page.locator('sloy-mesh')
  await expect(mesh).toBeVisible()
  await page.evaluate(
    () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  )
  expect(await host.evaluate(h => h.count())).toEqual(0)
  await host.evaluate(h => h.save(false))
  await expect.poll(() => host.evaluate(h => h.count())).toBe(1)
  // The request may have failed on a renderer with no WebGL 2 support.
  const supported = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2')
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
    return !!gl
  })
  test.skip(!supported, 'WebGL2 is disabled in this browser')
  const surface = mesh.locator('canvas')
  await expect(surface).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
  await expect(surface).toHaveCount(0)
  await page.evaluate(() => window.dispatchEvent(new Event('pageshow')))
  await expect(surface).toBeVisible()
  await host.evaluate(h => h.save(true))
  await expect(surface).toHaveCount(0)
  await host.evaluate(h => h.save(false))
  await expect(surface).toBeVisible()
  const loss = await surface.evaluateHandle((canvas: HTMLCanvasElement) => {
    const ext = canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')
    return ext ? { lose: () => ext.loseContext(), restore: () => ext.restoreContext() } : null
  })
  if (await loss.evaluate(value => !!value)) {
    await loss.evaluate(value => value!.lose())
    await expect(surface).toHaveCount(0)
    await expect.poll(() => host.evaluate(h => h.enabled())).toBe(false)
    await expect(mesh).toHaveCSS('background-image', /radial-gradient/)
    const stopped = await host.evaluate(h => h.frames())
    await loss.evaluate(value => value!.restore())
    await expect(surface).toBeVisible()
    await expect.poll(() => host.evaluate(h => h.enabled())).toBe(true)
    await expect.poll(() => host.evaluate(h => h.frames())).toBeGreaterThan(stopped)
  }
  await host.evaluate(h => h.dispose())
  await expect.poll(() => host.evaluate(h => h.enabled())).toBe(false)
  await host.evaluate(h => h.stop())
})

test('a display subscription delivers only distinct values and cancels queued changes', async ({
  page,
}) => {
  await page.emulateMedia({
    colorScheme: 'light',
    reducedMotion: 'no-preference',
    contrast: 'no-preference',
  })
  const watch = await page.evaluateHandle(async entry => {
    const { watchDisplay }: UI = await import(entry)
    const connection = Object.assign(new EventTarget(), { saveData: false })
    Object.defineProperty(navigator, 'connection', { value: connection })
    const history: DisplaySettings[] = []
    const cancelled: DisplaySettings[] = []
    watchDisplay(v => cancelled.push(v))()
    const stop = watchDisplay(v => history.push(v))
    const save = (value: boolean) => {
      connection.saveData = value
      connection.dispatchEvent(new Event('change'))
    }
    return {
      values: () => history,
      changes: () => {
        save(true)
        save(false)
        save(true)
      },
      reset: () => {
        save(false)
        stop()
        stop()
      },
      skipped: () => cancelled,
    }
  }, './index.js')
  expect(await watch.evaluate(w => w.skipped())).toEqual([])
  const light = {
    dark: false,
    moreContrast: false,
    reducedMotion: false,
    saveData: false,
    meshEnabled: false,
  }
  expect(await watch.evaluate(w => w.values())).toEqual([light])
  await watch.evaluate(w => w.changes())
  await watch.evaluate(w => w.changes())
  await page.evaluate(() => window.dispatchEvent(new Event('pageshow')))
  expect(await watch.evaluate(w => w.values())).toEqual([light, { ...light, saveData: true }])
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce', contrast: 'more' })
  const system = await page.evaluate(() => matchMedia('(prefers-contrast: more)').matches)
  await expect
    .poll(() => watch.evaluate(w => w.values().at(-1)))
    .toEqual({
      ...light,
      dark: true,
      reducedMotion: true,
      moreContrast: system,
      saveData: true,
    })
  const before = await watch.evaluate(w => w.values())
  await watch.evaluate(w => w.reset())
  await page.emulateMedia({
    colorScheme: 'light',
    reducedMotion: 'no-preference',
    contrast: 'no-preference',
  })
  await page.evaluate(
    () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  )
  expect(await watch.evaluate(w => w.values())).toEqual(before)
  expect(await watch.evaluate(w => w.skipped())).toEqual([])
  await watch.dispose()
})

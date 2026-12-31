import { test, expect, openRuntime } from './ui-fixtures'
import type { Page } from '@playwright/test'
import type { ActionItem, Alert, View } from '@sloy/ui'

type UI = typeof import('@sloy/ui')

async function boot(page: Page) {
  await openRuntime({ page })
  await page.addStyleTag({ url: './themes.css' })
}

// Page screenshots at device scale 1 keep CSS points and pixels aligned.
// samplePixels() from ui-fixtures needs a visible element; html/body have no
// visible box in this harness once every scene surface is fixed.
async function sample(page: Page, points: [number, number][]) {
  const data = (await page.screenshot({ animations: 'disabled' })).toString('base64')
  return page.evaluate(
    async ({ data, points }) => {
      const image = new Image()
      image.src = 'data:image/png;base64,' + data
      await image.decode()
      const ctx = document.createElement('canvas').getContext('2d')!
      ctx.canvas.width = image.width
      ctx.canvas.height = image.height
      ctx.drawImage(image, 0, 0)
      return points.map(([x, y]) => [
        ...ctx.getImageData(Math.floor(x), Math.floor(y), 1, 1).data.slice(0, 3),
      ])
    },
    { data, points },
  )
}

const cssRgb = (rgb: number[]) => `rgb(${rgb.join(', ')})`
const mix = (base: number[], ink: number[], alpha: number) =>
  base.map((c, i) => Math.round(c * (1 - alpha) + ink[i] * alpha))
const near = (actual: number[], expected: number[]) =>
  actual.every((v, i) => Math.abs(v - expected[i]) <= 1)

test.describe('HIG backdrop colors and safe modes', () => {
  const phone = { width: 402, height: 874 }
  test.use({ viewport: phone, screen: phone, hasTouch: true, isMobile: true, reducedMotion: 'reduce' })

  async function app(page: Page) {
    return page.evaluateHandle(async entry => {
      const ui: UI = await import(entry)
      const root = document.querySelector('main')!
      let host = ui.createScene<string>(root, () => {})
      const wait = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
      const fresh = () => {
        host.dispose()
        root.replaceChildren()
        root.removeAttribute('style')
        document.documentElement.removeAttribute('style')
        host = ui.createScene<string>(root, () => {})
      }
      const paint = (bg: string) => {
        const p = document.querySelector('.sl-page') as HTMLElement | null
        if (p) p.style.background = bg
        root.style.background = bg
        document.body.style.background = bg
        document.documentElement.style.background = bg
      }
      const settings = () => ({
        kind: 'page' as const,
        title: '',
        background: 'panel' as const,
        body: {
          kind: 'styled' as const,
          style: { layout: { height: 800, gap: 20, justify: 'end' as const } },
          body: {
            kind: 'column' as const,
            children: [
              {
                kind: 'section' as const,
                title: '',
                children: [
                  { kind: 'switch' as const, label: 'Notifications', checked: true, on: 'toggle' },
                  {
                    kind: 'actionRow' as const,
                    title: 'Sound',
                    value: 'Default',
                    navigation: true,
                    on: 'sound',
                  },
                  {
                    kind: 'slider' as const,
                    label: 'Volume',
                    value: 60,
                    min: 0,
                    max: 100,
                    step: 1,
                    on: 'level',
                  },
                ],
              },
              { kind: 'button' as const, text: 'Save', on: 'save' },
            ],
          },
        },
      })
      const sheet = async (backgroundDimmed?: boolean) => {
        fresh()
        document.documentElement.style.setProperty('--sl-safe', '62px')
        host.update({
          kind: 'themed',
          theme: { name: 'hig', kitColors: true },
          base: {
            kind: 'presented',
            base: settings(),
            sheet: {
              id: 'sheet',
              title: 'Title',
              detent: 'medium',
              body: { kind: 'text', text: '' },
              cancel: 'close',
              confirm: 'ok',
              backgroundDimmed,
            },
          },
        })
        await wait()
        const el = document.querySelector('.sl-sheet') as HTMLElement
        const g = el.querySelector('.sl-grabber') as HTMLElement
        const s = getComputedStyle(g, '::before'),
          cs = getComputedStyle(el),
          bd = getComputedStyle(el, '::backdrop')
        const d = el.getBoundingClientRect(),
          gb = g.getBoundingClientRect(),
          w = parseFloat(s.width),
          h = parseFloat(s.height)
        return {
          backdrop: bd.backgroundColor,
          undimmed: el.hasAttribute('data-undimmed'),
          handleBackground: s.backgroundColor,
          sheetStyle: {
            background: cs.backgroundColor,
            filter: cs.backdropFilter || cs.getPropertyValue('-webkit-backdrop-filter'),
          },
          box: [d.x, d.y, d.width, d.height],
          handle: [gb.x + gb.width / 2 - w / 2, gb.y + gb.height / 2 - h / 2, w, h],
          handleSize: [s.width, s.height, s.borderRadius],
        }
      }
      const alert = async () => {
        fresh()
        document.documentElement.style.setProperty('--sl-safe', '32px')
        const a: Alert<string> = {
          id: 'id',
          title: 'Title',
          message: 'Message',
          dismiss: 'cancel',
          dismissLabel: 'Cancel',
          action: { label: 'Default', on: 'default' },
        }
        host.update({
          kind: 'themed',
          theme: { name: 'hig', kitColors: true },
          base: {
            kind: 'alert',
            base: { kind: 'page', background: 'panel', body: { kind: 'column', children: [] }, title: '' },
            alert: a,
          },
        })
        await wait()
        const el = document.querySelector('.sl-alert') as HTMLElement,
          bd = getComputedStyle(el, '::backdrop')
        return { backdrop: bd.backgroundColor, radius: bd.borderTopLeftRadius }
      }
      const items: ActionItem<string>[] = [
        { id: 'a', label: 'Label', symbol: '⬚', on: 'a' },
        { id: 'b', label: 'Other', on: 'b' },
      ]
      const menu = async () => {
        fresh()
        const preview: View<string> = {
          kind: 'styled',
          style: { layout: { width: 370, height: 160, align: 'center', justify: 'center' } },
          body: { kind: 'text', text: 'Content Area' },
        }
        const tree: View<string> = {
          kind: 'actions',
          label: 'More',
          body: { kind: 'button', text: 'Example', on: 'open' },
          items,
          panel: { alignment: 'leading', preview },
        }
        host.update({
          kind: 'themed',
          theme: { name: 'hig', kitColors: true },
          base: {
            kind: 'page',
            title: '',
            body: { kind: 'styled', style: { controlSize: 'small' }, body: tree },
          },
        })
        await wait()
      }
      const menuInfo = () => {
        const d = document.querySelector('.sl-menu')!.closest('dialog')!,
          bd = getComputedStyle(d, '::backdrop')
        return { backdrop: bd.backgroundColor, radius: bd.borderTopLeftRadius }
      }
      const closeMenu = async () => {
        const d = document.querySelector('dialog') as HTMLDialogElement | null
        if (d?.open) d.close()
        await wait()
      }
      const background = () => {
        const page = document.querySelector('.sl-page') as HTMLElement | null
        const value = page ? getComputedStyle(page).backgroundColor : 'rgb(255, 255, 255)'
        const srgb = value.startsWith('color(srgb')
        const numbers = (value.match(/[\d.]+/g) || []).slice(0, 3).map(Number)
        return srgb ? numbers.map(v => Math.round(v * 255)) : numbers
      }
      const palette = () => {
        const p = document.createElement('div')
        p.style.cssText =
          'position:fixed;left:-4px;top:0;width:2px;height:2px;background:Canvas;color:CanvasText'
        document.body.append(p)
        const s = getComputedStyle(p),
          result = {
            canvas: (s.backgroundColor.match(/[\d.]+/g) || []).slice(0, 3).map(Number),
            text: (s.color.match(/[\d.]+/g) || []).slice(0, 3).map(Number),
          }
        p.remove()
        return result
      }
      const hide = async (hidden: boolean) => {
        ;(document.querySelector('.sl-grabber') as HTMLElement).style.visibility = hidden ? 'hidden' : ''
        await wait()
      }
      return {
        paint,
        background,
        sheet,
        alert,
        menu,
        menuInfo,
        closeMenu,
        palette,
        hide,
        dispose: () => host.dispose(),
      }
    }, './index.js')
  }

  test('kit scrim alpha matches assets and survives forced colors light/dark', async ({ page }) => {
    await boot(page)
    const modal = await app(page)
    const sheet = await modal.evaluate(m => m.sheet())
    expect(sheet.backdrop).toBe('rgba(0, 0, 0, 0.2)')
    await modal.evaluate(m => m.paint('rgb(255, 255, 255)'))
    expect(await sample(page, [[4, 4]])).toEqual([[204, 204, 204]])
    expect(await modal.evaluate(m => m.alert())).toEqual({
      backdrop: 'rgba(41, 41, 58, 0.23)',
      radius: '0px',
    })
    await modal.evaluate(m => m.paint('rgb(255, 255, 255)'))
    expect(await sample(page, [[4, 4]])).toEqual([[205, 205, 209]])
    await modal.evaluate(m => m.menu())
    await modal.evaluate(m => m.paint('rgb(255, 255, 255)'))
    await page.locator('main .sl-action-more').first().tap()
    await expect(page.locator('.sl-menu')).toBeVisible()
    expect(await modal.evaluate(m => m.menuInfo())).toMatchObject({
      backdrop: 'rgba(0, 0, 0, 0.23)',
      radius: '0px',
    })
    expect(await sample(page, [[2, 869]])).toEqual([[196, 196, 196]])
    await modal.evaluate(m => m.closeMenu())
    const light = await (async () => {
      await page.emulateMedia({ forcedColors: 'active', colorScheme: 'light' })
      return modal.evaluate(m => m.palette())
    })()
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ forcedColors: 'active', colorScheme: scheme })
      expect(await page.evaluate(() => matchMedia('(forced-colors: active)').matches)).toBe(true)
      const palette = await modal.evaluate(m => m.palette())
      // WebKit keeps its light forced palette for prefers-color-scheme: dark;
      // only assert a second palette when the engine actually provides one.
      if (
        scheme === 'dark' &&
        palette.canvas.join() === light.canvas.join() &&
        palette.text.join() === light.text.join()
      )
        continue
      const forced = await modal.evaluate(m => m.sheet())
      const pageBg = await modal.evaluate(m => m.background())
      // Only the scrim and handle opt out; the dialog stays on system Canvas.
      expect(forced.sheetStyle.background).toBe(cssRgb(palette.canvas))
      expect(forced.handleBackground).toBe(cssRgb(palette.text))
      expect(near((await sample(page, [[4, 4]]))[0], mix(pageBg, palette.text, 0.2))).toBe(true)
      const [hx, hy, hw, hh] = forced.handle
      expect(near((await sample(page, [[hx + hw / 2, hy + hh / 2]]))[0], palette.text)).toBe(true)
      const undimmed = await modal.evaluate(m => m.sheet(false))
      expect([undimmed.undimmed, undimmed.backdrop]).toEqual([true, 'rgba(0, 0, 0, 0)'])
      expect(near((await sample(page, [[4, 4]]))[0], await modal.evaluate(m => m.background()))).toBe(true)
      await modal.evaluate(m => m.alert())
      expect(near((await sample(page, [[4, 4]]))[0], mix(pageBg, palette.text, 0.23))).toBe(true)
      await modal.evaluate(m => m.menu())
      await page.locator('main .sl-action-more').first().tap()
      await expect(page.locator('.sl-menu')).toBeVisible()
      const menuBg = await modal.evaluate(m => m.background())
      expect(near((await sample(page, [[2, 869]]))[0], mix(menuBg, palette.text, 0.23))).toBe(true)
      await modal.evaluate(m => m.closeMenu())
    }
    await page.emulateMedia({ forcedColors: 'none' })
    await modal.evaluate(m => m.dispose())
  })

  test('medium sheet handle follows linear burn and keeps opaque-mode contrast', async ({
    page,
    browserName,
  }) => {
    await boot(page)
    const modal = await app(page)
    const data = await modal.evaluate(m => m.sheet())
    expect(data.box).toEqual([6, 409, 390, 459])
    expect(data.handle).toEqual([171, 415, 60, 4])
    expect(data.handleSize).toEqual(['60px', '4px', '100px'])
    expect(data.sheetStyle).toEqual({ background: 'rgba(255, 255, 255, 0.7)', filter: 'blur(16px)' })
    expect(data.handleBackground).toBe('rgba(0, 0, 0, 0.23)')
    const point: [number, number] = [201, 417]
    const [live] = await sample(page, [point])
    await modal.evaluate(m => m.hide(true))
    const [under] = await sample(page, [point])
    await modal.evaluate(m => m.hide(false))
    // Asset 24-0 is #ccc in linear burn, which subtracts 51 per channel from
    // the sheet material. The CSS 23% black approximation must stay within
    // one 8-bit step of that burn of the live backdrop in either engine.
    for (let i = 0; i < 3; i++)
      expect(Math.abs(live[i] - Math.max(0, under[i] - 51))).toBeLessThanOrEqual(1)
    await page.emulateMedia({ contrast: 'more' })
    const contrast = await modal.evaluate(m => m.sheet())
    expect(contrast.sheetStyle).toEqual({ background: 'rgb(255, 255, 255)', filter: 'none' })
    // Opaque white: 23% black renders 196, darker than #ccc (204), so the
    // approximation is kept instead of weakening contrast.
    expect(contrast.handleBackground).toBe('rgba(0, 0, 0, 0.23)')
    expect(await sample(page, [point])).toEqual([[196, 196, 196]])
    await page.emulateMedia({ contrast: 'no-preference' })
    if (browserName === 'chromium') {
      const session = await page.context().newCDPSession(page)
      await session.send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }],
      })
      await expect
        .poll(() => page.evaluate(() => matchMedia('(prefers-reduced-transparency: reduce)').matches))
        .toBe(true)
      const reduced = await modal.evaluate(m => m.sheet())
      expect(reduced.sheetStyle).toEqual({ background: 'rgb(255, 255, 255)', filter: 'none' })
      expect(reduced.handleBackground).toBe('rgba(0, 0, 0, 0.23)')
      expect(await sample(page, [point])).toEqual([[196, 196, 196]])
      await session.detach()
    }
    await modal.evaluate(m => m.dispose())
  })
})

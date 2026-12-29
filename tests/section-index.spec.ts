import { test, expect, phone, openRuntime, action } from './ui-fixtures'
import type { Page } from '@playwright/test'
import type { View } from '@sloy/ui'
type UI = typeof import('@sloy/ui')
test.use({ ...phone, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)
test.beforeEach(async ({ page }) => {
  await page.addStyleTag({ url: './themes.css' })
})

async function fixture(page: Page) {
  return page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const requests: { start: number; end: number }[] = []
    const actions: string[] = []
    const host = ui.createScene<string>(document.querySelector('main')!, e => {
      if ('action' in e) actions.push(e.action)
      if ('input' in e && e.input[0] === 'rows') {
        const range = JSON.parse(e.input[1]) as { start: number; end: number }
        requests.push(range)
        queueMicrotask(() => draw('lazy', range))
      }
    })
    const draw = (
      kind: 'rows' | 'lazy' | 'window' | 'measured' | 'empty' | 'disabled' | 'rtl' | 'short' = 'rows',
      range = { start: 0, end: 30 },
    ) => {
      const count = kind === 'lazy' ? 10000 : 260
      document.documentElement.dir = kind === 'rtl' ? 'rtl' : 'ltr'
      const names = Array.from('ABCDEFGHIKLMNOPQRSTUVWXYZ#')
      const entries = (kind === 'empty' ? [] : kind === 'short' ? ['А', 'Ж', 'Я'] : names).map(
        (s, i) => [s, i * (kind === 'lazy' ? 370 : 10)] as const,
      )
      const row = (i: number): View<string> => ({
        kind: 'keyed',
        key: 'k' + i,
        body: { kind: 'button', text: 'Item ' + i, on: String(i) },
      })
      const local = () => Array.from({ length: count }, (_, i) => row(i))
      const list: View<string> =
        kind === 'lazy'
          ? {
              kind: 'lazyList',
              title: '',
              count,
              start: range.start,
              rowHeight: 52,
              on: 'rows',
              children: Array.from({ length: range.end - range.start }, (_, i) => row(range.start + i)),
            }
          : kind === 'window' || kind === 'measured'
            ? {
                kind: 'section',
                title: '',
                rowHeight: 52,
                measureRows: kind === 'measured',
                children: local(),
              }
            : { kind: 'list', children: local() }
      host.update({
        kind: 'themed',
        theme: { name: 'hig' },
        base: {
          kind: 'page',
          title: 'Contacts',
          body: {
            kind: 'styled',
            style: { disabled: kind === 'disabled' },
            body: { kind: 'indexedList', label: 'Index', entries, body: list },
          },
        },
      })
    }
    draw()
    return { draw, requests, actions, dispose: host.dispose }
  }, './index.js')
}

test('the phone and tablet index track the column, not the browser, and keep one focus stop', async ({
  page,
}) => {
  const h = await fixture(page)
  const slider = page.getByRole('slider', { name: 'Index' })
  const labels = page.locator('.sl-index-track > span > span')
  for (const [width, w, step] of [
    [390, 16, 14],
    [820, 30, 25],
  ]) {
    await page.setViewportSize({ width, height: 920 })
    await expect(page.locator('.sl-index-track')).toHaveCSS('width', w + 'px')
    expect((await slider.boundingBox())!.width).toBe(44)
    const a = await labels.first().boundingBox()
    const b = await labels.nth(1).boundingBox()
    expect(b!.y - a!.y).toBeCloseTo(step)
    expect(a!.height).toBe(16)
    await expect(labels.first()).toHaveCSS('font-weight', '510')
  }
  await h.evaluate(h => h.draw('rtl'))
  const hit = (await slider.boundingBox())!
  const text = (await labels.first().boundingBox())!
  expect(text.x).toBeLessThan(hit.x + 16)
  await h.evaluate(h => h.draw('empty'))
  await expect(slider).toHaveCount(0)
  await h.evaluate(h => h.draw('disabled'))
  await expect(slider).toBeDisabled()
  await expect(action(page, 'Item 0')).toBeDisabled()
  await h.evaluate(h => h.dispose())
})

test('scrub, tap, localized type-ahead and keyboard scroll only the indexed list', async ({ page }) => {
  const h = await fixture(page)
  const slider = page.getByRole('slider')
  const marks = page.locator('.sl-index-track > span')
  const first = (await marks.first().boundingBox())!
  const z = (await marks.nth(22).boundingBox())!
  const x = first.x + first.width / 2
  await page.mouse.move(x, first.y + first.height / 2)
  await page.mouse.down()
  await page.mouse.move(x - 60, z.y + z.height / 2, { steps: 6 })
  await page.mouse.up()
  await expect(slider).toHaveAttribute('aria-valuetext', 'X')
  await expect(action(page, 'Item 220')).toBeInViewport()
  await page.touchscreen.tap(x, first.y + first.height * 4.5)
  await expect(slider).toHaveAttribute('aria-valuetext', 'E')
  await expect(action(page, 'Item 40')).toBeInViewport()
  await slider.press('ArrowDown')
  await expect(action(page, 'Item 50')).toBeInViewport()
  await slider.press('Home')
  await expect(action(page, 'Item 0')).toBeInViewport()
  await h.evaluate(h => h.draw('short'))
  // Playwright's built-in keyboard layout is US-only.
  await slider.dispatchEvent('keydown', { key: 'Я' })
  await expect(slider).toHaveAttribute('aria-valuetext', 'Я')
  await expect(action(page, 'Item 20')).toBeInViewport()
  // Native range adjustments (including assistive technology) use the same path.
  await slider.evaluate(el => {
    const input = el as HTMLInputElement
    input.value = '1'
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await expect(slider).toHaveAttribute('aria-valuetext', 'Ж')
  await expect(action(page, 'Item 10')).toBeInViewport()
  expect(await page.locator('.sl-page-scroll').evaluate(el => el.scrollTop)).toBe(0)
  await h.evaluate(h => h.dispose())
})

test('index seeks unmounted fixed, measured and remote rows without losing keyboard focus', async ({
  page,
}) => {
  const h = await fixture(page)
  const slider = page.getByRole('slider')
  for (const kind of ['window', 'measured', 'lazy'] as const) {
    await h.evaluate((h, k) => h.draw(k), kind)
    await slider.press('Home')
    await expect(action(page, 'Item 0')).toBeInViewport()
    const n = kind === 'lazy' ? 7400 : 200
    const target = action(page, 'Item ' + n)
    await expect(target).toHaveCount(0)
    await slider.press('V')
    await expect(slider).toHaveAttribute('aria-valuetext', 'V')
    await expect(target).toBeInViewport()
    await expect(slider).toBeFocused()
    expect(await page.locator('.sl-window-row').count()).toBeLessThan(60)
    await target.tap()
    expect(await h.evaluate(h => h.actions.at(-1))).toBe(String(n))
  }
  expect(await h.evaluate(h => h.requests.some(r => r.start <= 7400 && r.end > 7400))).toBe(true)
  await h.evaluate(h => h.dispose())
})

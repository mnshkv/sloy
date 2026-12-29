import { expect, test, phone, openRuntime } from './ui-fixtures'
import type { Page } from '@playwright/test'
import type { Page as Content, UiEvent } from '@sloy/ui'

test.use(phone)
test.beforeEach(openRuntime)
test.beforeEach(async ({ page }) => {
  await page.addStyleTag({ url: './themes.css' })
})

async function mount(page: Page) {
  return page.evaluateHandle(async entry => {
    const { createScene }: typeof import('@sloy/ui') = await import(entry)
    const events: UiEvent<number>[] = []
    const host = createScene<number>(document.querySelector('main')!, e => events.push(e))
    const model: Content<number> = {
      title: 'Book',
      topEdge: { style: 'soft', height: 52 },
      bottomEdge: { style: 'hard', height: 32 },
      body: {
        kind: 'column',
        children: Array.from({ length: 60 }, (_, i) => ({ kind: 'button', text: String(i), on: i })),
      },
    }
    function draw(patch: Partial<Content<number>> = {}) {
      host.update({
        kind: 'themed',
        theme: { name: 'hig', kitColors: true },
        base: { kind: 'page', ...model, ...patch },
      })
    }
    draw()
    return { host, events, draw }
  }, './index.js')
}

test('edges track real overflow and keep the first and last action reachable', async ({ page }) => {
  const m = await mount(page)
  const scroll = page.locator('.sl-page-scroll')
  const top = page.locator('[data-edge=top]'),
    bottom = page.locator('[data-edge=bottom]')
  const before = await scroll.evaluate(el => el.scrollHeight)
  await expect(top).toBeHidden()
  await expect(bottom).toBeVisible()
  await expect(bottom).toHaveCSS('height', '32px')
  await expect(bottom).toHaveCSS('backdrop-filter', 'blur(6px)')
  await expect(bottom).toHaveCSS('background-color', 'rgba(255, 255, 255, 0.85)')
  await scroll.evaluate(el => (el.scrollTop = 440))
  await expect(top).toBeVisible()
  await expect(top).toHaveCSS('height', '52px')
  expect(await top.evaluate(el => getComputedStyle(el, '::after').backgroundColor)).not.toBe(
    'rgba(0, 0, 0, 0)',
  )
  expect(
    await top.evaluate(el => [
      getComputedStyle(el, '::before').backdropFilter,
      getComputedStyle(el, '::after').backdropFilter,
    ]),
  ).toEqual(['blur(10px)', 'blur(100px)'])
  for (const layer of [top, bottom]) {
    expect(
      await layer.evaluate(el => {
        const r = el.getBoundingClientRect()
        return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
      }),
    ).toBe(false)
  }
  await scroll.evaluate(el => (el.scrollTop = el.scrollHeight))
  await expect(bottom).toBeHidden()
  await expect(top).toBeVisible()
  await page.getByRole('button', { name: '59', exact: true }).tap()
  await scroll.evaluate(el => (el.scrollTop = 0))
  await expect(top).toBeHidden()
  await page.getByRole('button', { name: '0', exact: true }).tap()
  expect(await m.evaluate(m => m.events)).toEqual([{ action: 59 }, { action: 0 }])
  await m.evaluate(m => m.draw({ topEdge: undefined, bottomEdge: undefined }))
  await expect(page.locator('.sl-scroll-edge')).toHaveCount(0)
  expect(await scroll.evaluate(el => [el.scrollHeight, el.style.scrollPaddingBottom])).toEqual([before, ''])
  await m.evaluate(m => m.host.dispose())
})

test('sticky search, large extents, high contrast, resized and short content', async ({ page }) => {
  const m = await mount(page)
  await m.evaluate(m =>
    m.draw({
      search: { label: 'Find', value: '', on: 0 },
      topEdge: { style: 'soft', height: 1000 },
      bottomEdge: { style: 'hard', height: 1000 },
    }),
  )
  const scroll = page.locator('.sl-page-scroll')
  const top = page.locator('[data-edge=top]'),
    bottom = page.locator('[data-edge=bottom]')
  await scroll.evaluate(el => (el.scrollTop = 330))
  await expect(top).toBeVisible()
  await page.setViewportSize({ width: 390, height: 365 })
  const search = page.locator('.sl-search')
  await expect
    .poll(async () => {
      const s = (await search.boundingBox())!,
        t = (await top.boundingBox())!,
        b = (await bottom.boundingBox())!
      return s.y + s.height <= t.y + 0.5 && t.y + t.height < b.y - 32
    })
    .toBe(true)
  await page.emulateMedia({ contrast: 'more' })
  await expect(bottom).toHaveCSS('backdrop-filter', 'none')
  expect(await top.evaluate(el => getComputedStyle(el, '::before').content)).toBe('none')
  await m.evaluate(m => m.draw({ body: { kind: 'text', text: 'Short' } }))
  await expect(bottom).toBeHidden()
  await expect(top).toBeHidden()
  await m.evaluate(m => m.draw())
  await expect(bottom).toBeVisible()
  await m.evaluate(m => m.host.dispose())
  await expect(page.locator('.sl-scroll-edge')).toHaveCount(0)
})

test('page background and soft edges follow the theme without changing the body controls', async ({
  page,
}) => {
  const api = await mount(page)
  const root = page.locator('.sl-page')
  const scroll = page.locator('.sl-page-scroll')
  await scroll.evaluate(el => (el.scrollTop = 300))
  const edge = page.locator('[data-edge=top]')
  await expect(edge).toBeVisible()
  const snapshot = () =>
    root.evaluate(el => [
      getComputedStyle(el).backgroundColor,
      getComputedStyle(el.querySelector('[data-edge=top]')!, '::after').backgroundColor,
      getComputedStyle(el.querySelector('.sl-page-body button')!).backgroundColor,
      el.querySelector('.sl-page-scroll')!.scrollTop,
    ])
  const before = await snapshot()
  await api.evaluate(a => a.draw({ background: 'panel' }))
  const after = await snapshot()
  expect(after[0]).toBe('rgb(255, 255, 255)')
  expect(after[0]).not.toEqual(before[0])
  expect(after[1]).not.toEqual(before[1])
  expect(after.slice(2)).toEqual(before.slice(2))
  await page.locator('html').evaluate(el => el.setAttribute('data-theme', 'dark'))
  await expect(root).not.toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await page.locator('html').evaluate(el => el.removeAttribute('data-theme'))
  await api.evaluate(a => a.draw())
  expect(await snapshot()).toEqual(before)
  await api.evaluate(a => a.host.dispose())
})

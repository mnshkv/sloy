import { expect, openRuntime, phone, test } from './ui-fixtures'
import type { Scene, Page as SloyPage } from '@sloy/ui'
import type { Page } from '@playwright/test'
type UI = typeof import('@sloy/ui')

test.use({ ...phone, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)

async function mount(page: Page, shadow = false) {
  return page.evaluateHandle(
    async ({ entry, shadow }) => {
      const { createScene }: UI = await import(entry)
      const main = document.querySelector('main')!
      const root = shadow
        ? main.attachShadow({ mode: 'open' }).appendChild(document.createElement('section'))
        : main
      const external = document.body.appendChild(document.createElement('button'))
      external.textContent = 'Outside'
      const host = createScene<string>(root, () => {}, { externalBack: true })
      const section = (title: string, name?: string): SloyPage<string> => ({
        title,
        body: name ? { kind: 'button', text: name, on: name } : { kind: 'text', text: 'Empty' },
      })
      function draw(layout: 'stack' | 'pair' | 'triple', depth: number, removed = false) {
        const sidebar = section('Albums', 'Open library')
        const content = section('Library', removed ? undefined : 'Open trip')
        const detail = section('Trip', 'Go back')
        const frame: Scene<string> =
          layout === 'stack'
            ? {
                kind: 'stack',
                pages: [
                  { id: 'list', page: content },
                  ...(depth === 2 ? [{ id: 'detail', page: detail }] : []),
                ],
                back: 'back',
              }
            : layout === 'pair'
              ? { kind: 'sidebarSplit', sidebar: content, detail, showDetail: depth === 2, back: 'back' }
              : {
                  kind: 'split',
                  sidebar,
                  content,
                  detail,
                  current: depth === 0 ? 'sidebar' : depth === 1 ? 'content' : 'detail',
                  showSidebar: true,
                  dismiss: 'dismiss',
                  back: 'back',
                }
        host.update(frame)
      }
      return { draw }
    },
    { entry: './index.js', shadow },
  )
}

for (const layout of ['pair', 'triple', 'stack'] as const) {
  test(layout + ' identifies the opened page and returns to the invoking control', async ({ page }) => {
    const model = await mount(page)
    const draw = (depth: number) =>
      model.evaluate((m, value) => m.draw(value.layout, value.depth), { layout, depth })
    const enter = (name: string) => page.getByRole('button', { name, exact: true }).press('Enter')
    if (layout === 'triple') {
      await draw(0)
      await enter('Open library')
    }
    await draw(1)
    if (layout === 'triple') await expect(page.getByRole('heading', { name: 'Library' })).toBeFocused()
    await enter('Open trip')
    await draw(2)
    await expect(page.getByRole('heading', { name: 'Trip' })).toBeFocused()
    await enter('Go back')
    await draw(1)
    await expect(page.getByRole('button', { name: 'Open trip' })).toBeFocused()
    if (layout === 'triple') {
      await draw(0)
      await expect(page.getByRole('button', { name: 'Open library' })).toBeFocused()
    }
  })
}

test('a removed command and a disappeared back target have a named fallback in a shadow root', async ({
  page,
}) => {
  const model = await mount(page, true)
  const go = page.getByRole('button', { name: 'Open trip' })
  const list = page.getByRole('heading', { name: 'Library' })
  await model.evaluate(m => m.draw('stack', 1))
  await go.press('Enter')
  await model.evaluate(m => m.draw('stack', 1, true))
  await expect(list).toBeFocused()
  await model.evaluate(m => m.draw('stack', 1))
  await go.press('Enter')
  await model.evaluate(m => m.draw('stack', 2, true))
  await expect(page.getByRole('heading', { name: 'Trip' })).toBeFocused()
  await page.getByRole('button', { name: 'Go back' }).press('Enter')
  await model.evaluate(m => m.draw('stack', 1, true))
  await expect(list).toBeFocused()
})

test('programmatic navigation never steals focus from outside the app', async ({ page }) => {
  const model = await mount(page)
  const outside = page.getByRole('button', { name: 'Outside' })
  await model.evaluate(m => m.draw('stack', 1))
  await outside.press('Enter')
  await model.evaluate(m => m.draw('stack', 2))
  await expect(outside).toBeFocused()
  await model.evaluate(m => m.draw('stack', 1))
  await page.getByRole('button', { name: 'Open trip' }).press('Enter')
  await model.evaluate(m => m.draw('stack', 2))
  await outside.press('Enter')
  await model.evaluate(m => m.draw('stack', 1))
  await expect(outside).toBeFocused()
})

test('a wide split keeps keyboard focus in the column that remains visible', async ({ page }) => {
  await page.setViewportSize({ width: 1080, height: 760 })
  const model = await mount(page)
  const trigger = page.getByRole('button', { name: 'Open trip' })
  await model.evaluate(m => m.draw('pair', 1))
  await trigger.press('Enter')
  await model.evaluate(m => m.draw('pair', 2))
  await expect(trigger).toBeFocused()
})

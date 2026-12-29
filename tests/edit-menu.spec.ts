import { test, expect, phone, openRuntime } from './ui-fixtures'
import type { Page } from '@playwright/test'
type UI = typeof import('@sloy/ui')
test.use({ ...phone, viewport: { width: 402, height: 874 }, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)

async function mount(page: Page) {
  await page.addStyleTag({ url: './themes.css' })
  return page.evaluateHandle(async url => {
    const ui: UI = await import(url)
    const events: string[] = []
    const main = document.querySelector('main')!
    const theme = ui.createThemeScope(document.documentElement)
    theme.update({ name: 'hig', kitColors: true })
    const host = ui.createView<string>(main, e => {
      if ('action' in e) events.push(e.action)
    })
    const draw = ({
      version = 1,
      count = 5,
      unavailable = false,
      rtl = false,
      long = false,
      blocked = false,
      remove = false,
    } = {}) => {
      document.documentElement.dir = rtl ? 'rtl' : 'ltr'
      const title = long ? 'Переместить выбранные объекты в общую папку' : 'Copy'
      const items = ['Cut', title, 'Paste', 'Link', 'Pin'].slice(0, count).map((label, i) => ({
        id: String(i),
        label,
        on: label + version,
        selected: i === 0 ? true : undefined,
        disabled: i === 1 && unavailable,
        shortcut: i === 2 ? { key: 'p' } : undefined,
        menuStyle: i < 3 ? { control: true } : i === 3 ? { section: '' } : { path: [{ title: 'Other' }] },
      }))
      host.update(
        remove
          ? { kind: 'text', text: 'Bye' }
          : {
              kind: 'styled',
              style: { disabled: blocked },
              body: { kind: 'editMenu', label: 'Commands', items },
            },
      )
    }
    draw()
    return { events, draw, dispose: host.dispose }
  }, './index.js')
}

test('edit menu keeps the same binding in the strip and overflow, including after live updates', async ({
  page,
}) => {
  const host = await mount(page)
  const strip = page.getByRole('group', { name: 'Commands' })
  const more = strip.getByRole('button', { name: 'Commands' })
  const cut = strip.getByRole('button', { name: 'Cut' })
  const paste = strip.getByRole('button', { name: 'Paste' })
  await expect(cut).toHaveAttribute('aria-pressed', 'true')
  await expect(cut).toHaveCSS('font-size', '15px')
  await expect(cut).toHaveCSS('height', '44px')
  await expect(more).toHaveCSS('width', '44px')
  await cut.tap()
  await more.press('ArrowDown')
  const menu = page.getByRole('menu', { name: 'Commands' })
  await expect(menu).toHaveCSS('width', '250px')
  await host.evaluate(h => h.draw({ version: 2 }))
  await expect(menu).toBeVisible()
  await menu.getByRole('menuitem', { name: 'Copy' }).tap()
  const apple = await page.evaluate(() => /Mac|iPhone|iPad|iPod/.test(navigator.platform))
  await paste.press(apple ? 'Meta+p' : 'Control+p')
  await more.tap()
  const stale = await menu.getByRole('menuitem', { name: 'Link' }).elementHandle()
  await host.evaluate(h => h.draw({ unavailable: true }))
  await expect(menu).toHaveCount(0)
  await stale!.evaluate(el => (el as HTMLButtonElement).click())
  await expect(strip.getByRole('button', { name: 'Copy' })).toBeDisabled()
  await host.evaluate(h => h.draw({ blocked: true }))
  await expect(strip.locator('button:enabled')).toHaveCount(0)
  await host.evaluate(h => h.draw({ count: 2 }))
  await expect(more).toHaveCount(0)
  await cut.tap()
  expect(await host.evaluate(h => h.events)).toEqual(['Cut1', 'Copy2', 'Paste2', 'Cut1'])
  await host.evaluate(h => h.dispose())
})

test('long labels, RTL and narrow layouts keep commands reachable and drop stale targets', async ({
  page,
}) => {
  const host = await mount(page)
  const strip = page.locator('.sl-edit-strip')
  const more = strip.locator('.sl-edit-more')
  const paste = strip.getByRole('button', { name: 'Paste' })
  await paste.focus()
  await page.locator('main').evaluate(el => (el.style.width = '100px'))
  await expect(more).toBeFocused()
  await expect(paste).toHaveCount(0)
  await expect.poll(async () => (await strip.boundingBox())!.width).toBeLessThanOrEqual(100)
  await page.locator('main').evaluate(el => (el.style.width = '100%'))
  await expect(paste).toBeVisible()
  await host.evaluate(h => h.draw({ count: 3, rtl: true }))
  await expect(more).toBeHidden()
  await page.locator('html').evaluate(el => (el.style.fontSize = '40px'))
  await page.locator('main').evaluate(el => (el.style.width = '262px'))
  await expect(more).toBeVisible()
  await expect.poll(async () => (await strip.boundingBox())!.width).toBeLessThanOrEqual(262)
  await page.locator('html').evaluate(el => (el.style.fontSize = ''))
  await host.evaluate(h => h.draw({ rtl: true, long: true }))
  const first = strip.getByRole('button', { name: 'Cut' })
  await expect(first).toBeVisible()
  await expect(paste).toHaveCount(0)
  expect((await more.boundingBox())!.x).toBeLessThan((await first.boundingBox())!.x)
  await more.tap()
  await page.getByRole('menuitem', { name: /Переместить/ }).tap()
  const stale = await first.elementHandle()
  await more.tap()
  await host.evaluate(h => h.draw({ remove: true }))
  await expect(page.locator('dialog')).toHaveCount(0)
  await stale!.evaluate(el => (el as HTMLButtonElement).click())
  expect(await host.evaluate(h => h.events)).toEqual(['Переместить выбранные объекты в общую папку1'])
  await host.evaluate(h => h.dispose())
})

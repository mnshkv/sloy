import { test, expect, action, duo, gesture, openRuntime } from './ui-fixtures'
import type { Page, Stack } from '@sloy/ui/stack'
import type { Scene } from '@sloy/ui'

test.use({
  ...duo,
  viewport: { width: 469, height: 669 },
  screen: { width: 951, height: 669 },
  reducedMotion: 'reduce',
})
test.beforeEach(openRuntime)

for (const name of ['hig', 'material3'] as const) {
  test('compact stack matches full navigation and the Duo rail in ' + name, async ({ page }) => {
    const layouts = []
    for (const entry of ['./index.js', './stack.js']) {
      if (entry === './stack.js') {
        await page.reload()
        await page.locator('link[rel=stylesheet]').evaluate(link => link.remove())
        await page.addStyleTag({ url: './stack.css' })
      }
      await page.addStyleTag({ url: './themes.css' })
      const api = await page.evaluateHandle(
        async ({ entry, name }) => {
          Object.defineProperty(window, 'screenX', { value: 0, configurable: true })
          const { createScene }: typeof import('@sloy/ui/stack') = await import(entry)
          const root = document.querySelector('main')!
          const events: string[] = []
          let axis: 'automatic' | 'horizontal' = 'automatic'
          const home: Page<string> = {
            title: 'Места',
            body: {
              kind: 'column',
              children: Array.from({ length: 40 }, (_, i) => ({ kind: 'text' as const, text: String(i) })),
            },
            toolbar: [{ placement: 'compose', label: 'Открыть', symbol: '+', on: 'open' }],
          }
          const route: Page<string> = {
            title: 'Озеро',
            body: { kind: 'text', text: 'Маршрут' },
            toolbar: [
              { placement: 'compose', label: 'Добавить', symbol: '+', on: 'add' },
              { placement: 'secondary', label: 'В архив', symbol: '↓', on: 'archive', menuOnly: true },
            ],
          }
          const host = createScene<string>(
            root,
            e => {
              if ('action' in e) {
                events.push(e.action)
                if (e.action === 'open' || e.action === 'pop') show(e.action === 'open')
              }
            },
            { axis: () => axis },
          )
          function show(open: boolean) {
            const first = { id: 'list', page: home }
            const base: Stack<string> = {
              kind: 'stack',
              pages: open ? [first, { id: 'detail', page: route }] : [first],
              back: 'pop',
              backLabel: 'К списку',
            }
            host.update({ kind: 'themed', theme: { name }, base })
          }
          show(false)
          const scroll = root.querySelector('.sl-page-scroll')!
          scroll.scrollTop = 190
          function single() {
            axis = 'horizontal'
            host.update({ kind: 'page', ...route })
          }
          return { host, events, scroll, single }
        },
        { entry, name },
      )
      const list = page.locator('[data-route=list]')
      const detail = page.locator('[data-route=detail]')
      const open = action(list, 'Открыть')
      const back = action(detail, 'К списку')
      await open.tap()
      await expect(list).toHaveJSProperty('inert', true)
      await expect(page.getByRole('toolbar')).toHaveAttribute('aria-orientation', 'vertical')
      await expect(page.locator('html')).toHaveAttribute('data-sl-theme', name)
      const positions = []
      for (const side of ['left', 'right']) {
        if (side === 'right') await api.evaluate(a => a.host.swapSide())
        await expect(page.locator('html')).toHaveAttribute('data-sl-window-side', side)
        const size = { x: side === 'left' ? 24 : 397, width: 48, height: 48 }
        expect(await back.boundingBox()).toEqual({ ...size, y: side === 'left' ? 24 : 124 })
        expect(await action(detail, 'Добавить').boundingBox()).toEqual({ ...size, y: 597 })
        positions.push(
          await detail.evaluate(el => {
            const box = el.querySelector('.sl-page-scroll')!.getBoundingClientRect()
            const title = getComputedStyle(el.querySelector('h1')!)
            return [box.x, box.width, title.fontSize, title.color]
          }),
        )
      }
      layouts.push(positions)
      await action(detail, 'Добавить').tap()
      await gesture(detail, 240, 1, 'touchcancel')
      await expect(back).toBeVisible()
      await back.tap()
      await expect(detail).toHaveCount(0)
      await open.tap()
      await gesture(detail, 240)
      await expect(detail).toHaveCount(0)
      await expect(list).toHaveJSProperty('inert', false)
      expect(await api.evaluate(a => a.events)).toEqual(['open', 'add', 'pop', 'open', 'pop'])
      expect(await api.evaluate(a => a.scroll.isConnected && a.scroll.scrollTop)).toBe(190)
      await api.evaluate(a => a.single())
      await expect(page.getByRole('toolbar')).toHaveAttribute('aria-orientation', 'horizontal')
      await expect(action(page, 'Добавить')).toBeVisible()
      await action(page, 'Ещё').tap()
      const item = page.getByRole('menuitem', { name: 'В архив' })
      await expect(item).toHaveCSS('min-height', '46px')
      await item.tap()
      await expect(page.getByRole('dialog')).toHaveCount(0)
      expect(await api.evaluate(a => a.events.at(-1))).toBe('archive')
      await expect(page.locator('[data-route]')).toHaveCount(0)
      await api.evaluate(a => a.host.dispose())
      await expect(page.locator('main')).toBeEmpty()
      expect(await page.locator('html').getAttribute('data-sl-window-side')).toBeNull()
      await api.dispose()
    }
    expect(layouts[1]).toEqual(layouts[0])
  })
}

test('unsupported stack frames from Wasm point to the full renderer', async ({ page }) => {
  const errors = await page.evaluate(async entry => {
    const { createScene }: typeof import('@sloy/ui') = await import(entry)
    const base = { kind: 'page', title: 'Места', body: { kind: 'text', text: 'Озеро' } } as const
    const page = { title: 'Места', body: { kind: 'badge', text: 'Новое' } } as const
    const panes = { sidebar: base, content: base, detail: base, showSidebar: true }
    const items = [{ id: 'a', label: 'A', symbol: '+', on: 'a' }]
    const alert = { id: 'a', title: 'A', message: 'B', dismiss: 'close' }
    const frames: Scene<string>[] = [
      { kind: 'stack', back: 'pop', pages: [{ id: 'list', page }] },
      { kind: 'tabs', content: base, items, selected: 'a' },
      { kind: 'split', current: 'content', ...panes, back: 'back', dismiss: 'close' },
      { kind: 'presented', base, sheet: { ...base, id: 'form', cancel: 'close', confirm: 'save' } },
      { kind: 'themed', theme: { name: 'hig' }, base: { kind: 'alert', base, alert } },
      {
        ...base,
        toolbar: [
          { placement: 'primary', label: 'Отменить', on: 'undo', symbol: '↶', editorCommand: 'undo' },
        ],
      },
    ]
    return frames.map(frame => {
      const host = createScene<string>(document.querySelector('main')!, () => {})
      try {
        host.update(frame)
      } catch (error) {
        if (!(error instanceof TypeError)) throw error
        return error.message
      } finally {
        host.dispose()
      }
    })
  }, './stack.js')
  expect(errors).toEqual(
    ['badge', 'tabs', 'split', 'presented', 'alert', 'editor commands'].map(kind =>
      expect.stringMatching(new RegExp('@sloy/ui.*base\\.css.*' + kind)),
    ),
  )
})

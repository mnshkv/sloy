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
            overlay: { kind: 'button', text: 'Масштаб', on: 'zoom' },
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
        expect(await detail.locator('.sl-motion-body > .sl-page-overlay').boundingBox()).toEqual(
          await detail.locator('.sl-page-scroll').boundingBox(),
        )
        const content = await detail.locator('.sl-page-scroll').boundingBox()
        // A fixed child of a sliding page belongs to its content viewport.
        // It must not jump out over the rail when the transition finishes.
        const cover = await page.addStyleTag({
          content:
            '.sl-page-overlay > button { position:fixed; inset:0; width:100%; height:100%; margin:0 }',
        })
        expect(await action(detail, 'Масштаб').boundingBox()).toEqual(content)
        await back.tap({ trial: true })
        await cover.evaluate(el => {
          el.parentNode?.removeChild(el)
        })
        // Reading direction changes the Back glyph but not the physical rail.
        await page.locator('html').evaluate(el => el.setAttribute('dir', 'rtl'))
        expect(await back.boundingBox()).toEqual({ ...size, y: side === 'left' ? 24 : 124 })
        expect(await detail.locator('.sl-page-overlay').boundingBox()).toEqual(content)
        await page.locator('html').evaluate(el => el.setAttribute('dir', 'ltr'))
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
      expect(await page.locator('.sl-page-overlay').boundingBox()).toEqual(
        await page.locator('.sl-page-scroll').boundingBox(),
      )
      await action(page, 'Масштаб').tap()
      expect(await api.evaluate(a => a.events.at(-1))).toBe('zoom')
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

for (const entry of ['./stack.js', './index.js']) {
  test(
    'a single page creates its first toolbar without replacing a focused scrollport in ' + entry,
    async ({ page }) => {
      if (entry === './stack.js') {
        await page.locator('link[rel=stylesheet]').evaluate(link => link.remove())
        await page.addStyleTag({ url: './stack.css' })
      }
      const seen = await page.evaluate(async entry => {
        const { createScene }: typeof import('@sloy/ui/stack') = await import(entry)
        const root = document.querySelector('main')!
        const calls: string[] = []
        const app = createScene<string>(
          root,
          event => {
            if ('action' in event) calls.push(event.action)
          },
          { axis: () => 'vertical' },
        )
        const page: Page<string> = {
          title: 'Проект',
          body: {
            kind: 'column',
            children: [
              { kind: 'field', label: 'Имя', value: 'Новая папка', on: 'input' },
              ...Array.from({ length: 64 }, (_, i) => ({ kind: 'text' as const, text: 'Строка ' + i })),
            ],
          },
        }
        const show = () => app.update({ kind: 'page', ...page })
        show()
        const clean = !root.querySelector('.sl-toolbar,.sl-motion-body,.sl-motion-clip')
        const scroll = root.querySelector<HTMLElement>('.sl-page-scroll')!
        const field = root.querySelector('input')!
        field.focus({ preventScroll: true })
        field.setSelectionRange(1, 4)
        scroll.scrollTop = 180
        const mark = root.querySelectorAll<HTMLElement>('.sl-text')[6]
        // On Duo the title uses container units. When its height changes,
        // scroll anchoring may adjust scrollTop to keep the same line in view.
        const before = mark.getBoundingClientRect().top
        page.toolbar = [
          { placement: 'primary', label: 'Готово', symbol: '✓', on: 'done', whenEditing: true },
          { placement: 'primary', label: 'Правка', symbol: '+', on: 'edit', whenEditing: false },
        ]
        show()
        const bar = root.querySelector<HTMLElement>('.sl-toolbar')!
        const state = [bar.getAttribute('aria-label'), bar.getAttribute('aria-orientation')]
        const done = bar.querySelector<HTMLButtonElement>('button[aria-label=Готово]')!
        done.click()
        const stable =
          document.activeElement === field &&
          root.querySelector('.sl-page-scroll') === scroll &&
          field.selectionStart === 1 &&
          field.selectionEnd === 4 &&
          before > 0 &&
          Math.abs(mark.getBoundingClientRect().top - before) < 1
        page.toolbar = undefined
        show()
        const cleared = bar.hidden
        field.blur()
        await new Promise(requestAnimationFrame)
        page.title = 'Документы'
        page.toolbar = [
          { placement: 'primary', label: 'Правка', symbol: '+', on: 'change', whenEditing: false },
        ]
        show()
        bar.querySelector<HTMLButtonElement>('button[aria-label=Правка]')!.click()
        const ready =
          !bar.hidden &&
          root.querySelectorAll('.sl-toolbar').length === 1 &&
          bar.getAttribute('aria-label') === page.title
        app.dispose()
        return { clean, stable, state, cleared, ready, calls, disposed: !root.childNodes.length }
      }, entry)
      expect(seen).toEqual({
        clean: true,
        stable: true,
        state: ['Проект', 'vertical'],
        cleared: true,
        ready: true,
        calls: ['done', 'change'],
        disposed: true,
      })
    },
  )
}

test('compact application resolves unsupported commands once and honors same-turn cancellation', async ({
  page,
}) => {
  const events = await page.evaluate(async path => {
    const { effects }: typeof import('../packages/sloy/src/effects') = await import(path)
    const events: unknown[] = []
    const host = effects(event => events.push(event))
    host.initial({ revision: 0, rows: [] })
    host.run!([
      { platform: [1, { copyText: 'example' }] },
      { pickPhoto: [2, 'cover', 'rearCamera'] },
      { platform: [3, 'keepScreenAwake'] },
      { cancel: 3 },
      { pickPhoto: [4, 'other', 'library'] },
      { cancel: 4 },
      { watchDisplay: 5 },
      { cancel: 5 },
      { releasePhoto: 'unused' },
      { after: [6, 0] },
      { cancel: 6 },
    ])
    if (events.length) throw new Error('Reentrant completion')
    await Promise.resolve()
    host.run!([
      { platform: [7, { setBadge: 2 }] },
      { pickPhoto: [8, 'cover', 'frontCamera'] },
      { after: [9, 0] },
    ])
    host.dispose!()
    await new Promise(done => requestAnimationFrame(done))
    return events
  }, './effects.js')
  expect(events).toEqual([
    { resolve: [1, { platform: 'unavailable' }] },
    { resolve: [2, { photo: { Err: 'unavailable' } }] },
  ])
})

test('images are opt-in at all depths and leave Page and ordinary Stack unchanged', async ({ page }) => {
  const errors = await page.evaluate(
    async entries => {
      const failures = []
      for (const entry of entries) {
        const { createView }: typeof import('@sloy/ui') = await import(entry)
        const host = createView(document.querySelector('main')!, () => {})
        const image = {
          kind: 'image' as const,
          source: 'unavailable',
          height: 80,
          alt: 'Фото',
          fit: 'cover' as const,
        }
        try {
          host.update({
            kind: 'column',
            children: [entry === './stack-images.js' ? { kind: 'avatar', name: 'А', size: 60 } : image],
          })
        } catch (error) {
          if (!(error instanceof TypeError)) throw error
          failures.push(error.message)
        } finally {
          host.dispose()
        }
      }
      return failures
    },
    ['./page.js', './stack.js', './stack-images.js'],
  )
  expect(errors).toEqual(
    ['image', 'image', 'avatar'].map(name => expect.stringMatching(new RegExp('@sloy/ui.*' + name))),
  )
})

test('image Stack drops late loads in a scrolling row and preserves its fallback height', async ({
  page,
}) => {
  await page.locator('link[rel=stylesheet]').evaluate(el => el.remove())
  await page.addStyleTag({ url: './stack-images.css' })
  const bitmap =
    '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="16"><rect width="32" height="16"/></svg>'
  let release!: () => void
  const pending = new Promise<void>(resolve => {
    release = resolve
  })
  await page.route('**/delayed.svg', async route => {
    await pending
    await route.fulfill({ contentType: 'image/svg+xml', body: bitmap }).catch(() => {})
  })
  await page.route('**/fine.svg', route => route.fulfill({ contentType: 'image/svg+xml', body: bitmap }))
  await page.route('**/missing.svg', route => route.abort('internetdisconnected'))
  const model = await page.evaluateHandle(async path => {
    const { createView }: typeof import('@sloy/ui/stack-images') = await import(path)
    const root = document.querySelector('main')!
    root.style.cssText = 'height:180px;overflow:auto;width:300px'
    const host = createView<string>(root, () => {}, {
      scrollRoot: root,
      images: { slow: '/delayed.svg', ok: '/fine.svg', offline: '/missing.svg' },
    })
    const update = (source: string) =>
      host.update({
        kind: 'section',
        title: '',
        rowHeight: 72,
        children: Array.from({ length: 60 }, (_, i) => ({
          kind: 'keyed',
          key: String(i),
          body: {
            kind: 'image',
            source: i === 0 ? source : 'ok',
            alt: source + '-' + i,
            height: 72,
            fit: 'contain',
          },
        })),
      })
    update('slow')
    return { update, dispose: host.dispose, root }
  }, './stack-images.js')
  try {
    const old = page.getByRole('img', { name: 'slow-0', exact: true })
    const original = await old.locator('img').elementHandle()
    await model.evaluate(m => {
      m.root.scrollTop = 52
      m.update('ok')
    })
    const preview = page.getByRole('img', { name: 'ok-0', exact: true })
    await expect(preview).toHaveAttribute('data-loaded', '')
    await expect(preview.locator('img')).toHaveCSS('object-fit', 'contain')
    await model.evaluate(m => m.update('offline'))
    const fallback = page.getByRole('img', { name: 'offline-0', exact: true })
    await expect(fallback.locator('img')).toHaveCount(0)
    release()
    await original!.evaluate(el => el.dispatchEvent(new Event('load')))
    await expect(fallback).not.toHaveAttribute('data-loaded', '')
    await expect(fallback).toHaveCSS('height', '72px')
    await expect(fallback.locator('span')).toBeVisible()
    await model.evaluate(m => {
      m.root.scrollTop = m.root.scrollHeight
    })
    await expect(page.getByRole('img', { name: 'offline-59', exact: true })).toHaveAttribute(
      'data-loaded',
      '',
    )
    await expect(fallback).toHaveCount(0)
  } finally {
    release()
    await model.evaluate(m => m.dispose())
  }
})

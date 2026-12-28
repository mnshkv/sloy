import { test, expect, action, duo, openRuntime } from './ui-fixtures'
import type { Scene } from '@sloy/ui'
import type { Page } from '@playwright/test'

test.use({ ...duo, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)

test('a nonmodal overlay preserves the focused body, scroll and actions across updates', async ({
  page,
}) => {
  for (const compact of [false, true]) {
    const model = await page.evaluateHandle(
      async entry => {
        const { createScene }: typeof import('@sloy/ui/page') = await import(entry)
        const actions: string[] = []
        const root = document.querySelector('main')!
        const host = createScene<string>(root, e => {
          if ('action' in e) actions.push(e.action)
        })
        const body = {
          kind: 'column' as const,
          children: [
            { kind: 'field' as const, label: 'Поиск', on: 'type', value: 'План' },
            ...Array.from({ length: 32 }, (_, i) => ({
              kind: 'button' as const,
              text: String(i),
              on: String(i),
            })),
          ],
        }
        function show(on?: string) {
          host.update({
            kind: 'page',
            title: 'Идеи',
            body,
            ...(on ? { overlay: { kind: 'button', text: 'Отменить', on } as const } : {}),
          })
        }
        show()
        const field = root.querySelector('input')!
        field.focus()
        field.setSelectionRange(1, 3)
        const scroll = root.querySelector<HTMLElement>('.sl-page-scroll')!
        root.querySelector<HTMLElement>('.sl-page-body')!.style.cssText = 'position:relative; z-index:9999'
        show('one')
        show('two')
        return { host, show, field, scroll, actions }
      },
      await loadProfile(page, compact),
    )
    expect(
      await model.evaluate(({ field }) => [
        document.activeElement === field,
        field.selectionStart,
        field.selectionEnd,
      ]),
    ).toEqual([true, 1, 3])
    const undo = action(page, 'Отменить')
    const box = await undo.boundingBox()
    await action(page, '0').tap()
    await model.evaluate(m => (m.scroll.scrollTop = 400))
    expect(await undo.boundingBox()).toEqual(box)
    await undo.tap()
    await model.evaluate(m => m.show())
    await expect(page.locator('.sl-page-overlay')).toHaveCount(0)
    expect(await model.evaluate(m => [m.actions, m.scroll.isConnected, m.scroll.scrollTop])).toEqual([
      ['0', 'two'],
      true,
      400,
    ])
    await model.evaluate(m => {
      m.show('three')
      m.host.dispose()
    })
    await expect(page.locator('main')).toBeEmpty()
    await model.dispose()
  }
})

test('an untitled windowed list in a layer receives the available width and its own scroll', async ({
  page,
}) => {
  const model = await page.evaluateHandle(
    async entry => {
      const { createScene }: typeof import('@sloy/ui/page') = await import(entry)
      const events: string[] = []
      const host = createScene<string>(document.querySelector('main')!, e => {
        if ('action' in e) events.push(e.action)
      })
      const show = (key: string) =>
        host.update({
          kind: 'page',
          title: 'Список',
          body: { kind: 'text', text: 'Детали' },
          overlay: {
            kind: 'keyed',
            key,
            body: {
              kind: 'section',
              title: '',
              rowHeight: 56,
              children: Array.from({ length: 1000 }, (_, i) => ({
                kind: 'button',
                text: 'Выбрать ' + i,
                on: String(i),
              })),
            },
          },
        })
      show('one')
      return { host, events, show }
    },
    await loadProfile(page, true),
  )
  const layer = page.locator('.sl-page-overlay')
  await expect(action(layer, 'Выбрать 0')).toBeInViewport()
  expect((await action(layer, 'Выбрать 0').boundingBox())!.width).toBeGreaterThan(200)
  await layer.evaluate(el => (el.scrollTop = el.scrollHeight))
  await action(layer, 'Выбрать 999').tap()
  expect(await layer.locator('.sl-window-row').count()).toBeLessThan(48)
  expect(await model.evaluate(m => m.events)).toEqual(['999'])
  await expect(page.locator('.sl-page-scroll')).toHaveJSProperty('scrollTop', 0)
  await model.evaluate(m => m.show('one'))
  await expect(action(layer, 'Выбрать 999')).toBeInViewport()
  await model.evaluate(m => m.show('two'))
  await expect(action(layer, 'Выбрать 0')).toBeInViewport()
  await expect(layer).toHaveJSProperty('scrollTop', 0)
  await model.evaluate(m => m.host.dispose())
})

async function loadProfile(page: Page, compact: boolean) {
  if (!compact) return './index.js'
  // Discard the previous document and its full stylesheet before testing the subset.
  await page.reload()
  await page.locator('link[rel=stylesheet]').evaluate(link => link.remove())
  await page.addStyleTag({ url: './page.css' })
  return './page.js'
}

test('page.js with page.css matches the full form layout and keeps a focused keyed field', async ({
  page,
}) => {
  const layouts = []
  for (const compact of [false, true]) {
    const entry = await loadProfile(page, compact)
    const model = await page.evaluateHandle(async entry => {
      const { createScene }: typeof import('@sloy/ui/page') = await import(entry)
      const inputs: [string, string][] = []
      const scene = createScene<string>(document.querySelector('main')!, event => {
        if ('input' in event) inputs.push(event.input)
      })
      const show = (reorder: boolean) => {
        const field = {
          kind: 'keyed',
          key: 'name',
          body: {
            kind: 'field',
            label: 'Имя',
            value: inputs.at(-1)?.[1] ?? '',
            on: reorder ? 'after' : 'before',
          },
        } as const
        const count = {
          kind: 'keyed',
          key: 'count',
          body: { kind: 'stepper', label: 'Мест', value: 1, min: 1, max: 3, on: 'count' },
        } as const
        scene.update({
          kind: 'page',
          title: 'Профиль',
          body: { kind: 'column', children: reorder ? [count, field] : [field, count] },
        })
      }
      show(false)
      return { show, inputs, dispose: scene.dispose }
    }, entry)
    const field = page.getByRole('textbox', { name: 'Имя' })
    const plus = action(page, 'Мест +1')
    await expect(field).toBeInViewport({ ratio: 1 })
    await expect(plus).toBeInViewport({ ratio: 1 })
    await expect(action(page, 'Мест −1')).toBeDisabled()
    const layout = await page.locator('main input, main button').evaluateAll(nodes =>
      nodes.map(node => {
        const { x, y, width, height } = node.getBoundingClientRect()
        const { fontSize, backgroundColor, borderRadius } = getComputedStyle(node)
        return { x, y, width, height, fontSize, backgroundColor, borderRadius }
      }),
    )
    expect(layout).toHaveLength(3)
    for (const box of layout) expect(box.height).toBeGreaterThanOrEqual(44)
    layouts.push(layout)

    const original = await field.elementHandle()
    await field.fill('Ира')
    await model.evaluate(m => {
      m.show(true)
      m.show(true)
    })
    await expect(field).toBeFocused()
    expect(await original.evaluate(node => node === document.activeElement)).toBe(true)
    expect((await plus.boundingBox())!.y).toBeLessThan((await field.boundingBox())!.y)
    await page.keyboard.insertText('!')
    await expect(field).toHaveValue('Ира!')
    await plus.click()
    expect(await model.evaluate(m => m.inputs)).toEqual([
      ['before', 'Ира'],
      ['after', 'Ира!'],
      ['count', '2'],
    ])
    await model.evaluate(m => m.dispose())
    await model.dispose()
  }
  expect(layouts[1]).toEqual(layouts[0])
})

test('page.js points unsupported controls and navigation to the full SDK', async ({ page }) => {
  const errors = await page.evaluate(async entry => {
    // Rust can send a full scene at runtime, outside TypeScript's checks.
    const { createScene }: typeof import('@sloy/ui') = await import(entry)
    const frame = { title: 'Статус', body: { kind: 'badge', text: 'Новый' } } as const
    const cases: Scene<string>[] = [
      { kind: 'page', ...frame },
      { kind: 'stack', pages: [{ id: 'status', page: frame }], back: 'back' },
      {
        kind: 'page',
        ...frame,
        toolbar: [{ placement: 'navigation', label: 'Назад', symbol: '‹', on: 'back' }],
      },
      {
        kind: 'themed',
        theme: { name: 'hig' },
        base: {
          kind: 'alert',
          base: { kind: 'page', ...frame },
          alert: { id: 'prompt', title: 'Заголовок', message: 'Сообщение', dismiss: 'close' },
        },
      },
    ]
    return cases.map(input => {
      const host = createScene<string>(document.querySelector('main')!, () => {})
      try {
        host.update(input)
      } catch (error) {
        if (!(error instanceof TypeError)) throw error
        return error.message
      } finally {
        host.dispose()
      }
    })
  }, './page.js')
  expect(errors).toEqual([
    expect.stringMatching(/@sloy\/ui.*base\.css.*badge/),
    expect.stringMatching(/@sloy\/ui.*base\.css.*stack/),
    expect.stringMatching(/@sloy\/ui.*base\.css.*toolbars/),
    expect.stringMatching(/@sloy\/ui.*base\.css.*alert/),
  ])
})

test('single-page controls retain their layout, theme and search in both profiles', async ({ page }) => {
  const layouts = []
  for (const compact of [false, true]) {
    const entry = await loadProfile(page, compact)
    await page.addStyleTag({ url: './themes.css' })
    const signatures = await page.evaluate(async entry => {
      const { createScene }: typeof import('@sloy/ui/page') = await import(entry)
      const events: string[] = []
      const root = document.querySelector('main')!
      const host = createScene<string>(root, event => {
        if ('action' in event) events.push(event.action)
      })
      const frames = []
      for (const name of ['hig', 'material3']) {
        host.update({
          kind: 'themed',
          theme: { name },
          base: {
            kind: 'page',
            title: 'Настройки',
            onAppear: 'ready',
            search: { label: 'Поиск', value: '', on: 'filter' },
            body: {
              kind: 'list',
              children: [
                { kind: 'navigationLink', text: 'Профиль', on: 'open' },
                { kind: 'slider', label: 'Громкость', value: 4, min: 0, max: 10, on: 'set' },
                { kind: 'progress', label: 'Загрузка', value: 1, total: 2 },
                { kind: 'toggle', label: 'Выбран', checked: true, on: 'select' },
                { kind: 'switch', label: 'Звук', checked: false, on: 'sound' },
                {
                  kind: 'picker',
                  label: 'День',
                  value: 'sun',
                  options: [
                    ['sun', 'Вс'],
                    ['mon', 'Пн'],
                  ],
                  on: 'day',
                },
                { kind: 'textEditor', label: 'Описание', value: 'Привет', on: 'edit' },
                {
                  kind: 'styled',
                  style: { buttonStyle: 'prominent' },
                  body: { kind: 'button', text: 'Сохранить', on: 'save' },
                },
              ],
            },
          },
        })
        await new Promise(resolve => requestAnimationFrame(resolve))
        const scroller = root.querySelector<HTMLElement>('.sl-page-scroll')!
        if (scroller.scrollWidth > scroller.clientWidth) throw Error('Horizontal overflow')
        frames.push(
          Array.from(
            scroller.querySelectorAll('button, input, select, textarea, [role=progressbar]'),
            el => {
              const { x, y, width, height } = el.getBoundingClientRect()
              const { color, backgroundColor, borderRadius, fontSize } = getComputedStyle(el)
              return { x, y, width, height, color, backgroundColor, borderRadius, fontSize }
            },
          ),
        )
      }
      host.dispose()
      return { events, frames }
    }, entry)
    expect(signatures.events).toEqual(['ready'])
    expect(signatures.frames[0].length).toBeGreaterThanOrEqual(9)
    expect(signatures.frames[0]).not.toEqual(signatures.frames[1])
    layouts.push(signatures.frames)
  }
  expect(layouts[1]).toEqual(layouts[0])
})

test('a toolbar-free page leaves the outer rail clear across Duo window swaps and releases its theme', async ({
  page,
}) => {
  await page.setViewportSize({ width: 469, height: 669 })
  for (const compact of [false, true]) {
    const entry = await loadProfile(page, compact)
    const result = await page.evaluate(async entry => {
      const { createScene }: typeof import('@sloy/ui/page') = await import(entry)
      const html = document.documentElement
      html.dataset.slTheme = 'app'
      const root = document.querySelector('main')!
      const host = createScene<string>(root, () => {})
      const frame = { kind: 'page', title: 'Экран', body: { kind: 'text', text: 'Текст' } } as const
      const themed = { kind: 'themed', theme: { name: 'hig' }, base: frame } as const
      const layout = () => {
        const rect = root.querySelector('.sl-page-scroll')!.getBoundingClientRect()
        return { side: html.dataset.slWindowSide, left: rect.left, right: innerWidth - rect.right }
      }
      host.update(themed)
      const before = layout()
      host.swapSide()
      await new Promise(resolve => requestAnimationFrame(resolve))
      const after = layout()
      host.update(frame)
      const plain = html.dataset.slTheme
      host.update(themed)
      host.dispose()
      return {
        before,
        after,
        plain,
        restored: html.dataset.slTheme,
        empty:
          !root.firstChild && !root.hasAttribute('data-axis') && !html.hasAttribute('data-sl-window-side'),
      }
    }, entry)
    expect([result.before, result.after]).toEqual(
      expect.arrayContaining([
        { side: 'left', left: 84, right: 12 },
        { side: 'right', left: 12, right: 84 },
      ]),
    )
    expect(result.plain).toBe('app')
    expect(result.restored).toBe('app')
    expect(result.empty).toBe(true)
  }
})

test('a toggle button exposes both pressed states and clears them on reuse', async ({ page }) => {
  for (const compact of [false, true]) {
    const entry = await loadProfile(page, compact)
    const model = await page.evaluateHandle(async entry => {
      const { createScene }: typeof import('@sloy/ui/page') = await import(entry)
      const actions: string[] = []
      const view = createScene<string>(document.querySelector('main')!, event => {
        if ('action' in event) actions.push(event.action)
      })
      const show = (pressed?: boolean) =>
        view.update({
          kind: 'page',
          title: 'Коллекция',
          body: { kind: 'button', text: 'В избранном', on: pressed ? 'remove' : 'add', pressed },
        })
      show(false)
      return { show, actions, dispose: view.dispose }
    }, entry)
    const button = page.getByRole('button', { name: 'В избранном' })
    await expect(button).toHaveAttribute('aria-pressed', 'false')
    await button.focus()
    await page.keyboard.press('Space')
    await model.evaluate(m => m.show(true))
    await expect(button).toBeFocused()
    await expect(button).toHaveAttribute('aria-pressed', 'true')
    await expect(button).not.toHaveCSS('box-shadow', 'none')
    await page.keyboard.press('Enter')
    await model.evaluate(m => m.show())
    await expect(button).toBeFocused()
    expect(await button.getAttribute('aria-pressed')).toBeNull()
    expect(await model.evaluate(m => m.actions)).toEqual(['add', 'remove'])
    await model.evaluate(m => m.dispose())
  }
})

for (const compact of [true, false]) {
  test(
    (compact ? 'Page' : 'Full') + ' keeps an inline search independent of the sticky query',
    async ({ page }) => {
      const entry = await loadProfile(page, compact)
      const model = await page.evaluateHandle(async entry => {
        const { createScene }: typeof import('@sloy/ui/page') = await import(entry)
        const events: import('@sloy/ui').UiEvent<string>[] = []
        const root = document.querySelector('main')!
        root.dir = 'rtl'
        let query = ''
        let changed = false
        let disabled = false
        const host = createScene<string>(
          root,
          event => {
            events.push(event)
            if ('input' in event) {
              query = event.input[1]
              render()
            }
          },
          { clearSearchLabel: 'Reset' },
        )
        function render() {
          host.update({
            kind: 'page',
            title: 'Города',
            search: { label: 'Везде', value: 'Область', on: 'global' },
            body: {
              kind: 'styled',
              style: { disabled },
              body: {
                kind: 'card',
                children: [
                  {
                    kind: 'keyed',
                    key: 'city',
                    body: {
                      kind: 'searchField',
                      label: changed ? 'Город' : 'Фильтр',
                      value: query,
                      on: changed ? 'filter2' : 'filter',
                      submit: changed ? 'find2' : 'find',
                    },
                  },
                ],
              },
            },
          })
        }
        render()
        const input = root.querySelector<HTMLInputElement>('[data-key="city"] input')!
        return {
          input,
          events,
          host,
          rebind() {
            changed = true
            render()
          },
          disable() {
            disabled = true
            render()
          },
          enable() {
            disabled = false
            render()
          },
        }
      }, entry)
      const global = page.getByRole('searchbox', { name: 'Везде' })
      const local = page.locator('[data-key="city"]')
      const input = local.getByRole('searchbox')
      const clear = local.getByRole('button', { name: 'Reset' })
      await expect(local).toHaveCSS('position', 'static')
      await expect(local).toHaveAccessibleName('Фильтр')
      await expect(clear).toBeHidden()
      await input.fill('Рим')
      await model.evaluate(m => m.rebind())
      await expect(input).toHaveAccessibleName('Город')
      await expect(input).toBeFocused()
      await input.press('Enter')
      await expect(input).not.toBeFocused()
      await clear.click()
      await expect(input).toHaveValue('')
      await expect(input).toBeFocused()
      await input.fill('Киото')
      await input.press('Escape')
      await expect(input).toBeFocused()
      await input.press('Escape')
      await expect(input).not.toBeFocused()
      await input.focus()
      await model.evaluate(m => {
        m.input.dispatchEvent(new CompositionEvent('compositionstart'))
        m.input.value = '京'
        m.input.dispatchEvent(new InputEvent('input', { isComposing: true }))
        m.input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
        m.rebind()
        m.input.value = '京都'
        m.input.dispatchEvent(new CompositionEvent('compositionend'))
        m.input.dispatchEvent(new InputEvent('input'))
      })
      await expect(input).toHaveValue('京都')
      await expect(input).toBeFocused()
      await model.evaluate(m => {
        m.input.dispatchEvent(new CompositionEvent('compositionstart'))
        m.input.value = 'late'
        m.disable()
        m.input.dispatchEvent(new CompositionEvent('compositionend'))
        m.input.dispatchEvent(new InputEvent('input'))
        m.input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
      })
      await expect(input).toHaveValue('京都')
      await expect(input).toBeDisabled()
      await expect(clear).toBeDisabled()
      await expect(global).toBeEnabled()
      await expect(global).toHaveValue('Область')
      expect(await local.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
      await model.evaluate(m => {
        m.enable()
        m.input.dispatchEvent(new CompositionEvent('compositionstart'))
        m.input.value = 'stale'
        m.input.dispatchEvent(new CompositionEvent('compositionend'))
        m.host.dispose()
      })
      expect(await model.evaluate(m => m.events)).toEqual([
        { input: ['filter', 'Рим'] },
        { action: 'find2' },
        { input: ['filter2', ''] },
        { input: ['filter2', 'Киото'] },
        { input: ['filter2', ''] },
        { input: ['filter2', '京都'] },
      ])
    },
  )
}

test('sliders and steppers use the same reachable range, keyboard increments and button labels', async ({
  page,
}) => {
  for (const compact of [true, false]) {
    const entry = await loadProfile(page, compact)
    const model = await page.evaluateHandle(async entry => {
      const { createView }: typeof import('@sloy/ui/page') = await import(entry)
      const events: [string, string][] = []
      const host = createView<string>(document.querySelector('main')!, event => {
        if ('input' in event) {
          events.push(event.input)
          show(Number(event.input[1]), 6)
        }
      })
      const show = (value: number, step?: number, disabled = false) => {
        const range = { min: -5, max: 10, value, step }
        host.update({
          kind: 'styled',
          style: { disabled },
          body: {
            kind: 'card',
            children: [
              { kind: 'slider', label: 'Громкость', on: 'volume', ...range },
              { kind: 'stepper', label: 'Количество', on: 'qty', ...range },
            ],
          },
        })
      }
      show(-2, 6)
      return { host, show, events }
    }, entry)
    const slider = page.getByRole('slider', { name: 'Громкость' })
    const plus = action(page, 'Количество +6')
    const minus = action(page, 'Количество −6')
    await expect(slider).toHaveValue('1')
    await expect(slider).toHaveAttribute('step', '6')
    await expect(slider).toHaveAttribute('max', '7')
    await expect(page.locator('output')).toHaveText('1')
    await plus.click()
    await expect(plus).toBeDisabled()
    await expect(slider).toHaveValue('7')
    await slider.press('ArrowLeft')
    await expect(slider).toBeFocused()
    await expect(page.locator('output')).toHaveText('1')
    await minus.click()
    await expect(minus).toBeDisabled()
    await expect(slider).toHaveValue('-5')
    await model.evaluate(m => m.show(10, 50))
    await expect(slider).toBeDisabled()
    await expect(action(page, 'Количество +50')).toBeDisabled()
    await model.evaluate(m => m.show(1, 6, true))
    await expect(plus).toBeDisabled()
    await expect(minus).toBeDisabled()
    await expect(slider).toBeDisabled()
    await model.evaluate(m => m.show(4))
    await expect(slider).toHaveAttribute('step', '1')
    await expect(slider).toHaveValue('4')
    await expect(slider).toBeEnabled()
    await expect(action(page, 'Количество +1')).toBeEnabled()
    expect(
      await model.evaluate(m => {
        m.host.dispose()
        return m.events
      }),
    ).toEqual([
      ['qty', '7'],
      ['volume', '1'],
      ['qty', '-5'],
    ])
  }
})

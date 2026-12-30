import { action, duo, expect, openRuntime, phone, test } from './ui-fixtures'
import type { Page } from '@playwright/test'

test.use({ ...duo, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)

test('a single pinned title survives toolbar creation, compression, an axis change and removal', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 })
  const model = await page.evaluateHandle(async () => {
    const entry = './index.js'
    const { createScene }: typeof import('@sloy/ui') = await import(entry)
    let vertical = false
    const host = createScene<string>(document.querySelector('main')!, () => {}, {
      axis: () => (vertical ? 'vertical' : 'horizontal'),
    })
    function draw(title: string, commands: number, inlineTitle: boolean) {
      host.update({
        kind: 'page',
        title,
        inlineTitle,
        toolbar: Array.from({ length: commands }, (_, i) => ({
          label: i ? 'Действие ' + i : 'Назад',
          symbol: String(i),
          on: String(i),
          placement: i ? ('primary' as const) : ('navigation' as const),
        })),
        body: {
          kind: 'column',
          children: Array.from({ length: 60 }, (_, i) => ({ kind: 'text', text: String(i) })),
        },
        bottomBar: { kind: 'button', text: 'Ответить', on: 'reply' },
      })
    }
    draw('Разговор', 0, true)
    const title = document.querySelector('h1')
    return {
      draw,
      dispose: host.dispose,
      same: () => title === document.querySelector('h1'),
      toggle: () => {
        vertical = !vertical
        window.dispatchEvent(new Event('resize'))
      },
    }
  })
  const heading = page.getByRole('heading', { level: 1 })
  const bar = page.getByRole('toolbar')
  const body = page.locator('.sl-page-scroll')
  await expect(heading).toHaveText('Разговор')
  await body.evaluate(el => (el.scrollTop = 240))
  await model.evaluate(m => m.draw('Название длиннее свободного места в панели', 6, true))
  await expect(bar.getByRole('heading')).toHaveCount(1)
  await expect(action(page, 'Назад')).toBeInViewport({ ratio: 1 })
  await expect(bar.locator('.sl-more')).toBeInViewport({ ratio: 1 })
  const title = (await heading.boundingBox())!
  expect(title.width).toBeGreaterThanOrEqual(100)
  for (const button of await bar.locator('button:visible').all()) {
    const box = (await button.boundingBox())!
    expect(box.x + box.width <= title.x || box.x >= title.x + title.width).toBe(true)
  }
  await model.evaluate(m => m.toggle())
  await expect(bar).toHaveAttribute('aria-orientation', 'vertical')
  await expect(bar.getByRole('heading')).toHaveCount(0)
  await expect(heading).toHaveCount(1)
  await expect(heading).toBeInViewport({ ratio: 1 })
  const pinned = (await heading.boundingBox())!
  expect(pinned.y + pinned.height).toBeLessThanOrEqual((await body.boundingBox())!.y)
  await expect(action(page, 'Ответить')).toBeInViewport({ ratio: 1 })
  await model.evaluate(m => m.toggle())
  await expect(bar.getByRole('heading')).toHaveCount(1)
  expect(await body.evaluate(el => el.scrollTop)).toBe(240)
  await model.evaluate(m => m.draw('Ещё', 0, false))
  await expect(bar).toHaveCount(0)
  await expect(body.getByRole('heading')).toHaveText('Ещё')
  // Unpinning puts the heading back in the scrollport. The browser can
  // increase scrollTop by its height while keeping the same lines visible.
  const content = await body.locator('.sl-page-body').boundingBox()
  expect(Math.abs((await body.boundingBox())!.y - content!.y - 240)).toBeLessThanOrEqual(1)
  expect(await model.evaluate(m => m.same())).toBe(true)
  await model.evaluate(m => m.dispose())
})

test('custom navigation content keeps its header and footer outside the flexible scrollport', async ({
  page,
}) => {
  const heights = await page.evaluate(async entry => {
    const { h, navigationContent }: typeof import('@sloy/ui') = await import(entry)
    const split = document.querySelector('main')!
    split.className = 'sl-split'
    split.dataset.layout = 'stack'
    split.dataset.axis = 'vertical'
    split.style.height = '560px'
    const header = h('header', '', 'Заголовок')
    header.style.flex = 'none'
    header.style.height = '64px'
    const scroll = h('div', '', 'Список')
    scroll.style.cssText = 'flex:1; overflow:auto'
    const footer = h('footer', '', 'Итог')
    footer.style.cssText = 'flex:none; height:44px'
    const pane = h('section', 'sl-pane', navigationContent(header, scroll, footer))
    pane.style.display = 'flex'
    split.append(pane)
    return [header, scroll, footer].map(el => el.clientHeight)
  }, './index.js')
  expect(heights).toEqual([64, 452, 44])
})

test.describe('overlays in tab navigation', () => {
  test.use(phone)
  test('the final action of a tall overlay clears floating HIG tabs', async ({ page }) => {
    await page.addStyleTag({ url: './themes.css' })
    const model = await page.evaluateHandle(async entry => {
      const { createScene }: typeof import('@sloy/ui') = await import(entry)
      const actions: string[] = []
      const host = createScene<string>(document.querySelector('main')!, e => {
        if ('action' in e) actions.push(e.action)
      })
      host.update({
        kind: 'themed',
        theme: { name: 'hig' },
        base: {
          kind: 'tabs',
          selected: 'a',
          items: [
            { id: 'a', on: 'a', label: 'Главная', symbol: 'A' },
            { id: 'b', on: 'b', label: 'Архив', symbol: 'B' },
          ],
          content: {
            kind: 'page',
            title: 'Меню',
            body: { kind: 'text', text: 'Счёт' },
            overlay: {
              kind: 'column',
              children: Array.from({ length: 40 }, (_, i) => ({
                kind: 'button',
                text: String(i),
                on: String(i),
              })),
            },
          },
        },
      })
      return { host, actions }
    }, './index.js')
    await expect(page.locator('.sl-tabs')).toHaveAttribute('data-dock', 'bottom')
    await expect(action(page, '0')).toBeInViewport({ ratio: 1 })
    await page.locator('.sl-page-overlay').evaluate(el => (el.scrollTop = el.scrollHeight))
    const last = action(page, '39')
    const box = (await last.boundingBox())!
    expect(box.y + box.height).toBeLessThan((await page.getByRole('tablist').boundingBox())!.y)
    await last.tap()
    expect(await model.evaluate(m => m.actions)).toEqual(['39'])
    await model.evaluate(m => m.host.dispose())
  })
})

test('the first synchronous viewport change may update or dispose any page host', async ({ page }) => {
  for (const entry of ['./index.js', './page.js', './stack.js']) {
    const result = await page.evaluate(async entry => {
      const { createScene }: typeof import('@sloy/ui/page') = await import(entry)
      const root = document.querySelector('main')!
      const frame = { kind: 'page', title: 'Начало', body: { kind: 'text', text: 'Текст' } } as const
      const calls: string[] = []
      const host = createScene<string>(root, () => {}, {
        onChange() {
          calls.push(root.querySelector('h1')?.textContent ?? '')
          if (calls.length === 1) host.update({ ...frame, title: 'Замена' })
          else host.dispose()
        },
      })
      const count = document.body.childElementCount
      host.update(frame)
      const title = root.querySelector('h1')?.textContent
      host.dispose()
      host.update(frame)
      return {
        calls,
        title,
        empty: !root.childElementCount,
        clean: document.body.childElementCount === count,
      }
    }, entry)
    expect(result).toEqual({ calls: ['Начало', 'Начало'], title: 'Замена', empty: true, clean: true })
  }
})

test('a viewport callback can replace a stack including its sheet and alert', async ({ page }) => {
  for (const entry of ['./index.js', './stack.js']) {
    const result = await page.evaluate(async entry => {
      const { createScene }: typeof import('@sloy/ui') = await import(entry)
      const root = document.querySelector('main')!
      const count = document.body.childElementCount
      const changes: (string | null)[][] = []
      const actions: string[] = []
      const first = { title: 'Список', body: { kind: 'text', text: 'Маршрут' } } as const
      const stack = { kind: 'stack', pages: [{ id: 'home', page: first }], back: 'pop' } as const
      const host = createScene<string>(
        root,
        event => {
          if ('action' in event) actions.push(event.action)
        },
        {
          onChange() {
            changes.push(
              [...document.querySelectorAll('dialog[open]')].map(el => el.getAttribute('aria-label')),
            )
            if (changes.length === 1) host.update({ kind: 'page', ...first, title: 'Итог' })
          },
        },
      )
      host.update(
        entry === './stack.js'
          ? stack
          : {
              kind: 'alert',
              base: {
                kind: 'presented',
                base: stack,
                sheet: { ...first, id: 'edit', title: 'Правка', cancel: 'cancel', confirm: 'ok' },
              },
              alert: { id: 'prompt', title: 'Подтверждение', message: 'Закрыть?', dismiss: 'dismiss' },
            },
      )
      const title = root.querySelector('h1')?.textContent
      host.dispose()
      return { changes, actions, title, clean: document.body.childElementCount === count }
    }, entry)
    expect(result).toEqual({
      changes: [entry === './index.js' ? ['Правка', 'Подтверждение'] : [], []],
      actions: [],
      title: 'Итог',
      clean: true,
    })
  }
})

test('overflow keeps the invoked editing command when modal focus rebuilds the buttons', async ({
  page,
}) => {
  const panel = await page.evaluateHandle(async entry => {
    const { Toolbar, button }: typeof import('@sloy/ui') = await import(entry)
    const bar = new Toolbar({ label: 'Правка', overflowLabel: 'Ещё' })
    bar.el.style.cssText = 'height:260px;width:44px;'
    const field = document.createElement('input')
    document.querySelector('main')!.append(field, bar.el)
    const events: string[] = []
    const command = button('Таблица', '+', () => events.push('plain'))
    const change = () =>
      bar.set([
        {
          button: button('Печать', 'P', () => events.push('other')),
          placement: 'secondary',
          menuOnly: true,
        },
      ])
    field.onblur = change
    const open = () => {
      field.focus()
      bar.set([
        {
          button: command,
          placement: 'secondary',
          menuOnly: true,
          overflow: () => events.push('table'),
        },
      ])
      bar.el.querySelector<HTMLButtonElement>('.sl-more')!.click()
      return command.isConnected
    }
    return { open, events, command, bar, field }
  }, './index.js')
  const item = page.getByRole('menuitem', { name: 'Таблица' })
  expect(await panel.evaluate(p => p.open())).toBe(false)
  await item.tap()
  expect(await panel.evaluate(p => p.events)).toEqual(['table'])
  expect(await panel.evaluate(p => p.open())).toBe(false)
  await expect(item).toBeVisible()
  await panel.evaluate(p => {
    p.command.disabled = true
  })
  await expect(item).toHaveCount(0)
  expect(await panel.evaluate(p => p.events)).toEqual(['table'])
  await panel.evaluate(p => {
    p.field.onblur = () => p.bar.dispose()
    p.command.disabled = false
    p.open()
  })
  await expect(page.locator('dialog.sl-popup')).toHaveCount(0)
  await panel.dispose()
})

for (const entry of ['./index.js', './stack.js']) {
  test(entry + ' owns its overflow menu through editing, navigation and disposal', async ({ page }) => {
    if (entry === './stack.js') {
      await page.locator('link[rel=stylesheet]').evaluate(link => link.remove())
      await page.addStyleTag({ url: './stack.css' })
    }
    const api = await page.evaluateHandle(async entry => {
      const { createScene }: typeof import('@sloy/ui/stack') = await import(entry)
      const events: string[] = []
      const host = createScene<string>(document.querySelector('main')!, event => {
        if ('action' in event) events.push(event.action)
      })
      function show(mode: 'home' | 'editing' | 'disabled' | 'push') {
        const home = {
          id: 'home',
          page: {
            title: 'Список',
            body: { kind: 'field' as const, label: 'Название', value: '', on: 'name' },
            toolbar: [
              {
                placement: 'secondary' as const,
                label: 'В архив',
                symbol: '↓',
                menuOnly: true,
                whenEditing: mode === 'editing' ? true : undefined,
                disabled: mode === 'disabled',
                on: mode,
              },
            ],
          },
        }
        const detail = {
          id: 'note',
          page: { title: 'Запись', body: { kind: 'text', text: 'Текст' } },
        } as const
        host.update({ kind: 'stack', pages: mode === 'push' ? [home, detail] : [home], back: 'pop' })
      }
      show('editing')
      return { show, events, dispose: host.dispose }
    }, entry)
    const more = action(page, 'Ещё')
    const item = page.getByRole('menuitem', { name: 'В архив' })
    const popup = page.locator('dialog.sl-popup')
    await page.getByRole('textbox').focus()
    await more.tap()
    // Moving focus to the menu must not hide its editing-only command on blur.
    await page.evaluate(
      () =>
        new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    )
    await item.tap()
    expect(await api.evaluate(a => a.events)).toEqual(['editing'])
    await api.evaluate(a => a.show('home'))
    await more.tap()
    await api.evaluate(a => a.show('disabled'))
    await expect(popup).toHaveCount(0)
    await api.evaluate(a => a.show('home'))
    await more.tap()
    await api.evaluate(a => a.show('push'))
    await expect(popup).toHaveCount(0)
    await expect(action(page, 'Назад')).toBeVisible()
    await api.evaluate(a => a.show('home'))
    await more.tap()
    const result = await api.evaluate(a => {
      const other = document.createElement('dialog')
      document.body.append(other)
      other.showModal()
      a.dispose()
      const result = {
        other: other.open,
        dialogs: document.querySelectorAll('dialog').length,
        events: a.events,
      }
      other.close()
      other.remove()
      return result
    })
    expect(result).toEqual({ other: true, dialogs: 1, events: ['editing'] })
    await api.dispose()
  })
}

test('@webkit-gtk Duo taps skip measurement while insets, physical edges and inputs stay live', async ({
  page,
}) => {
  await page.setViewportSize({ width: 469, height: 669 })
  const model = await page.evaluateHandle(async () => {
    const entry = './index.js'
    const { observeViewport }: typeof import('@sloy/ui') = await import(entry)
    const root = document.querySelector('main')!
    const input = document.createElement('input')
    const button = document.createElement('button')
    root.append(button, input)
    let origin = 0
    Object.defineProperty(window, 'screenX', { get: () => origin, configurable: true })
    let reads = 0
    const viewport = observeViewport(root, () => {}, {
      axis: () => {
        reads++
        return 'automatic'
      },
    })
    const probe = document.body.lastElementChild as HTMLElement
    return {
      button,
      input,
      reads: () => reads,
      move: (x: number) => (origin = x),
      // Move the same amount of reserved space without resizing the window.
      inset(left: number, right: number) {
        probe.style.padding = left + 'px ' + right + 'px 0 0'
      },
      tap(offset: number) {
        button.dispatchEvent(
          new PointerEvent('pointerup', {
            pointerType: 'touch',
            clientX: 80,
            screenX: 80 + offset,
            bubbles: true,
          }),
        )
      },
      dispose: viewport.dispose,
    }
  })
  const frames = () =>
    page.evaluate(async () => {
      for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame)
    })
  const reads = () => model.evaluate(m => m.reads())
  const side = (value: string) => expect(page.locator('html')).toHaveAttribute('data-sl-window-side', value)
  await side('left')
  await frames()
  const base = await reads()
  await model.evaluate(m => {
    m.button.focus()
    for (let i = 0; i < 20; i++) m.tap(0)
  })
  await frames()
  expect(await reads()).toBe(base)
  await model.evaluate(m => m.tap(482))
  await side('right')
  await frames()
  const right = await reads()
  await model.evaluate(m => {
    m.tap(481)
    m.tap(483)
  })
  await frames()
  expect(await reads()).toBe(right)
  await model.evaluate(m => m.tap(0))
  await side('left')
  await model.evaluate(m => m.inset(84, 0))
  await frames()
  await model.evaluate(m => m.inset(0, 84))
  await side('right')
  await model.evaluate(m => m.inset(84, 0))
  await side('left')
  // A second swap also has to work without an intervening tap or resize.
  await model.evaluate(m => m.inset(0, 84))
  await side('right')
  expect(
    await model.evaluate(({ input }) => {
      const { x, y, width, height } = input.getBoundingClientRect()
      return document.elementFromPoint(x + width / 2, y + height / 2) === input
    }),
  ).toBe(true)
  await model.evaluate(m => m.inset(84, 0))
  await side('left')
  await model.evaluate(m => {
    m.inset(0, 0)
    m.move(482)
    m.tap(0)
  })
  await side('right')
  await frames()
  const before = await reads()
  await model.evaluate(m => m.input.focus())
  await expect.poll(reads).toBeGreaterThan(before)
  await model.evaluate(m => m.dispose())
  await model.dispose()
})

function duoViewport(page: Page) {
  return page.evaluateHandle(async () => {
    const entry = './index.js'
    const { observeViewport }: typeof import('@sloy/ui') = await import(entry)
    const root = document.querySelector('main')!
    root.style.position = 'fixed'
    const html = document.documentElement
    const input = document.createElement('textarea')
    root.append(input)
    const keyboards: boolean[] = []
    const observer = observeViewport(root, traits => keyboards.push(traits.keyboard))
    const probe = document.body.lastElementChild as HTMLElement
    return {
      input,
      probe,
      resize(height: number, offsetTop: number) {
        const viewport = window.visualViewport!
        Object.defineProperties(viewport, {
          height: { configurable: true, value: height },
          offsetTop: { configurable: true, value: offsetTop },
        })
        viewport.dispatchEvent(new Event('resize'))
      },
      read: () => ({
        keyboards,
        width: html.style.getPropertyValue('--sl-width'),
        scene: root.hasAttribute('data-keyboard'),
        keyboard: html.hasAttribute('data-sl-keyboard'),
        height: html.style.getPropertyValue('--sl-height'),
        top: html.style.getPropertyValue('--sl-top'),
        covered: html.style.getPropertyValue('--sl-covered'),
      }),
      dispose: observer.dispose,
    }
  })
}

test('@webkit-gtk Duo Safari chrome can resize both viewports before the fixed layer', async ({ page }) => {
  await page.setViewportSize({ width: 466, height: 678 })
  const model = await duoViewport(page)
  // On first paint Safari's fixed layer can still extend behind the browser bars.
  await model.evaluate(m => (m.probe.style.height = '678px'))
  const read = () => model.evaluate(m => m.read())
  await page.setViewportSize({ width: 382, height: 580 })
  await expect.poll(read).toMatchObject({ height: '580px' })
  expect(await read()).toMatchObject({ scene: false, keyboard: false, top: '0px' })
  await model.evaluate(m => m.probe.style.removeProperty('height'))
  await expect.poll(read).toMatchObject({ covered: '0px' })
  expect((await read()).keyboards).not.toContain(true)
  await model.evaluate(m => {
    m.input.focus()
    m.resize(310, 44)
  })
  await expect.poll(read).toMatchObject({
    scene: true,
    keyboard: true,
    height: '310px',
    top: '44px',
    covered: '226px',
  })
  await model.evaluate(m => m.resize(580, 0))
  await expect.poll(read).toMatchObject({ scene: false, keyboard: false, top: '0px', covered: '0px' })
  await model.evaluate(m => m.dispose())
  await model.dispose()
})

test('@webkit-gtk Duo keeps a live keyboard through invalid fold heights until blur or recovery', async ({
  page,
}) => {
  await page.setViewportSize({ width: 382, height: 580 })
  const model = await duoViewport(page)
  const read = () => model.evaluate(m => m.read())
  await model.evaluate(m => {
    m.input.focus()
    m.resize(311, 0)
  })
  await expect.poll(read).toMatchObject({ keyboard: true, height: '311px' })
  await model.evaluate(m => m.resize(-132, 0))
  for (const [width, height] of [
    [466, 498],
    [867, 537],
    [951, 537],
  ]) {
    await page.setViewportSize({ width, height })
    await expect.poll(read).toMatchObject({ width: width + 'px' })
    expect(await read()).toMatchObject({ keyboard: true, height: '311px', covered: height - 311 + 'px' })
  }
  await model.evaluate(m => m.resize(317, 10))
  await expect.poll(read).toMatchObject({ keyboard: true, height: '317px', top: '10px', covered: '210px' })
  await model.evaluate(m => {
    m.resize(-132, 10)
    m.input.blur()
  })
  await expect.poll(read).toMatchObject({ keyboard: false, height: '537px', top: '0px', covered: '0px' })
  await model.evaluate(m => m.dispose())
  await model.dispose()
})

type WebKitSample = [
  innerWidth: number,
  innerHeight: number,
  clientWidth: number,
  clientHeight: number,
  scrollY: number,
  visualHeight: number,
  offsetTop: number,
  elapsed?: number,
]
async function editThroughFold(page: Page, samples: WebKitSample[]) {
  const model = await duoViewport(page)
  const frames = await model.evaluate(async (m, samples) => {
    let timestamp = 0
    const frame = window.requestAnimationFrame.bind(window)
    window.requestAnimationFrame = callback => frame(() => callback(timestamp))
    m.input.focus()
    const trace = []
    const html = document.documentElement
    let corrections = 0
    window.scrollTo = () => {
      corrections++
    }
    const metric = (target: object, name: string, value: number) =>
      Object.defineProperty(target, name, { value, configurable: true })
    // Each row is one WebKit sample, including the orientationchange where
    // the visual viewport still belongs to the previous panel.
    for (const [w, h, cssW, cssH, y, visible, top, elapsed = 16] of samples) {
      timestamp += elapsed
      metric(window, 'innerWidth', w)
      metric(window, 'innerHeight', h)
      metric(window, 'scrollY', y)
      metric(html, 'clientWidth', cssW)
      metric(html, 'clientHeight', cssH)
      metric(html, 'scrollHeight', cssH)
      metric(visualViewport!, 'width', w)
      m.probe.style.width = cssW + 'px'
      m.probe.style.height = cssH + 'px'
      m.resize(visible, top)
      await new Promise(requestAnimationFrame)
      const state = m.read()
      trace.push([state.keyboard, state.height, state.top])
    }
    return { trace, corrections }
  }, samples)
  expect(frames.corrections).toBe(0)
  await model.evaluate(m => m.dispose())
  await model.dispose()
  return frames.trace
}

test('@webkit-gtk an editing WKWebView ignores mixed panel sizes and transient pans during a fold', async ({
  page,
}) => {
  const trace = await editThroughFold(page, [
    [466, 525, 466, 596, 71, 224, 71],
    [466, 525, 951, 587, 62, 439, 71],
    [466, 584, 951, 587, 12, -82, 12],
    [951, 567, 951, 587, 20, -82, 20],
    [951, 587, 951, 587, 0, -82, 0],
    [951, 587, 951, 587, 0, 587, 0],
  ])
  expect(trace.slice(0, 5).map(row => row.slice(0, 2))).toEqual(Array(5).fill([true, '224px']))
  expect(trace[5]).toEqual([false, '587px', '0px'])
})

test('@webkit-gtk an unfolding keyboard rejects inflated heights until the first coherent frame', async ({
  page,
}) => {
  const trace = await editThroughFold(page, [
    [466, 525, 466, 596, 71, 224, 71],
    [951, 528, 951, 587, 59, 431, 59],
    [951, 528, 951, 587, 59, 431, 59],
    [951, 431, 951, 587, 156, 519, 9],
    [951, 431, 951, 587, 156, 255, 156],
    [951, 587, 951, 587, 0, 587, 0],
  ])
  expect(trace).toEqual([
    [true, '224px', '71px'],
    [true, '224px', '59px'],
    [true, '224px', '59px'],
    [true, '224px', '156px'],
    [true, '255px', '156px'],
    [false, '587px', '0px'],
  ])
})

test('@webkit-gtk a rotation and a dismissed software keyboard do not pin the old height', async ({
  page,
}) => {
  const trace = await editThroughFold(page, [
    [390, 820, 390, 844, 24, 218, 24],
    [844, 366, 844, 390, 24, 349, 24],
    [466, 525, 466, 596, 71, 224, 71],
    [951, 587, 951, 587, 0, 587, 0],
    [951, 528, 951, 587, 59, 431, 59],
  ])
  expect(trace[1]).toEqual([false, '349px', '24px'])
  expect(trace[3]).toEqual([false, '587px', '0px'])
  expect(trace[4]).toEqual([true, '431px', '59px'])
})

test('@webkit-gtk after a keypress a mixed pan settles on the next valid visual height', async ({
  page,
}) => {
  const trace = await editThroughFold(page, [
    [466, 525, 466, 596, 71, 224, 71],
    [466, 232, 951, 587, 355, 224, 364],
    [951, 431, 951, 587, 156, 519, 9],
    [951, 431, 951, 587, 156, 255, 156],
  ])
  expect(trace[2]).toEqual([true, '224px', '156px'])
  expect(trace[3]).toEqual([true, '255px', '156px'])
})

test('@webkit-gtk a panned editor follows the live page offset while visual height is negative', async ({
  page,
}) => {
  const trace = await editThroughFold(page, [
    [466, 232, 466, 596, 364, 224, 364],
    [466, 587, 951, 587, 355, -82, 9],
    [951, 232, 951, 587, 355, -82, 355],
    [951, 251, 951, 587, 336, -82, 355],
    [951, 160, 951, 587, 427, -82, 427],
    [951, 519, 951, 587, 68, 519, 68],
    [951, 519, 951, 587, 68, 519, 68],
    [951, 587, 951, 587, 0, 587, 0],
  ])
  expect(trace).toEqual([
    [true, '224px', '364px'],
    [true, '224px', '355px'],
    [true, '224px', '355px'],
    [true, '224px', '336px'],
    [true, '224px', '363px'],
    [true, '224px', '68px'],
    [true, '224px', '68px'],
    [false, '587px', '0px'],
  ])
})

test('@webkit-gtk the keyboard can report a taller frame just before orientationchange', async ({
  page,
}) => {
  const trace = await editThroughFold(page, [
    [466, 232, 466, 596, 364, 224, 364],
    [466, 439, 466, 596, 157, 439, 157],
    [466, 439, 951, 587, 148, 439, 157],
    [951, 587, 951, 587, 9, -82, 9],
    [951, 439, 951, 587, 148, -82, 148],
    [951, 519, 951, 587, 68, 519, 68],
    [951, 431, 951, 587, 156, 255, 156],
  ])
  // A resize is legitimate on its own. Only the fold invalidates the jump.
  expect(trace[1]).toEqual([true, '439px', '157px'])
  expect(trace[2]).toEqual([true, '224px', '148px'])
  expect(trace[4]).toEqual([true, '224px', '148px'])
  expect(trace[5]).toEqual([true, '224px', '68px'])
  expect(trace[6]).toEqual([true, '255px', '156px'])
})

test('@webkit-gtk collapsing and reopening a focused search never adopts a spurious sliver', async ({
  page,
}) => {
  const trace = await editThroughFold(page, [
    [951, 587, 951, 587, 0, 292, 0],
    [951, 587, 951, 587, 0, 437, 0],
    [951, 587, 466, 596, 0, 437, 0, 129],
    [466, 596, 466, 596, 0, 62, 0],
    [466, 596, 466, 596, 0, 62, 0, 10000],
    [951, 537, 951, 587, 50, -82, 50],
    [951, 587, 951, 587, 0, 587, 0],
  ])
  expect(trace.slice(2, 5)).toEqual(Array(3).fill([true, '292px', '0px']))
  expect(trace[5]).toEqual([true, '292px', '50px'])
  expect(trace[6]).toEqual([false, '587px', '0px'])
})

test('@webkit-gtk a settled keyboard resize becomes the baseline for a later fold', async ({ page }) => {
  const trace = await editThroughFold(page, [
    [466, 596, 466, 596, 0, 224, 0],
    [466, 596, 466, 596, 0, 360, 0],
    [951, 587, 951, 587, 0, -82, 0, 2000],
    [951, 587, 951, 587, 0, 587, 0],
  ])
  expect(trace[2]).toEqual([true, '360px', '0px'])
  expect(trace[3]).toEqual([false, '587px', '0px'])
})

test('@webkit-gtk an editor returning to a known panel reuses its own last usable rectangle', async ({
  page,
}) => {
  const trace = await editThroughFold(page, [
    [466, 232, 466, 596, 364, 224, 364],
    [951, 431, 951, 587, 156, 255, 156],
    [466, 422, 466, 596, 174, 62, 174],
    [951, 537, 951, 587, 50, -82, 50],
    [951, 587, 951, 587, 0, 587, 0],
    [951, 587, 951, 587, 0, 292, 0],
    [466, 596, 466, 596, 0, 62, 0],
  ])
  expect(trace[2]).toEqual([true, '224px', '174px'])
  expect(trace[3]).toEqual([true, '255px', '50px'])
  expect(trace[4]).toEqual([false, '587px', '0px'])
  expect(trace[6]).toEqual([true, '292px', '0px'])
})

test('@webkit-gtk ordinary page scrolling is not added to the keyboard pan', async ({ page }) => {
  const model = await duoViewport(page)
  const read = () => model.evaluate(m => m.read())
  await model.evaluate(m => {
    m.input.focus()
    m.resize(300, 40)
  })
  await expect.poll(read).toMatchObject({ keyboard: true, top: '40px' })
  await model.evaluate(m => {
    Object.defineProperty(document.documentElement, 'scrollHeight', { value: 1078 })
    Object.defineProperty(window, 'scrollY', { value: 220 })
    m.resize(-82, 220)
  })
  await expect.poll(read).toMatchObject({ keyboard: true, top: '0px', height: '300px' })
  expect(await page.evaluate(() => window.scrollY)).toBe(220)
  await model.evaluate(m => m.dispose())
  await model.dispose()
})

test('@webkit-gtk an impossible fixed-page offset clears the keyboard fallback without losing focus', async ({
  page,
}) => {
  const model = await duoViewport(page)
  const read = () => model.evaluate(m => m.read())
  await model.evaluate(m => {
    m.input.focus()
    m.resize(306, 221)
  })
  await expect.poll(read).toMatchObject({ keyboard: true, top: '221px' })
  await model.evaluate(m => {
    let staleY = 221
    Object.defineProperty(window, 'scrollY', { configurable: true, get: () => staleY })
    window.scrollTo = ((options: ScrollToOptions | number, top?: number) => {
      staleY = typeof options === 'number' ? (top ?? 0) : (options.top ?? staleY)
    }) as typeof window.scrollTo
    m.resize(0, 221)
  })
  await expect.poll(read).toMatchObject({ keyboard: false, height: '678px', top: '0px', covered: '0px' })
  expect(await model.evaluate(m => [scrollY, m.input === document.activeElement])).toEqual([0, true])
  await model.evaluate(m => m.dispose())
  await model.dispose()
})

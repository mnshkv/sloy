import { test, expect, action, duo, phone, openRuntime } from './ui-fixtures'
import { join } from 'node:path'
import type { Scene, Stack } from '@sloy/ui'
type UI = typeof import('@sloy/ui')

// Import the ESM files exactly as a consumer without a bundler would. Keep
// the harness and local package routes in this Playwright context only.
test.use({ ...duo, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)

test('a connect client can retry an installed launch through the public UI entry point', async ({
  page,
}) => {
  const result = await page.evaluate(async entry => {
    const { retryLaunch, connect }: UI = await import(entry)
    const scriptURL = new URL('./sw.js', document.baseURI).href
    const calls: string[] = []
    const waiting = Object.assign(new EventTarget(), {
      scriptURL,
      state: 'installed',
      postMessage: (command: string) => calls.push(command),
    })
    const worker = Object.assign(new EventTarget(), {
      controller: { scriptURL },
      getRegistration: async () => ({ waiting, scope: new URL('./', scriptURL).href }),
    })
    Object.defineProperty(navigator, 'serviceWorker', { value: worker, configurable: true })
    const button = document.createElement('button')
    document.body.append(button)
    try {
      await Promise.all([retryLaunch(button), retryLaunch(button)])
      return {
        connect: typeof connect,
        calls,
        disabled: button.disabled,
        busy: button.getAttribute('aria-busy'),
      }
    } finally {
      button.remove()
      worker.dispatchEvent(new Event('controllerchange'))
      Reflect.deleteProperty(navigator, 'serviceWorker')
    }
  }, './index.js')
  expect(result).toEqual({ connect: 'function', calls: ['activate'], disabled: true, busy: 'true' })
})

test('an explicit cancel still works when interactive dismissal is disabled and disposal removes nested prompts', async ({
  page,
}) => {
  const model = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const events: string[] = []
    const host = ui.createScene<string>(document.querySelector('main')!, event => {
      if ('action' in event) events.push(event.action)
    })
    const show = (disabled: boolean) => {
      const scene: Scene<string> = {
        kind: 'presented',
        base: { kind: 'page', title: 'Рабочий лист', body: { kind: 'text', text: 'Бумага' } },
        sheet: {
          id: 'draft',
          title: 'Черновик',
          body: { kind: 'text', text: 'Встреча' },
          confirm: 'ok',
          cancel: 'cancel',
          interactiveDismissDisabled: disabled,
          discardMessage: disabled ? undefined : 'Стереть изменения?',
        },
      }
      host.update(scene)
    }
    show(true)
    return { events, show, dispose: host.dispose }
  }, './index.js')
  const sheet = page.getByRole('dialog', { name: 'Черновик' })
  await expect(sheet.locator('.sl-grabber')).toBeHidden()
  await page.touchscreen.tap(25, 66)
  await page.keyboard.press('Escape')
  await expect(sheet).toBeVisible()
  expect(await model.evaluate(m => m.events)).toEqual([])
  await action(sheet, 'Отмена').tap()
  await expect(sheet).toHaveCount(0)
  expect(await model.evaluate(m => m.events)).toEqual(['cancel'])
  await model.evaluate(m => m.show(false))
  await expect(sheet.locator('.sl-grabber')).toBeVisible()
  await page.touchscreen.tap(25, 66)
  await expect(page.getByRole('dialog', { name: 'Закрыть без сохранения?' })).toBeVisible()
  await model.evaluate(m => m.dispose())
  await expect(page.locator('dialog')).toHaveCount(0)
  expect(await model.evaluate(m => m.events)).toEqual(['cancel'])
  await model.dispose()
})

test('a rejected guard retains the draft and a later approved cancellation runs only once', async ({
  page,
}) => {
  const state = await page.evaluateHandle(async entry => {
    const { sheet, h }: UI = await import(entry)
    const requests: string[] = []
    let answer: (ok: boolean) => void = () => {}
    const dialog = sheet('Редактирование', [h('input', { type: 'text', value: 'Глава' })], {
      onClose: () => requests.push('closed'),
      beforeDismiss: reason => {
        requests.push(reason)
        if (requests.length === 1) return Promise.reject(new Error('Требуется решение'))
        return new Promise<boolean>(resolve => {
          answer = resolve
        })
      },
    })
    return { requests, dismiss: dialog.dismiss, accept: () => answer(true) }
  }, './index.js')
  const sheet = page.getByRole('dialog')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('status')).toContainText('Требуется решение')
  await expect(sheet.getByRole('textbox')).toHaveValue('Глава')
  await state.evaluate(s => {
    s.dismiss()
    s.dismiss()
  })
  await expect(sheet).toBeVisible()
  expect(await state.evaluate(s => s.requests)).toEqual(['escape', 'button'])
  await state.evaluate(s => s.accept())
  await expect(sheet).toHaveCount(0)
  expect(await state.evaluate(s => s.requests)).toEqual(['escape', 'button', 'closed'])
  await state.dispose()
})

test('a compressed toolbar keeps keyboard navigation and returns focus when space is restored', async ({
  page,
}) => {
  const panel = await page.evaluateHandle(async entry => {
    const { Toolbar, button }: UI = await import(entry)
    const bar = new Toolbar({ label: 'Правка', overflowLabel: 'Ещё' })
    document.querySelector('main')!.append(bar.el)
    bar.el.style.cssText = 'height:380px;width:44px;'
    const pressed: string[] = []
    const add = (name: string) => button(name, name.slice(0, 1), () => pressed.push(name))
    bar.set([
      { button: add('Отмена'), placement: 'navigation' },
      { button: add('Подтвердить'), placement: 'confirmation' },
      { button: add('Копировать'), placement: 'primary' },
      { button: add('Поделиться'), placement: 'secondary', priority: 10 },
      { button: add('Вставить'), placement: 'bottom' },
    ])
    return { bar, pressed }
  }, './index.js')
  const bar = page.getByRole('toolbar')
  const share = action(bar, 'Поделиться')
  const more = action(bar, 'Ещё')
  await share.focus()
  await bar.evaluate(b => (b.style.height = '165px'))
  await expect(more).toBeFocused()
  await expect(share).toHaveCount(0)
  await bar.evaluate(b => (b.style.height = '380px'))
  await expect(share).toBeFocused()
  await expect(more).toHaveCount(0)
  await panel.evaluate(p => {
    p.bar.el.style.cssText = 'width:365px;height:44px;'
    p.bar.setAxis('horizontal')
  })
  await expect(share).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(action(bar, 'Вставить')).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(action(bar, 'Подтвердить')).toBeFocused()
  await page.keyboard.press('Enter')
  expect(await panel.evaluate(p => p.pressed)).toEqual(['Подтвердить'])
  await panel.evaluate(p => p.bar.dispose())
  await expect(bar).toHaveCount(0)
  await panel.dispose()
})

test.describe('full Home Screen viewport', () => {
  test.use({ viewport: duo.screen })
  test('Duo • the same command stays in More across folds and every page uses the shared column', async ({
    page,
  }) => {
    const harness = await page.evaluateHandle(async entry => {
      const { createScene }: UI = await import(entry)
      const calls: string[] = []
      const scene = createScene<string>(document.querySelector('main')!, event => {
        if ('action' in event) calls.push(event.action)
      })
      scene.update({
        kind: 'page',
        title: 'Экспедиция',
        body: { kind: 'text', text: 'Список вещей' },
        toolbar: [
          { placement: 'navigation', symbol: '‹', label: 'Назад', on: 'back' },
          { placement: 'primary', symbol: '↗', label: 'Поделиться', on: 'share' },
          { placement: 'secondary', symbol: '↓', label: 'Архив', on: 'archive', menuOnly: true },
          { placement: 'compose', symbol: '+', label: 'Добавить', on: 'add' },
        ],
      })
      return { scene, calls }
    }, './index.js')
    const bar = page.getByRole('toolbar')
    for (const [width, height, axis] of [
      [466, 678, 'vertical'],
      [669, 951, 'horizontal'],
      [951, 669, 'vertical'],
    ] as const) {
      await page.setViewportSize({ width, height })
      // WebKit can acknowledge a resize before the next viewport observer
      // callback. Both the old and the new window may have vertical bars.
      await expect(page.locator('html')).toHaveCSS('--sl-width', width + 'px')
      await expect(bar).toHaveAttribute('aria-orientation', axis)
      await expect(action(bar, 'Архив')).toHaveCount(0)
      if (axis === 'vertical') {
        const back = (await action(bar, 'Назад').boundingBox())!
        expect(back.x + back.width / 2).toBe(width - 48)
        expect(back.y).toBe(width > height ? 124 : 174)
        const end = (await action(bar, 'Добавить').boundingBox())!
        expect(end.y + end.height).toBe(height - 24)
      }
      await action(bar, 'Ещё').tap()
      await page.getByRole('menuitem', { name: 'Архив' }).tap()
    }
    expect(await harness.evaluate(h => h.calls)).toEqual(['archive', 'archive', 'archive'])
    await harness.evaluate(h => h.scene.dispose())
    await expect(page.locator('html')).not.toHaveAttribute('data-sl-side-bar', 'shared')
    await harness.dispose()
  })
})

test('Duo • a fixed layer wider than the hit-test area keeps the navigation key tappable', async ({
  page,
}) => {
  await page.setViewportSize(duo.screen)
  const scenario = await page.evaluateHandle(async entry => {
    const { createScene }: UI = await import(entry)
    const calls: string[] = []
    const scene = createScene<string>(document.querySelector('main')!, event => {
      if ('action' in event) calls.push(event.action)
    })
    scene.update({
      kind: 'page',
      title: 'Окно',
      body: { kind: 'text', text: 'Текст' },
      toolbar: [{ placement: 'navigation', label: 'Назад', symbol: '‹', on: 'back' }],
    })
    return { calls, scene }
  }, './index.js')
  const width = await page.evaluate(() => document.documentElement.clientWidth)
  await expect(page.locator('main')).toHaveCSS('width', width + 'px')
  const key = action(page, 'Назад')
  const r = (await key.boundingBox())!
  expect(r.x + r.width).toBeLessThanOrEqual(width)
  await key.tap()
  expect(await scenario.evaluate(h => h.calls)).toEqual(['back'])
  await scenario.evaluate(h => h.scene.dispose())
  await scenario.dispose()
})

test('Duo • distinguish an inset that belongs to the page from pixels outside it', async ({ page }) => {
  const modes = await page.evaluate(async entry => {
    const { sideBarSpace }: UI = await import(entry)
    const geometry = {
      width: 466,
      height: 678,
      displayWidth: 466,
      displayHeight: 678,
      touch: true,
      segmented: false,
      sideInset: 0,
    }
    return [
      sideBarSpace(geometry),
      sideBarSpace({ ...geometry, sideInset: 84, rightInset: 84 }),
      sideBarSpace({ ...geometry, width: 382, sideInset: 84 }),
      sideBarSpace({ ...geometry, width: 373, displayWidth: 457 }),
      sideBarSpace({ ...geometry, width: 951, height: 669, displayWidth: 951, displayHeight: 669 }),
      sideBarSpace({ ...geometry, width: 867, height: 669, displayWidth: 951, displayHeight: 669 }),
      sideBarSpace({ ...geometry, width: 669, height: 951, displayWidth: 669, displayHeight: 951 }),
      sideBarSpace({ ...geometry, touch: false }),
      sideBarSpace({ ...geometry, width: 375, height: 667, displayWidth: 375, displayHeight: 667 }),
      sideBarSpace({ ...geometry, width: 390, height: 844, displayWidth: 390, displayHeight: 844 }),
    ]
  }, './index.js')
  expect(modes).toEqual([
    'shared',
    'shared',
    'reserved',
    'reserved',
    'shared',
    'reserved',
    'none',
    'none',
    'none',
    'none',
  ])
})

test.describe('Duo • a declarative navigation path', () => {
  test.use({
    viewport: { width: 469, height: 669 },
    screen: { width: 951, height: 669 },
    reducedMotion: 'no-preference',
  })
  test('pushing and removing a page retain one stationary set of actions', async ({ page }) => {
    const api = await page.evaluateHandle(async entry => {
      Object.defineProperty(window, 'screenX', { value: 0, configurable: true })
      const { createScene }: UI = await import(entry)
      const base = {
        id: 'list',
        page: {
          title: 'Маршруты',
          body: { kind: 'text', text: 'Выберите маршрут' },
          toolbar: [{ placement: 'compose', symbol: '+', label: 'Добавить', on: 'push' }],
        },
      } satisfies Stack<string>['pages'][number]
      const detail = {
        id: 'detail',
        page: {
          title: 'Озеро',
          body: { kind: 'text', text: 'Долина' },
          toolbar: [{ placement: 'compose', symbol: '+', label: 'Добавить', on: 'push' }],
        },
      } satisfies Stack<string>['pages'][number]
      const scene = createScene<string>(document.querySelector('main')!, event => {
        if ('action' in event) change(event.action === 'push')
      })
      function change(open: boolean) {
        scene.update({ kind: 'stack', pages: open ? [base, detail] : [base], back: 'pop' })
      }
      change(false)
      const root = document.querySelector('[data-route=list] .sl-page-scroll')
      const frames: { buttons: number[]; offset: number; exiting: boolean }[] = []
      let raf = 0
      const record = () => {
        const layer = document.querySelector<HTMLElement>('[data-route=detail]')
        if (layer) {
          const content = layer.querySelector<HTMLElement>('.sl-motion-body')!
          const offset =
            content.getBoundingClientRect().left - content.parentElement!.getBoundingClientRect().left
          const buttons = Array.from(
            document.querySelectorAll<HTMLElement>('.sl-toolbar [data-placement=compose]'),
          )
            .filter(el => getComputedStyle(el).visibility === 'visible' && el.offsetWidth)
            .map(el => {
              const b = el.getBoundingClientRect()
              return Math.round(b.x + b.width / 2)
            })
          frames.push({ buttons, offset, exiting: layer.hasAttribute('data-exiting') })
        }
        raf = requestAnimationFrame(record)
      }
      record()
      return {
        frames,
        swap: () => scene.swapSide(),
        done: () => {
          cancelAnimationFrame(raf)
          const retained = document.querySelector('[data-route=list] .sl-page-scroll') === root
          scene.dispose()
          return retained
        },
      }
    }, './index.js')
    const base = page.locator('[data-route=list]')
    const add = action(base, 'Добавить')
    await add.tap()
    const top = page.locator('[data-route=detail]')
    const back = action(top, 'Назад')
    await expect(back).toBeVisible()
    await top.evaluate(async el => {
      await new Promise(resolve => requestAnimationFrame(resolve))
      await Promise.allSettled(el.getAnimations({ subtree: true }).map(a => a.finished))
    })
    expect((await back.boundingBox())!.x).toBe(24)
    await back.tap()
    await expect(top).toHaveCount(0)
    const frames = await api.evaluate(a => a.frames)
    expect(frames.filter(f => f.buttons.length !== 1 || f.buttons[0] !== 48)).toEqual([])
    expect(frames.some(f => !f.exiting && f.offset > 2 && f.offset < 335)).toBe(true)
    expect(frames.some(f => f.exiting && f.offset > 2 && f.offset < 335)).toBe(true)
    await api.evaluate(a => a.swap())
    await expect.poll(async () => (await add.boundingBox())!.x).toBe(397)
    await add.tap()
    await expect(back).toBeVisible()
    await back.tap()
    await expect(top).toHaveCount(0)
    expect(await api.evaluate(a => a.done())).toBe(true)
    await expect(page.locator('html')).not.toHaveAttribute('data-sl-window-side', 'right')
    await api.dispose()
  })
})

test('Duo • window position stays distinct from a folded screen and an internal split layout', async ({
  page,
}) => {
  const sides = await page.evaluate(async entry => {
    const { windowSide, sideBarSpace, barAxis }: UI = await import(entry)
    const base = {
      width: 469,
      height: 669,
      displayWidth: 951,
      displayHeight: 669,
      sideInset: 0,
      windowX: 0,
      touch: true,
      segmented: false,
    }
    return [
      {},
      { windowX: 482 },
      { rightInset: 84 },
      { windowX: undefined, leftInset: 84 },
      { windowX: undefined },
      { displayWidth: 469 },
      { width: 385 },
      { width: 466, height: 678 },
      { width: 382, height: 678 },
      { width: 951 },
      { width: 867 },
      { touch: false },
      { width: 390, height: 844 },
      { width: 427, height: 610, displayWidth: 867, displayHeight: 610, windowX: 440 },
    ].map(changes => {
      const shape = { ...base, ...changes }
      return [windowSide(shape), sideBarSpace(shape), barAxis(shape)]
    })
  }, './index.js')
  expect(sides.map(s => s[0])).toEqual([
    'left',
    'right',
    'right',
    'left',
    'right',
    'left',
    'right',
    'full',
    'full',
    'full',
    'full',
    'full',
    'full',
    'right',
  ])
  for (const [, space, axis] of sides.slice(0, 6)) expect([space, axis]).toEqual(['shared', 'vertical'])
  expect(sides[6]).toEqual(['right', 'reserved', 'vertical'])
  expect(sides[12]).toEqual(['full', 'none', 'horizontal'])
})

test('a fresh frame with a new action per row causes no DOM churn and dispatches the latest bindings', async ({
  page,
}) => {
  const result = await page.evaluate(async entry => {
    const { createScene }: UI = await import(entry)
    const root = document.querySelector('main')!
    const events: unknown[] = []
    const scene = createScene<string>(root, event => events.push(event))
    const frame = (v: string): Scene<string> => ({
      kind: 'split',
      current: 'detail',
      showSidebar: true,
      back: 'back',
      dismiss: 'cancel',
      sidebar: { title: 'Папки', body: { kind: 'text', text: 'Проверка' } },
      content: {
        title: 'Список',
        search: { on: 'search' + v, label: 'Поиск', value: '' },
        body: { kind: 'navigationLink', text: 'Задачи', selected: true, on: 'open' + v },
      },
      detail: {
        title: 'Проверка',
        toolbar: [{ label: 'Готово', placement: 'confirmation', symbol: '✓', on: 'done' + v }],
        body: {
          kind: 'column',
          children: [
            { kind: 'field', label: 'Имя', value: 'Ольга', on: 'edit' + v, submit: 'enter' + v },
            {
              kind: 'picker',
              label: 'День',
              value: 'today',
              options: [
                ['today', 'Сегодня'],
                ['tomorrow', 'Завтра'],
              ],
              on: 'pick' + v,
            },
            { kind: 'button', text: 'Копия', on: 'copy' + v },
            {
              kind: 'section',
              title: 'Список',
              children: Array.from({ length: 1000 }, (_, i) => ({
                kind: 'keyed' as const,
                key: String(i),
                body: {
                  kind: 'toggle' as const,
                  label: 'Пункт ' + i,
                  checked: false,
                  on: 'toggle' + i + v,
                },
              })),
            },
          ],
        },
      },
    })
    scene.update(frame('A'))
    const field = root.querySelector<HTMLInputElement>('.sl-field')!
    const select = root.querySelector('select')!
    const box = root.querySelector<HTMLInputElement>('[data-key="990"] input')!
    const copy = root.querySelector<HTMLButtonElement>('.sl-button')!
    const accept = root.querySelector<HTMLButtonElement>('[data-placement=confirmation]')!
    field.focus()
    field.setSelectionRange(1, 3)
    const observer = new MutationObserver(() => {})
    observer.observe(root, { subtree: true, attributes: true, childList: true, characterData: true })
    scene.update(frame('B'))
    const writes = observer.takeRecords().length
    observer.disconnect()
    const selection = [document.activeElement === field, field.selectionStart, field.selectionEnd]
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }))
    field.value = 'Мария'
    field.dispatchEvent(new Event('input'))
    select.value = 'tomorrow'
    select.dispatchEvent(new Event('change'))
    box.click()
    copy.click()
    accept.click()
    // This frame rejects the input, the picker selection, and the check.
    scene.update(frame('B'))
    const restored = [field.value, select.value, box.checked]
    scene.dispose()
    return { writes, selection, events, restored }
  }, './index.js')
  expect(result.writes).toBe(0)
  expect(result.selection).toEqual([true, 1, 3])
  expect(result.restored).toEqual(['Ольга', 'today', false])
  expect(result.events).toEqual([
    { action: 'enterB' },
    { input: ['editB', 'Мария'] },
    { input: ['pickB', 'tomorrow'] },
    { toggle: ['toggle990B', true] },
    { action: 'copyB' },
    { action: 'doneB' },
  ])
})

test('rebound controls keep direct events and composition local to each field', async ({ page }) => {
  const result = await page.evaluate(async entry => {
    const { createView }: UI = await import(entry)
    const root = document.querySelector('main')!
    const events: unknown[] = []
    const view = createView<string | number | null>(root, event => events.push(event))
    const show = (id: string) =>
      view.update({
        kind: 'column',
        children: [
          { kind: 'field', value: '', label: 'Имя', on: 'name' + id, submit: 0 },
          { kind: 'textEditor', value: '', label: 'Описание', on: 'details' + id },
          { kind: 'switch', checked: false, label: 'Звук', on: 'sound' + id },
          { kind: 'datePicker', mode: 'date', label: 'День', value: '', on: 'day' + id },
          { kind: 'stepper', label: 'Номер', min: 0, max: 2, value: 0, on: 'number' + id },
          { kind: 'navigationLink', text: 'Открыть', on: id ? null : 'old' },
        ],
      })
    show('')
    const name = root.querySelector<HTMLInputElement>('input[type=text]')!
    const details = root.querySelector('textarea')!
    const sound = root.querySelector<HTMLInputElement>('[role=switch]')!
    const date = root.querySelector<HTMLInputElement>('input[type=date]')!
    const enter = () => name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }))
    name.dispatchEvent(new CompositionEvent('compositionstart'))
    name.value = '文字'
    show('2')
    const during = enter()
    details.value = '機'
    details.dispatchEvent(new Event('input'))
    name.dispatchEvent(new CompositionEvent('compositionend'))
    await Promise.resolve()
    const after = enter()
    sound.checked = true
    sound.dispatchEvent(new Event('change'))
    date.value = '2026-12-27'
    date.dispatchEvent(new Event('input'))
    root.querySelectorAll<HTMLButtonElement>('.sl-stepper button').forEach(button => button.click())
    root.querySelector<HTMLButtonElement>('.sl-link')!.click()
    show('3')
    view.dispose()
    return { events, during, after, restored: [name.value, details.value, sound.checked, date.value] }
  }, './index.js')
  expect(result).toEqual({
    events: [
      { input: ['details2', '機'] },
      { input: ['name2', '文字'] },
      { action: 0 },
      { toggle: ['sound2', true] },
      { input: ['day2', '2026-12-27'] },
      { input: ['number2', '1'] },
      { action: null },
    ],
    during: true,
    after: false,
    restored: ['', '', false, ''],
  })
})

test('a native final input and the composition fallback produce one edit before the next model', async ({
  page,
}) => {
  const values = await page.evaluate(async entry => {
    const { createView }: UI = await import(entry)
    const root = document.querySelector('main')!
    const log: unknown[] = []
    // A consumer can collect edits without committing a new frame immediately.
    const view = createView(root, event => log.push(event))
    for (const kind of ['field', 'textEditor'] as const) {
      const draw = () => view.update({ kind, value: '', label: 'Ввод', on: kind })
      draw()
      const input = root.firstElementChild as HTMLInputElement | HTMLTextAreaElement
      const edit = () => input.dispatchEvent(new InputEvent('input'))
      for (const [index, value] of ['か', 'かき', 'かきく'].entries()) {
        input.dispatchEvent(new CompositionEvent('compositionstart'))
        input.value = value
        if (index === 0) edit()
        input.dispatchEvent(new CompositionEvent('compositionend'))
        if (index === 1) edit()
        await Promise.resolve()
        if (index === 2) edit()
      }
      // Returning to the old model before it repaints is also a real edit.
      input.value = ''
      edit()
      input.value = 'かきく!'
      edit()
      // A rejected edit can be retried with exactly the same text.
      draw()
      input.value = 'かきく!'
      edit()
    }
    view.dispose()
    return log
  }, './index.js')
  expect(values).toEqual(
    ['field', 'textEditor'].flatMap(kind =>
      ['か', 'かき', 'かきく', '', 'かきく!', 'かきく!'].map(value => ({ input: [kind, value] })),
    ),
  )
})

test('keyed and positional children retain independent identity across edits and native composition', async ({
  page,
}) => {
  const result = await page.evaluate(async entry => {
    const { createView }: UI = await import(entry)
    const root = document.querySelector('main')!
    const events: unknown[] = []
    const view = createView<string>(root, event => events.push(event))
    const field = {
      kind: 'field' as const,
      label: 'Имя',
      value: '',
      on: 'draft',
      submit: 'old' as string | null,
    }
    const options: [string, string][] = [
      ['a', 'Один'],
      ['b', 'Два'],
    ]
    const picker = { kind: 'picker' as const, label: 'Выбрать', on: 'pick', value: 'a', options }
    const frame = {
      kind: 'column' as const,
      children: [{ kind: 'keyed' as const, key: '0', body: field }, picker],
    }
    view.update(frame)
    const input = root.querySelector('input')!
    input.focus()
    const first = root.querySelector('option')!
    input.dispatchEvent(new CompositionEvent('compositionstart'))
    input.value = '東京'
    field.submit = null
    field.on = 'edited'
    options[0][1] = 'Первый'
    options.reverse()
    view.update(frame)
    const interim = input.value
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    input.dispatchEvent(new CompositionEvent('compositionend'))
    await Promise.resolve()
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    const option = [first.textContent, first === root.querySelector('option:last-child')]
    field.value = '東京'
    view.update({ kind: 'column', children: [{ kind: 'text', text: 'Новое' }, ...frame.children] })
    const retained = input === root.querySelector('input') && document.activeElement === input
    view.update({
      kind: 'column',
      children: [field, { kind: 'keyed', key: '0', body: { kind: 'heading', text: 'Заголовок' } }],
    })
    const changed = !input.isConnected && !!root.querySelector('h1[data-key="0"]')
    let invalid = 0
    for (const children of [
      [frame.children[0], frame.children[0]],
      [{ ...picker, options: [...options, options[0]] }],
    ]) {
      try {
        view.update({ kind: 'list', children })
      } catch {
        invalid++
      }
    }
    view.dispose()
    return { events, interim, option, retained, changed, invalid }
  }, './index.js')
  expect(result).toEqual({
    events: [{ input: ['edited', '東京'] }],
    interim: '東京',
    option: ['Первый', true],
    retained: true,
    changed: true,
    invalid: 2,
  })
})

test('section headers are live unless versioned and list diffs preserve retained rows and scroll', async ({
  page,
}) => {
  const result = await page.evaluate(async entry => {
    const { SectionList, h }: UI = await import(entry)
    const root = document.querySelector('main')!
    root.style.cssText = 'overflow:auto;height:120px'
    const list = new SectionList<number>(root)
    let headers = 0,
      cells = 0,
      footers = 0,
      version = 0,
      title = ''
    const rows = Array.from({ length: 100 }, (_, i) => i)
    const update = (values: number[], cache = true, collapsed = false) => {
      const captured = values[0]
      list.update([{ title: 'Список', items: values }], {
        key: n => n,
        version: n => [n],
        headerVersion: cache ? () => [version] : undefined,
        header: () => {
          headers++
          return h('button', { onclick: () => (title = String(captured)) }, 'Группа')
        },
        footerVersion: () => [version],
        footer: () => {
          footers++
          return h('p', '', 'Готово')
        },
        collapsed: collapsed ? new Set(['Список']) : undefined,
        cell: n => {
          cells++
          return h('input', { value: String(n), 'data-n': n })
        },
        empty: () => h('p'),
      })
    }
    update(rows)
    const node = root.querySelector<HTMLInputElement>('[data-n="12"]')!
    node.focus()
    root.scrollTop = 75
    const observer = new MutationObserver(() => {})
    observer.observe(root, { subtree: true, childList: true, attributes: true })
    update([...rows])
    const unchanged = [...observer.takeRecords()].length
    observer.disconnect()
    const offset = root.scrollTop
    update([101, 102, ...rows.slice(10), 103])
    const selection = document.activeElement === node && root.scrollTop === offset
    const calls = [headers, footers, cells]
    version++
    update(rows.slice(12))
    root.querySelector('button')!.click()
    const fresh = title
    update(rows.slice(8), false)
    root.querySelector('button')!.click()
    const latest = title
    update(rows, false, true)
    const closed = !node.isConnected && !root.querySelector('.sl-cells')
    update(rows)
    const reopened = root.querySelectorAll('input').length
    const retained = root.querySelector<HTMLInputElement>('[data-n="12"]')!
    retained.focus()
    const edited = rows.slice()
    edited[1] = 201
    edited[98] = 298
    observer.observe(root, { subtree: true, childList: true })
    update(edited)
    const replacements = observer
      .takeRecords()
      .map(record => [record.removedNodes.length, record.addedNodes.length])
    observer.disconnect()
    const untouched = retained === document.activeElement && retained.value === '12'
    list.clear()
    let duplicate = false
    try {
      update([0, 1, 1])
    } catch {
      duplicate = true
    }
    return {
      unchanged,
      offset,
      selection,
      calls,
      fresh,
      latest,
      closed,
      reopened,
      replacements,
      untouched,
      duplicate,
    }
  }, './index.js')
  expect(result).toEqual({
    unchanged: 0,
    offset: 75,
    selection: true,
    calls: [1, 1, 103],
    fresh: '12',
    latest: '8',
    closed: true,
    reopened: 100,
    replacements: [
      [1, 1],
      [1, 1],
    ],
    untouched: true,
    duplicate: true,
  })
})

test('uniform rows bound the DOM, keep offscreen focus, and release listeners when cleared', async ({
  page,
}) => {
  const result = await page.evaluate(async entry => {
    const { SectionList, h }: UI = await import(entry)
    const root = document.querySelector('main')!
    root.style.cssText = 'height:240px;overflow:auto;border:2px solid black'
    const list = new SectionList<number>(root)
    const data = Array.from({ length: 10000 }, (_, i) => i)
    let mounts = 0,
      generation = 0
    const owners = new Map<HTMLElement, number>()
    const update = (items: number[], height = 48, collapsed = false) => {
      const owner = ++generation
      list.update([{ title: 'Rows', items }], {
        key: i => i,
        version: i => [i],
        cell: i => {
          mounts++
          const node = h('input', { value: String(i) })
          owners.set(node, owner)
          return node
        },
        release: node => {
          if (owners.get(node) !== owner) throw new Error('Row released twice or by the wrong renderer')
          owners.delete(node)
        },
        header: () => h('h2', '', 'Rows'),
        headerVersion: () => [collapsed],
        empty: () => h('div'),
        collapsed: collapsed ? new Set(['Rows']) : undefined,
        window: { rowHeight: height, overscan: 3 },
      })
      if (owners.size !== root.querySelectorAll('input').length)
        throw new Error('Leaked a row after update')
    }
    update(data)
    const tick = () => new Promise(resolve => requestAnimationFrame(resolve))
    const first = root.querySelector<HTMLInputElement>('input')!
    first.focus()
    first.value = 'Ввод с клавиатуры'
    first.setSelectionRange(2, 5)
    const last = list.reveal(9999)!
    const visible = last.getBoundingClientRect().bottom <= root.getBoundingClientRect().bottom + 1
    const pos = [
      last.parentElement?.getAttribute('aria-posinset'),
      last.parentElement?.getAttribute('aria-setsize'),
    ]
    const fullHeight = root.scrollHeight
    const observer = new MutationObserver(() => {})
    observer.observe(root, { subtree: true, childList: true, attributes: true })
    update([...data])
    const writes = observer.takeRecords().length
    observer.disconnect()
    let max = 0,
      covered = true
    for (const offset of [20000, 37000, 81000, 250000, 122345, 400]) {
      root.scrollTop = offset
      await tick()
      const bounds = root.getBoundingClientRect()
      const hit = document.elementFromPoint(bounds.left + 20, bounds.top + 105)
      covered &&= !!hit?.closest('.sl-window-row')
      max = Math.max(max, root.querySelectorAll('input').length)
    }
    const focus = [first === document.activeElement, first.value, first.selectionStart, first.selectionEnd]
    root.style.height = '520px'
    await tick()
    await tick()
    const resized = root.querySelectorAll('input').length
    update([...data].reverse(), 52)
    const changed =
      list.reveal(0) === first && first.parentElement?.getAttribute('aria-posinset') === '10000'
    update([7, 8, 9])
    const ordinary = !root.querySelector('.sl-window') && root.querySelectorAll('input').length === 3
    update(data)
    update(data, 44, true)
    const closed = !list.reveal(30) && !root.querySelector('input')
    update(data)
    list.clear()
    const total = mounts
    root.dispatchEvent(new Event('scroll'))
    await tick()
    await tick()
    return {
      visible,
      pos,
      fullHeight,
      writes,
      max,
      covered,
      focus,
      resized,
      changed,
      ordinary,
      closed,
      clean: mounts === total && !root.childNodes.length && !owners.size,
    }
  }, './index.js')
  expect(result).toMatchObject({
    visible: true,
    pos: ['10000', '10000'],
    writes: 0,
    covered: true,
    focus: [true, 'Ввод с клавиатуры', 2, 5],
    changed: true,
    ordinary: true,
    closed: true,
    clean: true,
  })
  expect(result.fullHeight).toBeGreaterThanOrEqual(480000)
  expect(result.max).toBeLessThanOrEqual(13)
  expect(result.resized).toBeGreaterThan(14)
})

test('reconciling retained, mixed and detached children always matches the requested order', async ({
  page,
}) => {
  const matches = await page.evaluate(async entry => {
    const { reconcileChildren, h }: UI = await import(entry)
    const root = document.querySelector('main')!
    const nodes = Array.from({ length: 40 }, (_, i) =>
      i % 3 ? h('button', '', String(i)) : document.createTextNode(String(i)),
    )
    let seed = 7825
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
    for (let i = 0; i < 300; ++i) {
      if (i === 150) Object.defineProperty(root, 'moveBefore', { value: undefined })
      const wanted = nodes.filter(() => random() < 0.6)
      for (let j = wanted.length - 1; j > 0; --j) {
        const k = Math.floor(random() * (j + 1))
        ;[wanted[j], wanted[k]] = [wanted[k], wanted[j]]
      }
      const focused = wanted.find(
        (n): n is HTMLButtonElement => n instanceof HTMLButtonElement && n.isConnected,
      )
      focused?.focus({ preventScroll: true })
      reconcileChildren(root, wanted)
      if (focused && focused !== document.activeElement) return false
      if (root.childNodes.length !== wanted.length || wanted.some((n, j) => root.childNodes[j] !== n))
        return false
      const observer = new MutationObserver(() => {})
      observer.observe(root, { childList: true })
      reconcileChildren(root, wanted)
      if (observer.takeRecords().length) return false
      observer.disconnect()
    }
    return true
  }, './index.js')
  expect(matches).toBe(true)
})

test('a retained module retries unacknowledged writes, isolates mounts and still supports plain connect', async ({
  page,
}) => {
  await page.route('**/packing.wasm', route =>
    route.fulfill({ path: 'examples/packing/dist/packing.wasm', contentType: 'application/wasm' }),
  )
  const result = await page.evaluate(async entry => {
    const { mountLocal, connect }: UI = await import(entry)
    const url = '/packing.wasm'
    type Action = string | { Pack: number }
    type Data = { name: string; items: { id: number; title: string; packed: boolean }[] }[]
    const data: Data = [{ name: 'Список', items: [{ id: 1, title: 'Ключ', packed: false }] }]
    const saved: Data[] = []
    const errors: string[] = []
    const storage = {
      getItem: () => JSON.stringify(data),
      setItem: (_key: string, value: string) => {
        saved.push(JSON.parse(value))
        if (saved.length === 1) throw new Error('quota')
      },
    }
    const root = document.querySelector('main')!
    const open = () =>
      mountLocal<Action, Data>(root, url, 'Start', {
        key: 'a',
        storage,
        onStorageError: error => errors.push(String(error)),
      })
    const app = await open()
    app.dispatch({ input: ['Draft', 'Паспорт'] })
    const initialWrites = saved.length
    app.dispatch({ toggle: [{ Pack: 1 }, true] })
    const afterFailure = saved.length
    app.dispatch({ input: ['Draft', 'Билет'] })
    const afterRetry = saved.length
    app.dispatch({ input: ['Draft', 'Билеты'] })
    app.dispatch({ toggle: [{ Pack: 1 }, true] })
    const checked = () => root.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked
    const first = checked()
    app.dispose()
    const second = await open()
    const fresh = checked()
    second.dispose()
    const send = await connect<unknown, { scene: Scene<Action>; snapshot: Data }>(url)
    send({ restore: data })
    const raw = send({ input: ['Draft', 'Билеты'] })
    return {
      initialWrites,
      afterFailure,
      afterRetry,
      writes: saved.length,
      errors,
      first,
      fresh,
      persisted: saved[1][0].items[0].packed,
      rawComplete:
        !!raw.snapshot &&
        !JSON.stringify(raw.scene).includes('"kind":"retained"') &&
        JSON.stringify(raw.scene).includes('Ключ'),
    }
  }, './index.js')
  expect(result).toEqual({
    initialWrites: 0,
    afterFailure: 1,
    afterRetry: 2,
    writes: 2,
    errors: ['Error: quota'],
    first: true,
    fresh: false,
    persisted: true,
    rawComplete: true,
  })
})

test('a local Wasm preload is consumed even when the HTTP cache is disabled', async ({ page }) => {
  let requests = 0
  await page.route('**/preloaded.wasm', route => {
    requests++
    return route.fulfill({
      headers: { 'cache-control': 'no-store' },
      contentType: 'application/wasm',
      body: Buffer.from([0, 97, 115, 109, 1, 0, 0, 0]),
    })
  })
  const compiled = await page.evaluate(async entry => {
    const { compileModule }: UI = await import(entry)
    const hint = document.createElement('link')
    hint.rel = 'preload'
    hint.as = 'fetch'
    hint.href = './preloaded.wasm'
    hint.dataset.sloyWasm = ''
    document.head.append(hint)
    return (await compileModule(hint.href)) instanceof WebAssembly.Module
  }, './bridge.js')
  expect(compiled).toBe(true)
  expect(requests).toBe(1)
})

test('only an explicit, matching same-origin Wasm preload changes the request mode', async ({ page }) => {
  const requests = await page.evaluate(async entry => {
    const { compileModule }: UI = await import(entry)
    const requests: string[] = []
    const fetch = window.fetch
    const hint = document.createElement('link')
    hint.rel = 'preload'
    hint.as = 'fetch'
    hint.href = './index.js'
    const other = hint.cloneNode() as HTMLLinkElement
    other.href = './page.js'
    other.dataset.sloyWasm = ''
    document.head.append(other, hint)
    try {
      window.fetch = async (input, options) => {
        const { mode, credentials, redirect } = new Request(input, options)
        requests.push([mode, credentials, redirect].join('/'))
        return new Response(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]), {
          headers: { 'Content-Type': 'application/wasm' },
        })
      }
      await compileModule('./index.js')
      hint.dataset.sloyWasm = ''
      await compileModule(new URL('./index.js', location.href))
      await compileModule('./index.js?v=2')
      hint.media = 'not all'
      await compileModule('./index.js')
      hint.media = 'all'
      hint.crossOrigin = 'anonymous'
      await compileModule('./index.js')
      hint.removeAttribute('crossorigin')
      hint.href = 'data:application/wasm;base64,AGFzbQEAAAA='
      await compileModule(hint.href)
      hint.href = './index.js'
      const ok = window.fetch
      for (const type of ['opaque', 'opaqueredirect']) {
        window.fetch = async (input, options) => {
          const result = await ok(input, options)
          if (options?.mode === 'no-cors') Object.defineProperty(result, 'type', { value: type })
          return result
        }
        await compileModule(hint.href)
      }
      window.fetch = async (input, options) => {
        await ok(input, options)
        return new Response(null, { status: 404 })
      }
      await compileModule(hint.href).then(
        () => {
          throw new Error('Expected a failed local request')
        },
        error => {
          if (!String(error).includes('404')) throw error
        },
      )
      return requests
    } finally {
      window.fetch = fetch
      hint.remove()
      other.remove()
    }
  }, './index.js')
  const fetch = 'cors/same-origin/follow'
  const hint = 'no-cors/include/manual'
  expect(requests).toEqual([fetch, hint, fetch, fetch, fetch, fetch, hint, fetch, hint, fetch, hint])
})

test('a prepared Wasm module loads once and creates independent stores even with a generic MIME type', async ({
  page,
}) => {
  let requests = 0
  await page.route('**/counter.wasm', route => {
    requests++
    return route.fulfill({
      path: 'examples/counter/dist/counter.wasm',
      contentType: 'application/octet-stream',
    })
  })
  const result = await page.evaluate(async entry => {
    const { compileModule, connect, mount }: UI = await import(entry)
    const module = await compileModule(new URL('/counter.wasm', location.href))
    const root = document.querySelector('main')!
    const [a, b] = await Promise.all([
      mount(root, module, 'Add'),
      connect<string, { children: { text: string }[] }>(module),
    ])
    a('Add')
    const first = root.querySelector('h1')!.textContent
    a.dispose()
    const second = b('Add').children[0].text
    return { first, second, clean: !root.childNodes.length }
  }, './index.js')
  expect(result).toEqual({ first: 'Счётчик · 2', second: 'Счётчик · 1', clean: true })
  expect(requests).toBe(1)
})

test('direct Wasm loads stream once or use the same response for a generic MIME type', async ({ page }) => {
  const requests: string[] = []
  await page.route('**/bridge-*.wasm', route => {
    const name = new URL(route.request().url()).pathname
    requests.push(name)
    if (name === '/bridge-missing.wasm') return route.fulfill({ status: 404 })
    return route.fulfill({
      path: 'examples/counter/dist/counter.wasm',
      contentType:
        name === '/bridge-stream.wasm'
          ? 'application/wasm'
          : name === '/bridge-charset.wasm'
            ? 'application/wasm; charset=utf-8'
            : 'application/octet-stream',
    })
  })
  const result = await page.evaluate(async entry => {
    const { connect }: UI = await import(entry)
    const values = []
    for (const path of ['stream', 'charset', 'binary']) {
      const send = await connect<string, { children: { text: string }[] }>('/bridge-' + path + '.wasm')
      values.push(send('Add').children[0].text)
    }
    const failure = await connect('/bridge-missing.wasm').then(() => '', String)
    return { values, failure }
  }, './index.js')
  expect(result.values).toEqual(Array(3).fill('Счётчик · 1'))
  expect(result.failure).toContain('/bridge-missing.wasm (404)')
  expect(requests).toEqual(['stream', 'charset', 'binary', 'missing'].map(id => '/bridge-' + id + '.wasm'))
})

test('a section can change its row layout in place and untrusted mutable arrays are rechecked', async ({
  page,
}) => {
  const result = await page.evaluate(async entry => {
    const { createView }: UI = await import(entry)
    const root = document.querySelector('main')!
    root.style.cssText = 'height:260px;overflow:auto'
    const host = createView(root, () => {})
    const children = Array.from({ length: 140 }, (_, i) => ({
      kind: 'keyed' as const,
      key: String(i),
      body: { kind: 'text' as const, text: String(i) },
    }))
    const body = { kind: 'section' as const, title: 'Тест', children, rowHeight: 48 as number | undefined }
    host.update(body)
    const virtual = root.querySelectorAll('p').length
    children.reverse()
    host.update(body)
    const first = root.querySelector('p')!.textContent
    body.rowHeight = undefined
    host.update(body)
    const all = root.querySelectorAll('p').length
    body.rowHeight = 56
    host.update(body)
    const height = root.querySelector<HTMLElement>('.sl-window')!.style.height
    children[0].key = children[1].key
    let duplicate = false
    try {
      host.update(body)
    } catch (error) {
      duplicate = String(error).includes('Duplicate window row key')
    }
    host.dispose()
    return { virtual, first, all, height, duplicate, clean: !root.childNodes.length }
  }, './index.js')
  expect(result.virtual).toBeGreaterThan(0)
  expect(result.virtual).toBeLessThan(20)
  expect(result).toMatchObject({ first: '139', all: 140, height: '7840px', duplicate: true, clean: true })
})

test('fixed rows patch mutable styles and handlers without replacing a composing field', async ({
  page,
}) => {
  const report = await page.evaluate(async entry => {
    const ui: UI = await import(entry)
    const root = document.querySelector('main')!
    root.style.cssText = 'width:300px;height:224px;overflow:auto;overflow-anchor:none'
    const style: import('@sloy/ui').ViewStyle = { name: 'normal', buttonStyle: 'plain' }
    const field = { kind: 'field' as const, label: 'Имя', value: 'Ира', on: 'old' }
    const button = { kind: 'button' as const, text: 'Готово', on: 'old' }
    const children: import('@sloy/ui').View<string>[] = [
      { kind: 'keyed', key: 'name', body: field },
      { kind: 'keyed', key: 'submit', body: { kind: 'styled', style, body: button } },
      ...Array.from({ length: 30 }, (_, i) => ({
        kind: 'keyed' as const,
        key: String(i),
        body: { kind: 'text' as const, text: String(i) },
      })),
    ]
    const list = {
      kind: 'lazyList' as const,
      title: '',
      rowHeight: 56,
      start: 0,
      count: 1000,
      on: 'range',
      children,
    }
    const calls: string[] = []
    const host = ui.createView<string>(root, event => {
      if ('action' in event) calls.push(event.action)
      else if ('input' in event) calls.push(event.input.join('='))
      host.update(list)
    })
    host.update(list)
    const input = root.querySelector('input')!
    const submit = root.querySelector('button')!
    const row = submit.parentElement!
    input.focus({ preventScroll: true })
    input.dispatchEvent(new CompositionEvent('compositionstart'))
    input.value = 'Маша'
    input.setSelectionRange(1, 3)
    input.dispatchEvent(new InputEvent('input', { isComposing: true }))
    style.name = 'active'
    style.buttonStyle = 'prominent'
    button.on = 'save'
    field.on = 'edit'
    host.update(list)
    submit.click()
    const composing =
      document.activeElement === input &&
      input.value === 'Маша' &&
      input.selectionStart === 1 &&
      input.selectionEnd === 3
    const selected = [submit.dataset.slStyle, submit.dataset.slButtonStyle]
    input.dispatchEvent(new CompositionEvent('compositionend'))
    await Promise.resolve()
    const rollback = input.value === 'Ира' && document.activeElement === input
    delete style.name
    delete style.buttonStyle
    host.update(list)
    const cleared = !submit.hasAttribute('data-sl-style') && !submit.hasAttribute('data-sl-button-style')
    children[1] = { kind: 'keyed', key: 'submit', body: { kind: 'text', text: 'Сохранено' } }
    host.update(list)
    const replaced = row.isConnected && row.textContent === 'Сохранено' && !submit.isConnected
    list.count = 200
    list.rowHeight = 60
    ;[children[1], children[2]] = [children[2], children[1]]
    host.update(list)
    const moved = [
      row.getAttribute('aria-setsize'),
      row.getAttribute('aria-posinset'),
      row.style.top,
      row.style.height,
    ]
    root.style.height = '640px'
    const before = root.querySelectorAll('[role=listitem]').length
    host.update(list)
    const resized = root.querySelectorAll('[role=listitem]').length > before
    host.dispose()
    return { calls, composing, selected, rollback, cleared, replaced, moved, resized }
  }, './index.js')
  expect(report).toEqual({
    calls: ['save', 'edit=Маша'],
    composing: true,
    selected: ['active', 'prominent'],
    rollback: true,
    cleared: true,
    replaced: true,
    moved: ['200', '3', '120px', '60px'],
    resized: true,
  })
})

test('replacing lazy search results reuses only row boxes and keeps overlapping keys alive', async ({
  page,
}) => {
  const result = await page.evaluate(async entry => {
    const { createView }: UI = await import(entry)
    const root = document.querySelector('main')!
    root.style.cssText = 'width:320px;height:224px;overflow:auto;overflow-anchor:none'
    const calls: string[] = []
    const host = createView<string>(root, event => {
      if ('action' in event) calls.push(event.action)
    })
    const update = (first: number, count: number) =>
      host.update({
        kind: 'lazyList',
        title: '',
        start: 0,
        count,
        rowHeight: 56,
        on: 'range',
        children: Array.from({ length: 32 }, (_, i) => ({
          kind: 'keyed',
          key: String(first + i),
          body: { kind: 'button', text: String(first + i), on: 'pick' + (first + i) },
        })),
      })
    update(0, 100)
    const original = root.querySelector('button')!
    const row = original.parentElement!
    update(100, 80)
    const boxRetained = row === root.querySelector('[role=listitem]') && !original.isConnected
    const current = root.querySelector('button')!
    current.click()
    const size = row.getAttribute('aria-setsize')
    const focused = root.querySelector<HTMLButtonElement>('[data-key="103"]')!
    focused.focus({ preventScroll: true })
    update(102, 60)
    const keepsFocus =
      focused === document.activeElement && focused.parentElement!.getAttribute('aria-posinset') === '2'
    focused.click()
    update(200, 50)
    const released = !focused.isConnected
    root.querySelector('button')!.click()
    host.dispose()
    return { boxRetained, size, keepsFocus, released, calls }
  }, './index.js')
  expect(result).toEqual({
    boxRetained: true,
    size: '80',
    keepsFocus: true,
    released: true,
    calls: ['pick100', 'pick103', 'pick200'],
  })
})

test('opt-in row recycling preserves surviving keys, presses, focus and rejected frames', async ({
  page,
}) => {
  const report = await page.evaluate(async entry => {
    const { createView }: UI = await import(entry)
    type View = import('@sloy/ui').View<string>
    const root = document.querySelector('main')!
    root.style.cssText = 'height:280px;overflow:auto'
    const calls: string[] = []
    const options = { recycleRowButtons: true }
    const host = createView<string>(
      root,
      event => {
        if ('action' in event) calls.push(event.action)
      },
      options,
    )
    // Reusing a configuration object can't split press and recycling policy.
    options.recycleRowButtons = false
    const list = (keys: string, count: number): View => ({
      kind: 'lazyList',
      title: '',
      rowHeight: 56,
      start: 0,
      count,
      on: 'range',
      // Fill the visible range and all six overscan positions.
      children: [...(keys && keys + '123456')].map(key => ({
        kind: 'keyed',
        key,
        body: {
          kind: 'button',
          text: 'Row ' + key,
          on: key + count,
          pressed: key === 'a' ? true : key === 'x' ? undefined : false,
        },
      })),
    })
    const buttons = () => [...root.querySelectorAll('button')]
    host.update(list('abcde', 30))
    const [a, b, , d, e] = buttons()
    const invalid = list('pqrst', 30)
    if (invalid.kind !== 'lazyList') throw new Error()
    invalid.children[4] = list('', 0)
    let rejected = false
    try {
      host.update(invalid)
    } catch (error) {
      if (!String(error).includes('Lazy lists require')) throw error
      rejected = true
    }
    const rollback = [a.dataset.key, a.textContent, a.getAttribute('aria-pressed')]
    a.click()
    b.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', bubbles: true }))
    host.update(list('xydfg', 20))
    const next = buttons().slice(0, 5)
    const recycled = a === next[0] && e === next[4]
    const protectedPress = !b.isConnected && d === next[2] && buttons().length === 11
    const states = next.map(el => [
      el.dataset.key,
      el.textContent,
      el.getAttribute('aria-pressed'),
      el.parentElement!.getAttribute('aria-posinset'),
      el.parentElement!.getAttribute('aria-setsize'),
    ])
    for (const el of next) el.click()
    d.focus({ preventScroll: true })
    host.update(list('uvwdo', 18))
    const focus = d === document.activeElement && buttons()[3] === d && !a.isConnected
    d.click()
    host.dispose()
    return { rejected, rollback, recycled, protectedPress, states, focus, calls }
  }, './index.js')
  expect(report).toEqual({
    rejected: true,
    rollback: ['a', 'Row a', 'true'],
    recycled: true,
    protectedPress: true,
    states: [...'xydfg'].map((key, i) => [
      key,
      'Row ' + key,
      i === 0 ? null : 'false',
      String(i + 1),
      '20',
    ]),
    focus: true,
    calls: ['a30', 'x20', 'y20', 'd20', 'f20', 'g20', 'd18'],
  })
})

test('a focused button in a shadow tree never takes on a different row key', async ({ page }) => {
  const result = await page.evaluate(async entry => {
    const { createView }: UI = await import(entry)
    const shadow = document.querySelector('main')!.attachShadow({ mode: 'open' })
    const root = document.createElement('div')
    root.style.height = '180px'
    shadow.append(root)
    const host = createView<string>(root, () => {}, { recycleRowButtons: true })
    const show = (keys: string) =>
      host.update({
        kind: 'section',
        title: '',
        rowHeight: 56,
        children: [...keys].map(key => ({
          kind: 'keyed',
          key,
          body: { kind: 'button', text: key, on: key },
        })),
      })
    show('abc')
    const original = root.querySelector('button')!
    original.focus()
    show('bac')
    const moved =
      original === shadow.activeElement &&
      original.dataset.key === 'a' &&
      original.parentElement!.getAttribute('aria-posinset') === '2'
    show('def')
    const released = !original.isConnected && original.dataset.key === 'a' && shadow.activeElement === null
    host.dispose()
    return { moved, released }
  }, './index.js')
  expect(result).toEqual({ moved: true, released: true })
})

test('SectionList leaves application-specific renderer properties alone', async ({ page }) => {
  const values = await page.evaluate(async entry => {
    const { SectionList, h }: UI = await import(entry)
    const root = document.querySelector('main')!
    root.style.height = '200px'
    const list = new SectionList<number>(root)
    const renderer = {
      key: (n: number) => n,
      header: () => h('h2'),
      cell: (n: number) => h('button', '', String(n)),
      empty: () => h('p'),
      window: { rowHeight: 56, minimum: 1 },
      recycle: true,
    }
    for (const items of [
      [0, 1, 2],
      [3, 4, 5],
    ])
      list.update([{ title: '', items }], renderer)
    const result = [...root.querySelectorAll('[role="listitem"] button')].map(x => x.textContent)
    list.clear()
    return result
  }, './index.js')
  expect(values).toEqual(['3', '4', '5'])
})

test('recycling excludes measured, styled and stateful controls', async ({ page }) => {
  const result = await page.evaluate(async entry => {
    const { createView }: UI = await import(entry)
    type View = import('@sloy/ui').View<number>
    const root = document.querySelector('main')!
    const host = createView(root, () => {}, { recycleRowButtons: true })
    const update = (key: string, measureRows = false) => {
      const button = { kind: 'button' as const, text: key, on: 1 }
      const styled = { kind: 'styled' as const, style: { buttonStyle: 'plain' as const }, body: button }
      const bodies: Exclude<View, { kind: 'keyed' }>[] = [
        key === 'a' ? styled : button,
        key === 'b' ? styled : button,
        { kind: 'field', label: 'Filter', value: key, on: 1 },
        button,
      ]
      host.update({
        kind: 'section',
        title: '',
        rowHeight: 56,
        measureRows,
        children: bodies.map((body, i) => ({ kind: 'keyed', key: key + i, body })),
      })
    }
    const nodes = () => [...root.querySelectorAll('button,input')]
    update('a')
    const initial = nodes()
    update('b')
    const kept = initial.map(el => el.isConnected)
    update('c', true)
    const dynamic = nodes()
    update('d', true)
    const measured = dynamic.map(el => el.isConnected)
    host.dispose()
    return { kept, measured }
  }, './index.js')
  expect(result).toEqual({ kept: [false, false, false, true], measured: [false, false, false, false] })
})

test('filtering fixed rows leaves boxes in place and reuses controls by key', async ({ page }) => {
  const report = await page.evaluate(async entry => {
    const { createView }: UI = await import(entry)
    const root = document.querySelector('main')!
    root.style.cssText = 'height:224px;overflow:auto'
    const calls: string[] = []
    const host = createView<string>(root, event => {
      if ('action' in event) calls.push(event.action)
    })
    const show = (order: string, count: number) =>
      host.update({
        kind: 'lazyList',
        title: '',
        rowHeight: 56,
        start: 0,
        count,
        on: 'range',
        children: [...order].map(key => ({
          kind: 'keyed',
          key,
          body: { kind: 'button', text: key, on: key + count },
        })),
      })
    const rows = () => [...root.querySelectorAll<HTMLElement>('[role=listitem]')]
    show('abcdefghijk', 100)
    const before = rows()
    const [a, b, c] = root.querySelectorAll('button')
    const observer = new MutationObserver(() => {})
    observer.observe(before[0].parentElement!, { childList: true })
    for (const el of before) observer.observe(el, { attributeFilter: ['aria-posinset', 'style'] })
    show('xuycstkbvim', 50)
    const changes = observer.takeRecords().length
    observer.disconnect()
    const after = rows()
    const stable =
      before.length === after.length &&
      after.every(
        (el, i) =>
          el === before[i] &&
          el.getAttribute('aria-setsize') === '50' &&
          el.getAttribute('aria-posinset') === String(i + 1),
      )
    const kept = after[3].firstElementChild === c && after[7].firstElementChild === b && !a.isConnected
    c.click()
    b.click()
    const order = after.map(el => el.textContent).join('')
    host.dispose()
    return { changes, stable, kept, order, calls }
  }, './index.js')
  expect(report).toEqual({
    changes: 0,
    stable: true,
    kept: true,
    order: 'xuycstkbvi',
    calls: ['c50', 'b50'],
  })
})

test('moving a keyed field to the front keeps its selection without moveBefore', async ({ page }) => {
  const result = await page.evaluate(async entry => {
    const { createView }: UI = await import(entry)
    const root = document.querySelector('main')!
    const host = createView<string>(root, () => {})
    const show = (order: string[]) =>
      host.update({
        kind: 'lazyList',
        title: '',
        rowHeight: 56,
        start: 0,
        count: order.length,
        on: 'range',
        children: order.map(key => ({
          kind: 'keyed',
          key,
          body: { kind: 'field', value: key + ' text', label: key, on: key },
        })),
      })
    show(['a', 'b', 'c', 'd'])
    const list = root.querySelector('[role=list]')!
    Object.defineProperty(list, 'moveBefore', { value: undefined })
    const input = root.querySelectorAll('input')[2]
    let blurs = 0
    input.addEventListener('blur', () => blurs++)
    input.focus({ preventScroll: true })
    input.setSelectionRange(1, 3)
    show(['c', 'd', 'b', 'a'])
    const focused = input === document.activeElement
    const first = input === list.querySelector('input')
    const selection = [input.selectionStart, input.selectionEnd]
    const values = [...list.querySelectorAll('input')].map(el => el.value[0]).join('')
    const report = { first, focused, blurs, selection, values }
    host.dispose()
    return report
  }, './index.js')
  expect(result).toEqual({ first: true, focused: true, blurs: 0, selection: [1, 3], values: 'cdba' })
})

test('a retained component skips the untouched controls and rolls back rejected native edits', async ({
  page,
}) => {
  const report = await page.evaluate(async entry => {
    const { createView }: UI = await import(entry)
    const { wireParts } = await import('./' + 'retained.js')
    const root = document.querySelector('main')!
    const field = { kind: 'field' as const, label: 'Имя', value: 'Ира', on: 'name' }
    const other = { kind: 'toggle' as const, label: 'Включено', checked: false, on: 'active' }
    const panel = { kind: 'list' as const, children: [field, other] }
    for (const item of [panel, field, other]) wireParts.add(item)
    const events: unknown[] = []
    const host = createView<string>(root, e => {
      events.push(e)
      host.update(panel)
    })
    host.update(panel)
    const input = root.querySelector<HTMLInputElement>('input[type=text]')!
    const check = root.querySelector<HTMLInputElement>('input[type=checkbox]')!
    let reads = 0
    const value = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!
    Object.defineProperty(input, 'value', {
      configurable: true,
      get() {
        reads++
        return value.get!.call(input)
      },
      set(v) {
        value.set!.call(input, v)
      },
    })
    host.update(panel)
    check.click()
    const before = reads
    input.value = 'Ирина'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    const after = { value: input.value, checked: check.checked, reads, events }
    const mutable = { kind: 'field' as const, label: 'Поле', value: 'Один', on: 'field' }
    host.update(mutable)
    mutable.value = 'Два'
    host.update(mutable)
    const changed = root.querySelector('input')!.value
    host.dispose()
    return { before, after, changed }
  }, './index.js')
  expect(report.before).toBe(0)
  expect(report.after.value).toBe('Ира')
  expect(report.after.checked).toBe(false)
  expect(report.after.reads).toBeGreaterThan(0)
  expect(report.after.events).toEqual([{ toggle: ['active', true] }, { input: ['name', 'Ирина'] }])
  expect(report.changed).toBe('Два')
})

test('a failed virtual list update cannot leave a button wired to a discarded result', async ({ page }) => {
  await page.evaluate(async entry => {
    const { createView }: UI = await import(entry)
    const root = document.querySelector('main')!
    const events: string[] = []
    const host = createView<string>(root, event => {
      if ('action' in event) events.push(event.action)
    })
    const row = (key: string) => ({
      kind: 'keyed' as const,
      key,
      body: { kind: 'button' as const, text: key, on: key },
    })
    const list = (children: import('@sloy/ui').View<string>[]) => ({
      kind: 'lazyList' as const,
      title: '',
      start: 0,
      count: children.length,
      rowHeight: 56,
      on: 'range',
      children,
    })
    const invalid = { kind: 'keyed' as const, key: 'D', body: list([]) }
    for (const change of [
      row('C'),
      { kind: 'keyed' as const, key: 'A', body: { kind: 'text' as const, text: 'C' } },
    ]) {
      host.update(list([row('A'), row('B')]))
      let rejected = false
      try {
        host.update(list([change, invalid]))
      } catch (error) {
        rejected = String(error).includes('Lazy lists require')
      }
      if (!rejected) throw new Error('Nested virtual list must reject the update')
      host.update(list([row('A'), row('B')]))
      const [first, second] = root.querySelectorAll('button')
      if (first?.textContent !== 'A' || second?.textContent !== 'B') throw new Error('Stale cells')
      first.click()
      if (events.pop() !== 'A') throw new Error('Stale action')
    }
    root.style.cssText = 'display:block;height:320px;overflow:auto'
    const children = Array.from({ length: 100 }, (_, i) => row(String(i)))
    const rows = { kind: 'section' as const, title: '', rowHeight: 56, children }
    host.update(rows)
    root.scrollTop = 45 * 56
    const failedRows: import('@sloy/ui').View<string>[] = children.slice()
    failedRows[45] = { ...invalid, key: '45' }
    let rejected = false
    try {
      host.update({ ...rows, children: failedRows })
    } catch (error) {
      rejected = String(error).includes('Lazy lists require')
    }
    if (!rejected) throw new Error('Expected an invalid row in the new window')
    host.update(rows)
    if (!root.querySelector('[data-key="45"]')) throw new Error('Restored the wrong range')
    host.dispose()
  }, './index.js')
})

test('aborted virtual row swaps restore positions, focus and selection', async ({ page }) => {
  const result = await page.evaluate(async entry => {
    const { createView }: UI = await import(entry)
    type View = import('@sloy/ui').View<string>
    const root = document.querySelector('main')!
    const host = createView<string>(root, () => {})
    const row = (
      key: string,
      body: Exclude<View, { kind: 'keyed' }> = { kind: 'button', text: key, on: key },
    ) => ({
      kind: 'keyed' as const,
      key,
      body,
    })
    const list = (...children: View[]) => ({
      kind: 'lazyList' as const,
      title: '',
      rowHeight: 56,
      start: 0,
      count: children.length,
      on: 'range',
      children,
    })
    function reject(update: View) {
      try {
        host.update(update)
      } catch (error) {
        if (String(error).includes('Lazy lists require')) return
        throw error
      }
      throw new Error('Invalid virtual row was accepted')
    }
    const original = list(row('A'), row('B'), row('C'))
    host.update(original)
    reject(list(row('B'), row('D'), row('C', list())))
    host.update(original)
    const rows = [...root.querySelectorAll<HTMLElement>('[role=listitem]')].map(el => [
      el.textContent,
      el.style.top,
      el.getAttribute('aria-posinset'),
    ])
    const fields = list(row('A', { kind: 'field', value: 'text', label: 'name', on: 'change' }), row('B'))
    host.update(fields)
    const input = root.querySelector('input')!
    input.focus()
    input.setSelectionRange(1, 3)
    reject(list(row('A'), row('B', list())))
    host.update(fields)
    const focused = input === document.activeElement
    const selection = [input.selectionStart, input.selectionEnd]
    host.dispose()
    return { rows, focused, selection }
  }, './index.js')
  expect(result.rows).toEqual([
    ['A', '0px', '1'],
    ['B', '56px', '2'],
    ['C', '112px', '3'],
  ])
  expect(result.focused).toBe(true)
  expect(result.selection).toEqual([1, 3])
})

test('failed child replacement does not detach the next keyed column from its controls', async ({
  page,
}) => {
  const output = await page.evaluate(async entry => {
    const { createView }: UI = await import(entry)
    const root = document.querySelector('main')!
    type View = import('@sloy/ui').View<string>
    type Item = Exclude<View, { kind: 'keyed' }>
    const actions: string[] = []
    const host = createView<string>(root, e => {
      if ('action' in e) actions.push(e.action)
    })
    const keyed = (key: string, body: Item): View => ({ kind: 'keyed', key, body })
    const show = (left: Item, right: Item) =>
      host.update({ kind: 'column', children: [keyed('a', left), keyed('b', right)] })
    const button = (text: string): Item => ({ kind: 'button', text, on: text })
    show(button('A'), button('B'))
    let rejected = false
    try {
      show(
        { kind: 'text', text: 'C' },
        { kind: 'column', children: [keyed('dup', button('1')), keyed('dup', button('2'))] },
      )
    } catch (error) {
      rejected = String(error).includes('Duplicate sibling key')
    }
    show({ kind: 'text', text: 'C2' }, button('D'))
    const text = root.textContent
    root.querySelector('button')!.click()
    host.dispose()
    return { rejected, text, actions }
  }, './index.js')
  expect(output).toEqual({ rejected: true, text: 'C2D', actions: ['D'] })
})

for (const kind of ['column', 'lazyList', 'list', 'row', 'card'] as const)
  test(`an immutable ${kind} child survives sibling changes but a rejected native edit is restored`, async ({
    page,
  }) => {
    const result = await page.evaluate(
      async ({ entry, kind }) => {
        const { createView }: UI = await import(entry)
        const { wireParts } = await import('./' + 'retained.js')
        const { wireRows } = await import('./' + 'window.js')
        const root = document.querySelector('main')!
        root.style.cssText = 'display:block;height:224px;width:320px;overflow:auto'
        const field = {
          kind: 'keyed' as const,
          key: 'field',
          body: {
            kind: 'field' as const,
            label: 'Имя',
            value: 'Ира',
            on: 'name',
          },
        }
        // Only the parent list is a retained boundary. Its unchanged child is shared
        // by reference across sparse updates, as in sceneBridge.
        const frame = (label: string) => {
          const children = [
            field,
            {
              kind: 'keyed' as const,
              key: 'button',
              body: {
                kind: 'button' as const,
                text: label,
                on: label,
              },
            },
          ]
          const body =
            kind !== 'lazyList'
              ? { kind, children }
              : { kind, title: '', rowHeight: 56, count: 2, start: 0, on: 'range', children }
          if (kind === 'lazyList') wireRows.add(children)
          wireParts.add(body)
          return body
        }
        const actions: string[] = []
        const host = createView<string>(root, e => {
          if ('action' in e) actions.push(e.action)
          if ('input' in e && e.input[0] === 'name') host.update(frame('После ввода'))
        })
        host.update(frame('Первая'))
        const input = root.querySelector('input')!
        const button = root.querySelector('button')!
        input.focus()
        input.setSelectionRange(1, 2)
        let reads = 0
        const value = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!
        Object.defineProperty(input, 'value', {
          configurable: true,
          get() {
            reads++
            return value.get!.call(input)
          },
          set(v) {
            value.set!.call(input, v)
          },
        })
        host.update(frame('Вторая'))
        const before = {
          reads,
          focus: document.activeElement === input,
          selection: [input.selectionStart, input.selectionEnd],
        }
        button.click()
        input.value = 'Правка'
        input.dispatchEvent(new Event('input', { bubbles: true }))
        button.click()
        const after = { value: input.value, same: root.querySelector('input') === input, actions }
        host.dispose()
        return { before, after }
      },
      { entry: './index.js', kind },
    )
    expect(result.before).toEqual({ reads: 0, focus: true, selection: [1, 2] })
    expect(result.after).toEqual({ value: 'Ира', same: true, actions: ['Вторая', 'После ввода'] })
  })

test('only the exact acknowledged pair can skip a column scan', async ({ page }) => {
  const result = await page.evaluate(async entry => {
    const { createView }: UI = await import(entry)
    const { columnChanges, wireParts } = await import('./' + 'retained.js')
    const root = document.querySelector('main')!
    const events: string[] = []
    const host = createView<string>(root, e => {
      if ('action' in e) events.push(e.action)
    })
    const button = (key: string, text = key) => ({
      kind: 'keyed' as const,
      key,
      body: { kind: 'button' as const, text, on: text },
    })
    const original = [button('a'), button('b'), button('c')]
    type Rows = typeof original
    const show = (children: Rows, previous?: Rows, changed: number[] = []) => {
      const parent = { kind: 'column' as const, children }
      wireParts.add(parent)
      if (previous)
        columnChanges.set(children, new WeakMap([[previous, changed.map(i => [i, children[i]])]]))
      host.update(parent)
    }
    show(original)
    const middle = root.querySelectorAll('button')[1]
    // The bridge shares all unchanged child references. A sparse patch
    // should not even read the unrelated array slots.
    let reads = 0
    const selected = [button('a', 'A'), original[1], original[2]]
    Object.defineProperty(selected, 1, {
      get() {
        reads++
        return original[1]
      },
    })
    show(selected, original, [0])
    const visited = reads
    const skipped = [selected[0], button('b', 'B'), selected[2]]
    const later = [skipped[0], skipped[1], button('c', 'C')]
    // A frame can be acknowledged by another renderer or not mounted.
    // Its delta cannot be applied to the current DOM as-is.
    show(later, skipped, [2])
    const same = middle === root.querySelectorAll('button')[1]
    const click = () => root.querySelectorAll('button').forEach(b => b.click())
    click()
    const moved = [later[2], later[1], later[0]]
    show(moved, later, [0, 2])
    click()
    let duplicate = false
    try {
      show([later[0], later[1], later[0]], moved, [0])
    } catch (error) {
      duplicate = String(error).includes('Duplicate sibling key')
    }
    show(original)
    click()
    host.dispose()
    return { visited, same, events, duplicate }
  }, './index.js')
  expect(result).toEqual({
    visited: 0,
    same: true,
    events: ['A', 'B', 'C', 'C', 'B', 'A', 'a', 'b', 'c'],
    duplicate: true,
  })
})

test('a sibling error before paint does not acknowledge previously unseen lazy rows', async ({ page }) => {
  const result = await page.evaluate(async entry => {
    const { createView }: UI = await import(entry)
    const { wireParts } = await import('./' + 'retained.js')
    const { wireRows } = await import('./' + 'window.js')
    const root = document.querySelector('main')!
    root.style.cssText = 'width:320px;height:224px;overflow:auto'
    const events: string[] = []
    const host = createView<string>(root, e => {
      if ('action' in e) events.push(e.action)
    })
    const item = (text: string) => ({ kind: 'button' as const, text, on: text })
    const duplicate = { kind: 'keyed' as const, key: 'dup', body: item('X') }
    const show = (first: ReturnType<typeof item>, label: string, broken = false) => {
      const children = [first, item(label)]
      const list = {
        kind: 'lazyList' as const,
        title: '',
        start: 0,
        count: 2,
        rowHeight: 56,
        on: 'range',
        children,
      }
      wireRows.add(children)
      wireParts.add(list)
      host.update({
        kind: 'column',
        children: [list, { kind: 'column', children: broken ? [duplicate, duplicate] : [] }],
      })
    }
    const next = item('B')
    show(item('A'), '1')
    const original = root.querySelector('button')!
    let failed = false
    try {
      show(next, '2', true)
    } catch (error) {
      if (!String(error).includes('Duplicate sibling key')) throw error
      failed = true
    }
    show(next, '3')
    const controls = Array.from(root.querySelectorAll('button'))
    for (const control of controls) control.click()
    const labels = controls.map(node => node.textContent)
    host.dispose()
    return { failed, same: original === controls[0], labels, events }
  }, './index.js')
  expect(result).toEqual({ failed: true, same: true, labels: ['B', '3'], events: ['B', '3'] })
})

test('single text nodes update in place, including empty labels and mixed DOM content', async ({
  page,
}) => {
  const result = await page.evaluate(async entry => {
    const { createView }: UI = await import(entry)
    const root = document.querySelector('main')!
    const host = createView<string>(root, () => {})
    const show = (text: string) => host.update({ kind: 'button', text, on: 'button' })
    show('Ира')
    const button = root.querySelector('button')!
    const first = button.firstChild
    show('🚲')
    const kept = button.firstChild === first && first?.nodeValue === '🚲'
    show('')
    const empty = button.matches(':empty')
    show('Пуск')
    button.append(document.createElement('i'))
    show('<b>Ира</b>')
    const content = button.textContent
    const textOnly = button.childNodes.length === 1 && !button.childElementCount
    const type = button.type
    host.dispose()
    return { kept, empty, content, textOnly, type }
  }, './index.js')
  expect(result).toEqual({ kept: true, empty: true, content: '<b>Ира</b>', textOnly: true, type: 'button' })
})

test('retained lists coalesce geometry checks but immediately undo rejected edits', async ({ page }) => {
  const result = await page.evaluate(async entry => {
    const { createView }: UI = await import(entry)
    const { wireParts } = await import('./' + 'retained.js')
    const { wireRows } = await import('./' + 'window.js')
    const root = document.querySelector('main')!
    root.style.cssText = 'width:300px;height:224px;overflow:auto;overflow-anchor:none'
    const wait = () => new Promise(r => requestAnimationFrame(r))
    const states = []
    for (const lazy of [false, true]) {
      const children = [
        { kind: 'field' as const, label: 'Имя', value: 'Ира', on: 'name' },
        ...Array.from({ length: 31 }, (_, i) => ({ kind: 'text' as const, text: String(i) })),
      ]
      const list = lazy
        ? {
            kind: 'lazyList' as const,
            title: '',
            rowHeight: 56,
            start: 0,
            count: 1000,
            on: 'range',
            children,
          }
        : { kind: 'section' as const, title: '', rowHeight: 56, children }
      wireParts.add(list)
      if (!lazy) wireRows.add(children)
      let n = 0
      const host = createView<string>(root, () => update())
      const update = () =>
        host.update({ kind: 'column', children: [{ kind: 'text', text: String(n++) }, list] })
      update()
      await wait()
      await wait()
      const cells = root.querySelector<HTMLElement>('.sl-window')!
      const input = root.querySelector('input')!
      input.focus({ preventScroll: true })
      let reads = 0
      const rect = cells.getBoundingClientRect.bind(cells)
      cells.getBoundingClientRect = () => {
        reads++
        return rect()
      }
      update()
      update()
      const sync = reads
      await wait()
      const batched = reads
      input.value = 'Ирина'
      input.dispatchEvent(new Event('input'))
      const rollback = input.value === 'Ира' && document.activeElement === input
      root.scrollTop = 1100
      root.dispatchEvent(new Event('scroll'))
      const pinned = input.isConnected && document.activeElement === input
      input.blur()
      update()
      const released = !input.isConnected
      root.scrollTop = 0
      root.dispatchEvent(new Event('scroll'))
      // A taller sibling moves the list offscreen without resizing it.
      root.querySelector<HTMLElement>('.sl-text')!.style.height = '1000px'
      update()
      await wait()
      const empty = !cells.childElementCount
      root.querySelector<HTMLElement>('.sl-text')!.style.height = ''
      update()
      await wait()
      const restored = !!cells.querySelector('input')
      update()
      host.dispose()
      const before = reads
      await wait()
      states.push({
        sync,
        batched,
        rollback,
        pinned,
        released,
        empty,
        restored,
        disposed: reads === before,
      })
    }
    return states
  }, './index.js')
  for (const state of result)
    expect(state).toEqual({
      sync: 0,
      batched: 1,
      rollback: true,
      pinned: true,
      released: true,
      empty: true,
      restored: true,
      disposed: true,
    })
})

for (const recycleRowButtons of [false, true])
  test(`a covered lazy filter changes visible rows synchronously and rechecks moved bounds (recycling ${recycleRowButtons})`, async ({
    page,
  }) => {
    const result = await page.evaluate(
      async ({ entry, recycleRowButtons }) => {
        const { createView }: UI = await import(entry)
        const { wireRows } = await import('./' + 'window.js')
        const root = document.querySelector('main')!
        root.style.cssText = 'display:block;width:320px;height:224px;overflow:auto;overflow-anchor:none'
        const wait = () => new Promise(r => requestAnimationFrame(r))
        const events: string[] = []
        const host = createView<string>(
          root,
          e => {
            if ('action' in e) events.push(e.action)
          },
          { recycleRowButtons },
        )
        const show = (count: number, name: string) => {
          const children = Array.from({ length: Math.min(count, 32) }, (_, i) => ({
            kind: 'keyed' as const,
            key: name + i,
            body: { kind: 'button' as const, text: name + i, on: name + i },
          }))
          wireRows.add(children)
          host.update({
            kind: 'column',
            children: [
              { kind: 'text', text: name },
              { kind: 'lazyList', title: '', rowHeight: 56, count, start: 0, on: 'range', children },
            ],
          })
        }
        show(1000, 'A')
        await wait()
        await wait()
        const cells = root.querySelector<HTMLElement>('.sl-window')!
        const rect = cells.getBoundingClientRect.bind(cells)
        let reads = 0
        cells.getBoundingClientRect = () => {
          reads++
          return rect()
        }
        const original = cells.querySelector('button')!
        show(1000, 'B')
        show(1000, 'C')
        const now = reads
        cells.querySelector('button')!.click()
        await wait()
        const batched = reads
        // Changing the height can also trigger a real ResizeObserver delivery.
        // The new count and buttons must already be usable before either callback.
        show(300, 'F')
        show(20, 'S')
        const filtered = reads
        const current = cells.querySelector('button')!
        const button = [original === current, current.dataset.key, current.textContent]
        const size = cells.firstElementChild!.getAttribute('aria-setsize')
        cells.querySelector('button')!.click()
        show(1, 'D')
        const one = cells.childElementCount
        show(1000, 'E')
        const expanded = cells.childElementCount
        root.querySelector<HTMLElement>('.sl-text')!.style.height = '1000px'
        show(20, 'F')
        await wait()
        const empty = !cells.childElementCount
        root.querySelector<HTMLElement>('.sl-text')!.style.height = ''
        show(100, 'G')
        cells.querySelector('button')!.click()
        host.dispose()
        return { button, now, batched, filtered, size, one, expanded, empty, events }
      },
      { entry: './index.js', recycleRowButtons },
    )
    expect(result).toEqual({
      button: [recycleRowButtons, 'S0', 'S0'],
      now: 0,
      batched: 1,
      filtered: 1,
      size: '20',
      one: 1,
      expanded: expect.any(Number),
      empty: true,
      events: ['C0', 'S0', 'G0'],
    })
    expect(result.expanded).toBeGreaterThan(1)
  })

test('segmented keyboard selection, range limits and disclosures keep focus and follow the model', async ({
  page,
}) => {
  const model = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    let chosen = 'inbox',
      n = 1,
      opened = false,
      rtl = false,
      reject = false
    const options: [string, string][] = [
      ['inbox', 'Читаю'],
      ['new', 'На потом'],
      ['done', 'Готово'],
    ]
    const sink = (e: import('@sloy/ui').UiEvent<string>) => {
      if (!reject) {
        if ('input' in e) {
          if (e.input[0] === 'filter') chosen = e.input[1]
          else n = Number(e.input[1])
        }
        if ('toggle' in e) opened = e.toggle[1]
      }
      paint()
    }
    const uiRoot = document.querySelector('main')!
    const host = ui.createScene<string>(uiRoot, sink)
    const paint = () =>
      host.update({
        kind: 'page',
        title: 'Полка',
        body: {
          kind: 'column',
          children: [
            { kind: 'segmented', label: 'Состояние', value: chosen, options, on: 'filter' },
            { kind: 'progress', label: 'Главы', value: n, total: 2 },
            {
              kind: 'list',
              children: [
                { kind: 'slider', label: 'Глава', min: 0, max: 2, value: n, on: 'position' },
                { kind: 'stepper', label: 'Номер', min: 0, max: 2, value: n, on: 'position' },
                {
                  kind: 'disclosure',
                  label: 'Подробности',
                  expanded: opened,
                  on: 'opened',
                  children: [{ kind: 'field', label: 'Цитата', on: 'quote', value: '' }],
                },
              ],
            },
            { kind: 'destination', title: 'Название', symbol: 'А', detail: 'Автор', on: 'read' },
          ],
        },
      })
    paint()
    return {
      reject: () => {
        reject = true
      },
      close: () => {
        opened = false
        paint()
      },
      reverse: () => {
        rtl = !rtl
        uiRoot.dir = rtl ? 'rtl' : 'ltr'
      },
      remove: () => {
        options.splice(1, 1)
        chosen = 'inbox'
        paint()
      },
      dispose: host.dispose,
    }
  }, './index.js')
  const group = page.getByRole('radiogroup', { name: 'Состояние' })
  const first = group.getByRole('radio', { name: 'Читаю' })
  const second = group.getByRole('radio', { name: 'На потом' })
  const last = group.getByRole('radio', { name: 'Готово' })
  await expect(first).toBeChecked()
  await first.focus()
  await page.keyboard.press('ArrowLeft')
  await expect(last).toBeChecked()
  await expect(last).toBeFocused()
  await page.keyboard.press('Home')
  await expect(first).toBeChecked()
  await model.evaluate(m => m.reverse())
  await page.keyboard.press('ArrowLeft')
  await expect(second).toBeChecked()
  await expect(second).toBeFocused()
  await model.evaluate(m => m.remove())
  await expect(first).toBeFocused()
  await expect(group.locator('[tabindex="0"]')).toHaveCount(1)
  await model.evaluate(m => m.reverse())
  const meter = page.getByRole('progressbar', { name: 'Главы' })
  const slider = page.getByRole('slider', { name: 'Глава' })
  await action(page, 'Номер +1').tap()
  await expect(meter).toHaveAttribute('aria-valuenow', '2')
  await expect(action(page, 'Номер +1')).toBeDisabled()
  await expect(slider).toHaveValue('2')
  await slider.focus()
  await page.keyboard.press('Home')
  await expect(action(page, 'Номер −1')).toBeDisabled()
  await expect(meter).toHaveAttribute('aria-valuenow', '0')
  const header = action(page, 'Подробности')
  const field = page.getByRole('textbox', { name: 'Цитата' })
  await expect(header).toHaveAttribute('aria-expanded', 'false')
  await expect(field).toHaveCount(0)
  await header.tap()
  await expect(header).toHaveAttribute('aria-expanded', 'true')
  await field.focus()
  await model.evaluate(m => m.close())
  await expect(header).toBeFocused()
  await expect(field).toHaveCount(0)
  await model.evaluate(m => m.reject())
  await slider.focus()
  await page.keyboard.press('End')
  await expect(slider).toHaveValue('0')
  await expect(meter).toHaveText('Главы0%')
  await last.tap()
  await expect(first).toBeChecked()
  await expect(action(page, 'Название')).toHaveAccessibleDescription('Автор')
  expect(await page.locator('.sl-page-scroll').evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0)
  await model.evaluate(m => m.dispose())
})

test('explicit transitions keep fields mounted, interrupt in place and honor reduced motion', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const api = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const host = ui.createView<string>(document.querySelector('main')!, () => {})
    function show(value: string) {
      host.update({
        kind: 'transition',
        effect: 'slide',
        value,
        body: {
          kind: 'field',
          on: 'draft',
          label: 'Поле',
          value: 'Текст',
        },
      })
    }
    show('first')
    const el = document.querySelector<HTMLElement>('.sl-transition')!
    const field = el.querySelector('input')!
    field.focus()
    field.setSelectionRange(1, 4)
    const initial = el.getAnimations().length
    show('second')
    const first = el.getAnimations()[0]
    first.currentTime = 80
    show('second')
    const continued = el.getAnimations()[0] === first
    show('third')
    const last = el.getAnimations()[0]
    return {
      initial,
      continued,
      interrupted: first !== last && first.playState === 'idle',
      alive: document.activeElement === field && field.selectionStart === 1 && field.selectionEnd === 4,
      count: () => el.getAnimations().length,
      show,
      dispose: host.dispose,
    }
  }, './index.js')
  expect(await api.evaluate(x => [x.initial, x.continued, x.interrupted, x.alive])).toEqual([
    0,
    true,
    true,
    true,
  ])
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect.poll(() => api.evaluate(x => x.count())).toBe(0)
  expect(
    await api.evaluate(x => {
      x.show('fourth')
      return x.count()
    }),
  ).toBe(0)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  expect(
    await api.evaluate(x => {
      x.show('last')
      x.dispose()
      return x.count()
    }),
  ).toBe(0)
})

test('initial registration can claim a concurrent launch after activation, without reloading or double claims', async ({
  page,
}) => {
  const result = await page.evaluate(async entry => {
    const ui: UI = await import(entry)
    const meta = document.createElement('meta')
    meta.name = 'sloy-build'
    meta.content = 'dev'
    document.head.append(meta)
    const tries: string[] = []
    const worker = Object.assign(new EventTarget(), {
      state: 'activating',
      postMessage: (event: string) => tries.push(event),
    })
    const registration = Object.assign(new EventTarget(), { active: worker })
    let resolveReady!: (value: unknown) => void
    const service = Object.assign(new EventTarget(), {
      controller: null,
      register: async () => registration,
      ready: new Promise(resolve => {
        resolveReady = resolve
      }),
    })
    Object.defineProperty(navigator, 'serviceWorker', { value: service, configurable: true })
    worker.state = 'activated'
    const installer = await ui.watchReleases({ installer: true, onAvailable: () => tries.push('update') })
    installer.dispose()
    worker.state = 'activating'
    const updates = await ui.watchReleases({ onAvailable: () => tries.push('reload') })
    const before = tries.length
    worker.state = 'activated'
    worker.dispatchEvent(new Event('statechange'))
    const after = tries.length
    resolveReady(registration)
    await service.ready
    await Promise.resolve()
    updates.dispose()
    const disposed = Object.assign(new EventTarget(), {
      state: 'activating',
      postMessage: () => tries.push('disposed'),
    })
    registration.active = disposed
    const second = await ui.watchReleases({ onAvailable: () => tries.push('unexpected') })
    second.dispose()
    disposed.state = 'activated'
    disposed.dispatchEvent(new Event('statechange'))
    return { before, after, tries }
  }, './index.js')
  expect(result).toEqual({ before: 0, after: 1, tries: ['claim'] })
})

test('styling a keyed subtree preserves focus, selection, handlers and preexisting theme overrides', async ({
  page,
}) => {
  await page.addStyleTag({ url: './themes.css' })
  const result = await page.evaluate(async entry => {
    const ui: UI = await import(entry)
    const html = document.documentElement
    html.dataset.slTheme = 'hig'
    html.style.setProperty('--sl-radius', '11px', 'important')
    const root = document.querySelector('main')!
    const log: unknown[] = []
    const scene = ui.createScene<string>(root, event => log.push(event))
    const frame = (styled: boolean, id: string): Scene<string> => {
      const field = { kind: 'field' as const, label: 'Название', value: 'framework', on: id }
      const button = { kind: 'button' as const, text: 'OK', on: id }
      const base = {
        kind: 'page' as const,
        title: 'Тема',
        body: {
          kind: 'column' as const,
          children: [
            {
              kind: 'keyed' as const,
              key: 'field',
              body: styled
                ? {
                    kind: 'styled' as const,
                    style: { theme: { name: 'hig', radius: 0 }, name: 'project' },
                    body: field,
                  }
                : field,
            },
            {
              kind: 'keyed' as const,
              key: 'save',
              body: styled
                ? {
                    kind: 'styled' as const,
                    style: { name: 'save', buttonStyle: 'prominent' as const },
                    body: button,
                  }
                : button,
            },
          ],
        },
      }
      return styled
        ? { kind: 'themed', theme: { name: 'material3', radius: 22, spacing: 0, controlHeight: 2 }, base }
        : base
    }
    scene.update(frame(false, 'old'))
    const field = root.querySelector<HTMLInputElement>('.sl-field')!
    const button = root.querySelector<HTMLButtonElement>('.sl-button')!
    field.focus()
    field.setSelectionRange(1, 5)
    scene.update(frame(true, 'new'))
    const changed = {
      name: html.dataset.slTheme,
      style: field.dataset.slStyle,
      local: field.dataset.slTheme,
      radius: getComputedStyle(field).borderRadius,
      button: getComputedStyle(button).borderRadius,
      controlHeight: getComputedStyle(button).getPropertyValue('--sl-control-height').trim(),
      height: getComputedStyle(button).minHeight,
      focused: field === document.activeElement,
      range: [field.selectionStart, field.selectionEnd],
      parent: field.parentElement!.className,
    }
    const mutations = new MutationObserver(() => {})
    mutations.observe(html, { subtree: true, attributes: true, childList: true, characterData: true })
    scene.update(frame(true, 'newer'))
    const touched = mutations
      .takeRecords()
      .filter(r => r.target === field || r.target === button || r.target === html)
      .map(r => r.attributeName)
    mutations.disconnect()
    button.click()
    scene.update(frame(false, 'last'))
    const removed = [
      field.hasAttribute('data-sl-style'),
      field.hasAttribute('data-sl-theme'),
      button.hasAttribute('data-sl-button-style'),
      button.hasAttribute('data-sl-style'),
    ]
    const restored = [
      html.dataset.slTheme,
      html.style.getPropertyValue('--sl-radius'),
      html.style.getPropertyPriority('--sl-radius'),
    ]
    scene.update(frame(true, 'once'))
    const same = button === root.querySelector('.sl-button') && field === root.querySelector('.sl-field')
    scene.dispose()
    return {
      changed,
      removed,
      restored,
      log,
      same,
      touched,
      after: [
        html.dataset.slTheme,
        html.style.getPropertyValue('--sl-radius'),
        html.style.getPropertyPriority('--sl-radius'),
      ],
    }
  }, './index.js')
  expect(result.changed).toEqual({
    name: 'material3',
    style: 'project',
    local: 'hig',
    radius: '0px',
    button: '22px',
    // The theme clamps 2px to 44px. Material keeps its larger touch target.
    controlHeight: '44px',
    height: '48px',
    focused: true,
    range: [1, 5],
    parent: 'sl-column',
  })
  expect(result.removed).toEqual([false, false, false, false])
  expect(result.restored).toEqual(['hig', '11px', 'important'])
  expect(result.after).toEqual(result.restored)
  expect(result.same).toBe(true)
  expect(result.touched).toEqual([])
  expect(result.log).toEqual([{ action: 'newer' }])
})

test('copying code treats markup as text and ignores a late clipboard result for a removed source', async ({
  page,
}) => {
  const result = await page.evaluate(async entry => {
    const ui: UI = await import(entry)
    const root = document.querySelector('main')!
    const view = ui.createView<string>(root, () => {})
    const text = '<button onclick="bad()">unsafe</button>'
    const copy = ['Copy', 'Copied', 'Select'] as const
    let finish!: (value: void) => void
    let written = ''
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: (value: string) =>
          new Promise<void>(resolve => {
            finish = resolve
            written = value
          }),
      },
    })
    view.update({ kind: 'code', text, copy })
    const injected = root.querySelectorAll('button').length
    root.querySelector('button')!.click()
    view.update({ kind: 'code', text: 'second', copy })
    finish()
    await Promise.resolve()
    const label = root.querySelector('button')!.textContent
    view.update({ kind: 'code', text: 'third' })
    const final = root.textContent
    view.dispose()
    return { injected, written, label, final }
  }, './index.js')
  expect(result).toEqual({
    injected: 1,
    written: '<button onclick="bad()">unsafe</button>',
    label: 'Copy',
    final: 'third',
  })
})

test('appearance bound before the first stylesheet keeps the launch color and resolves on load', async ({
  page,
}) => {
  // A host can start loading its theme through a module. When the module
  // runs first, the meta element still has the user agent's default color.
  await page.route('**/runtime/launch.html*', route =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><html data-sl-theme="material3">
        <meta charset=utf-8><meta name=theme-color content="#123456">
        <script type=module>
          import {bindAppearance} from './index.js'
          const meta = document.querySelector('[name=theme-color]')
          const appearance = bindAppearance('light')
          document.documentElement.dataset.first = meta.content
          if (location.search) appearance.dispose()
          for (const href of ['base.css', 'themes.css']) {
            const sheet = document.createElement('link')
            sheet.rel = 'stylesheet'
            sheet.href = href
            document.head.append(sheet)
          }
        </script></html>`,
    }),
  )
  const meta = page.locator('meta[name=theme-color]')
  await page.goto('./runtime/launch.html')
  expect(await page.locator('html').getAttribute('data-first')).toBe('#123456')
  expect(await meta.getAttribute('content')).toBe('rgb(254, 247, 255)')
  await page.goto('./runtime/launch.html?dispose')
  expect(await meta.getAttribute('content')).toBe('#123456')
})

test('appearance syncs the PWA theme color with system, app and custom palettes, then releases ownership', async ({
  page,
}) => {
  await page.addStyleTag({ url: './themes.css' })
  await page.emulateMedia({ colorScheme: 'light' })
  const html = page.locator('html')
  const meta = page.locator('meta[name="theme-color"]:not([media])')
  const scope = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const html = document.documentElement
    html.dataset.theme = 'existing'
    const swatch = ui.h('meta', { name: 'theme-color', content: '#123456' })
    const manual = ui.h('meta', {
      name: 'theme-color',
      content: '#6789ab',
      media: '(prefers-color-scheme: dark)',
    })
    document.head.append(swatch, manual)
    const appearance = ui.bindAppearance()
    const theme = ui.createThemeScope(html)
    return { appearance, theme }
  }, './index.js')
  await expect(html).toHaveAttribute('data-theme', 'light')
  await expect(meta).toHaveAttribute('content', 'rgb(243, 243, 246)')
  await scope.evaluate(({ theme }) => theme.update({ name: 'material3' }))
  await expect(meta).toHaveAttribute('content', 'rgb(254, 247, 255)')
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(html).toHaveAttribute('data-theme', 'dark')
  await expect(meta).toHaveAttribute('content', 'rgb(20, 18, 24)')
  await scope.evaluate(({ appearance }) => appearance.setMode('light'))
  await expect(meta).toHaveAttribute('content', 'rgb(254, 247, 255)')
  await scope.evaluate(({ appearance }) => appearance.setMode('system'))
  await expect(html).toHaveAttribute('data-theme', 'dark')
  await page.addStyleTag({ content: ':root[data-sl-theme="material3"]{--sl-soft:#1d2e44}' })
  await scope.evaluate(({ appearance }) => appearance.refresh())
  await expect(meta).toHaveAttribute('content', 'rgb(29, 46, 68)')
  await scope.evaluate(({ appearance, theme }) => {
    appearance.dispose()
    theme.dispose()
    appearance.dispose()
  })
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(html).toHaveAttribute('data-theme', 'existing')
  await expect(meta).toHaveAttribute('content', '#123456')
  await expect(page.locator('meta[name="theme-color"][media]')).toHaveAttribute('content', '#6789ab')
})

test('built-in button styles keep readable text on day and night surfaces and accept named CSS', async ({
  page,
}) => {
  await page.addStyleTag({ url: './themes.css' })
  const measurements = await page.evaluate(async entry => {
    const ui: UI = await import(entry)
    const scope = ui.createThemeScope(document.documentElement)
    const color = ui.bindAppearance('light')
    const main = document.querySelector('main')!
    main.classList.add('sl-sheet-content')
    const view = ui.createView(main, () => {})
    const variants = ['prominent', 'bordered', 'plain', 'tinted', 'destructive'] as const
    const buttons = variants.map(buttonStyle => ({
      kind: 'styled' as const,
      style: { name: buttonStyle, buttonStyle },
      body: { kind: 'button' as const, text: 'Применить', on: null },
    }))
    view.update({ kind: 'column', children: buttons })
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    const luminance = (css: string, background: string) => {
      // Resolve transparent and color-mix() backgrounds in the browser's
      // own color pipeline, rather than assuming a serialization format.
      ctx.clearRect(0, 0, 1, 1)
      for (const value of [background, css]) {
        ctx.fillStyle = value
        ctx.fillRect(0, 0, 1, 1)
      }
      const [r, g, b] = Array.from(ctx.getImageData(0, 0, 1, 1).data)
        .map(x => x / 255)
        .map(x => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4))
      return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05
    }
    const values = []
    const surface = ui.h('div')
    document.body.append(surface)
    for (const name of ['', 'material3', 'hig'])
      for (const scheme of ['light', 'dark'] as const) {
        scope.update({ name })
        color.setMode(scheme)
        for (const token of ['--sl-soft', '--sl-panel']) {
          surface.style.backgroundColor = 'var(' + token + ')'
          const background = getComputedStyle(surface).backgroundColor
          for (const button of main.querySelectorAll('button')) {
            const styles = getComputedStyle(button)
            const ink = luminance(styles.color, background)
            const fill = luminance(styles.backgroundColor, background)
            values.push({
              which: [name, scheme, token, button.dataset.slStyle].join('/'),
              contrast: Math.max(ink / fill, fill / ink),
              height: button.getBoundingClientRect().height,
            })
          }
        }
      }
    surface.remove()
    color.dispose()
    scope.dispose()
    return values
  }, './index.js')
  expect(measurements).toHaveLength(60)
  for (const value of measurements) {
    expect(value.contrast, value.which).toBeGreaterThanOrEqual(4.5)
    expect(value.height, value.which).toBeGreaterThanOrEqual(44)
  }
  await page.addStyleTag({
    content:
      '[data-sl-style="prominent"]{--sl-button-fill:#123456;--sl-button-ink:#fff;--sl-button-radius:4px;--sl-button-weight:700}',
  })
  const submit = page.locator('[data-sl-style=prominent]')
  await expect(submit).toHaveCSS('background-color', 'rgb(18, 52, 86)')
  await expect(submit).toHaveCSS('border-radius', '4px')
  await expect(submit).toHaveCSS('font-weight', '700')
  await expect(page.locator('[data-sl-style=plain]')).not.toHaveCSS('border-radius', '4px')
})

test('nested layouts share available space, honor logical insets and reflow without remounting', async ({
  page,
}) => {
  const model = await page.evaluateHandle(async entry => {
    const { createView }: UI = await import(entry)
    const root = document.querySelector('main')!
    root.style.width = '340px'
    const calls: unknown[] = []
    const ui = createView<string>(root, event => calls.push(event))
    function draw(small = false, rtl = false) {
      const dir = rtl ? 'rtl' : 'ltr'
      const width = small ? '239px' : '340px'
      if (root.dir !== dir) root.dir = dir
      if (root.style.width !== width) root.style.width = width
      const tile = (key: string): import('@sloy/ui').View<string> => ({
        kind: 'keyed',
        key,
        body: { kind: 'button', text: key, on: key },
      })
      ui.update({
        kind: 'column',
        children: [
          {
            kind: 'styled',
            style: { layout: { width: 'fill', gap: 10, wrap: false, align: 'center' } },
            body: {
              kind: 'row',
              children: [
                { kind: 'styled', style: { layout: { weight: 1 } }, body: { kind: 'text', text: 'One' } },
                { kind: 'styled', style: { layout: { weight: 2 } }, body: { kind: 'text', text: 'Two' } },
              ],
            },
          },
          {
            kind: 'styled',
            style: { layout: { width: 'fill', gap: 4 } },
            body: {
              kind: 'row',
              children: [{ kind: 'text', text: 'A' }, { kind: 'spacer' }, { kind: 'text', text: 'B' }],
            },
          },
          {
            kind: 'styled',
            style: { layout: { width: 'fill', gap: 8 } },
            body: { kind: 'grid', minCellWidth: 120, children: [tile('A1'), tile('B2')] },
          },
          {
            kind: 'styled',
            style: { layout: { width: 'fill', height: 80 } },
            body: {
              kind: 'zStack',
              anchor: 'bottomEnd',
              children: [
                { kind: 'text', text: 'Behind' },
                { kind: 'button', text: 'Front', on: 'front' },
              ],
            },
          },
          {
            kind: 'styled',
            style: { layout: { width: 500, maxWidth: 300 } },
            body: {
              kind: 'padding',
              insets: [6, 8, 10, 14],
              body: {
                kind: 'styled',
                style: { layout: { surface: 'panel', cornerRadius: 8 } },
                body: {
                  kind: 'padding',
                  insets: [3, 4, 5, 6],
                  body: { kind: 'field', label: 'Title', value: 'Morning', on: 'input' },
                },
              },
            },
          },
        ],
      })
    }
    draw()
    return { root, draw, calls, ui }
  }, './index.js')
  const growth = page.locator('.sl-row').first().locator('p')
  expect((await growth.first().boundingBox())!.width).toBeCloseTo(110, 0)
  expect((await growth.last().boundingBox())!.width).toBeCloseTo(220, 0)
  const edge = page.locator('.sl-row').last().locator('p').last()
  const end = (await edge.boundingBox())!
  expect(end.x + end.width).toBeCloseTo(340, 0)
  const tile = action(page, 'B2')
  const a = action(page, 'A1')
  expect((await a.boundingBox())!.y).toBe((await tile.boundingBox())!.y)
  const overlay = page.locator('.sl-zstack')
  const front = action(page, 'Front')
  const outer = (await overlay.boundingBox())!,
    inner = (await front.boundingBox())!
  expect(inner.x + inner.width).toBeCloseTo(outer.width, 0)
  expect(inner.y + inner.height).toBeCloseTo(outer.y + outer.height, 0)
  await front.click()
  const field = page.getByRole('textbox')
  await field.focus()
  const original = await field.elementHandle()
  await field.evaluate((el: HTMLInputElement) => el.setSelectionRange(1, 4))
  const pad = page.locator('.sl-padding').first()
  expect((await pad.boundingBox())!.width).toBe(300)
  expect((await field.boundingBox())!.x - (await pad.boundingBox())!.x).toBe(20)
  const changes = await model.evaluate(({ draw, root }) => {
    const observer = new MutationObserver(() => {})
    observer.observe(root, { subtree: true, childList: true, attributes: true, characterData: true })
    draw()
    const mutations = observer.takeRecords().map(r => r.attributeName || r.type)
    observer.disconnect()
    return mutations
  })
  expect(changes).toEqual([])
  await model.evaluate(state => state.draw(true, true))
  expect((await pad.boundingBox())!.width).toBe(239)
  expect((await field.boundingBox())!.x).toBe(12)
  expect((await tile.boundingBox())!.y).toBeGreaterThan((await a.boundingBox())!.y)
  expect((await front.boundingBox())!.x).toBe(0)
  await expect(field).toBeFocused()
  expect(
    await original!.evaluate((el: HTMLInputElement) => [
      el.isConnected,
      el.selectionStart,
      el.selectionEnd,
    ]),
  ).toEqual([true, 1, 4])
  await tile.click()
  expect(await model.evaluate(s => s.calls)).toEqual([{ action: 'front' }, { action: 'B2' }])
  await model.evaluate(s => s.ui.dispose())
  await model.dispose()
})

test('an isolated group keeps its children below a sibling without new elements or lost focus', async ({
  page,
}) => {
  const result = await page.evaluate(async entry => {
    const { createView }: UI = await import(entry)
    const root = document.querySelector('main')!
    const actions: string[] = []
    const host = createView<string>(root, event => {
      if ('action' in event) actions.push(event.action)
    })
    const group = {
      kind: 'column' as const,
      children: [{ kind: 'button' as const, text: 'Row', on: 'row' }],
    }
    const show = (isolation?: boolean) =>
      host.update({
        kind: 'column',
        children: [
          {
            kind: 'keyed',
            key: 'rows',
            body:
              isolation === undefined
                ? group
                : { kind: 'styled', style: { layout: { isolation } }, body: group },
          },
          { kind: 'button', text: 'Card', on: 'card' },
        ],
      })
    show()
    const pair = root.firstElementChild!
    const list = pair.firstElementChild as HTMLElement
    const row = list.firstElementChild as HTMLButtonElement
    const card = pair.lastElementChild as HTMLButtonElement
    list.style.setProperty('isolation', 'auto', 'important')
    row.style.cssText = 'position:fixed;inset:20px auto auto 20px;width:100px;height:60px;z-index:9'
    card.style.cssText = 'position:fixed;inset:20px auto auto 20px;width:100px;height:60px;z-index:2'
    row.focus({ preventScroll: true })
    const tap = () => (document.elementFromPoint(55, 47) as HTMLElement).click()
    tap()
    show(true)
    tap()
    const watch = new MutationObserver(() => {})
    watch.observe(list, { subtree: true, childList: true, attributes: true })
    show(true)
    const changes = watch.takeRecords().length
    watch.disconnect()
    show(false)
    tap()
    show(true)
    show()
    tap()
    const report = {
      actions,
      changes,
      focused: document.activeElement === row,
      stable: list.parentElement === pair && row.parentElement === list && pair.childElementCount === 2,
      original: [list.style.isolation, list.style.getPropertyPriority('isolation')],
    }
    host.dispose()
    return report
  }, './index.js')
  expect(result).toEqual({
    actions: ['row', 'card', 'row', 'row'],
    changes: 0,
    focused: true,
    stable: true,
    original: ['auto', 'important'],
  })
})

test('removing a layout modifier restores existing CSS and leaves unrelated inline styles alone', async ({
  page,
}) => {
  const result = await page.evaluate(async entry => {
    const { createView }: UI = await import(entry)
    const root = document.querySelector('main')!
    const ui = createView<string>(root, () => {})
    const body = { kind: 'text' as const, text: 'Value' }
    ui.update(body)
    const el = root.firstElementChild as HTMLElement
    el.style.cssText = 'max-width:185px!important; height:82px'
    const styled: import('@sloy/ui').View<string> = {
      kind: 'styled',
      style: { layout: { maxWidth: 160, surface: 'tint', textStyle: 'caption' } },
      body,
    }
    ui.update(styled)
    const edited = [el.style.maxWidth, el.style.height, el.dataset.slSurface, el.dataset.slTextStyle]
    const watcher = new MutationObserver(() => {})
    watcher.observe(el, { attributes: true, childList: true })
    ui.update(styled)
    const same = watcher.takeRecords().length
    watcher.disconnect()
    ui.update(body)
    return {
      same,
      edited,
      removed: [
        el.style.maxWidth,
        el.style.getPropertyPriority('max-width'),
        el.style.height,
        el.hasAttribute('data-sl-surface'),
        el.isConnected,
      ],
    }
  }, './index.js')
  expect(result).toEqual({
    same: 0,
    edited: ['min(100%, 160px)', '82px', 'tint', 'caption'],
    removed: ['185px', 'important', '82px', false, true],
  })
})

test('color pairs own only their overrides and restore previous inline priority and PWA color', async ({
  page,
}) => {
  await page.addStyleTag({ url: './themes.css' })
  const scope = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const html = document.documentElement
    document.head.append(ui.h('meta', { name: 'theme-color', content: '#777777' }))
    html.style.setProperty('--sl-accent', 'gold', 'important')
    const appearance = ui.bindAppearance('light')
    const theme = ui.createThemeScope(html)
    const settings: Parameters<typeof theme.update>[0] = {
      name: 'hig',
      colors: { background: [0x010104, 0x030203], accent: [0x000000, 0xffcc00] },
    }
    theme.update(settings)
    const el = ui.h('button', 'sl-button', 'Save')
    document.querySelector('main')!.append(el)
    return { appearance, theme, settings }
  }, './index.js')
  const meta = page.locator('meta[name=theme-color]')
  await expect(meta).toHaveAttribute('content', 'rgb(1, 1, 4)')
  await expect(action(page, 'Save')).toHaveCSS('color', 'rgb(255, 255, 255)')
  expect(
    await scope.evaluate(({ theme, settings }) => {
      const ob = new MutationObserver(() => {})
      ob.observe(document.documentElement, { attributes: true })
      theme.update(settings)
      const count = ob.takeRecords().length
      ob.disconnect()
      return count
    }),
  ).toBe(0)
  await scope.evaluate(({ appearance }) => appearance.setMode('dark'))
  await expect(meta).toHaveAttribute('content', 'rgb(3, 2, 3)')
  await expect(action(page, 'Save')).toHaveCSS('color', 'rgb(0, 0, 0)')
  await scope.evaluate(({ theme }) =>
    theme.update({ name: 'hig', colors: { background: [0xdddddd, 0x141516] } }),
  )
  await expect(meta).toHaveAttribute('content', 'rgb(20, 21, 22)')
  await scope.evaluate(({ theme, appearance }) => {
    theme.dispose()
    appearance.dispose()
  })
  expect(
    await page.evaluate(() => [
      document.documentElement.style.getPropertyValue('--sl-accent'),
      document.documentElement.style.getPropertyPriority('--sl-accent'),
      document.documentElement.style.getPropertyValue('--sl-soft'),
    ]),
  ).toEqual(['gold', 'important', ''])
  await expect(meta).toHaveAttribute('content', '#777777')
})

test('record storage loads selected collections, batches only changes and refuses a stale writer', async ({
  page,
}) => {
  const result = await page.evaluate(async entry => {
    const ui: UI = await import(entry)
    const errors: string[] = []
    const key = 'records-test'
    const db = await ui.openRecordStore<string>(key)
    const other = await ui.openRecordStore<string>(key, e => errors.push(String(e)))
    const binary = new Blob(['текст файла'], { type: 'text/plain' })
    db.enqueue(
      [
        { put: ['', 'folder', 'A'] },
        { put: ['doc/1', 'text', 'first'] },
        { put: ['doc/2', 'text', 'second'] },
      ],
      [
        { collection: 'doc/1', id: 'one', data: binary },
        { collection: 'doc/1', id: 'two', data: binary },
        { collection: 'doc/2', id: 'one', data: binary },
      ],
    )
    db.enqueue([{ put: ['doc/1', 'text', 'changed'] }, { put: ['doc/1', 'other', 'x'] }])
    await db.flush()
    const snapshot = await ui.openRecordStore<string>(key)
    const startup = snapshot.initial
    await snapshot.close()
    const file = await (await db.file('doc/1', 'one'))!.text()
    other.enqueue([{ put: ['', 'folder', 'stale'] }, { clear: 'doc/1' }])
    const stale = await other.flush().then(
      () => false,
      () => true,
    )
    await other.close().catch(() => {})
    db.enqueue([{ keepFiles: ['doc/1', ['one']] }, { remove: ['doc/1', 'other'] }])
    const rows = await db.load('doc/1')
    const kept = Boolean(await db.file('doc/1', 'one'))
    const dropped = !(await db.file('doc/1', 'two'))
    db.enqueue([{ clear: 'doc/1' }])
    await db.close()
    const restored = await ui.openRecordStore<string>(key)
    const after = await restored.load('doc/1')
    const sibling = await restored.load('doc/2')
    const files = [
      Boolean(await restored.file('doc/1', 'one')),
      Boolean(await restored.file('doc/2', 'one')),
    ]
    await restored.close()
    return { startup, stale, rows, kept, dropped, file, errors, after, sibling, files }
  }, './index.js')
  expect(result.startup).toEqual({ revision: 1, rows: [['folder', 'A']] })
  expect(result.errors).toHaveLength(1)
  expect(result.stale).toBe(true)
  expect(result.rows).toEqual([['text', 'changed']])
  expect(result.kept && result.dropped).toBe(true)
  expect(result.file).toBe('текст файла')
  expect(result.after).toEqual([])
  expect(result.sibling).toEqual([['text', 'second']])
  expect(result.files).toEqual([false, true])
})

test('a failed storage transaction leaves the prior version untouched and can be retried', async ({
  page,
}) => {
  const result = await page.evaluate(async entry => {
    const ui: UI = await import(entry)
    let errors = 0
    const db = await ui.openRecordStore<string>('retry', () => {
      errors++
    })
    db.enqueue([{ put: ['', 'a', 'first'] }])
    await db.flush()
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (
      this: IDBObjectStore,
      value: unknown,
      key?: IDBValidKey,
    ): IDBRequest<IDBValidKey> {
      if (value === 'fail') throw new DOMException('disk full', 'QuotaExceededError')
      return put.call(this, value, key)
    }
    let failed: boolean
    try {
      db.enqueue([{ put: ['', 'a', 'next'] }, { put: ['', 'b', 'fail'] }])
      failed = await db.flush().then(
        () => false,
        () => true,
      )
    } finally {
      IDBObjectStore.prototype.put = put
    }
    const reader = await ui.openRecordStore<string>('retry')
    const before = reader.initial
    await reader.close()
    await db.retry()
    const after = await db.load('')
    await db.close()
    return { errors, failed, before, after }
  }, './index.js')
  expect(result).toEqual({
    errors: 1,
    failed: true,
    before: { revision: 1, rows: [['a', 'first']] },
    after: [
      ['a', 'next'],
      ['b', 'fail'],
    ],
  })
})

test('the IndexedDB index materializes each getAll result once, regardless of length', async ({ page }) => {
  const result = await page.evaluate(async entry => {
    const ui: UI = await import(entry)
    const store = await ui.openRecordStore<number>('materialize')
    store.enqueue(Array.from({ length: 1000 }, (_, n) => ({ put: ['large', 'row-' + n, n] })))
    await store.flush()
    const prototype = IDBRequest.prototype
    const descriptor = Object.getOwnPropertyDescriptor(prototype, 'result')!
    const calls = new Map<IDBRequest, number>()
    try {
      Object.defineProperty(prototype, 'result', {
        ...descriptor,
        get(this: IDBRequest) {
          calls.set(this, (calls.get(this) ?? 0) + 1)
          return descriptor.get!.call(this)
        },
      })
      const rows = await store.load('large')
      return { length: rows.length, max: Math.max(...calls.values()) }
    } finally {
      Object.defineProperty(prototype, 'result', descriptor)
      await store.close()
    }
  }, './index.js')
  expect(result).toEqual({ length: 1000, max: 1 })
})

test('a reload handoff only replays pending JSON at its own revision', async ({ page }) => {
  const result = await page.evaluate(async entry => {
    const ui: UI = await import(entry)
    const key = 'handoff',
      slot = 'sloy.reload.' + key
    const open = () => ui.openRecordStore<string>(key, undefined, { recoverOnReload: true })
    const sample = (writer: string, revision: number) =>
      JSON.stringify({
        writer,
        revision,
        current: [{ put: ['', '1', 'pending'] }],
        queued: [{ put: ['', '2', 'later'] }],
      })
    sessionStorage.setItem(slot, sample('old', 0))
    const restored = await open()
    const first = restored.initial
    await restored.close()
    sessionStorage.setItem(slot, sample('different', 0))
    const stale = await open()
    const after = stale.initial
    await stale.close()
    const batch = await open()
    batch.enqueue([{ put: ['', '3', 'new'] }])
    window.dispatchEvent(new PageTransitionEvent('pagehide'))
    const captured = sessionStorage.getItem(slot)
    await batch.close()
    const committed = await open()
    const last = committed.initial
    await committed.close()
    return { first, after, last, captured: !!captured, left: sessionStorage.getItem(slot) }
  }, './index.js')
  expect(result.first).toEqual({
    revision: 1,
    rows: [
      ['1', 'pending'],
      ['2', 'later'],
    ],
  })
  expect(result.after).toEqual(result.first)
  expect(result.last).toEqual({ revision: 2, rows: [...result.first.rows, ['3', 'new']] })
  expect(result.captured).toBe(true)
  expect(result.left).toBeNull()
})

test('paged text lookup ignores file bytes, order rows and other collections', async ({ page }) => {
  const result = await page.evaluate(async entry => {
    const ui: UI = await import(entry)
    const store = await ui.openRecordStore<unknown>('query')
    const docs = Array.from({ length: 700 }, (_, i) => ({
      put: ['pages/1', 'b' + i, { Part: { block: { text: i === 698 ? 'проверка' : '123' } } }] as [
        string,
        string,
        unknown,
      ],
    }))
    store.enqueue(
      [
        ...docs,
        { put: ['pages/1', 'tail', { text: 'проверка' }] },
        { put: ['pages/2', 'order', { order: ['проверка'] }] },
        { put: ['pages/2', 'file', { file: { id: 'проверка' } }] },
        { put: ['pages/3', 'b', { cells: [['оценка', 'Проверка']] }] },
        { put: ['other', 'b', { text: 'Проверка' }] },
      ],
      [{ collection: 'pages/2', id: 'f', data: new Blob(['Проверка']) }],
    )
    const q = { text: 'ПРОВЕРКА', prefix: 'pages/', fields: ['text', 'cells'] }
    const matches = await store.search(q)
    const controller = new AbortController()
    const pending = store.search(q, controller.signal)
    controller.abort()
    const aborted = await pending
    store.enqueue([{ clear: 'pages/3' }])
    const remaining = await store.search(q)
    await store.close()
    return { matches, aborted, remaining }
  }, './index.js')
  expect(result).toEqual({ matches: ['pages/1', 'pages/3'], aborted: [], remaining: ['pages/1'] })
})

test('a body hit skips unread pages of that document but not adjacent names', async ({ page }) => {
  const result = await page.evaluate(async entry => {
    const ui: UI = await import(entry)
    const store = await ui.openRecordStore<{ text: string }>('prefix')
    const docs = Array.from({ length: 2000 }, (_, i) => ({
      put: ['body/1', String(i), { text: i === 0 ? 'есть' : 'пусто' }] as [
        string,
        string,
        { text: string },
      ],
    }))
    store.enqueue([
      ...docs,
      { put: ['body/1', '\\uffff', { text: 'есть' }] },
      { put: ['body/10', 'id', { text: 'есть' }] },
      { put: ['body/11', 'id', { text: 'пусто' }] },
      { put: ['body/2', 'id', { text: 'есть' }] },
    ])
    await store.flush()
    const pages: unknown[] = []
    const get = IDBObjectStore.prototype.getAll
    IDBObjectStore.prototype.getAll = function (this: IDBObjectStore, ...args: Parameters<typeof get>) {
      if (this.name === 'rows') pages.push((args[0] as IDBKeyRange).lower)
      return get.apply(this, args)
    }
    try {
      const hits = await store.search({ prefix: 'body/', fields: ['text'], text: 'Есть' })
      return { hits, pages }
    } finally {
      IDBObjectStore.prototype.getAll = get
      await store.close()
    }
  }, './index.js')
  expect(result.hits).toEqual(['body/1', 'body/10', 'body/2'])
  expect(result.pages).toEqual([['body/'], ['body/1', []]])
})

test('a search superseded during an IDB read leaves the result objects untouched', async ({ page }) => {
  const result = await page.evaluate(async entry => {
    const ui: UI = await import(entry)
    const store = await ui.openRecordStore<{ text: string }>('abandoned')
    store.enqueue([{ put: ['body/1', 'id', { text: 'есть' }] }])
    await store.flush()
    const controller = new AbortController()
    const get = IDBObjectStore.prototype.getAll
    const descriptor = Object.getOwnPropertyDescriptor(IDBRequest.prototype, 'result')!
    let reads = 0
    IDBObjectStore.prototype.getAll = function (this: IDBObjectStore, ...args: Parameters<typeof get>) {
      const req = get.apply(this, args)
      req.addEventListener('success', () => controller.abort())
      Object.defineProperty(req, 'result', {
        get() {
          reads++
          return descriptor.get!.call(req)
        },
      })
      return req
    }
    try {
      const q = { prefix: 'body/', fields: ['text'], text: 'есть' }
      const hits = await store.search(q, controller.signal)
      return { hits, reads, cancelled: controller.signal.aborted }
    } finally {
      IDBObjectStore.prototype.getAll = get
      await store.close()
    }
  }, './index.js')
  expect(result).toEqual({ hits: [], reads: 0, cancelled: true })
})

test('onAppear observes actual page visibility, never dispatching into a disposed host', async ({
  page,
}) => {
  const result = await page.evaluate(async entry => {
    const ui: UI = await import(entry)
    const actions: string[] = []
    const root = document.querySelector('main')!
    const host = ui.createScene<string>(root, e => {
      'action' in e && actions.push(e.action)
    })
    const layer = (id: string) => ({
      id,
      page: { title: id, onAppear: id, body: { kind: 'text' as const, text: id } },
    })
    const dispatch = (...ids: string[]) =>
      host.update({ kind: 'stack', back: 'back', pages: ids.map(layer) })
    dispatch('home')
    await Promise.resolve()
    dispatch('home')
    await Promise.resolve()
    dispatch('home', 'document')
    await Promise.resolve()
    dispatch('home')
    await Promise.resolve()
    dispatch('home', 'closing')
    host.dispose()
    await Promise.resolve()
    return actions
  }, './index.js')
  expect(result).toEqual(['home', 'document', 'home'])
})

test('record scenes retry a failed document read or query and discard superseded work', async ({
  page,
}) => {
  await page.route('**/runtime/notebook.wasm', route =>
    route.fulfill({
      path: join('examples/notebook/dist/app.wasm'),
      contentType: 'application/wasm',
    }),
  )
  const host = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const failures: string[] = []
    const app = await ui.mountRecords<unknown>(
      document.querySelector('main')!,
      './notebook.wasm',
      'Start',
      {
        key: 'read-errors',
        onStorageError: (_, operation) => failures.push(operation),
      },
    )
    await app.flush()
    const get = IDBObjectStore.prototype.getAll
    let fail = false
    IDBObjectStore.prototype.getAll = function (this: IDBObjectStore, ...args: Parameters<typeof get>) {
      if (fail && this.name === 'rows') {
        fail = false
        throw new DOMException('Simulated read error', 'UnknownError')
      }
      return get.apply(this, args)
    }
    return {
      failures,
      async open(id: number, broken: boolean) {
        fail = broken
        app.dispatch({ action: { Open: id } })
        await app.flush()
      },
      query() {
        app.dispatch({ action: 'Back' })
        fail = true
        app.dispatch({ input: ['Query', 'Работа без сети'] })
      },
      retry: app.retry,
      async close() {
        IDBObjectStore.prototype.getAll = get
        await app.dispose()
      },
    }
  }, './index.js')
  await host.evaluate(h => h.open(4, true))
  expect(await host.evaluate(h => h.failures)).toEqual(['load'])
  await host.evaluate(h => h.retry())
  const doc = page.locator('.sl-document')
  await expect(doc).toContainText('Идеи для встречи')
  await host.evaluate(h => h.open(3, true))
  await host.evaluate(h => h.open(5, false))
  await host.evaluate(h => h.retry())
  await expect(doc).toContainText('Выходные у моря')
  await host.evaluate(h => h.query())
  await expect.poll(() => host.evaluate(h => h.failures)).toEqual(['load', 'load', 'search'])
  await host.evaluate(h => h.retry())
  await expect(action(page, 'Идеи для встречи')).toBeVisible()
  await host.evaluate(h => h.close())
  await host.dispose()
})

test('idle work yields to an immediate search, touches no visible nodes and cancels on dispose', async ({
  page,
}) => {
  await page.route('**/runtime/notebook.wasm', route =>
    route.fulfill({
      path: join('examples/notebook/dist/app.wasm'),
      contentType: 'application/wasm',
    }),
  )
  const result = await page.evaluate(async entry => {
    const ui: UI = await import(entry)
    const key = 'idle-search'
    const seed = await ui.openRecordStore<unknown>(key)
    for (let id = 1; id <= 1100; id++) {
      const Note = {
        id,
        title: 'Встреча ' + id,
        preview: 'Работа',
        folder: 0,
        tags: [],
        pinned: false,
        deleted: false,
        rank: id,
        modified: 0,
        files: false,
        checks: false,
      }
      seed.enqueue([{ put: ['', 'note/' + id, { Note }] }])
    }
    await seed.close()
    const queue = new Map<number, () => void>()
    let count = 0
    Object.defineProperty(window, 'requestIdleCallback', {
      configurable: true,
      value(run: () => void) {
        queue.set(++count, run)
        return count
      },
    })
    Object.defineProperty(window, 'cancelIdleCallback', {
      configurable: true,
      value(id: number) {
        queue.delete(id)
      },
    })
    const root = document.querySelector('main')!
    const host = await ui.mountRecords<unknown>(root, './notebook.wasm', 'Start', { key })
    const tick = () => new Promise<void>(ok => requestAnimationFrame(() => ok()))
    // The match is beyond the first two preparation slices.
    host.dispatch({ input: ['Query', 'ВсТрЕчА 1099'] })
    const text = root.querySelector('.sl-window-row')?.textContent
    await tick()
    const take = () => {
      const [id, run] = queue.entries().next().value!
      queue.delete(id)
      run()
    }
    const observer = new MutationObserver(() => {})
    observer.observe(root, { subtree: true, childList: true, attributes: true, characterData: true })
    take()
    const changed = observer.takeRecords().length
    const beforeFrame = queue.size
    await tick()
    const afterFrame = queue.size
    observer.disconnect()
    await host.dispose()
    await tick()
    return { text, count, changed, beforeFrame, afterFrame, afterClose: queue.size }
  }, './index.js')
  expect(result).toEqual({
    text: expect.stringContaining('Встреча 1099'),
    count: 2,
    changed: 0,
    beforeFrame: 0,
    afterFrame: 1,
    afterClose: 0,
  })
})

test('tabs mount lazily, keep independent stacks, ignore hidden Back and restore native scroll', async ({
  page,
}) => {
  const model = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const events: string[] = []
    const root = document.querySelector('main')!
    let selected = 'a'
    let visits = 0
    let detail = false
    let remove = false
    const host = ui.createScene<string>(root, event => {
      if (!('action' in event)) return
      const { action } = event
      events.push(action)
      if (action === 'visit') {
        visits++
        return
      }
      if (action === 'open') detail = true
      else if (action === 'back') detail = false
      else selected = action
      render()
    })
    function render() {
      const item = { id: 'a', label: 'Список', symbol: { icon: 'list' as const }, on: 'a' }
      const other = { id: 'b', label: 'Профиль', symbol: { icon: 'person' as const }, on: 'b', badge: '2' }
      host.update({
        kind: 'tabs',
        selected,
        items: remove ? [other] : [item, other],
        content:
          selected === 'a'
            ? {
                kind: 'stack',
                back: 'back',
                pages: [
                  {
                    id: 'list',
                    page: {
                      title: 'Список',
                      onAppear: 'visit',
                      toolbar: [
                        { placement: 'primary', label: 'Открыть', symbol: { icon: 'plus' }, on: 'open' },
                      ],
                      body: {
                        kind: 'column',
                        children: Array.from({ length: 150 }, (_, i) => ({
                          kind: 'text',
                          text: 'Строка ' + i,
                        })),
                      },
                    },
                  },
                  ...(detail
                    ? [
                        {
                          id: 'detail',
                          page: { title: 'Подробности', body: { kind: 'text' as const, text: 'Значение' } },
                        },
                      ]
                    : []),
                ],
              }
            : { kind: 'page', title: 'Профиль', body: { kind: 'text', text: 'Параметры' } },
      })
    }
    render()
    return {
      events,
      visits: () => visits,
      dispose: host.dispose,
      remove() {
        remove = true
        render()
      },
    }
  }, './index.js')
  const tabs = page.getByRole('tablist')
  await expect(tabs).toHaveAttribute('aria-orientation', 'vertical')
  await expect(page.locator('.sl-page')).toHaveCount(1)
  const scroll = page.locator('[data-route="list"] .sl-page-scroll')
  await scroll.evaluate(el => (el.scrollTop = 540))
  await expect.poll(() => model.evaluate(m => m.visits())).toBe(1)
  await action(page, 'Открыть').click()
  await expect(page.getByRole('heading', { name: 'Подробности' })).toBeVisible()
  const other = page.getByRole('tab', { name: 'Профиль, 2' })
  await other.click()
  await expect(other).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Escape')
  expect(await model.evaluate(m => m.events)).not.toContain('back')
  await other.press('ArrowUp')
  await expect(page.getByRole('heading', { name: 'Подробности' })).toBeVisible()
  await action(page, 'Назад').click()
  await expect.poll(() => model.evaluate(m => m.visits())).toBe(2)
  await expect.poll(() => scroll.evaluate(el => el.scrollTop)).toBe(540)
  await page.getByRole('tab', { name: 'Список' }).press('End')
  await expect(other).toBeFocused()
  await model.evaluate(m => m.remove())
  await expect(page.locator('[data-route="list"]')).toHaveCount(0)
  await model.evaluate(m => m.dispose())
  await expect(page.locator('main > *')).toHaveCount(0)
})

test('Duo tab destinations and page actions share the outer rail without overlapping', async ({ page }) => {
  const host = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const host = ui.createScene<string>(document.querySelector('main')!, () => {})
    host.update({
      kind: 'tabs',
      selected: '0',
      items: Array.from({ length: 5 }, (_, i) => ({
        id: String(i),
        on: String(i),
        label: 'Длинное название раздела ' + i,
        symbol: { icon: 'home' as const },
      })),
      content: {
        kind: 'page',
        title: 'Проверка',
        body: { kind: 'text', text: 'Текст' },
        toolbar: Array.from({ length: 6 }, (_, i) => ({
          placement: 'primary' as const,
          label: 'Команда ' + i,
          symbol: { icon: 'plus' as const },
          on: 'cmd',
        })),
      },
    })
    return host
  }, './index.js')
  const tabs = page.getByRole('tablist')
  await expect(tabs).toBeVisible()
  await expect(page.getByRole('toolbar')).toBeVisible()
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect()
        const tools = box('.sl-toolbar')
        const tabs = box('.sl-tab-bar')
        return tabs.top - tools.bottom
      }),
    )
    .toBeGreaterThanOrEqual(8)
  const rect = (await tabs.boundingBox())!
  expect(rect.x).toBeGreaterThan(310)
  expect(rect.width).toBeGreaterThanOrEqual(44)
  expect(rect.y + rect.height).toBeLessThanOrEqual(678)
  await host.evaluate(h => h.dispose())
})

test.describe('full-width Duo tab layouts', () => {
  test.use({ viewport: duo.screen })
  test('Duo displays use the outer edge and clear the camera in both orientations', async ({ page }) => {
    await page.addStyleTag({ url: './themes.css' })
    const host = await page.evaluateHandle(async entry => {
      const { createScene }: UI = await import(entry)
      Object.defineProperty(window, 'screenX', { configurable: true, value: 0 })
      const root = document.querySelector('main')!
      const host = createScene<string>(root, e => {
        if ('action' in e && e.action.startsWith('tab')) {
          selected = e.action
          draw()
        }
      })
      let count = 3,
        selected = 'tab0'
      function draw(size = count) {
        count = size
        host.update({
          kind: 'themed',
          theme: { name: 'hig' },
          base: {
            kind: 'tabs',
            selected,
            items: Array.from({ length: count }, (_, i) => ({
              id: 'tab' + i,
              on: 'tab' + i,
              label: 'Вкладка ' + i,
              symbol: { icon: 'home' as const },
            })),
            content: {
              kind: 'page',
              title: 'Программа конференции в Санкт-Петербурге',
              body: { kind: 'field', label: 'Проверка', value: 'черновик', on: 'name' },
              toolbar: [
                { placement: 'navigation', symbol: { icon: 'back' }, label: 'Назад', on: 'back' },
                ...Array.from({ length: 5 }, (_, i) => ({
                  placement: 'primary' as const,
                  symbol: { icon: 'plus' as const },
                  label: 'Команда ' + i,
                  on: 'add',
                })),
              ],
            },
          },
        })
      }
      draw()
      return { draw, dispose: host.dispose }
    }, './index.js')
    const bar = page.getByRole('tablist')
    const main = page.locator('main')
    const html = page.locator('html')
    const x = async () => Math.round((await bar.boundingBox())!.x)
    for (const [count, height] of [
      [2, 110],
      [3, 177],
      [4, 210],
      [5, 260],
    ]) {
      await host.evaluate((h, n) => h.draw(n), count)
      await expect(bar).toHaveCSS('width', '48px')
      await expect.poll(async () => Math.round((await bar.boundingBox())!.height)).toBe(height)
      await expect.poll(x).toBe(394)
      expect(await bar.evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1)
    }
    await page.setViewportSize({ width: 678, height: 466 })
    await expect(html).toHaveAttribute('data-sl-outer-landscape', '')
    await expect.poll(x).toBe(606)
    await expect
      .poll(async () => {
        const b = (await bar.boundingBox())!
        return Math.round(b.y + b.height)
      })
      .toBe(392)
    await expect(page.locator('.sl-more:visible')).toHaveCount(1)
    const check = async () =>
      page.evaluate(() => {
        const tabs = document.querySelector('.sl-tab-bar')!.getBoundingClientRect()
        const commands = Array.from(document.querySelectorAll('.sl-toolbar button'))
          .map(el => el.getBoundingClientRect())
          .filter(b => b.width)
        const title = document.querySelector<HTMLElement>('.sl-page-title')!
        const t = title.getBoundingClientRect()
        return (
          commands.length > 0 &&
          commands.every(
            b => b.bottom <= tabs.top - 6 && b.top >= 22 && (t.right <= b.left || t.left >= b.right),
          ) &&
          title.clientWidth >= title.scrollWidth - 1
        )
      })
    await expect.poll(check).toBe(true)
    await page.setViewportSize({ width: 669, height: 951 })
    await expect(main).toHaveAttribute('data-dock', 'bottom')
    await expect(bar).toHaveCSS('height', '62px')
    await page.setViewportSize({ width: 951, height: 669 })
    await expect(main).toHaveAttribute('data-dock', 'side')
    await expect.poll(x).toBe(879)
    await expect.poll(check).toBe(true)
    await page.setViewportSize({ width: 469, height: 669 })
    await expect(html).toHaveAttribute('data-sl-window-side', 'left')
    await expect.poll(x).toBe(24)
    await expect.poll(check).toBe(true)
    const field = page.getByRole('textbox', { name: 'Проверка' })
    await field.focus()
    await page.evaluate(() => {
      Object.defineProperty(window, 'screenX', { value: 482, configurable: true })
      window.dispatchEvent(new Event('resize'))
    })
    await expect(html).toHaveAttribute('data-sl-window-side', 'right')
    await expect.poll(x).toBe(397)
    await expect.poll(check).toBe(true)
    await expect(field).toBeFocused()
    await page.evaluate(() => {
      Object.defineProperty(visualViewport!, 'height', { configurable: true, value: 340 })
      visualViewport!.dispatchEvent(new Event('resize'))
    })
    await expect(bar).toBeHidden()
    await expect(field).toBeVisible()
    await page.evaluate(() => {
      Reflect.deleteProperty(visualViewport!, 'height')
      visualViewport!.dispatchEvent(new Event('resize'))
    })
    await expect(bar).toBeVisible()
    await page.setViewportSize({ width: 402, height: 874 })
    await expect(main).toHaveAttribute('data-dock', 'bottom')
    for (const [count, width] of [
      [2, 188],
      [3, 274],
      [4, 360],
      [5, 360],
    ]) {
      await host.evaluate((h, n) => h.draw(n), count)
      await expect(bar).toHaveCSS('width', width + 'px')
    }
    await main.evaluate(el => {
      el.setAttribute('dir', 'rtl')
    })
    await page.getByRole('tab').first().press('ArrowLeft')
    await expect(page.getByRole('tab').nth(1)).toHaveAttribute('aria-selected', 'true')
    await host.evaluate(h => h.dispose())
    await expect(html).not.toHaveAttribute('data-sl-outer-landscape', '')
  })
})

test.describe('Material 3 navigation and roles', () => {
  test.use(phone)
  test('light, dark, increased contrast and custom role pairs repaint in place', async ({ page }) => {
    await page.addStyleTag({ url: './themes.css' })
    const state = await page.evaluateHandle(async entry => {
      const ui: UI = await import(entry)
      const root = document.querySelector('main')!
      const host = ui.createScene<string>(root, () => {})
      const render = (custom = false, name = 'material3') =>
        host.update({
          kind: 'themed',
          theme: {
            name,
            colors: custom
              ? {
                  secondaryContainer: [0x162235, 0xeffafe],
                  danger: [0xfedcba, 0x010201],
                }
              : undefined,
          },
          base: {
            kind: 'tabs',
            selected: 'a',
            items: [
              { id: 'a', label: 'Главная', symbol: { icon: 'home' }, on: 'a' },
              { id: 'b', label: 'Профиль', symbol: { icon: 'person' }, on: 'b', badge: '2' },
            ],
            content: {
              kind: 'page',
              title: 'Страница',
              body: {
                kind: 'column',
                children: [
                  { kind: 'field', label: 'Имя', value: 'Катя', on: 'user' },
                  { kind: 'switch', label: 'Звук', checked: true, on: 'sound' },
                ],
              },
            },
          },
        })
      render()
      return { render, dispose: host.dispose }
    }, './index.js')
    const glyph = page.getByRole('tab', { name: 'Главная' }).locator('.sl-tab-symbol')
    const badge = page.getByRole('tab', { name: 'Профиль, 2' }).locator('.sl-tab-badge')
    await expect(glyph).toHaveAttribute('aria-hidden', 'true')
    await expect(badge).toHaveAttribute('aria-hidden', 'true')
    const bar = page.getByRole('tablist')
    const field = page.getByRole('textbox', { name: 'Имя' })
    const control = page.getByRole('switch')
    const node = await field.elementHandle()
    await field.focus()
    await field.evaluate(el => (el as HTMLInputElement).setSelectionRange(1, 3))
    const scheme = (name: string) => page.evaluate(n => (document.documentElement.dataset.theme = n), name)
    const checkPair = async (surface: string, ink: string, danger: string, onDanger: string) => {
      await expect(glyph).toHaveCSS('background-color', surface)
      await expect(glyph).toHaveCSS('color', ink)
      await expect(badge).toHaveCSS('background-color', danger)
      await expect(badge).toHaveCSS('color', onDanger)
    }
    await expect(bar).toHaveCSS('height', '64px')
    await expect(glyph).toHaveCSS('width', '56px')
    await expect(glyph).toHaveCSS('height', '32px')
    await expect(control).toHaveCSS('width', '52px')
    await expect(control).toHaveCSS('height', '32px')
    await checkPair('rgb(232, 222, 248)', 'rgb(74, 68, 89)', 'rgb(179, 38, 30)', 'rgb(255, 255, 255)')
    await scheme('dark')
    await checkPair('rgb(74, 68, 88)', 'rgb(232, 222, 248)', 'rgb(242, 184, 181)', 'rgb(96, 20, 16)')
    await page.emulateMedia({ contrast: 'more' })
    await checkPair('rgb(211, 193, 255)', 'rgb(0, 0, 0)', 'rgb(255, 249, 249)', 'rgb(0, 0, 0)')
    await scheme('light')
    await checkPair('rgb(73, 57, 113)', 'rgb(255, 255, 255)', 'rgb(68, 15, 14)', 'rgb(255, 255, 255)')
    await state.evaluate(s => s.render(true))
    await checkPair('rgb(22, 34, 53)', 'rgb(255, 255, 255)', 'rgb(254, 220, 186)', 'rgb(0, 0, 0)')
    await scheme('dark')
    await checkPair('rgb(239, 250, 254)', 'rgb(0, 0, 0)', 'rgb(1, 2, 1)', 'rgb(255, 255, 255)')
    await state.evaluate(s => s.render(false, 'hig'))
    await expect(control).toHaveCSS('width', '64px')
    await expect(bar).toHaveCSS('height', '62px')
    await state.evaluate(s => s.render())
    await expect(bar).toHaveCSS('height', '64px')
    expect(
      await node!.evaluate(el => {
        const input = el as HTMLInputElement
        return [document.activeElement === el, input.selectionStart, input.selectionEnd]
      }),
    ).toEqual([true, 1, 3])
    await page.setViewportSize({ width: 1050, height: 820 })
    await expect(bar).toHaveAttribute('aria-orientation', 'vertical')
    await expect(bar).toHaveCSS('width', '96px')
    await state.evaluate(s => s.dispose())
  })
})

test('platform requests validate web links and distinguish rejected, busy and unavailable operations', async ({
  page,
}) => {
  const result = await page.evaluate(async entry => {
    const { requestPlatform }: UI = await import(entry)
    const signals: unknown[] = []
    Object.defineProperties(navigator, {
      share: {
        configurable: true,
        value: async (data: ShareData) => {
          if (data.title) throw new DOMException('failure', data.title)
          signals.push(data)
        },
      },
      canShare: { value: (data: ShareData) => data.text !== 'blocked' },
      setAppBadge: {
        value: async (n: number) => {
          signals.push(n)
        },
      },
      clearAppBadge: {
        value: async () => {
          signals.push('cleared')
        },
      },
      clipboard: { value: undefined },
    })
    const errors = []
    for (const url of [
      'javascript:alert(1)',
      'file:///local',
      'data:text/plain,secret',
      'https://name@example.invalid',
      '  ',
    ])
      errors.push(await requestPlatform({ share: { url, text: 'link' } }))
    errors.push(await requestPlatform({ share: { text: 'blocked' } }))
    errors.push(await requestPlatform({ share: { text: '' } }))
    for (const title of [
      'AbortError',
      'NotAllowedError',
      'InvalidStateError',
      'NotSupportedError',
      'UnknownError',
    ])
      errors.push(await requestPlatform({ share: { text: 'text', title } }))
    for (const setBadge of [-1, 0.5, 0x100000000, 4, 0]) errors.push(await requestPlatform({ setBadge }))
    errors.push(await requestPlatform({ copyText: 'message' }))
    errors.push(await requestPlatform({ share: { text: 'relative', url: './event/42' } }))
    return { errors, signals }
  }, './index.js')
  expect(result.errors).toEqual([
    ...Array(7).fill('invalidData'),
    'cancelled',
    'denied',
    'busy',
    'unavailable',
    'failed',
    'invalidData',
    'invalidData',
    'invalidData',
    null,
    null,
    'unavailable',
    null,
  ])
  expect(result.signals).toEqual([
    4,
    'cleared',
    { text: 'relative', url: new URL('event/42', page.url()).href },
  ])
})

test('pictures reserve layout, use safe host assets and keep initials when a recycled photo fails', async ({
  page,
}) => {
  let photos = 0
  await page.route('**/runtime/photo.svg', async route => {
    photos++
    await route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="12"><rect width="16" height="12" fill="red"/></svg>',
    })
  })
  await page.route('**/runtime/missing.svg', route => route.fulfill({ status: 404, body: 'missing' }))
  const model = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const view = ui.createView(document.querySelector('main')!, () => {}, {
      images: { face: './photo.svg', other: './missing.svg' },
    })
    const update = (name: string, source?: string) => {
      view.update({
        kind: 'column',
        children: [
          { kind: 'avatar', name, size: 56, source },
          {
            kind: 'image',
            source: 'javascript:alert(0)',
            alt: 'Обложка меню',
            height: 110,
            fit: 'contain',
          },
          { kind: 'image', source: 'data:text/html,bad', alt: '', height: 70, fit: 'cover' },
        ],
      })
    }
    update('Мария Анна Ким')
    return { update }
  }, './index.js')
  const avatar = page.locator('.sl-avatar')
  const photo = avatar.locator('img')
  await expect(avatar).toHaveText('МК')
  await expect(avatar).toHaveAccessibleName('Мария Анна Ким')
  await expect(avatar).toHaveCSS('height', '56px')
  const position = await page.locator('.sl-image').first().boundingBox()
  await expect(page.locator('img')).toHaveCount(0)
  await expect(page.getByRole('img')).toHaveCount(2)
  await expect(page.locator('.sl-image').last()).toHaveAttribute('aria-hidden', 'true')
  await model.evaluate(m => m.update('Лиза Ким', 'face'))
  await expect(avatar).toHaveAttribute('data-loaded', '')
  await expect(photo).toHaveAttribute('loading', 'lazy')
  await expect(photo).toHaveAttribute('decoding', 'async')
  const handle = await photo.elementHandle()
  await model.evaluate(m => m.update('Мария Ким', 'face'))
  expect(await handle!.evaluate(node => node.isConnected)).toBe(true)
  expect(photos).toBe(1)
  await model.evaluate(m => m.update('éva ли', 'other'))
  await expect(photo).toHaveCount(0)
  await handle!.evaluate(node => node.dispatchEvent(new Event('load')))
  await expect(avatar).not.toHaveAttribute('data-loaded')
  await expect(avatar).toHaveText('ÉЛ')
  await expect(avatar.locator('span')).toBeVisible()
  await expect(avatar).toHaveCSS('height', '56px')
  await expect(page.getByRole('img', { name: 'Обложка меню' })).toHaveText('Обложка меню')
  expect(await page.locator('.sl-image').first().boundingBox()).toEqual(position)
})

test('a form keeps its accessible name, active binding and selection while validation changes', async ({
  page,
}) => {
  const m = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const events: unknown[] = []
    const view = ui.createScene<string>(document.querySelector('main')!, e => events.push(e))
    const show = (error: string, disabled = false) => {
      view.update({
        kind: 'page',
        title: 'Контакты',
        body: {
          kind: 'column',
          children: [
            {
              kind: 'formField',
              label: 'Почта',
              purpose: 'email',
              value: 'abc',
              hint: 'Для чека',
              placeholder: 'name@example.org',
              required: true,
              error,
              disabled,
              on: error ? 'editB' : 'editA',
              submit: error ? 'sendB' : 'sendA',
            },
            {
              kind: 'formField',
              label: 'Код',
              purpose: 'oneTimeCode',
              value: '007',
              hint: 'Сохраните нули',
              on: 'code',
            },
          ],
        },
      })
    }
    show('')
    return { events, show }
  }, './index.js')
  const email = page.getByRole('textbox', { name: 'Почта', exact: true })
  const code = page.getByRole('textbox', { name: 'Код', exact: true })
  await expect(email).toHaveAccessibleDescription('Для чека')
  await expect(email).toHaveAttribute('aria-required', 'true')
  await expect(email).toHaveAttribute('inputmode', 'email')
  await expect(email).toHaveAttribute('autocomplete', 'email')
  await expect(email).toHaveAttribute('enterkeyhint', 'done')
  await expect(code).toHaveAttribute('inputmode', 'numeric')
  await expect(code).toHaveAttribute('autocomplete', 'one-time-code')
  await expect(code).toHaveValue('007')
  await expect(code).toHaveAccessibleDescription('Сохраните нули')
  await email.focus()
  await email.evaluate(el => (el as HTMLInputElement).setSelectionRange(1, 2))
  const node = await email.elementHandle()
  const error = 'Адрес <b>неверный</b>'
  await m.evaluate((m, error) => m.show(error), error)
  await expect(email).toBeFocused()
  await expect(email).toHaveAttribute('aria-invalid', 'true')
  await expect(email).toHaveAccessibleDescription(error)
  await expect(page.locator('.sl-field-detail b')).toHaveCount(0)
  expect(
    await node!.evaluate(el => [
      el === document.activeElement,
      (el as HTMLInputElement).selectionStart,
      (el as HTMLInputElement).selectionEnd,
    ]),
  ).toEqual([true, 1, 2])
  await email.press('Enter')
  await email.fill('vera@x.ru')
  expect(await m.evaluate(m => m.events)).toEqual([{ action: 'sendB' }, { input: ['editB', 'vera@x.ru'] }])
  await m.evaluate(m => m.show('', true))
  await expect(email).toBeDisabled()
  await expect(email).not.toHaveAttribute('aria-invalid', 'true')
  await expect(email).toHaveAccessibleDescription('Для чека')
  await email.dispatchEvent('keydown', { key: 'Enter' })
  await email.dispatchEvent('input')
  expect(await m.evaluate(m => m.events.length)).toBe(2)
})

test('form field IME, purpose changes and repeated renders preserve native editing', async ({ page }) => {
  const output = await page.evaluate(async entry => {
    const ui: UI = await import(entry)
    const events: unknown[] = []
    const root = document.querySelector('main')!
    const view = ui.createView<string>(root, e => events.push(e))
    const field: import('@sloy/ui').FormField<string> = {
      kind: 'formField',
      purpose: 'password',
      label: 'Пароль',
      value: '',
      on: 'type',
      submit: 'done',
    }
    view.update(field)
    const input = root.querySelector('input')!
    const secret = [input.type, input.autocomplete]
    const observer = new MutationObserver(() => {})
    observer.observe(root, { subtree: true, childList: true, characterData: true, attributes: true })
    view.update({ ...field })
    const edits = observer.takeRecords().length
    observer.disconnect()
    input.dispatchEvent(new CompositionEvent('compositionstart'))
    input.value = 'private'
    view.update({ kind: 'formField', label: 'Имя', on: 'name', value: '', submit: 'send' })
    const natural = [
      input.type,
      input.value,
      input.autocomplete,
      input.getAttribute('spellcheck'),
      input.getAttribute('autocorrect'),
    ]
    input.dispatchEvent(new CompositionEvent('compositionstart'))
    input.value = '北'
    input.dispatchEvent(new Event('input'))
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    view.update({
      kind: 'formField',
      label: 'Имя',
      on: 'updated',
      value: '',
      submit: 'send',
      error: 'Подсказка',
    })
    const retained = input.value
    input.value = '北京'
    input.dispatchEvent(new CompositionEvent('compositionend'))
    input.dispatchEvent(new Event('input'))
    await Promise.resolve()
    return { secret, edits, natural, retained, events }
  }, './index.js')
  expect(output).toEqual({
    secret: ['password', 'current-password'],
    edits: 0,
    natural: ['text', '', 'off', null, null],
    retained: '北',
    events: [{ input: ['updated', '北京'] }],
  })
})

test('a form field in a sheet sends exactly one Return action and leaves validation to the model', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 })
  const model = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const events: unknown[] = []
    const host = ui.createScene<string>(document.querySelector('main')!, event => events.push(event))
    const show = (submit?: string, disabled = false) => {
      host.update({
        kind: 'presented',
        base: { kind: 'page', title: 'Контакты', body: { kind: 'text', text: 'Список' } },
        sheet: {
          id: 'room',
          title: 'Пригласить',
          confirmLabel: 'Добавить',
          confirm: 'sheet',
          cancel: 'cancel',
          disabled,
          body: {
            kind: 'formField',
            label: 'Адрес',
            purpose: 'email',
            on: 'input',
            value: '',
            required: true,
            submit,
            error: 'Проверьте адрес ' + 'x'.repeat(100),
          },
        },
      })
    }
    show('validate')
    return { events, show }
  }, './index.js')
  const sheet = page.getByRole('dialog')
  const field = sheet.getByRole('textbox', { name: 'Адрес', exact: true })
  await expect(field).toBeVisible()
  expect(await sheet.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  await field.press('Enter')
  expect(await model.evaluate(m => m.events)).toEqual([{ action: 'validate' }])
  await model.evaluate(m => m.show())
  await expect(field).not.toHaveAttribute('enterkeyhint', 'done')
  await field.press('Enter')
  expect(await model.evaluate(m => m.events)).toEqual([{ action: 'validate' }, { action: 'sheet' }])
  await model.evaluate(m => m.show(undefined, true))
  await expect(sheet.getByRole('button', { name: 'Добавить' })).toBeDisabled()
  await field.press('Enter')
  expect(await model.evaluate(m => m.events.length)).toBe(2)
})

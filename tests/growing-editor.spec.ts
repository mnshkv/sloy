import { test, expect, openRuntime, phone } from './ui-fixtures'
import type { View, UiEvent, PastedFile } from '@sloy/ui'
type UI = typeof import('@sloy/ui')
test.use({ ...phone, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)

test('a live draft, composition and reading position belong to the same column across folds', async ({
  page,
}) => {
  const model = await page.evaluateHandle(async entry => {
    const { createScene }: UI = await import(entry)
    const root = document.querySelector('main')!
    const events: UiEvent<string>[] = []
    let value = 'Наш общий черновик',
      extra = false
    const host = createScene<string>(root, event => {
      events.push(event)
      if ('input' in event && event.input[0] === 'draft') {
        value = event.input[1]
        render()
      }
    })
    const render = () => {
      const bar: View<string> = {
        kind: 'column',
        children: [
          ...(extra
            ? [
                { kind: 'text' as const, text: 'Цитата' },
                { kind: 'text' as const, text: 'Вложение' },
              ]
            : []),
          {
            kind: 'keyed',
            key: 'controls',
            body: {
              kind: 'row',
              children: [
                {
                  kind: 'growingEditor',
                  label: 'Черновик',
                  value,
                  on: 'draft',
                  submit: 'send',
                  onReplace: 'replace',
                  minHeight: 24,
                  maxHeight: 128,
                },
                { kind: 'button', text: 'Отправить', on: 'send' },
              ],
            },
          },
        ],
      }
      host.update({
        kind: 'split',
        current: 'detail',
        back: 'back',
        dismiss: 'close',
        showSidebar: false,
        sidebar: { title: 'Группы', body: { kind: 'text', text: 'Все' } },
        content: { title: 'Входящие', body: { kind: 'text', text: 'Тема' } },
        detail: {
          title: '',
          bottomBar: bar,
          body: {
            kind: 'lazyList',
            title: '',
            count: 100,
            start: 0,
            on: 'range',
            rowHeight: 65,
            measureRows: true,
            scrollAnchor: { id: 'feed', followEnd: true },
            children: Array.from({ length: 100 }, (_, index) => ({
              kind: 'keyed',
              key: String(index),
              body: { kind: 'text', text: 'Запись ' + index + ' ' + 'Содержимое '.repeat(2 + (index % 6)) },
            })),
          },
        },
      })
    }
    render()
    const input = root.querySelector('textarea')!
    const scroll = root.querySelector<HTMLElement>('[data-column="detail"] .sl-page-scroll')!
    const bar = root.querySelector<HTMLElement>('.sl-page-bottom')!
    const visible = () =>
      Array.from(scroll.querySelectorAll<HTMLElement>('[data-key]')).find(
        el => el.parentElement!.getBoundingClientRect().bottom > scroll.getBoundingClientRect().top + 1,
      )!
    const y = (id: string) =>
      scroll.querySelector('[data-key="' + id + '"]')!.parentElement!.getBoundingClientRect().top -
      scroll.getBoundingClientRect().top
    const state = () => {
      const { left, right, top, bottom } = bar.getBoundingClientRect()
      const box = scroll.getBoundingClientRect()
      return {
        identity: document.activeElement === input && root.querySelector('textarea') === input,
        value: input.value,
        selection: [input.selectionStart, input.selectionEnd],
        width: Math.abs(left - box.left) + Math.abs(right - box.right),
        gap: top - box.bottom,
        bottom,
        layout: root.dataset.layout,
        height: input.getBoundingClientRect().height,
        overflow: bar.scrollWidth - bar.clientWidth,
        end: scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop,
        inset: parseFloat(getComputedStyle(bar).paddingBottom),
        pending: events.length,
      }
    }
    const settle = async () => {
      for (let i = 0; i < 6; i++) await new Promise(r => requestAnimationFrame(r))
    }
    const keyboard = async (height?: number) => {
      if (height) Object.defineProperty(visualViewport!, 'height', { configurable: true, value: height })
      else Reflect.deleteProperty(visualViewport!, 'height')
      visualViewport!.dispatchEvent(new Event('resize'))
      await settle()
    }
    return {
      host,
      input,
      scroll,
      bar,
      events,
      render,
      state,
      keyboard,
      y,
      settle,
      visible,
      extra: (show: boolean) => {
        extra = show
        render()
      },
    }
  }, './index.js')
  const start = await model.evaluate(async m => {
    await m.settle()
    m.input.focus()
    m.input.setSelectionRange(4, 9)
    m.extra(true)
    await m.settle()
    return m.state()
  })
  expect(start).toMatchObject({
    identity: true,
    selection: [4, 9],
    width: 0,
    gap: 0,
    layout: 'stack',
    height: 24,
    overflow: 0,
    pending: 0,
  })
  expect(Math.abs(start.end)).toBeLessThanOrEqual(1)
  await page.setViewportSize({ width: 854, height: 728 })
  await expect(page.locator('main')).toHaveAttribute('data-layout', 'split')
  const split = await model.evaluate(async m => {
    await m.settle()
    const first = m.state()
    m.input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    m.input.setRangeText('新', 4, 9, 'end')
    m.input.dispatchEvent(
      new InputEvent('input', { inputType: 'insertCompositionText', isComposing: true, bubbles: true }),
    )
    m.extra(false)
    m.input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, isComposing: true, cancelable: true }),
    )
    return first
  })
  expect(split).toMatchObject({
    identity: true,
    selection: [4, 9],
    width: 0,
    gap: 0,
    overflow: 0,
    pending: 0,
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.locator('main')).toHaveAttribute('data-layout', 'stack')
  const ime = await model.evaluate(async m => {
    await m.settle()
    const inProgress = m.state()
    m.input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '新' }))
    m.input.dispatchEvent(new InputEvent('input', { inputType: 'insertText', bubbles: true }))
    await m.keyboard(370)
    return { inProgress, after: m.state(), events: m.events }
  })
  expect(ime.inProgress).toMatchObject({
    identity: true,
    value: 'Наш 新 черновик',
    selection: [5, 5],
    pending: 0,
  })
  expect(ime.events).toEqual([
    { input: ['draft', 'Наш 新 черновик'] },
    { input: ['replace', JSON.stringify({ start: 4, end: 9, removed: 'общий', inserted: '新' })] },
  ])
  expect(ime.after).toMatchObject({ bottom: 370, identity: true, gap: 0, inset: 6 })
  expect(Math.abs(ime.after.end)).toBeLessThanOrEqual(1)
  await model.evaluate(async m => {
    m.scroll.scrollTop -= 1150
    await m.settle()
  })
  const mark = await model.evaluate(m => {
    const id = m.visible().dataset.key!
    return { id, y: m.y(id) }
  })
  const field = page.getByRole('textbox', { name: 'Черновик' })
  await field.fill('Новая строка\n'.repeat(18))
  await field.press('End')
  await field.press('Shift+Enter')
  const grown = await model.evaluate(async (m, mark) => {
    await m.settle()
    const middle = m.y(mark.id)
    const caret = m.input.scrollHeight - m.input.clientHeight - m.input.scrollTop
    await m.keyboard()
    return {
      state: m.state(),
      middle,
      after: m.y(mark.id),
      caret,
      send: m.events.filter(e => 'action' in e),
    }
  }, mark)
  expect(grown.state).toMatchObject({ height: 128, gap: 0, overflow: 0, identity: true })
  expect(grown.send).toEqual([])
  expect(Math.abs(grown.caret), JSON.stringify(grown)).toBeLessThanOrEqual(2)
  for (const y of [grown.middle, grown.after]) expect(Math.abs(y - mark.y)).toBeLessThanOrEqual(1)
  await field.press('Enter')
  expect(await model.evaluate(m => m.events.filter(e => 'action' in e))).toEqual([{ action: 'send' }])
  await model.evaluate(m => m.host.dispose())
})

test('selection replacement, file batches and software Return are independent inputs', async ({ page }) => {
  const result = await page.evaluate(async entry => {
    const { createView }: UI = await import(entry)
    const root = document.querySelector('main')!
    const events: UiEvent<string>[] = []
    const host = createView<string>(root, e => events.push(e))
    const bound = {
      kind: 'growingEditor' as const,
      label: 'Message',
      value: 'По 🌊 пути',
      on: 'value',
      onReplace: 'replace',
      onPasteFiles: 'paste',
      submit: 'send',
    }
    host.update(bound)
    const input = root.querySelector('textarea')!
    input.focus()
    input.setSelectionRange(3, 5)
    input.dispatchEvent(
      new InputEvent('beforeinput', {
        inputType: 'insertText',
        data: 'моему',
        cancelable: true,
        bubbles: true,
      }),
    )
    input.setRangeText('моему', 3, 5, 'end')
    input.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: 'моему', bubbles: true }))
    const paste = (name: string) => {
      const data = new DataTransfer()
      data.items.add(new File(['test'], name, { type: 'text/plain' }))
      const event = new Event('paste', { bubbles: true, cancelable: true })
      Object.defineProperty(event, 'clipboardData', { value: data })
      input.dispatchEvent(event)
      return event.defaultPrevented
    }
    const take = () => {
      const last = events.at(-1)!
      if (!('input' in last) || last.input[0] !== 'paste') throw Error('Missing file binding')
      return (JSON.parse(last.input[1]) as PastedFile[])[0]
    }
    const first = paste('one.txt')
    const file = take()
    const text = await (await fetch(file.url)).text()
    const second = paste('two.txt')
    const next = take()
    const expired = (url: string) =>
      fetch(url).then(
        () => false,
        () => true,
      )
    const replaced = await expired(file.url)
    const newline = () =>
      input.dispatchEvent(
        new InputEvent('beforeinput', { inputType: 'insertLineBreak', cancelable: true, bubbles: true }),
      )
    const sent = newline()
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true, bubbles: true }))
    newline()
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', repeat: true, cancelable: true, bubbles: true }),
    )
    host.update({ kind: 'styled', style: { disabled: true }, body: bound })
    const disabled = paste('blocked.txt')
    newline()
    host.dispose()
    await Promise.resolve()
    return { first, second, text, file, replaced, sent, disabled, events, expired: await expired(next.url) }
  }, './index.js')
  expect(result).toMatchObject({
    first: true,
    second: true,
    text: 'test',
    file: { name: 'one.txt', mime: 'text/plain', size: 4 },
    replaced: true,
    sent: false,
    disabled: false,
    expired: true,
  })
  expect(result.events.slice(0, 2)).toEqual([
    { input: ['value', 'По моему пути'] },
    { input: ['replace', JSON.stringify({ start: 3, end: 5, removed: '🌊', inserted: 'моему' })] },
  ])
  expect(result.events.slice(4)).toEqual([{ action: 'send' }, { action: 'send' }])
})

test('IME confirmation and missing keyup never swallow a later software Return', async ({ page }) => {
  const model = await page.evaluateHandle(async entry => {
    const { createView }: UI = await import(entry)
    const root = document.querySelector('main')!
    const events: UiEvent<string>[] = []
    const host = createView<string>(root, e => events.push(e))
    host.update({ kind: 'growingEditor', label: 'Message', value: '', on: 'value', submit: 'send' })
    const input = root.querySelector('textarea')!
    input.focus()
    const enter = (options: KeyboardEventInit = {}) =>
      input.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...options }),
      )
    const software = (inputType = 'insertLineBreak') =>
      input.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType }))
    const confirm = () => {
      input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
      input.setRangeText('漢', input.selectionStart, input.selectionEnd, 'end')
      input.dispatchEvent(
        new InputEvent('input', { bubbles: true, isComposing: true, inputType: 'insertCompositionText' }),
      )
      enter({ isComposing: true })
      input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '漢' }))
    }
    return { host, events, enter, software, confirm }
  }, './index.js')
  try {
    await model.evaluate(m => m.confirm())
    await page.keyboard.insertText(' ещё')
    const returns = await model.evaluate(m => [m.software(), m.software('insertParagraph'), m.events])
    expect(returns).toEqual([
      false,
      false,
      [{ input: ['value', '漢'] }, { input: ['value', '漢 ещё'] }, { action: 'send' }, { action: 'send' }],
    ])
    const pairing = await model.evaluate(async m => {
      m.events.length = 0
      m.confirm()
      const confirming = m.software('insertParagraph')
      await Promise.resolve()
      const ime = m.software()
      const send = [m.enter(), m.software()]
      const newline = [m.enter({ shiftKey: true }), m.software()]
      // Some keyboards only report keydown. A later software press has no
      // matching keyboard event and must work even without intervening text.
      await new Promise(resolve => setTimeout(resolve, 0))
      const next = m.software()
      return { confirming, ime, send, newline, next, events: m.events }
    })
    expect(pairing).toEqual({
      confirming: false,
      ime: false,
      send: [false, false],
      newline: [true, true],
      next: false,
      events: [{ input: ['value', '漢 ещё漢'] }, { action: 'send' }, { action: 'send' }],
    })
  } finally {
    await model.evaluate(m => m.host.dispose())
    await model.dispose()
  }
})

test('the bottom panel consumes a safe inset once and clears the last row with a vertical toolbar', async ({
  page,
}) => {
  const geometry = await page.evaluate(async entry => {
    const { createScene }: UI = await import(entry)
    const root = document.querySelector('main')!
    const host = createScene<string>(root, () => {}, { axis: () => 'vertical' })
    host.update({
      kind: 'stack',
      back: 'back',
      pages: [
        {
          id: 'feed',
          page: {
            title: '',
            toolbar: [{ label: 'Выбрать', symbol: '+', placement: 'primary', on: 'select' }],
            body: {
              kind: 'column',
              children: Array.from({ length: 80 }, (_, i) => ({ kind: 'text', text: String(i) })),
            },
            bottomBar: { kind: 'growingEditor', label: 'Черновик', value: '', on: 'draft' },
          },
        },
      ],
    })
    root.style.setProperty('--sl-bottom', '34px')
    const scroll = root.querySelector<HTMLElement>('.sl-page-scroll')!
    scroll.scrollTop = scroll.scrollHeight
    await new Promise(r => requestAnimationFrame(r))
    const panel = root.querySelector<HTMLElement>('.sl-page-bottom')!
    const field = root.querySelector('textarea')!.getBoundingClientRect()
    const last = scroll.querySelector('.sl-column')!.lastElementChild!.getBoundingClientRect()
    const safe = panel.getBoundingClientRect().bottom - field.bottom
    const distance = field.top - last.bottom
    const sameWidth = Math.abs(scroll.getBoundingClientRect().width - field.width)
    host.dispose()
    return { safe, distance, sameWidth }
  }, './index.js')
  expect(geometry.safe).toBeCloseTo(34, 0)
  expect(geometry.distance).toBeCloseTo(6, 0)
  expect(geometry.sameWidth).toBeLessThan(1)
})

test('a visible trailing caret follows a shorter editor and rewrapping without stealing a manual scroll', async ({
  page,
}) => {
  await page.setViewportSize({ width: 951, height: 587 })
  const editor = await page.evaluateHandle(async entry => {
    const { createView }: UI = await import(entry)
    const root = document.querySelector('main')!
    root.style.width = '620px'
    const events: UiEvent<string>[] = []
    const host = createView<string>(root, event => events.push(event))
    const draw = (value: string, maxHeight: number) =>
      host.update({ kind: 'growingEditor', label: 'Draft', on: 'edit', minHeight: 36, maxHeight, value })
    draw('', 168)
    const input = root.querySelector('textarea')!
    const settled = async () => {
      for (let i = 0; i < 3; ++i) await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
      return {
        caret: [input.selectionStart, input.selectionEnd],
        value: input.value,
        focused: document.activeElement === input,
        events: events.length,
        height: input.clientHeight,
        top: input.scrollTop,
        gap: input.scrollHeight - input.clientHeight - input.scrollTop,
      }
    }
    return {
      input,
      settled,
      resize: (width: number, maxHeight: number) => {
        root.style.width = width + 'px'
        draw(input.value, maxHeight)
        return settled()
      },
    }
  }, './index.js')
  const text = ('Сделай мне короткий обзор про яблоки и груши '.repeat(2) + '\n').repeat(6) + 'Конец.'
  await page.getByRole('textbox').tap()
  await page.keyboard.insertText(text)
  const end = { caret: [text.length, text.length], value: text, focused: true, events: 1 }
  const initial = await editor.evaluate(m => m.settled())
  expect(initial).toMatchObject(end)
  expect(initial.top).toBeGreaterThan(0)
  expect(Math.abs(initial.gap)).toBeLessThanOrEqual(2)
  const shorter = await editor.evaluate(m => m.resize(620, 58))
  expect(shorter).toMatchObject(end)
  expect(shorter.height).toBeLessThan(initial.height)
  expect(Math.abs(shorter.gap)).toBeLessThanOrEqual(2)
  const folded = await editor.evaluate(m => m.resize(320, 58))
  expect(folded).toMatchObject(end)
  expect(folded.top).toBeGreaterThan(shorter.top)
  expect(Math.abs(folded.gap)).toBeLessThanOrEqual(2)

  await editor.evaluate(m => {
    m.input.scrollTop = 22
    return m.settled()
  })
  const manual = await editor.evaluate(m => m.resize(460, 110))
  expect(manual).toMatchObject(end)
  expect(manual.gap).toBeGreaterThan(80)
  await editor.evaluate(m => {
    m.input.setSelectionRange(2, 11)
    m.input.scrollTop = 0
    return m.settled()
  })
  const selection = await editor.evaluate(m => m.resize(320, 58))
  expect(selection).toMatchObject({ ...end, caret: [2, 11] })
  expect(selection.top).toBeLessThanOrEqual(2)

  await editor.evaluate(m => {
    m.input.setSelectionRange(m.input.value.length, m.input.value.length)
    m.input.scrollTop = m.input.scrollHeight
    return m.settled()
  })
  const resumed = await editor.evaluate(m => m.resize(280, 44))
  expect(resumed).toMatchObject(end)
  expect(Math.abs(resumed.gap)).toBeLessThanOrEqual(2)

  // A composition owns its caret. Engines differ in the automatic scroll
  // they apply here, but the host must not force a scroll on top of it.
  const composing = await editor.evaluate(async m => {
    const descriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop')!
    let writes = 0
    Object.defineProperty(m.input, 'scrollTop', {
      configurable: true,
      get: () => descriptor.get!.call(m.input),
      set: value => {
        writes++
        descriptor.set!.call(m.input, value)
      },
    })
    m.input.dispatchEvent(new CompositionEvent('compositionstart'))
    const state = await m.resize(340, 60)
    m.input.dispatchEvent(new CompositionEvent('compositionend'))
    Reflect.deleteProperty(m.input, 'scrollTop')
    return { writes, state }
  })
  expect(composing).toMatchObject({ writes: 0, state: end })
  const blurred = await editor.evaluate(async m => {
    m.input.blur()
    m.input.scrollTop = 0
    return m.resize(310, 56)
  })
  expect(blurred).toMatchObject({ focused: false, events: 1, top: 0 })
})

test('Unicode repair preserves the insertion point and replacement metadata', async ({ page }) => {
  const result = await page.evaluate(async entry => {
    const { createView }: UI = await import(entry)
    const root = document.querySelector('main')!
    const events: unknown[] = []
    const props = {
      kind: 'growingEditor' as const,
      label: 'Draft',
      on: 'edit',
      onReplace: 'replace',
      value: 'Q🌱W',
    }
    const editor = createView<string>(root, event => {
      if (!('input' in event)) return
      const [key, value] = event.input
      if (key === 'edit') {
        // Echo the value accepted by a UTF-8 model.
        props.value = new TextDecoder().decode(new TextEncoder().encode(value))
        editor.update(props)
      } else events.push(JSON.parse(value))
    })
    editor.update(props)
    const input = root.querySelector('textarea')!
    input.focus()
    input.setSelectionRange(1, 3)
    input.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', bubbles: true }))
    input.setRangeText('x\udc00y', 1, 3, 'end')
    input.dispatchEvent(new InputEvent('input', { inputType: 'insertText', bubbles: true }))
    return { value: input.value, caret: [input.selectionStart, input.selectionEnd], events }
  }, './index.js')
  expect(result).toEqual({
    value: 'Qx�yW',
    caret: [4, 4],
    events: [{ start: 1, end: 3, removed: '🌱', inserted: 'x�y' }],
  })
})

import { expect, openRuntime, phone, test } from './ui-fixtures'
import type { UiEvent } from '@sloy/ui'

type UI = typeof import('@sloy/ui')
test.use({ ...phone, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)

for (const kind of ['field', 'textEditor', 'formField', 'searchField'] as const) {
  test(kind + ' keeps the confirmed candidate during a simultaneous model update', async ({ page }) => {
    const result = await page.evaluate(
      async ({ entry, kind }) => {
        const { createView }: UI = await import(entry)
        const root = document.querySelector('main')!
        const events: UiEvent<string>[] = []
        const host = createView<string>(root, event => events.push(event))
        function draw(value: string) {
          const base = { label: 'Город', on: 'edit', value }
          host.update(kind === 'textEditor' ? { kind, ...base } : { kind, ...base, submit: 'go' })
        }
        draw('')
        const input = root.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea')!
        input.focus()
        input.dispatchEvent(new CompositionEvent('compositionstart'))
        input.value = '東京'
        input.setSelectionRange(1, 1)
        input.dispatchEvent(new InputEvent('input', { isComposing: true }))
        input.dispatchEvent(new CompositionEvent('compositionend'))
        // An unrelated patch can arrive before the keyboard's final input.
        draw('')
        const during = [input.value, input.selectionStart, input === document.activeElement]
        const enter = () =>
          input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }))
        enter()
        await Promise.resolve()
        input.dispatchEvent(new InputEvent('input'))
        const confirmed = events.splice(0)
        draw('東京')
        enter()
        host.dispose()
        return { during, confirmed, next: events }
      },
      { entry: './index.js', kind },
    )
    expect(result.during).toEqual(['東京', 1, true])
    expect(result.confirmed).toEqual([{ input: ['edit', '東京'] }])
    expect(result.next).toEqual(kind === 'textEditor' ? [] : [{ action: 'go' }])
  })
}

test('disabling a field cancels composition even if the keyboard omits its final event', async ({
  page,
}) => {
  const events = await page.evaluate(async entry => {
    const { createView }: UI = await import(entry)
    const root = document.querySelector('main')!
    const events: UiEvent<string>[] = []
    const host = createView<string>(root, event => events.push(event))
    for (const kind of ['field', 'textEditor', 'formField', 'searchField'] as const) {
      const body = { kind, label: 'Имя', value: '', on: kind }
      const draw = (disabled: boolean) => host.update({ kind: 'styled', body, style: { disabled } })
      draw(false)
      const input = root.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea')!
      input.dispatchEvent(new CompositionEvent('compositionstart'))
      input.value = '仮'
      draw(true)
      draw(false)
      input.value = 'Лена'
      input.dispatchEvent(new InputEvent('input'))
    }
    host.dispose()
    return events
  }, './index.js')
  expect(events).toEqual(
    ['field', 'textEditor', 'formField', 'searchField'].map(on => ({ input: [on, 'Лена'] })),
  )
})

test('search results can change their key on every input without replacing the field or moving its caret', async ({
  page,
}) => {
  const model = await page.evaluateHandle(async entry => {
    const { createScene }: UI = await import(entry)
    const root = document.querySelector('main')!
    const events: string[] = []
    let revision = 0
    const host = createScene<string>(root, e => {
      if ('input' in e) {
        events.push(e.input[1])
        draw(e.input[1])
      }
    })
    function draw(value: string) {
      host.update({
        kind: 'page',
        title: 'Search',
        body: { kind: 'keyed', key: String(++revision), body: { kind: 'text', text: value } },
        search: { label: 'Query', value, on: 'query' },
      })
    }
    draw('ab')
    const input = root.querySelector('input')!
    input.focus()
    input.setSelectionRange(1, 1)
    return { input, events, draw, dispose: host.dispose }
  }, './index.js')
  await page.keyboard.type('12')
  const field = page.getByRole('searchbox')
  await expect(field).toHaveValue('a12b')
  await expect(field).toBeFocused()
  expect(
    await model.evaluate(m => [m.input === document.activeElement, m.input.selectionStart, m.events]),
  ).toEqual([true, 3, ['a1b', 'a12b']])
  // The same query on a later navigation belongs to a different destination.
  await model.evaluate(m => m.draw('a12b'))
  expect(await model.evaluate(m => m.input.isConnected)).toBe(false)
  await model.evaluate(m => m.dispose())
})

for (const change of ['hidden', 'keyed'] as const)
  test(
    'a ' + change + ' page search cannot send an older composition to its replacement',
    async ({ page }) => {
      const result = await page.evaluate(
        async ({ entry, change }) => {
          const { createScene }: UI = await import(entry)
          const root = document.querySelector('main')!
          const events: UiEvent<string>[] = []
          const host = createScene<string>(root, event => events.push(event))
          const draw = (on?: string) =>
            host.update({
              kind: 'page',
              title: 'Каталог',
              body: {
                kind: 'keyed',
                key: change === 'keyed' ? on! : 'list',
                body: { kind: 'text', text: 'Список' },
              },
              search: on ? { on, value: on, label: 'Поиск' } : undefined,
            })
          draw('old')
          const input = root.querySelector('input')!
          input.dispatchEvent(new CompositionEvent('compositionstart'))
          input.value = '未送信'
          if (change === 'hidden') draw()
          draw('new')
          input.dispatchEvent(new CompositionEvent('compositionend'))
          await Promise.resolve()
          // The OS can still deliver a final edit to the old DOM input after navigation.
          input.value = '未送信'
          input.dispatchEvent(new InputEvent('input'))
          const live = root.querySelector('input')!
          const value = live.value
          live.value = 'new query'
          live.dispatchEvent(new InputEvent('input'))
          host.dispose()
          return { events, value }
        },
        { entry: './index.js', change },
      )
      expect(result).toEqual({ events: [{ input: ['new', 'new query'] }], value: 'new' })
    },
  )

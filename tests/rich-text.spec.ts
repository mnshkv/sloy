import { test, expect, openRuntime } from './ui-fixtures'
import type { View, TextRun, UiEvent } from '@sloy/ui'
type UI = typeof import('@sloy/ui')
test.beforeEach(openRuntime)

test('end content uses only the free part of the last line, across type sizes, directions and themes', async ({
  page,
}) => {
  await page.addStyleTag({ url: './themes.css' })
  const result = await page.evaluate(async entry => {
    const { createView }: UI = await import(entry)
    const root = document.querySelector('main')!
    root.classList.add('sl-page-body')
    const host = createView<string>(root, () => {})
    const failures: string[] = []
    const settle = async () => {
      for (let i = 0; i < 3; i++) await new Promise(r => requestAnimationFrame(r))
    }
    const status = (text: string): View<string> => ({
      kind: 'styled',
      style: { layout: { textStyle: 'caption', monospacedDigits: true } },
      body: { kind: 'text', text },
    })
    const cases: [TextRun<string>[], string][] = [
      [[{ text: 'Привет!' }], '12:32'],
      [[{ text: 'Последнее слово может перейти на следующую строку' }], 'изменено 13:55 ✓'],
      [
        [
          { text: 'Встреча ' },
          { text: 'https://example.com/' + 'x'.repeat(61), url: 'https://example.com/' },
        ],
        '14:01',
      ],
      [[{ text: 'файл.pdf', marks: ['bold'] }, { text: '\nПодпись к файлу' }], '14:20 ✓✓'],
      [[{ text: 'تجربة كلمة على السطر الأخير' }], '23:58'],
      [[{ text: 'Передвинуть встречу на 15:00' }], 'изменено в 13:55 ✓✓'],
      [[], '18:01'],
    ]
    let checked = 0,
      inline = 0,
      wrapped = 0
    for (const theme of ['hig', 'material3'])
      for (const size of [16, 23])
        for (const width of [320, 393])
          for (const dir of ['ltr', 'rtl']) {
            document.documentElement.style.fontSize = size + 'px'
            document.documentElement.dataset.slTheme = theme
            root.style.width = width + 'px'
            root.dir = dir
            const label = [theme, size, width, dir].join('/')
            const children: View<string>[] = cases.map(([runs, t]) => ({
              kind: 'richText',
              runs,
              trailing: status(t),
            }))
            children.push({
              kind: 'styled',
              style: { layout: { wrap: true, width: 'fill' } },
              body: {
                kind: 'row',
                children: [
                  ...Array.from({ length: 7 }, (_, i): View<string> => ({
                    kind: 'styled',
                    style: { layout: { width: 82 } },
                    body: { kind: 'button', text: '+' + i, on: 'react' },
                  })),
                  {
                    kind: 'styled',
                    style: { layout: { pushToEnd: true } },
                    body: { kind: 'text', text: '17:00' },
                  },
                ],
              },
            })
            host.update({ kind: 'column', children })
            await settle()
            for (const [i, flow] of Array.from(
              root.querySelectorAll<HTMLElement>('.sl-rich-flow'),
            ).entries()) {
              const end = flow.querySelector('.sl-rich-end')!.getBoundingClientRect()
              const box = flow.getBoundingClientRect()
              const offset = dir === 'ltr' ? box.right - end.right : end.left - box.left
              const range = document.createRange()
              range.selectNodeContents(flow.querySelector('.sl-rich-copy')!)
              const pieces = Array.from(range.getClientRects()).filter(r => r.width > 0)
              const overlaps = pieces.some(
                r =>
                  r.bottom > end.top + 1 &&
                  r.top < end.bottom - 1 &&
                  r.right > end.left + 1 &&
                  r.left < end.right - 1,
              )
              if (
                overlaps ||
                Math.abs(offset) > 1 ||
                flow.scrollWidth > flow.clientWidth + 1 ||
                end.bottom > box.bottom + 1 ||
                end.top < box.top - 1
              )
                failures.push(label + '/' + i + ' ' + JSON.stringify({ end, box, overlaps, offset }))
              if (i === 0 && pieces.at(-1)!.bottom > end.top) inline++
              if (i === 5 && pieces.at(-1)!.bottom <= end.top) wrapped++
              checked++
            }
            const chips = root.querySelector('.sl-row')!
            const bounds = chips.getBoundingClientRect()
            const end = chips.lastElementChild!.getBoundingClientRect()
            const offset = dir === 'ltr' ? bounds.right - end.right : end.left - bounds.left
            if (Math.abs(offset) > 1 || end.top <= chips.firstElementChild!.getBoundingClientRect().top)
              failures.push(label + '/reactions')
          }
    host.dispose()
    return { checked, failures: failures.slice(0, 4), inline, wrapped }
  }, './index.js')
  expect(result.failures).toEqual([])
  expect(result.checked).toBe(112)
  expect(result.inline).toBe(16)
  expect(result.wrapped).toBeGreaterThan(0)
})

test('an inline action keeps keyboard focus, ignores the enclosing menu and uses the latest binding', async ({
  page,
}) => {
  const result = await page.evaluate(async entry => {
    const { createView }: UI = await import(entry)
    const root = document.querySelector('main')!
    const events: UiEvent<number>[] = []
    const host = createView<number>(root, e => events.push(e))
    const render = (on: number, blocked = false, tail = true) => {
      host.update({
        kind: 'styled',
        style: { disabled: blocked },
        body: {
          kind: 'actions',
          label: 'С сообщением',
          items: [{ id: 'reply', label: 'Ответить', on: 12 }],
          body: {
            kind: 'richText',
            runs: [
              { text: '<img src="x">', url: 'javascript:alert(1)' },
              { text: '@лиса', on, label: 'Профиль', marks: ['italic', 'underline', 'bold'] },
              { text: 'Ссылка', url: 'https://example.org/' },
            ],
            trailing: tail ? { kind: 'button', text: '12:55', on: 4 } : undefined,
          },
        },
      })
    }
    render(1)
    const mention = root.querySelector<HTMLElement>('[role=button]')!
    const link = root.querySelector('a')!
    mention.focus()
    render(2)
    const focused = mention === document.activeElement
    mention.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    mention.click()
    for (const node of [mention, link])
      node.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'F10', shiftKey: true, bubbles: true, cancelable: true }),
      )
    const menus = document.querySelectorAll('[role=menu]').length
    root.querySelector<HTMLButtonElement>('.sl-rich-end button')!.click()
    const uri = link.href
    render(3, true, false)
    mention.click()
    const safe = !root.querySelector('img, a[href],.sl-rich-end') && mention.tabIndex === -1
    host.dispose()
    return { events, menus, focused, uri, safe }
  }, './index.js')
  expect(result).toEqual({
    events: [{ action: 2 }, { action: 2 }, { action: 4 }],
    menus: 0,
    focused: true,
    uri: 'https://example.org/',
    safe: true,
  })
})

test('a changing reaction flow in a measured row above the reader does not move the next message', async ({
  page,
}) => {
  const result = await page.evaluate(async entry => {
    const { createView }: UI = await import(entry)
    const root = document.querySelector('main')!
    root.style.cssText = 'overflow:auto;height:365px;width:320px'
    const host = createView<string>(root, () => {})
    const settle = async () => {
      for (let i = 0; i < 5; i++) await new Promise(r => requestAnimationFrame(r))
    }
    const show = (count: number) =>
      host.update({
        kind: 'lazyList',
        title: '',
        count: 60,
        start: 0,
        rowHeight: 75,
        measureRows: true,
        scrollAnchor: { id: 'messages' },
        on: 'range',
        children: Array.from({ length: 60 }, (_, i): View<string> => ({
          kind: 'keyed',
          key: String(i),
          body: {
            kind: 'column',
            children: [
              {
                kind: 'richText',
                runs: [{ text: 'Содержимое записи ' + i }],
                trailing: { kind: 'text', text: '12:55' },
              },
              {
                kind: 'styled',
                style: { layout: { wrap: true, width: 'fill' } },
                body: {
                  kind: 'row',
                  children: Array.from({ length: i === 25 ? count : 0 }, (_, i) => ({
                    kind: 'button',
                    text: 'Реакция ' + i,
                    on: 'react',
                  })),
                },
              },
            ],
          },
        })),
      })
    show(1)
    await settle()
    root.scrollTop = 75 * 26
    await settle()
    const top = (id: number) =>
      root.querySelector('[data-key="' + id + '"]')!.parentElement!.getBoundingClientRect().top
    root.scrollTop += top(26) - root.getBoundingClientRect().top + 5
    await settle()
    const y = top(26)
    const delta = top(26) - top(25)
    show(7)
    await settle()
    const change = top(26) - y
    const growth = top(26) - top(25) - delta
    host.dispose()
    return { change, growth }
  }, './index.js')
  expect(result.growth).toBeGreaterThan(44)
  expect(Math.abs(result.change)).toBeLessThanOrEqual(1)
})

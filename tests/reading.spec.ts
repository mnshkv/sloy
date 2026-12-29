import { test, expect, openRuntime, phone } from './ui-fixtures'
import type { View } from '@sloy/ui'
type UI = typeof import('@sloy/ui')

test.use({ ...phone, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)

test('a keyed reading edge survives a gap larger than the Wasm slice, reflow and a return', async ({
  page,
}) => {
  const result = await page.evaluate(async entry => {
    const { createView }: UI = await import(entry)
    const root = document.querySelector('main')!
    root.style.cssText = 'overflow:auto;width:355px;height:376px;'
    const rows = Array.from({ length: 10_000 }, (_, i) => String(i))
    let start = 0,
      size = 32,
      recoveries = 0,
      largest = 0,
      mounted = 0,
      calls = 0
    const host = createView<string>(root, event => {
      if (!('input' in event)) throw Error('Unexpected event')
      const range = JSON.parse(event.input[1]) as { start: number; end: number; anchors?: string[] }
      if (++calls > 32) throw Error('Repeated range request')
      size = range.end - range.start
      start = range.start
      if (range.anchors) {
        recoveries++
        const found = range.anchors.map(k => rows.indexOf(k)).find(i => i >= 0)
        if (found !== undefined) start = Math.max(0, found - Math.min(12, Math.floor(size / 3)))
      }
      show()
    })
    const show = () => {
      const children = rows.slice(start, start + size).map((key): View<string> => ({
        kind: 'keyed',
        key,
        body: { kind: 'text', text: key + ' ' + 'Текст в строке '.repeat(1 + (Math.abs(Number(key)) % 6)) },
      }))
      largest = Math.max(largest, children.length)
      host.update({
        kind: 'lazyList',
        title: '',
        rowHeight: 76,
        measureRows: true,
        scrollAnchor: { id: 'room' },
        start,
        count: rows.length,
        on: 'range',
        children,
      })
    }
    const settle = async () => {
      for (let i = 0; i < 6; i++) await new Promise(r => requestAnimationFrame(r))
      mounted = Math.max(mounted, root.querySelectorAll('.sl-window-row').length)
    }
    const box = (key: string) => root.querySelector<HTMLElement>('[data-key="' + key + '"]')!.parentElement!
    const y = (key: string) => box(key).getBoundingClientRect().top - root.getBoundingClientRect().top
    show()
    await settle()
    root.scrollTop = 5000 * 76
    await settle()
    const visible = Array.from(root.querySelectorAll<HTMLElement>('[data-key]')).find(
      el => y(el.dataset.key!) >= 0,
    )!
    const id = visible.dataset.key!
    const next = String(+id + 1)
    root.scrollTop += y(id) + 13
    await settle()
    const top = y(id)
    const changes = []
    rows.unshift(...Array.from({ length: 50 }, (_, i) => String(i - 50)))
    rows.push('10000')
    show()
    await settle()
    changes.push(y(id) - top)
    const image = new Image()
    image.style.display = 'block'
    box(String(+id - 1)).append(image)
    image.src =
      'data:image/svg+xml,' +
      encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="127" height="186"></svg>')
    await image.decode()
    await settle()
    changes.push(y(id) - top)
    root.style.width = '247px'
    await settle()
    changes.push(y(id) - top)
    host.update({ kind: 'text', text: 'Обсуждение' })
    await settle()
    start = 0
    show()
    await settle()
    changes.push(y(id) - top)
    const nextTop = y(next)
    rows.splice(rows.indexOf(id), 1)
    show()
    await settle()
    changes.push(y(next) - nextTop)
    const result = { id, top, changes, recoveries, mounted, largest, calls }
    host.dispose()
    return result
  }, './index.js')
  expect(+result.id).toBeGreaterThan(4950)
  expect(+result.id).toBeLessThan(5050)
  expect(result.top).toBeCloseTo(-13, 0)
  expect(result.recoveries).toBeGreaterThanOrEqual(2)
  expect(result.mounted).toBeLessThan(26)
  expect(result.largest).toBeLessThan(64)
  for (const delta of result.changes) expect(Math.abs(delta), JSON.stringify(result)).toBeLessThanOrEqual(1)
})

test('following the end is opt-in, pauses while reading and resumes after scrolling back down', async ({
  page,
}) => {
  const result = await page.evaluate(async entry => {
    const { createView }: UI = await import(entry)
    const root = document.querySelector('main')!
    root.style.cssText = 'overflow:auto;width:335px;height:353px'
    const host = createView(root, () => {
      throw Error('All rows are present')
    })
    let count = 1
    const render = (id = 'thread', followEnd = true) =>
      host.update({
        kind: 'lazyList',
        title: '',
        rowHeight: 64,
        measureRows: true,
        scrollAnchor: { id, followEnd },
        count,
        start: 0,
        on: 'range',
        children: Array.from({ length: count }, (_, i) => ({
          kind: 'keyed',
          key: String(i),
          body: { kind: 'text', text: 'Сообщение '.repeat(1 + (i % 8)) },
        })),
      })
    const settle = async () => {
      for (let i = 0; i < 5; i++) await new Promise(r => requestAnimationFrame(r))
    }
    const gap = () => root.scrollHeight - root.clientHeight - root.scrollTop
    render()
    await settle()
    count = 120
    render()
    await settle()
    const bottom = [gap()]
    root.style.height = '230px'
    await settle()
    bottom.push(gap())
    count += 2
    render()
    await settle()
    bottom.push(gap())
    root.scrollTop -= 665
    await settle()
    const key = Array.from(root.querySelectorAll<HTMLElement>('[data-key]')).find(
      el => el.parentElement!.getBoundingClientRect().top >= 0,
    )!.dataset.key
    const top = () => root.querySelector('[data-key="' + key + '"]')!.getBoundingClientRect().top
    const before = top()
    root.style.height = '335px'
    count++
    render()
    await settle()
    const moved = top() - before
    root.scrollTop = root.scrollHeight
    await settle()
    count++
    render()
    await settle()
    bottom.push(gap())
    render('archive', false)
    await settle()
    const initial = root.scrollTop
    root.scrollTop = root.scrollHeight
    await settle()
    count += 4
    render('archive', false)
    await settle()
    const paused = gap()
    host.dispose()
    return { bottom, moved, initial, paused }
  }, './index.js')
  for (const gap of result.bottom) expect(Math.abs(gap)).toBeLessThanOrEqual(1)
  expect(Math.abs(result.moved)).toBeLessThanOrEqual(1)
  expect(result.initial).toBe(0)
  expect(result.paused).toBeGreaterThan(100)
})

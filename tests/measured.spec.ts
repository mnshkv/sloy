import { test, expect, duo, openRuntime } from './ui-fixtures'
import type { View } from '@sloy/ui'
import { RowHeights } from '../packages/sloy/src/row-heights'
type UI = typeof import('@sloy/ui')

test('sparse height corrections locate fractional edges without scanning unvisited rows', () => {
  const empty = new RowHeights(0, 54)
  expect([empty.at(0), empty.offset(0)]).toEqual([0, 0])
  const large = new RowHeights(1_000_000, 50)
  large.measure(599_999, 87.25)
  expect(large.at(30_000_037)).toBe(599_999)
  expect(large.at(30_000_037.25)).toBe(600_000)
  expect(large.offset(1_000_000)).toBe(50_000_037.25)
  // Repeated appends, a deletion across a power of two and a distant jump.
  const append = new RowHeights(0, 56)
  for (let n = 1; n <= 136; n++) {
    append.resize(n)
    append.measure(n - 1, 60.5)
    expect(append.offset(n)).toBe(n * 60.5)
  }
  append.resize(63)
  append.resize(500_000)
  expect(append.offset(500_000)).toBe(500_000 * 56 + 63 * 4.5)
  expect(append.at(63 * 60.5)).toBe(63)
  const index = new RowHeights(213, 51)
  const sizes = Array<number>(213).fill(51)
  for (let round = 0; round < 4; round++) {
    for (let i = 0; i < 150; i++) {
      const j = (i * 71 + round * 35 + i * i) % sizes.length
      sizes[j] = 42 + ((i + 7 * round) % 35) / 4
      index.measure(j, sizes[j])
    }
    let y = 0
    const wanted: number[] = [],
      actual: number[] = []
    for (const [i, h] of sizes.entries()) {
      wanted.push(y, i, i)
      actual.push(index.offset(i), index.at(y), index.at(y + h - 0.01))
      y += h
    }
    expect(actual).toEqual(wanted)
    expect([index.at(-1), index.at(y), index.offset(213)]).toEqual([0, 213, y])
  }
})

test.describe('measured lists', () => {
  test.use({ ...duo, reducedMotion: 'reduce' })
  test.beforeEach(openRuntime)
  test('text reflows without gaps, scroll jumps, lost edits or a growing number of nodes', async ({
    page,
  }) => {
    const r = await page.evaluate(async entry => {
      const { createView }: UI = await import(entry)
      const root = document.querySelector('main')!
      root.style.cssText = 'width:332px;height:310px;overflow:auto'
      const host = createView<string>(root, () => {})
      const children: View<string>[] = Array.from({ length: 1_000 }, (_, i) => ({
        kind: 'keyed',
        key: String(i),
        body:
          i === 0
            ? { kind: 'field', label: 'Имя', value: 'Редактирование', on: 'edit' }
            : { kind: 'text', text: ('Запись ' + i + ' с переносами. ').repeat(1 + (i % 5)) },
      }))
      const view = { kind: 'section' as const, title: '', rowHeight: 78, measureRows: true, children }
      const wait = async () => {
        for (let i = 0; i < 5; i++) await new Promise(r => requestAnimationFrame(r))
      }
      const all = () => [...root.querySelectorAll<HTMLElement>('.sl-window-row')]
      const y = (el: HTMLElement) => el.getBoundingClientRect().top - root.getBoundingClientRect().top
      const first = () => all().find(el => y(el) + el.getBoundingClientRect().height > 1)!
      const checks: string[] = []
      function verify() {
        const rows = all()
        if (rows.length > 34) checks.push('too many rows')
        if (!rows.some(n => y(n) < root.clientHeight && y(n) + n.offsetHeight > 0))
          checks.push('blank viewport')
        for (const [i, n] of rows.entries()) {
          const next = rows[i + 1]
          if (n.scrollWidth > n.clientWidth + 1 || n.scrollHeight > n.clientHeight + 1)
            checks.push('clipped ' + n.ariaPosInSet)
          if (
            next &&
            Number(next.getAttribute('aria-posinset')) === Number(n.getAttribute('aria-posinset')) + 1 &&
            Math.abs(y(next) - y(n) - n.getBoundingClientRect().height) > 0.6
          )
            checks.push('unmeasured gap')
        }
      }
      host.update(view)
      await wait()
      verify()
      const field = root.querySelector('input')!
      field.focus({ preventScroll: true })
      field.setSelectionRange(2, 5)
      root.scrollTop = 36_024
      await wait()
      verify()
      const anchor = first(),
        before = y(anchor),
        pos = Number(anchor.getAttribute('aria-posinset'))
      const index = pos - 3
      children[index] = {
        kind: 'keyed',
        key: String(index),
        body: { kind: 'text', text: 'Очень длинная строка с обновлённым текстом. '.repeat(22) },
      }
      host.update(view)
      await wait()
      verify()
      const after = y(anchor)
      root.style.width = '211px'
      await wait()
      verify()
      const resized = y(anchor)
      children.push({ kind: 'text', text: 'Новая запись' })
      host.update(view)
      await wait()
      verify()
      const appended = y(anchor)
      children.pop()
      host.update(view)
      await wait()
      verify()
      const removed = y(anchor)
      const focus =
        document.activeElement === field && field.selectionStart === 2 && field.selectionEnd === 5
      root.scrollTop = root.scrollHeight
      await wait()
      verify()
      const end = {
        last: all().at(-1)!.getAttribute('aria-posinset'),
        bottom: root.scrollHeight - root.scrollTop - root.clientHeight,
      }
      root.scrollTop = 0
      await wait()
      const retained = field === root.querySelector('input')
      view.measureRows = false
      host.update(view)
      await wait()
      const fixed = all().map(r => r.offsetHeight)
      view.measureRows = true
      host.update(view)
      await wait()
      verify()
      const variable = new Set(all().map(r => r.offsetHeight)).size
      children.length = 0
      host.update(view)
      await wait()
      const empty = root.querySelector('.sl-window')!.clientHeight
      host.dispose()
      await wait()
      return {
        checks,
        scrollError: Math.max(
          Math.abs(after - before),
          Math.abs(resized - before),
          Math.abs(appended - resized),
          Math.abs(removed - resized),
        ),
        pos,
        focus,
        retained,
        end,
        fixed,
        variable,
        empty,
        disposed: !root.childNodes.length,
      }
    }, './index.js')
    expect(r.checks).toEqual([])
    expect(r.pos).toBeGreaterThan(400)
    expect(r.scrollError).toBeLessThan(1.5)
    expect(r.focus && r.retained && r.disposed).toBeTruthy()
    expect(r.end.last).toBe('1000')
    expect(Math.abs(r.end.bottom)).toBeLessThanOrEqual(1)
    expect(new Set(r.fixed)).toEqual(new Set([78]))
    expect(r.variable).toBeGreaterThan(1)
    expect(r.empty).toBe(0)
  })
  test('a distant lazy range and its focused row stay bounded when measurements arrive', async ({
    page,
  }) => {
    const r = await page.evaluate(async entry => {
      const { createView }: UI = await import(entry)
      const root = document.querySelector('main')!
      root.style.cssText = 'width:305px;height:410px;overflow:auto'
      const calls: { start: number; end: number; focus?: number }[] = []
      const host = createView<string>(root, event => {
        if ('input' in event && event.input[0] === 'range') {
          const range = JSON.parse(event.input[1])
          calls.push(range)
          if (calls.length > 15) throw Error('unbounded requests')
          refresh(range)
        }
      })
      function refresh({ start, end, focus }: { start: number; end: number; focus?: number }) {
        const children: View<string>[] = []
        function add(i: number) {
          children.push({
            kind: 'keyed',
            key: 'chat' + i,
            body:
              i === 0
                ? { kind: 'field', label: 'Черновик', value: 'Текст', on: 'text' }
                : { kind: 'button', text: ('Сообщение ' + i + ' ').repeat((i % 6) + 1), on: String(i) },
          })
        }
        for (let i = start; i < end; i++) add(i)
        if (focus !== undefined) add(focus)
        host.update({
          kind: 'lazyList',
          title: '',
          rowHeight: 62,
          measureRows: true,
          count: 100_000,
          start,
          focus,
          children,
          on: 'range',
        })
      }
      const wait = async () => {
        for (let i = 0; i < 6; i++) await new Promise(r => requestAnimationFrame(r))
      }
      refresh({ start: 0, end: 32 })
      await wait()
      const field = root.querySelector('input')!
      field.focus({ preventScroll: true })
      root.scrollTop = 3_100_000
      await wait()
      const middle = [...root.querySelectorAll<HTMLElement>('[role=listitem]')]
      const visible = middle.filter(
        n =>
          n.offsetTop + n.offsetHeight >= root.scrollTop &&
          n.offsetTop <= root.scrollTop + root.clientHeight,
      )
      const range = visible.map(n => Number(n.getAttribute('aria-posinset')))
      const focus = document.activeElement === field
      root.scrollTop = root.scrollHeight
      await wait()
      const end = root.querySelector('.sl-window')!.lastElementChild!
      const last = end.getAttribute('aria-posinset')
      const bottom = root.scrollHeight - root.scrollTop - root.clientHeight
      const size = end.getAttribute('aria-setsize')
      host.dispose()
      await wait()
      return { calls, focus, range, rows: middle.length, last, bottom, size }
    }, './index.js')
    expect(r.focus).toBe(true)
    expect(r.calls.every(x => x.focus === 0 && x.end - x.start < 60)).toBe(true)
    expect(r.calls.length).toBeGreaterThanOrEqual(2)
    expect(r.range.length).toBeGreaterThan(1)
    expect(r.range[0]).toBeGreaterThan(49_900)
    expect(r.range[0]).toBeLessThan(50_100)
    expect(r.rows).toBeLessThan(35)
    expect([r.size, r.last]).toEqual(['100000', '100000'])
    expect(Math.abs(r.bottom)).toBeLessThanOrEqual(1)
  })

  test('recycled rows resolve local artwork in both height modes', async ({ page }) => {
    const states = await page.evaluate(async entry => {
      const { createView }: UI = await import(entry)
      const root = document.querySelector('main')!
      root.style.cssText = 'width:252px;height:260px;overflow:auto'
      const url =
        'data:image/svg+xml,' +
        encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="24" height="14"></svg>')
      const host = createView(root, () => {}, { images: { coast: url } })
      const wait = async () => {
        for (let i = 0; i < 4; i++) await new Promise(r => requestAnimationFrame(r))
      }
      const view = {
        kind: 'section' as const,
        title: '',
        rowHeight: 84,
        measureRows: true,
        children: Array.from({ length: 500 }, (_, i): View<never> =>
          i % 2
            ? { kind: 'avatar', source: 'coast', name: 'Даша П.', size: 44 }
            : { kind: 'image', source: 'coast', height: 64, fit: 'contain', alt: 'Берег' },
        ),
      }
      const results: boolean[] = []
      for (const flag of [true, false]) {
        view.measureRows = flag
        host.update(view)
        await wait()
        const first = root.querySelector('img')!
        for (const y of [22000, 0]) {
          root.scrollTop = y
          await wait()
          const imgs = Array.from(root.querySelectorAll('img'))
          results.push(
            !first.isConnected && imgs.length >= 2 && imgs.length < 24 && imgs.every(n => n.src === url),
          )
        }
      }
      host.dispose()
      return results
    }, './index.js')
    expect(states).toEqual([true, true, true, true])
  })
  test('SectionList reveals a key in a later measured section and releases recycled rows', async ({
    page,
  }) => {
    const r = await page.evaluate(async entry => {
      const { SectionList, h }: UI = await import(entry)
      const root = document.querySelector('main')!
      root.style.cssText = 'width:308px;height:296px;overflow:auto'
      const list = new SectionList<number>(root)
      const live = new Set<HTMLElement>()
      const wait = async () => {
        for (let i = 0; i < 5; i++) await new Promise(r => requestAnimationFrame(r))
      }
      const group = (n: number) => ({
        title: 'Часть ' + n,
        items: Array.from({ length: 800 }, (_, i) => n * 800 + i),
      })
      list.update([group(0), group(1), group(2)], {
        key: i => i,
        header: title => h('h2', '', title),
        empty: () => h('div'),
        cell: i => {
          const el = h('div', '', String(i))
          el.style.height = 44 + (i % 5) * 17 + 'px'
          live.add(el)
          return el
        },
        release(el) {
          if (!live.delete(el)) throw Error('Released twice')
        },
        window: { rowHeight: 68, measureRows: true, overscan: 3 },
      })
      await wait()
      const firstCount = live.size
      const last = list.reveal(2399)!
      await wait()
      const lastVisible =
        last.isConnected &&
        Math.abs(last.getBoundingClientRect().bottom - root.getBoundingClientRect().bottom) < 1.1
      const mid = list.reveal(1511)!
      await wait()
      const rect = mid.getBoundingClientRect()
      const midVisible =
        mid.isConnected &&
        rect.top >= root.getBoundingClientRect().top - 1 &&
        rect.bottom <= root.getBoundingClientRect().bottom + 1
      const midCount = live.size
      list.clear()
      await wait()
      return { lastVisible, midVisible, firstCount, midCount, left: live.size }
    }, './index.js')
    expect(r.firstCount).toBeLessThan(14)
    expect(r.midCount).toBeLessThan(15)
    expect(r.lastVisible && r.midVisible).toBe(true)
    expect(r.left).toBe(0)
  })

  test('a shrinking section reveals rows in the following section without a scroll event', async ({
    page,
  }) => {
    const data = await page.evaluate(async entry => {
      const { createView }: UI = await import(entry)
      const root = document.querySelector('main')!
      root.style.cssText = 'width:310px;height:430px;overflow:auto'
      const view = createView(root, () => {})
      const part = (id: string, height: number, size: number, measureRows: boolean): View<never> => ({
        kind: 'section',
        title: '',
        rowHeight: height,
        measureRows,
        children: Array.from({ length: size }, (_, i) => ({ kind: 'text', text: id + i })),
      })
      view.update({
        kind: 'column',
        children: [part('A', 560, 2, true), part('B', 64, 550, false), part('C', 82, 100, true)],
      })
      for (let i = 0; i < 5; i++) await new Promise(r => requestAnimationFrame(r))
      const sections = Array.from(root.querySelectorAll('.sl-window')).map(
        section => section.childElementCount,
      )
      const scroll = root.scrollTop
      view.dispose()
      return { sections, scroll }
    }, './index.js')
    expect(data.scroll).toBe(0)
    expect(data.sections[0]).toBe(2)
    expect(data.sections[1]).toBeGreaterThan(4)
    expect(data.sections[2]).toBe(0)
  })
})

test.describe('fixed lists', () => {
  test.use({ ...duo, reducedMotion: 'reduce' })
  test.beforeEach(openRuntime)
  test('a single cell fills the row on narrow screens and keeps the full tap target', async ({ page }) => {
    const samples = await page.evaluate(async entry => {
      const { createView }: UI = await import(entry)
      const root = document.querySelector('main')!
      root.style.cssText = 'overflow:auto;height:230px'
      const host = createView<number>(root, () => {}, { recycleRowButtons: true })
      const samples = []
      for (const dir of ['ltr', 'rtl']) {
        root.dir = dir
        for (const width of [224, 319.5, 366]) {
          root.style.width = width + 'px'
          host.update({
            kind: 'lazyList',
            title: '',
            rowHeight: 57,
            start: 0,
            count: 12,
            on: -1,
            children: Array.from({ length: 12 }, (_, i) => ({
              kind: 'keyed' as const,
              key: dir + width + '/' + i,
              body: {
                kind: 'button' as const,
                text: 'Очень длинное название без сокращения '.repeat(6),
                on: i,
              },
            })),
          })
          const row = root.querySelectorAll<HTMLElement>('.sl-window-row')[1]
          const button = row.querySelector('button')!
          const { top, left, bottom, right } = button.getBoundingClientRect()
          const parent = row.getBoundingClientRect()
          const styles = getComputedStyle(row)
          const expectedWidth =
            parent.width - parseFloat(styles.paddingLeft) - parseFloat(styles.paddingRight)
          samples.push([
            Math.abs(expectedWidth - (right - left)) < 0.1,
            bottom - top === 57 - parseFloat(styles.borderTopWidth),
            root.scrollWidth === root.clientWidth,
            button.scrollWidth > button.clientWidth,
            document.elementFromPoint(left + 3, top + 3) === button,
            document.elementFromPoint(right - 3, bottom - 3) === button,
          ])
        }
      }
      host.dispose()
      return samples
    }, './index.js')
    expect(samples).toEqual(Array.from({ length: 6 }, () => Array(6).fill(true)))
  })
})

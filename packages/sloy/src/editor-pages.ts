import { h } from './dom.js'
import { reconcileChildren } from './reconcile.js'
import { pageBounds } from './editor-selection.js'
import { headingLevel, type DocumentBlock } from './editor-model.js'

// Keep a single native editing root. Only long documents need pages. The
// first and final text positions remain addressable by Select All. A page
// containing the caret, either selection endpoint or a playing clip is live.
export const pageThreshold = 128
const stride = 20
type Page = {
  el: HTMLElement
  start: number
  end: number
  height: number
  offset: number
  mounted: boolean
}
function estimate(b: DocumentBlock) {
  if (b.cells) return 48 * b.cells.length + 40
  if (b.file) return b.file.mime.startsWith('image/') ? 230 : 76
  if (b.style === 'checklist') return 40
  return 28 * Math.max(1, Math.ceil(b.text.length / 38)) + (headingLevel(b.style) < 4 ? 20 : 0)
}
export class EditorPages {
  private pages: Page[] = []
  private mounted = new Set<Page>()
  private folded = false
  private hidden = new Set<number>()
  private numbers = new Map<number, number>()
  private scroll?: HTMLElement
  private observer = new ResizeObserver(() => this.update())
  private disposed = false
  private ready = false
  constructor(
    private root: HTMLElement,
    private blocks: DocumentBlock[],
    private create: (item: DocumentBlock) => HTMLElement,
    private release: (id: string) => void,
    readOnly: boolean,
  ) {
    // This pass runs only on initial load and structural changes. No reads
    // of a live DOM collection or layout measurements per paragraph.
    let level = 5,
      number = 0
    for (const [i, b] of blocks.entries()) {
      const d = headingLevel(b.style)
      if (d <= level && d < 4) level = 5
      if (level < 5) this.hidden.add(i)
      else if (!readOnly && b.collapsed && d < 4) {
        level = d
        this.folded = true
      }
      if (b.style === 'number') this.numbers.set(i, ++number)
      else number = 0
    }
    const add = (start: number, end: number) => {
      let height = 0
      for (let i = start; i < end; i++) if (!this.hidden.has(i)) height += estimate(blocks[i])
      const page = { el: root, start, end, height, offset: 0, mounted: false }
      this.pages.push(page)
      if (start <= stride || end === blocks.length) this.mount(page)
    }
    add(0, 1)
    const last = blocks.length - 1
    for (let i = 1; i < last; i += stride) add(i, Math.min(i + stride, last))
    add(last, last + 1)
    this.reconcile()
    queueMicrotask(() => {
      if (this.disposed) return
      const scroll =
        root.closest<HTMLElement>('.sl-page-scroll,.sl-page-overlay,.sl-sheet-body') ?? root.parentElement
      if (!scroll) return
      this.scroll = scroll
      this.ready = true
      scroll.addEventListener('scroll', this.update, { passive: true })
      this.observer.observe(scroll)
      this.observer.observe(root)
      this.update()
    })
  }
  // One spacer per offscreen interval, including across a distant selection.
  // Hundreds of inert placeholder elements still cost style/layout time
  // whenever an enclosing navigation pane becomes visible or hidden.
  private reconcile() {
    const children: HTMLElement[] = []
    let i = 0
    while (i < this.pages.length) {
      const first = this.pages[i]
      if (first.mounted) {
        children.push(first.el)
        i++
        continue
      }
      const el = h('div', { class: 'sl-block-page', contenteditable: 'false', 'aria-hidden': 'true' })
      let height = 0
      while (i < this.pages.length && !this.pages[i].mounted) {
        const page = this.pages[i++]
        page.el = el
        page.offset = height
        height += page.height
      }
      const last = this.pages[i - 1]
      pageBounds.set(el, {
        get start() {
          return first.start
        },
        get end() {
          return last.end
        },
      })
      el.style.height = height + 'px'
      children.push(el)
    }
    reconcileChildren(this.root, children)
  }
  private bounds(page: Page) {
    const rect = page.el.getBoundingClientRect()
    if (page.mounted) return rect
    const top = rect.top + page.offset
    return { top, bottom: top + page.height }
  }
  private row(index: number) {
    const row = this.create(this.blocks[index])
    if (this.hidden.has(index)) row.hidden = true
    const number = this.numbers.get(index)
    if (number) row.dataset.number = number + '.'
    return row
  }
  private mount(page: Page) {
    if (page.mounted) return
    page.el = h('div', 'sl-block-page')
    pageBounds.set(page.el, page)
    const fragment = document.createDocumentFragment()
    for (let i = page.start; i < page.end; i++) fragment.append(this.row(i))
    page.el.append(fragment)
    page.mounted = true
    this.mounted.add(page)
  }
  private locate(index: number) {
    let low = 0,
      high = this.pages.length - 1
    while (low < high) {
      const mid = (low + high) >>> 1
      if (this.pages[mid].end <= index) low = mid + 1
      else high = mid
    }
    return low
  }
  /** Patch a local split, join or short paste. Each mounted page can grow
   * to twice its initial size before splitting. Other pages keep their
   * measured heights, native selection targets and live media elements. */
  splice(at: number, before: DocumentBlock[], insert: DocumentBlock[]) {
    if (
      this.blocks.length <= pageThreshold ||
      this.folded ||
      this.numbers.size ||
      insert.length > stride * 2 ||
      insert.some(b => b.collapsed || b.style === 'number')
    )
      return false
    const i = this.locate(at)
    const j = before.length ? this.locate(at + before.length - 1) : i
    const page = this.pages[i],
      end = this.pages[j]
    const delta = insert.length - before.length
    if (!page.mounted || !end.mounted || j - i > 1 || end.end + delta <= page.start) return false
    if (i !== j) {
      page.el.append(...Array.from(end.el.children))
      end.el.remove()
      this.mounted.delete(end)
      this.pages.splice(j, 1)
    }
    const offset = at - page.start
    for (const block of before) {
      this.release(block.id)
      page.el.children[offset].remove()
    }
    const fragment = document.createDocumentFragment()
    for (let k = 0; k < insert.length; k++) fragment.append(this.row(at + k))
    page.el.insertBefore(fragment, page.el.children[offset] ?? null)
    page.end = end.end + delta
    if (delta) {
      for (let k = i + 1; k < this.pages.length; k++) {
        this.pages[k].start += delta
        this.pages[k].end += delta
      }
    }
    let current = page
    let position = i
    while (current.end - current.start > stride * 2) {
      const el = h('div', 'sl-block-page')
      const tail = {
        el,
        start: current.start + stride,
        end: current.end,
        height: 0,
        offset: 0,
        mounted: true,
      }
      pageBounds.set(el, tail)
      el.append(...Array.from(current.el.children).slice(stride))
      current.el.after(el)
      current.end = tail.start
      this.pages.splice(++position, 0, tail)
      this.mounted.add(tail)
      current = tail
    }
    return true
  }
  at(index: number) {
    const page = this.pages[this.locate(index)]
    if (!page.mounted) {
      this.mount(page)
      this.reconcile()
    }
    return page.el.children[index - page.start] as HTMLElement
  }
  replace(index: number) {
    const page = this.pages[this.locate(index)]
    if (page.mounted) page.el.children[index - page.start]?.replaceWith(this.row(index))
  }
  // Binary search is independent of how far the scroll position jumps.
  private firstAfter(y: number) {
    let lo = 0,
      hi = this.pages.length - 1
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (this.bounds(this.pages[mid]).bottom <= y) lo = mid + 1
      else hi = mid
    }
    return lo
  }
  private update = () => {
    const scroll = this.scroll
    if (!this.ready || !scroll || !this.root.isConnected || this.root.closest('[inert]')) return
    const { top, bottom, height } = scroll.getBoundingClientRect()
    if (!height) return
    const extra = Math.max(480, height)
    const first = this.firstAfter(top - extra),
      last = this.firstAfter(bottom + extra)
    const anchor = this.pages[this.firstAfter(top)]
    const before = this.bounds(anchor).top
    const selection = getSelection()
    const leaving: Page[] = []
    for (const page of this.mounted) {
      const el = page.el
      if (
        page.start === 0 ||
        page.end === this.blocks.length ||
        (page.start >= this.pages[first].start && page.start <= this.pages[last].start) ||
        el.contains(document.activeElement) ||
        el.contains(selection?.anchorNode ?? null) ||
        el.contains(selection?.focusNode ?? null) ||
        Array.from(el.querySelectorAll('audio,video')).some(item => !(item as HTMLMediaElement).paused)
      )
        continue
      page.height = el.getBoundingClientRect().height
      leaving.push(page)
    }
    let shifted = false
    let changed = leaving.length > 0
    for (const page of leaving) {
      for (let i = page.start; i < page.end; i++) this.release(this.blocks[i].id)
      page.mounted = false
      this.mounted.delete(page)
    }
    for (let i = first; i <= last; i++) {
      const page = this.pages[i]
      if (!page.mounted && page.height > 0) {
        changed = true
        if (page.start < anchor.start) shifted = true
        this.mount(page)
      }
    }
    if (changed) this.reconcile()
    if (shifted) {
      // Preserve the reading position when estimated heights above it
      // become exact. Account for any native scroll anchoring first.
      const delta = this.bounds(anchor).top - before
      if (Math.abs(delta) > 0.5) scroll.scrollTop += delta
    }
  }
  dispose() {
    this.disposed = true
    this.ready = false
    this.observer.disconnect()
    this.scroll?.removeEventListener('scroll', this.update)
  }
}

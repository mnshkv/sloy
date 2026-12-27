import { h } from './dom.js'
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
      else if (!readOnly && b.collapsed && d < 4) level = d
      if (b.style === 'number') this.numbers.set(i, ++number)
      else number = 0
    }
    const fragment = document.createDocumentFragment()
    const add = (start: number, end: number) => {
      const el = h('div', { 'data-sl-from': start, 'data-sl-to': end, class: 'sl-block-page' })
      let height = 0
      for (let i = start; i < end; i++) if (!this.hidden.has(i)) height += estimate(blocks[i])
      const page = { el, start, end, height, mounted: false }
      this.pages.push(page)
      fragment.append(el)
      if (start <= stride || end === blocks.length) this.mount(page)
      else this.placeholder(page)
    }
    add(0, 1)
    const last = blocks.length - 1
    for (let i = 1; i < last; i += stride) add(i, Math.min(i + stride, last))
    add(last, last + 1)
    root.replaceChildren(fragment)
    queueMicrotask(() => {
      if (this.disposed) return
      const scroll = root.closest<HTMLElement>('.sl-page-scroll,.sl-sheet-body') ?? root.parentElement
      if (!scroll) return
      this.scroll = scroll
      this.ready = true
      scroll.addEventListener('scroll', this.update, { passive: true })
      this.observer.observe(scroll)
      this.observer.observe(root)
      this.update()
    })
  }
  private placeholder(page: Page) {
    page.el.contentEditable = 'false'
    page.el.setAttribute('aria-hidden', 'true')
    page.el.style.height = page.height + 'px'
    page.mounted = false
    this.mounted.delete(page)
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
    page.el.removeAttribute('contenteditable')
    page.el.removeAttribute('aria-hidden')
    page.el.style.removeProperty('height')
    const fragment = document.createDocumentFragment()
    for (let i = page.start; i < page.end; i++) fragment.append(this.row(i))
    page.el.append(fragment)
    page.mounted = true
    this.mounted.add(page)
  }
  private page(index: number) {
    return this.pages[
      index === 0
        ? 0
        : index === this.blocks.length - 1
          ? this.pages.length - 1
          : 1 + Math.floor((index - 1) / stride)
    ]
  }
  at(index: number) {
    const page = this.page(index)
    this.mount(page)
    return page.el.children[index - page.start] as HTMLElement
  }
  replace(index: number) {
    const page = this.page(index)
    if (page.mounted) page.el.children[index - page.start]?.replaceWith(this.row(index))
  }
  // Binary search is independent of how far the scroll position jumps.
  private firstAfter(y: number) {
    let lo = 0,
      hi = this.pages.length - 1
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (this.pages[mid].el.getBoundingClientRect().bottom <= y) lo = mid + 1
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
    const before = anchor.el.getBoundingClientRect().top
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
    for (const page of leaving) {
      for (let i = page.start; i < page.end; i++) this.release(this.blocks[i].id)
      page.el.replaceChildren()
      this.placeholder(page)
    }
    for (let i = first; i <= last; i++) {
      const page = this.pages[i]
      if (!page.mounted && page.height > 0) {
        if (page.start < anchor.start) shifted = true
        this.mount(page)
      }
    }
    if (shifted) {
      // Preserve the reading position when estimated heights above it
      // become exact. Account for any native scroll anchoring first.
      const delta = anchor.el.getBoundingClientRect().top - before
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

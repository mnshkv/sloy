import { h } from './dom.js'
import { reconcileChildren, matches, type Stamp } from './reconcile.js'

// Only the private scene bridge can guarantee that reused keys have not
// changed. Public JS renderers may mutate an existing array between calls.
export const wireRows = new WeakSet<readonly unknown[]>()

type Render<T, K> = {
  key: (item: T, index: number) => K
  version?: (item: T) => Stamp
  cell: (item: T, previous?: HTMLElement) => HTMLElement
  release?: (node: HTMLElement) => void
}

export type WindowSlice = {
  start: number
  count: number
  /** One extra row at the end of the slice can keep a distant focus alive. */
  focus?: number
  request: (range: { start: number; end: number; focus?: number }) => void
}

type Slot = {
  stamp?: Stamp
  node: HTMLElement
  el: HTMLElement
  index: number
  release?: (node: HTMLElement) => void
}

/** A fixed-height section keeps its full natural scroll range. The keyed
 * controls inside the moving range stay attached, including native focus. */
export class WindowRows<T, K> {
  private slots = new Map<K, Slot>()
  private slice?: WindowSlice
  private pending?: { start: number; end: number; focus?: number }
  private requested = ''
  private positions = new Map<K, number>()
  private items: readonly T[] = []
  private render!: Render<T, K>
  private height = 0
  private extra = 0
  private from = -1
  private to = -1
  private started = false
  private observer = new ResizeObserver(() => this.scroll())
  constructor(
    private root: HTMLElement,
    private cells: HTMLElement,
  ) {}
  set(items: readonly T[], render: Render<T, K>, rowHeight: number, overscan = 6, slice?: WindowSlice) {
    if (!Number.isFinite(rowHeight) || rowHeight <= 0)
      throw new RangeError('Expected a positive row height')
    if (
      !slice &&
      !this.slice &&
      items === this.items &&
      render === this.render &&
      rowHeight === this.height &&
      overscan === this.extra &&
      wireRows.has(items)
    )
      return
    const start = slice?.start ?? 0
    const count = slice?.count ?? items.length
    const end = start + items.length - (slice?.focus === undefined ? 0 : 1)
    if (
      !Number.isSafeInteger(count) ||
      !Number.isSafeInteger(start) ||
      start < 0 ||
      end < start ||
      end > count ||
      (slice?.focus !== undefined &&
        (!Number.isSafeInteger(slice.focus) ||
          slice.focus < 0 ||
          slice.focus >= count ||
          (slice.focus >= start && slice.focus < end)))
    )
      throw new RangeError('Invalid lazy list slice')
    const absolute = (i: number) => (i + start === end ? slice!.focus! : i + start)
    // Wasm can send a fresh tree on every input. Keep the existing index
    // when the same keys arrive in the same order.
    let aligned = this.positions.size === items.length
    for (let i = 0; aligned && i < items.length; i++) {
      const index = absolute(i)
      aligned = this.positions.get(render.key(items[i], index)) === index
    }
    if (!aligned) {
      const positions = new Map<K, number>()
      for (let i = 0; i < items.length; i++) {
        const index = absolute(i)
        const key = render.key(items[i], index)
        if (positions.has(key)) throw new Error('Duplicate window row key: ' + String(key))
        positions.set(key, index)
      }
      this.positions = positions
    }
    if (!this.started) {
      this.cells.classList.add('sl-window')
      this.cells.setAttribute('role', 'list')
    }
    this.slice = slice
    this.items = items
    this.render = render
    this.height = rowHeight
    this.extra = overscan
    const total = count * rowHeight + 'px'
    if (this.cells.style.height !== total) this.cells.style.height = total
  }
  private top() {
    return (
      this.root.getBoundingClientRect().top + this.root.clientTop - this.cells.getBoundingClientRect().top
    )
  }
  private scroll = () => {
    if (this.started) this.paint(false)
  }
  // Request contiguous batches well beyond the visible range. A microtask
  // runs before the next paint, after the current scene is acknowledged.
  private request(from: number, to: number) {
    const slice = this.slice
    if (!slice) return
    const end = slice.start + this.items.length - (slice.focus === undefined ? 0 : 1)
    if (from >= to || (from >= slice.start && to <= end)) {
      this.requested = ''
      this.pending = undefined
      return
    }
    const size = Math.min(512, Math.max(32, to - from + this.extra * 4))
    const start = Math.max(0, Math.min(slice.count - size, from - this.extra * 2))
    const next = { start, end: Math.min(slice.count, start + size), focus: undefined as number | undefined }
    const active = document.activeElement
    if (active && this.cells.contains(active)) {
      for (const slot of this.slots.values())
        if (slot.el.contains(active)) {
          if (slot.index < next.start || slot.index >= next.end) next.focus = slot.index
          break
        }
    }
    const key = next.start + '/' + next.end + '/' + next.focus
    if (key === this.requested) return
    this.requested = key
    this.pending = next
    queueMicrotask(() => {
      if (this.started && this.pending === next) {
        this.pending = undefined
        this.slice?.request(next)
      }
    })
  }
  paint(update = true) {
    if (!this.started) {
      this.started = true
      this.root.addEventListener('scroll', this.scroll, { passive: true })
      this.observer.observe(this.root)
      this.observer.observe(this.cells)
    }
    const top = this.top(),
      count = this.slice?.count ?? this.items.length
    const from = Math.min(count, Math.max(0, Math.floor(top / this.height) - this.extra))
    const to = Math.max(
      0,
      Math.min(count, Math.ceil((top + this.root.clientHeight) / this.height) + this.extra),
    )
    if (!update && this.from === from && this.to === to) return
    if (this.slice) this.request(from, to)
    this.from = from
    this.to = to
    const next = new Map<K, Slot>()
    const nodes: HTMLElement[] = []
    const add = (index: number) => {
      const slice = this.slice
      const local = slice ? (slice.focus === index ? this.items.length - 1 : index - slice.start) : index
      if (
        slice &&
        slice.focus !== index &&
        (local < 0 || local >= this.items.length - (slice.focus === undefined ? 0 : 1))
      )
        return
      const item = this.items[local]
      const key = this.render.key(item, index)
      let slot = this.slots.get(key)
      const stamp = !slot || update ? this.render.version?.(item) : slot.stamp
      if (!slot || (update && !matches(slot.stamp, stamp))) {
        const node = this.render.cell(item, slot?.node)
        const el = slot?.el ?? h('div', { class: 'sl-window-row', role: 'listitem' })
        if (node !== slot?.node) el.replaceChildren(node)
        slot = {
          el,
          node,
          stamp,
          index: slot?.index ?? -1,
          release: node === slot?.node ? slot.release : this.render.release,
        }
      }
      const el = slot.el
      if (slot.index !== index || el.style.height !== this.height + 'px') {
        el.style.top = index * this.height + 'px'
        el.style.height = this.height + 'px'
        el.setAttribute('aria-posinset', String(index + 1))
        slot.index = index
      }
      if (el.getAttribute('aria-setsize') !== String(count)) el.setAttribute('aria-setsize', String(count))
      next.set(key, slot)
      nodes.push(el)
    }
    // Keep the focused control mounted even after scrolling several screens
    // away. Never fill the entire gap between it and the visible rows.
    let focused: number | undefined
    const active = document.activeElement
    if (active && this.cells.contains(active)) {
      for (const [key, slot] of this.slots)
        if (slot.el.contains(active)) {
          focused = this.positions.get(key)
          break
        }
    }
    if (focused !== undefined && focused < from) add(focused)
    for (let i = from; i < to; i++) add(i)
    if (focused !== undefined && focused >= to) add(focused)
    reconcileChildren(this.cells, nodes)
    const previous = this.slots
    this.slots = next
    for (const [key, slot] of previous)
      if (slot.release && next.get(key)?.node !== slot.node) slot.release(slot.node)
  }
  reveal(key: K) {
    const index = this.positions.get(key)
    if (index === undefined) return
    const top = index * this.height - this.top()
    const bottom = top + this.height - this.root.clientHeight
    if (top < 0 || bottom > 0) this.root.scrollTop += top < 0 ? top : bottom
    this.scroll()
    return this.slots.get(key)?.node
  }
  dispose() {
    this.started = false
    this.pending = undefined
    this.slice = undefined
    this.requested = ''
    this.root.removeEventListener('scroll', this.scroll)
    this.observer.disconnect()
    this.cells.style.removeProperty('height')
    this.cells.classList.remove('sl-window')
    this.cells.removeAttribute('role')
    this.cells.replaceChildren()
    for (const slot of this.slots.values()) slot.release?.(slot.node)
    this.slots.clear()
    this.positions.clear()
    this.items = []
    this.from = this.to = -1
  }
}

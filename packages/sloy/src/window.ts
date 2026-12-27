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
  set(items: readonly T[], render: Render<T, K>, rowHeight: number, overscan = 6) {
    if (!Number.isFinite(rowHeight) || rowHeight <= 0)
      throw new RangeError('Expected a positive row height')
    if (
      items === this.items &&
      render === this.render &&
      rowHeight === this.height &&
      overscan === this.extra &&
      wireRows.has(items)
    )
      return
    // Wasm can send a fresh tree on every input. Keep the existing index
    // when the same keys arrive in the same order.
    let aligned = this.positions.size === items.length
    for (let i = 0; aligned && i < items.length; i++)
      aligned = this.positions.get(render.key(items[i], i)) === i
    if (!aligned) {
      const positions = new Map<K, number>()
      for (let i = 0; i < items.length; i++) {
        const key = render.key(items[i], i)
        if (positions.has(key)) throw new Error('Duplicate window row key: ' + String(key))
        positions.set(key, i)
      }
      this.positions = positions
    }
    if (!this.started) {
      this.cells.classList.add('sl-window')
      this.cells.setAttribute('role', 'list')
    }
    this.items = items
    this.render = render
    this.height = rowHeight
    this.extra = overscan
    const total = items.length * rowHeight + 'px'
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
  paint(update = true) {
    if (!this.started) {
      this.started = true
      this.root.addEventListener('scroll', this.scroll, { passive: true })
      this.observer.observe(this.root)
      this.observer.observe(this.cells)
    }
    const top = this.top(),
      count = this.items.length
    const from = Math.min(count, Math.max(0, Math.floor(top / this.height) - this.extra))
    const to = Math.max(
      0,
      Math.min(count, Math.ceil((top + this.root.clientHeight) / this.height) + this.extra),
    )
    if (!update && this.from === from && this.to === to) return
    this.from = from
    this.to = to
    const next = new Map<K, Slot>()
    const nodes: HTMLElement[] = []
    const add = (index: number) => {
      const item = this.items[index]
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

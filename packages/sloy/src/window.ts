import { RowHeights } from './row-heights.js'
import { h } from './dom.js'
import { reconcileChildren, matches, type Stamp } from './reconcile.js'

// Only the private scene bridge can guarantee that reused keys have not
// changed. Public JS renderers may mutate an existing array between calls.
export const wireRows = new WeakSet<readonly unknown[]>()

// A size change in one section can move its siblings without resizing them.
// Recheck all ranges in that scrollport once, after ResizeObserver delivery.
const windows = new WeakMap<HTMLElement, { refresh: Set<() => void>; frame: number }>()
function reflow(root: HTMLElement) {
  const group = windows.get(root)
  if (group && !group.frame)
    group.frame = requestAnimationFrame(() => {
      group.frame = 0
      for (const refresh of group.refresh) refresh()
    })
}

type Render<T, K> = {
  key: (item: T, index: number) => K
  version?: (item: T) => Stamp
  cell: (item: T, previous?: HTMLElement) => HTMLElement
  canReparent?: (node: HTMLElement) => boolean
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

/** A virtual section keeps its full scroll range. The keyed
 * controls inside the moving range stay attached, including native focus. */
export class WindowRows<T, K> {
  private slots = new Map<K, Slot>()
  private slice?: WindowSlice
  private pending?: { start: number; end: number; focus?: number }
  private requested = ''
  private positions = new Map<K, number>()
  private items: readonly T[] = []
  private previousRows?: readonly T[]
  private render!: Render<T, K>
  private height = 0
  private extra = 0
  private from = -1
  private to = -1
  private started = false
  private dirty = false
  private pinned = false
  private stableSlots = false
  private covered = false
  private observer = new ResizeObserver(() => this.scroll())
  private heights?: RowHeights
  private sizes?: ResizeObserver
  constructor(
    private root: HTMLElement,
    private cells: HTMLElement,
  ) {}
  set(
    items: readonly T[],
    render: Render<T, K>,
    rowHeight: number,
    overscan = 6,
    slice?: WindowSlice,
    measureRows = false,
    previousRows?: readonly unknown[],
  ) {
    if (!Number.isFinite(rowHeight) || rowHeight <= 0)
      throw new RangeError('Expected a positive row height')
    if (measureRows) rowHeight = Math.max(44, rowHeight)
    // A rejected edit invalidates the enclosing view's acknowledgement.
    // A sibling error can also leave a set() that never reached paint().
    this.previousRows =
      !this.dirty && previousRows === this.items && render === this.render && wireRows.has(items)
        ? this.items
        : undefined
    this.dirty = true
    this.covered = false
    if (
      !slice &&
      !this.slice &&
      items === this.items &&
      render === this.render &&
      rowHeight === this.height &&
      measureRows === !!this.heights &&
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
    // A filter can change every key without moving the viewport. Reuse a
    // complete, non-truncated range only when the incoming slice covers it.
    this.covered = !!(
      slice &&
      this.slice &&
      this.stableSlots &&
      !measureRows &&
      rowHeight === this.height &&
      overscan === this.extra &&
      this.from >= start &&
      this.to > this.from &&
      this.to <= end &&
      (this.to < this.slice.count || count === this.slice.count) &&
      wireRows.has(items)
    )
    // Wasm can send a fresh tree on every input. Keep the existing index
    // when the same keys arrive in the same order.
    let aligned = this.positions.size === items.length
    for (let i = 0; aligned && i < items.length; i++) {
      const index = absolute(i)
      aligned = this.positions.get(render.key(items[i], index)) === index
    }
    if (
      !aligned ||
      rowHeight !== this.height ||
      count !== (this.slice?.count ?? this.items.length) ||
      slice?.start !== this.slice?.start
    )
      this.stableSlots = false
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
    if (measureRows && this.heights && rowHeight === this.height) {
      this.heights.resize(count)
    } else if (measureRows) {
      const heights = new RowHeights(count, rowHeight)
      this.sizes?.disconnect()
      this.sizes = new ResizeObserver(entries => this.measure(entries))
      this.heights = heights
      this.cells.classList.add('sl-measured')
      this.observer.unobserve(this.cells)
      for (const slot of this.slots.values()) this.sizes.observe(slot.el, { box: 'border-box' })
    } else if (!measureRows && this.heights) {
      this.stopMeasuring()
      this.observer.observe(this.cells)
    }
    this.slice = slice
    this.items = items
    this.render = render
    this.height = rowHeight
    this.extra = overscan
    const total = this.offset(count) + 'px'
    if (this.cells.style.height !== total) this.cells.style.height = total
  }
  private offset(index: number) {
    return this.heights?.offset(index) ?? index * this.height
  }
  private stopMeasuring() {
    this.sizes?.disconnect()
    this.sizes = undefined
    this.heights = undefined
    this.cells.classList.remove('sl-measured')
  }
  // Read border boxes in one delivery, then position the bounded set of
  // mounted rows. Keep the first visible row anchored as its predecessors
  // wrap, or the bottom edge when the user is reading the end of a feed.
  private measure(entries: ResizeObserverEntry[] | undefined, reveal?: number) {
    const heights = this.heights
    if (!heights || !this.started) return
    const top = this.top()
    const scroll = this.root.scrollTop
    const atEnd = scroll > 0 && this.root.scrollHeight - this.root.clientHeight - scroll <= 1
    const anchor = atEnd ? heights.count : heights.at(top)
    const before = heights.offset(anchor)
    let changed = false
    if (entries) {
      for (const { target, borderBoxSize } of entries) {
        if (target.parentElement !== this.cells) continue
        const index = Number(target.getAttribute('aria-posinset')) - 1
        const height = borderBoxSize?.[0]?.blockSize ?? (target as HTMLElement).offsetHeight
        if (heights.measure(index, height)) changed = true
      }
    } else {
      // Programmatic reveal must finish synchronously. Read only the current
      // window once, including freshly mounted rows, before writing offsets.
      for (const slot of this.slots.values()) {
        if (heights.measure(slot.index, slot.el.getBoundingClientRect().height)) changed = true
      }
    }
    if (!changed) return
    let delta = heights.offset(anchor) - before
    if (reveal !== undefined) {
      const start = heights.offset(reveal) - top
      const end = heights.offset(reveal + 1) - top - this.root.clientHeight
      delta = start < 0 || end > start ? start : Math.max(0, end)
    }
    this.cells.style.height = heights.offset(heights.count) + 'px'
    for (const slot of this.slots.values()) {
      const y = heights.offset(slot.index) + 'px'
      if (slot.el.style.top !== y) slot.el.style.top = y
    }
    if (delta) this.root.scrollTop = Math.round(scroll + delta)
    reflow(this.root)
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
  private patchSlots(previous?: readonly T[]) {
    const start = this.slice?.start ?? 0
    let replacements: [Slot, HTMLElement][] | undefined
    for (const slot of this.slots.values()) {
      const offset = slot.index - start
      const item = this.items[offset]
      if (previous && item === previous[offset]) continue
      const node = this.render.cell(item, slot.node)
      if (node !== slot.node) (replacements ??= []).push([slot, node])
    }
    // A later renderer can still reject the update. In particular, keep
    // focused controls attached until every replacement has been built.
    if (replacements)
      for (const [slot, node] of replacements) {
        slot.el.replaceChildren(node)
        slot.node = node
      }
  }
  // When filtering a complete range the boxes can keep their geometry and
  // reading order. A missing row, a release callback or an interactive
  // subtree that must move with its box needs the normal keyed path.
  private fixedBoxes(from: number, to: number) {
    if (this.slots.size !== to - from) return
    const start = this.slice?.start ?? 0
    if (start > from || start + this.items.length < to) return
    for (const [key, slot] of this.slots) {
      if (slot.release) return
      const index = this.positions.get(key)
      if (index !== undefined && index !== slot.index && !this.render.canReparent?.(slot.node)) return
    }
    return this.slots.values()
  }
  paint(update = true) {
    const previousRows = this.previousRows
    this.previousRows = undefined
    // A retained parent skipped set(). Siblings may move the window, but its
    // rows are unchanged. Share one geometry check before the next paint.
    if (update) {
      if (this.started && !this.dirty && !this.pinned) return reflow(this.root)
      this.dirty = false
    }
    if (!this.started) {
      this.started = true
      let group = windows.get(this.root)
      if (!group) {
        group = { refresh: new Set(), frame: 0 }
        windows.set(this.root, group)
      }
      group.refresh.add(this.scroll)
      this.root.addEventListener('scroll', this.scroll, { passive: true })
      this.observer.observe(this.root)
      if (!this.heights) this.observer.observe(this.cells)
    }
    let canReuse =
      !this.heights && !this.render.version && !this.render.release && this.slice?.focus === undefined
    const count = this.slice?.count ?? this.items.length
    let { from, to } = this
    if (update && canReuse && this.covered) {
      // Apply every visible change now, then share one geometry check
      // with siblings before the next paint, including sibling resizes.
      reflow(this.root)
    } else {
      const top = this.top()
      const bottom = top + this.root.clientHeight
      const first = this.heights ? this.heights.first(top) : Math.floor(top / this.height)
      const end = this.heights && bottom > 0 ? this.heights.at(bottom) + 1 : Math.ceil(bottom / this.height)
      from = Math.min(count, Math.max(0, first - this.extra))
      to = Math.max(0, Math.min(count, end + this.extra))
    }
    const sameRange = this.from === from && this.to === to
    if (!update && sameRange) return
    if (this.slice) this.request(from, to)
    if (sameRange && canReuse && this.stableSlots) return this.patchSlots(previousRows)
    // A renderer can throw while creating a new range. Its coordinates
    // belong to the new slot map and must be published with that map.
    this.stableSlots = false
    const active = document.activeElement
    const inList = !!active && this.cells.contains(active)
    const boxes =
      update && sameRange && canReuse && !this.pinned && !inList ? this.fixedBoxes(from, to) : undefined
    let replacements: Slot[] | undefined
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
      // A box belongs to a position. The control and its action belong to
      // the key, even if the box currently holds a different control.
      const previous = this.slots.get(key)
      let slot = boxes?.next().value ?? previous
      const stamp = !slot || update ? this.render.version?.(item) : slot.stamp
      if (!slot || (update && !matches(slot.stamp, stamp))) {
        const node = this.render.cell(item, previous?.node)
        if (node === slot?.node) slot.stamp = stamp
        else {
          const wrapper = slot
          const el = wrapper?.el ?? h('div', { class: 'sl-window-row', role: 'listitem' })
          slot = { el, node, stamp, index: wrapper?.index ?? -1, release: this.render.release }
          if (wrapper) {
            // The box moves now, even if a later row throws. The old map
            // must remember its actual position when restoring the range.
            wrapper.index = index
            replacements ??= []
            replacements.push(slot)
          } else el.appendChild(node)
        }
      }
      const el = slot.el
      if (el.style.width && (!this.heights || (index >= from && index < to)))
        el.style.removeProperty('width')
      const height = this.heights ? '' : this.height + 'px'
      if (this.heights || slot.index !== index || el.style.height !== height) {
        const y = this.offset(index) + 'px'
        if (el.style.top !== y) el.style.top = y
        if (el.style.height !== height) el.style.height = height
        if (slot.index !== index) {
          el.setAttribute('aria-posinset', String(index + 1))
          if (this.sizes) {
            this.sizes.unobserve(el)
            this.sizes.observe(el, { box: 'border-box' })
          }
          slot.index = index
        }
      }
      if (el.getAttribute('aria-setsize') !== String(count)) el.setAttribute('aria-setsize', String(count))
      if (slot.release) canReuse = false
      next.set(key, slot)
      nodes.push(el)
    }
    // Keep the focused control mounted even after scrolling several screens
    // away. Never fill the entire gap between it and the visible rows.
    let focused: number | undefined
    if (inList) {
      for (const [key, slot] of this.slots)
        if (slot.el.contains(active)) {
          focused = this.positions.get(key)
          // WebKit scrolls a resized input's caret back into view even when
          // the user has scrolled far away. Defer reflow for this one row.
          if (
            this.heights &&
            focused !== undefined &&
            (focused < from || focused >= to) &&
            !slot.el.style.width &&
            active.matches('input,textarea,[contenteditable]')
          ) {
            const width = slot.el.offsetWidth
            if (width) slot.el.style.width = width + 'px'
          }
          break
        }
    }
    // An offscreen control can lose focus without a scroll or data change.
    // Release it synchronously on the next host update.
    this.pinned = focused !== undefined && (focused < from || focused >= to)
    if (focused !== undefined && focused < from) add(focused)
    for (let i = from; i < to; i++) add(i)
    if (focused !== undefined && focused >= to) add(focused)
    // A later row may reject the frame. Until all renderers succeed the
    // previous map must still point at the controls inside its wrappers.
    if (replacements) for (const slot of replacements) slot.el.replaceChildren(slot.node)
    reconcileChildren(this.cells, nodes)
    const previous = this.slots
    this.slots = next
    this.from = from
    this.to = to
    this.stableSlots = canReuse && !this.pinned
    for (const [key, slot] of previous) {
      if (this.sizes && !next.has(key)) this.sizes.unobserve(slot.el)
      if (slot.release && next.get(key)?.node !== slot.node) slot.release(slot.node)
    }
  }
  reveal(key: K) {
    const index = this.positions.get(key)
    if (index === undefined) return
    const offset = this.top()
    const top = this.offset(index) - offset
    const bottom = this.offset(index + 1) - offset - this.root.clientHeight
    if (top < 0 || bottom > 0) this.root.scrollTop += top < 0 ? top : bottom
    this.scroll()
    if (this.heights) this.measure(undefined, index)
    return this.slots.get(key)?.node
  }
  dispose() {
    this.started = false
    this.stableSlots = false
    this.pending = undefined
    this.slice = undefined
    this.requested = ''
    const group = windows.get(this.root)
    if (group?.refresh.delete(this.scroll) && !group.refresh.size) {
      cancelAnimationFrame(group.frame)
      windows.delete(this.root)
    }
    this.root.removeEventListener('scroll', this.scroll)
    this.observer.disconnect()
    if (this.heights) this.stopMeasuring()
    this.cells.style.removeProperty('height')
    this.cells.classList.remove('sl-window')
    this.cells.removeAttribute('role')
    this.cells.replaceChildren()
    for (const slot of this.slots.values()) slot.release?.(slot.node)
    this.slots.clear()
    this.positions.clear()
    this.previousRows = undefined
    this.items = []
    this.from = this.to = -1
  }
}

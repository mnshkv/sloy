import { RowHeights } from './row-heights.js'
import { rememberReading, type ReadingPosition } from './reading.js'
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

type Request = { start: number; end: number; focus?: number; anchors?: string[]; focusKey?: string }
export type WindowSlice = {
  start: number
  count: number
  /** One extra row at the end of the slice can keep a distant focus alive. */
  focus?: number
  reading?: ReadingPosition
  request: (range: Request) => void
}

type Slot = {
  stamp?: Stamp
  node: HTMLElement
  el: HTMLElement
  index: number
  release?: (node: HTMLElement) => void
}

export type WindowRows<T, K> = ReturnType<typeof createWindowRows<T, K>>

/** Mount just the visible rows and overscan. Each section owns its index,
 * observers and pending request. Keep a focused control even outside the range. */
export function createWindowRows<T, K>(
  root: HTMLElement,
  cells: HTMLElement,
  recycle?: (item: T, node: HTMLElement, cell: Render<T, K>['cell']) => (() => void) | undefined,
) {
  let slots = new Map<K, Slot>()
  let currentSlice: WindowSlice | undefined
  let pending: Request | undefined
  let recovery: ReadingPosition | undefined
  let restore = false
  let hiddenUpdate = false
  let requested = ''
  let indexByKey = new Map<K, number>()
  let rows: readonly T[] = []
  let appliedRows: readonly T[] | undefined
  let renderer: Render<T, K>
  let stride = 0
  let overscanRows = 0
  let firstRow = -1
  let endRow = -1
  let started = false
  let dirty = false
  let pinned = false
  let stableSlots = false
  let covered = false
  const viewportObserver = new ResizeObserver(onScroll)
  let measured: RowHeights | undefined
  let rowObserver: ResizeObserver | undefined

  function set(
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
    appliedRows =
      !dirty && previousRows === rows && render === renderer && wireRows.has(items) ? rows : undefined
    dirty = true
    covered = false
    if (
      !slice &&
      !currentSlice &&
      items === rows &&
      render === renderer &&
      rowHeight === stride &&
      measureRows === !!measured &&
      overscan === overscanRows &&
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
    const reading = slice?.reading
    if (
      reading &&
      reading === currentSlice?.reading &&
      !recovery &&
      !restore &&
      reading.height === root.clientHeight &&
      root.scrollTop !== reading.scroll
    )
      rememberReading(reading, root, slots, relativeTop(), rowOffset, false)
    restore = !!reading
    // A filter can change every key without moving the viewport. Reuse a
    // complete, non-truncated range only when the incoming slice covers it.
    covered = !!(
      slice &&
      currentSlice &&
      !reading &&
      stableSlots &&
      !measureRows &&
      rowHeight === stride &&
      overscan === overscanRows &&
      firstRow >= start &&
      endRow > firstRow &&
      endRow <= end &&
      (endRow < currentSlice.count || count === currentSlice.count) &&
      wireRows.has(items)
    )
    // Wasm can send a fresh tree on every input. Keep the existing index
    // when the same keys arrive in the same order.
    let aligned = indexByKey.size === items.length
    for (let i = 0; aligned && i < items.length; i++) {
      const index = absolute(i)
      aligned = indexByKey.get(render.key(items[i], index)) === index
    }
    if (
      !aligned ||
      rowHeight !== stride ||
      count !== (currentSlice?.count ?? rows.length) ||
      slice?.start !== currentSlice?.start
    )
      stableSlots = false
    let reordered = false
    if (!aligned) {
      const positions = new Map<K, number>()
      for (let i = 0; i < items.length; i++) {
        const index = absolute(i)
        const key = render.key(items[i], index)
        if (reading) {
          if (typeof key !== 'string' || !key) throw new TypeError('Anchored rows need stable keys')
          const old = indexByKey.get(key)
          if (old !== undefined && old !== index) reordered = true
        }
        if (positions.has(key)) throw new Error('Duplicate window row key: ' + String(key))
        positions.set(key, index)
      }
      // Two nonoverlapping key sets at the same indices can be an insertion
      // larger than the entire slice. Never transfer measurements by index.
      if (reading && currentSlice && !reordered) {
        for (const [key, index] of indexByKey)
          if (index >= start && index < end && !positions.has(key)) {
            reordered = true
            break
          }
      }
      indexByKey = positions
    }
    if (!started) {
      cells.classList.add('sl-window')
      cells.setAttribute('role', 'list')
    }
    if (measureRows && measured && rowHeight === stride && !reordered) {
      measured.resize(count)
    } else if (measureRows) {
      const heights = new RowHeights(count, rowHeight)
      rowObserver?.disconnect()
      rowObserver = new ResizeObserver(entries => measure(entries))
      cells.classList.add('sl-measured')
      viewportObserver.unobserve(cells)
      for (const [key, slot] of slots) {
        const index = indexByKey.get(key)
        if (index !== undefined && measured && slot.index < measured.count)
          heights.measure(index, measured.offset(slot.index + 1) - measured.offset(slot.index))
        rowObserver.observe(slot.el, { box: 'border-box' })
      }
      measured = heights
    } else if (!measureRows && measured) {
      stopMeasuring()
      viewportObserver.observe(cells)
    }
    currentSlice = slice
    rows = items
    renderer = render
    stride = rowHeight
    overscanRows = overscan
    const total = rowOffset(count) + 'px'
    if (cells.style.height !== total) cells.style.height = total
  }
  function rowOffset(index: number) {
    return measured?.offset(index) ?? index * stride
  }
  function stopMeasuring() {
    rowObserver?.disconnect()
    rowObserver = undefined
    measured = undefined
    cells.classList.remove('sl-measured')
  }
  function alignReading(reading: ReadingPosition) {
    if (reading.follow && reading.bottom) {
      const bottom = Math.max(0, root.scrollHeight - root.clientHeight)
      if (root.scrollTop !== bottom) root.scrollTop = bottom
      return
    }
    for (const point of reading.points) {
      const index = indexByKey.get(point.key as K)
      if (index === undefined) continue
      const delta = rowOffset(index) - relativeTop() - point.top
      if (Math.abs(delta) > 0.5) root.scrollTop = Math.round(root.scrollTop + delta)
      return
    }
    root.scrollTop = reading.scroll ?? 0
  }
  // A prepend can be larger than the entire slice. Resolve the visible keys
  // once in the model, after it has acknowledged this frame. Never stream the
  // intervening gap or infer the shift from a change in the total count.
  function recover(reading: ReadingPosition) {
    const slice = currentSlice!
    if (recovery === reading) {
      // Multiple synchronous scene updates can precede the request microtask.
      // The outstanding lookup still belongs to the current destination.
      if (pending?.anchors) return true
      recovery = undefined
      return false
    }
    if (
      !slice.count ||
      (reading.follow && reading.bottom) ||
      !reading.points.length ||
      indexByKey.has(reading.points[0].key as K) ||
      indexByKey.size === slice.count
    )
      return false
    const next: Request = {
      start: slice.start,
      end: Math.min(slice.count, slice.start + Math.min(512, Math.max(32, indexByKey.size))),
      anchors: reading.points.map(point => point.key),
    }
    const active = activeControl()
    if (active)
      for (const [key, slot] of slots)
        if (slot.el.contains(active) && typeof key === 'string') next.focusKey = key
    recovery = reading
    requested = ''
    pending = next
    queueMicrotask(() => {
      if (!started || pending !== next) return
      pending = undefined
      currentSlice?.request(next)
      // A retained frame may have no new rows if every candidate was
      // deleted. Commit the clamped window even if set() was skipped.
      if (started && recovery === reading) {
        dirty = true
        paint()
      }
    })
    return true
  }
  // Read border boxes in one delivery, then position the bounded set of
  // mounted rows. Keep the first visible row anchored as its predecessors
  // wrap, or the bottom edge when the user is reading the end of a feed.
  function measure(entries: ResizeObserverEntry[] | undefined, reveal?: number) {
    const heights = measured
    if (!heights || !started || recovery) return
    const reading = currentSlice?.reading
    if (reading && !root.clientHeight) return
    const top = relativeTop()
    const scroll = root.scrollTop
    if (reading && reading.height === root.clientHeight && scroll !== reading.scroll)
      rememberReading(reading, root, slots, top, rowOffset, false)
    const atEnd = scroll > 0 && root.scrollHeight - root.clientHeight - scroll <= 1
    const anchor = atEnd ? heights.count : heights.at(top)
    const before = heights.offset(anchor)
    let changed = false
    if (entries) {
      for (const { target, borderBoxSize } of entries) {
        if (target.parentElement !== cells) continue
        const index = Number(target.getAttribute('aria-posinset')) - 1
        const height = borderBoxSize?.[0]?.blockSize ?? (target as HTMLElement).offsetHeight
        if (heights.measure(index, height)) changed = true
      }
    } else {
      // Programmatic reveal must finish synchronously. Read only the current
      // window once, including freshly mounted rows, before writing offsets.
      for (const slot of slots.values()) {
        if (heights.measure(slot.index, slot.el.getBoundingClientRect().height)) changed = true
      }
    }
    if (!changed) return
    let delta = heights.offset(anchor) - before
    if (reveal !== undefined) {
      const start = heights.offset(reveal) - top
      const end = heights.offset(reveal + 1) - top - root.clientHeight
      delta = start < 0 || end > start ? start : Math.max(0, end)
    }
    cells.style.height = heights.offset(heights.count) + 'px'
    for (const slot of slots.values()) {
      const y = heights.offset(slot.index) + 'px'
      if (slot.el.style.top !== y) slot.el.style.top = y
    }
    if (reading && reveal === undefined) {
      alignReading(reading)
      rememberReading(reading, root, slots, relativeTop(), rowOffset, true)
    } else if (delta) root.scrollTop = Math.round(scroll + delta)
    reflow(root)
  }
  function relativeTop() {
    return root.getBoundingClientRect().top + root.clientTop - cells.getBoundingClientRect().top
  }
  function onScroll() {
    if (started) paint(false)
  }
  function activeControl() {
    // Document.activeElement is the host when the list lives in a shadow
    // tree. A detached fragment may have no focus API at all.
    const active = (cells.getRootNode() as Partial<DocumentOrShadowRoot>).activeElement
    return active && cells.contains(active) ? active : null
  }
  // Request contiguous batches well beyond the visible range. A microtask
  // runs before the next paint, after the current scene is acknowledged.
  function requestRange(from: number, to: number) {
    const slice = currentSlice
    if (!slice) return
    const end = slice.start + rows.length - (slice.focus === undefined ? 0 : 1)
    if (from >= to || (from >= slice.start && to <= end)) {
      requested = ''
      pending = undefined
      return
    }
    const size = Math.min(512, Math.max(32, to - from + overscanRows * 4))
    const start = Math.max(0, Math.min(slice.count - size, from - overscanRows * 2))
    const next = { start, end: Math.min(slice.count, start + size), focus: undefined as number | undefined }
    const active = activeControl()
    if (active) {
      for (const slot of slots.values())
        if (slot.el.contains(active)) {
          if (slot.index < next.start || slot.index >= next.end) next.focus = slot.index
          break
        }
    }
    const key = next.start + '/' + next.end + '/' + next.focus
    if (key === requested) return
    requested = key
    pending = next
    queueMicrotask(() => {
      if (started && pending === next) {
        pending = undefined
        currentSlice?.request(next)
      }
    })
  }
  function patchSlots(previous?: readonly T[]) {
    const start = currentSlice?.start ?? 0
    let replacements: [Slot, HTMLElement][] | undefined
    for (const slot of slots.values()) {
      const offset = slot.index - start
      const item = rows[offset]
      if (previous && item === previous[offset]) continue
      const node = renderer.cell(item, slot.node)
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
  function fixedBoxes(from: number, to: number) {
    if (slots.size !== to - from) return
    const start = currentSlice?.start ?? 0
    if (start > from || start + rows.length < to) return
    for (const [key, slot] of slots) {
      if (slot.release) return
      const index = indexByKey.get(key)
      if (index !== undefined && index !== slot.index && !renderer.canReparent?.(slot.node)) return
    }
    return slots.entries()
  }
  function paint(update = true) {
    if (hiddenUpdate && root.clientHeight) {
      hiddenUpdate = false
      update = dirty = true
    }
    const previousRows = appliedRows
    appliedRows = undefined
    // A retained parent skipped set(). Siblings may move the window, but its
    // rows are unchanged. Share one geometry check before the next paint.
    if (update) {
      if (started && !dirty && !pinned) return reflow(root)
      dirty = false
    }
    if (!started) {
      started = true
      let group = windows.get(root)
      if (!group) {
        group = { refresh: new Set(), frame: 0 }
        windows.set(root, group)
      }
      group.refresh.add(onScroll)
      root.addEventListener('scroll', onScroll, { passive: true })
      viewportObserver.observe(root)
      if (!measured) viewportObserver.observe(cells)
    }
    const reading = currentSlice?.reading
    const realign = reading && (restore || reading.height !== root.clientHeight)
    if (reading) {
      if (!root.clientHeight) {
        hiddenUpdate ||= update
        return
      }
      if (recovery && !update) return
      if (realign) {
        if (recover(reading)) return
        alignReading(reading)
        restore = false
      }
    }
    let canReuse = !measured && !renderer.version && !renderer.release && currentSlice?.focus === undefined
    const count = currentSlice?.count ?? rows.length
    let from = firstRow,
      to = endRow
    if (update && canReuse && covered) {
      // Apply every visible change now, then share one geometry check
      // with siblings before the next paint, including sibling resizes.
      reflow(root)
    } else {
      const top = relativeTop()
      const bottom = top + root.clientHeight
      const first = measured ? measured.first(top) : Math.floor(top / stride)
      const end = measured && bottom > 0 ? measured.at(bottom) + 1 : Math.ceil(bottom / stride)
      from = Math.min(count, Math.max(0, first - overscanRows))
      to = Math.max(0, Math.min(count, end + overscanRows))
    }
    const sameRange = firstRow === from && endRow === to
    const remember = () => {
      if (reading)
        rememberReading(
          reading,
          root,
          slots,
          relativeTop(),
          rowOffset,
          !!realign || reading.scroll === root.scrollTop,
        )
    }
    if (!update && sameRange) return remember()
    if (currentSlice) requestRange(from, to)
    if (sameRange && canReuse && stableSlots) {
      patchSlots(previousRows)
      return remember()
    }
    // A renderer can throw while creating a new range. Its coordinates
    // belong to the new slot map and must be published with that map.
    stableSlots = false
    const active = activeControl()
    const boxes = update && sameRange && canReuse && !pinned && !active ? fixedBoxes(from, to) : undefined
    let recycled: (() => void)[] | undefined
    let replacements: Slot[] | undefined
    const next = new Map<K, Slot>()
    const nodes: HTMLElement[] = []
    const add = (index: number) => {
      const slice = currentSlice
      const local = slice ? (slice.focus === index ? rows.length - 1 : index - slice.start) : index
      if (
        slice &&
        slice.focus !== index &&
        (local < 0 || local >= rows.length - (slice.focus === undefined ? 0 : 1))
      )
        return
      const item = rows[local]
      const key = renderer.key(item, index)
      // A box belongs to a position. The control and its action belong to
      // the key, even if the box currently holds a different control.
      const previous = slots.get(key)
      const box = boxes?.next().value
      let slot = box?.[1] ?? previous
      const stamp = !slot || update ? renderer.version?.(item) : slot.stamp
      if (!slot || (update && !matches(slot.stamp, stamp))) {
        // A disappearing key may donate its control, but never at the
        // expense of a key that survives elsewhere in the new slice.
        const reuse =
          recycle &&
          box &&
          !previous &&
          !indexByKey.has(box[0]) &&
          recycle(item, box[1].node, renderer.cell)
        if (reuse) (recycled ??= []).push(reuse)
        const node = reuse ? box[1].node : renderer.cell(item, previous?.node)
        if (node === slot?.node) slot.stamp = stamp
        else {
          const wrapper = slot
          const el = wrapper?.el ?? h('div', { class: 'sl-window-row', role: 'listitem' })
          slot = { el, node, stamp, index: wrapper?.index ?? -1, release: renderer.release }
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
      // A covered box already has the right position, width and stride.
      // A mere range match isn't enough after a resize or a rejected frame.
      if (!boxes || !covered) {
        if (el.style.width && (!measured || (index >= from && index < to))) el.style.removeProperty('width')
        const height = measured ? '' : stride + 'px'
        if (measured || slot.index !== index || el.style.height !== height) {
          const y = rowOffset(index) + 'px'
          if (el.style.top !== y) el.style.top = y
          if (el.style.height !== height) el.style.height = height
          if (slot.index !== index) {
            el.setAttribute('aria-posinset', String(index + 1))
            if (rowObserver) {
              rowObserver.unobserve(el)
              rowObserver.observe(el, { box: 'border-box' })
            }
            slot.index = index
          }
        }
      }
      if (el.getAttribute('aria-setsize') !== String(count)) el.setAttribute('aria-setsize', String(count))
      if (slot.release) canReuse = false
      next.set(key, slot)
      if (!boxes) nodes.push(el)
    }
    // Keep the focused control mounted even after scrolling several screens
    // away. Never fill the entire gap between it and the visible rows.
    let focused: number | undefined
    if (active) {
      for (const [key, slot] of slots)
        if (slot.el.contains(active)) {
          focused = indexByKey.get(key)
          // WebKit scrolls a resized input's caret back into view even when
          // the user has scrolled far away. Defer reflow for this one row.
          if (
            measured &&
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
    pinned = focused !== undefined && (focused < from || focused >= to)
    if (focused !== undefined && focused < from) add(focused)
    for (let i = from; i < to; i++) add(i)
    if (focused !== undefined && focused >= to) add(focused)
    // A later row may reject the frame. Until all renderers succeed the
    // previous map must still point at the controls inside its wrappers.
    if (recycled) for (const apply of recycled) apply()
    if (replacements) for (const slot of replacements) slot.el.replaceChildren(slot.node)
    if (!boxes) reconcileChildren(cells, nodes)
    const previous = slots
    slots = next
    remember()
    firstRow = from
    endRow = to
    stableSlots = canReuse && !pinned
    for (const [key, slot] of previous) {
      if (rowObserver && !next.has(key)) rowObserver.unobserve(slot.el)
      if (slot.release && next.get(key)?.node !== slot.node) slot.release(slot.node)
    }
  }
  // Section indexes address absolute rows, including rows outside the
  // current lazy slice. Use measured offsets and the normal range request
  // path, without creating a focus or asking for every intermediate row.
  function scrollToRow(index: number) {
    if (
      !started ||
      !Number.isSafeInteger(index) ||
      index < 0 ||
      index >= (currentSlice?.count ?? rows.length)
    )
      return
    root.scrollTop += rowOffset(index) - relativeTop()
    onScroll()
  }
  function reveal(key: K) {
    const index = indexByKey.get(key)
    if (index === undefined) return
    const offset = relativeTop()
    const top = rowOffset(index) - offset
    const bottom = rowOffset(index + 1) - offset - root.clientHeight
    if (top < 0 || bottom > 0) root.scrollTop += top < 0 ? top : bottom
    onScroll()
    if (measured) measure(undefined, index)
    return slots.get(key)?.node
  }
  function dispose() {
    started = false
    stableSlots = false
    pending = undefined
    recovery = undefined
    currentSlice = undefined
    requested = ''
    const group = windows.get(root)
    if (group?.refresh.delete(onScroll) && !group.refresh.size) {
      cancelAnimationFrame(group.frame)
      windows.delete(root)
    }
    root.removeEventListener('scroll', onScroll)
    viewportObserver.disconnect()
    if (measured) stopMeasuring()
    cells.style.removeProperty('height')
    cells.classList.remove('sl-window')
    cells.removeAttribute('role')
    cells.replaceChildren()
    for (const slot of slots.values()) slot.release?.(slot.node)
    slots.clear()
    indexByKey.clear()
    appliedRows = undefined
    rows = []
    firstRow = endRow = -1
  }
  return { set, paint, reveal, scrollToRow, dispose }
}

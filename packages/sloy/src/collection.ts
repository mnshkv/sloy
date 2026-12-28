import { h } from './dom.js'
import { reconcileChildren, matches, type Stamp } from './reconcile.js'
import { createWindowRows, type WindowRows } from './window.js'
export { reconcileChildren } from './reconcile.js'

export type Section<T> = { title: string; items: T[] }
export function sections<T>(
  groups: Section<T>[],
  header: (title: string, items: T[]) => HTMLElement,
  cell: (row: T) => HTMLElement,
  collapsed = new Set<string>(),
) {
  return groups.map(group =>
    h(
      'section',
      'sl-section',
      group.title && header(group.title, group.items),
      !collapsed.has(group.title) && h('div', 'sl-cells', ...group.items.map(cell)),
    ),
  )
}

export interface SectionRenderer<T, K> {
  /** Opt in to bounded DOM for long sections. The root must be the scroller. */
  window?: RowWindow
  key: (item: T) => K
  /** Include everything that can change the row. Omit to redraw on every pass. */
  version?: (item: T) => readonly unknown[]
  cell: (item: T) => HTMLElement
  /** Dispose resources when a row is replaced, removed, or evicted. Called
   * once per released node, using the callback from the render that built it. */
  release?: (node: HTMLElement) => void
  header: (title: string, items: T[]) => HTMLElement
  /** Opt in only if the stamp covers captured callbacks as well as visible text. */
  headerVersion?: (title: string, items: T[]) => Stamp
  collapsed?: ReadonlySet<string>
  footer?: () => HTMLElement
  footerVersion?: () => Stamp
  empty: () => HTMLElement
}
type Cell = { stamp?: Stamp; node: HTMLElement; release?: (node: HTMLElement) => void }
/** Values in CSS pixels. Keep row state in the model.
 * Offscreen rows are released, except for the active keyboard control. */
export type RowWindow = {
  rowHeight: number
  /** Use rowHeight as an estimate and measure rows as they enter the viewport. */
  measureRows?: boolean
  /** Extra rows above and below the viewport. Default 6. */
  overscan?: number
  /** Use a normal list for sections shorter than this. Default 64. */
  minimum?: number
}

type Group<T, K> = {
  window?: WindowRows<T, K>
  node: HTMLElement
  cells: HTMLElement
  header?: Cell
  collapsed: boolean
  rows: HTMLElement[]
}

/** Keyed, sectioned list. Identity is independent of the current index, group,
 * or sort order. Rows that leave the collection release their references. */
export class SectionList<T, K = T> {
  private cells = new Map<K, Cell>()
  private hasRelease = false
  private groups = new Map<string, Group<T, K>>()
  private footer?: Cell
  constructor(readonly root: HTMLElement) {}
  update(groups: readonly Section<T>[], render: SectionRenderer<T, K>) {
    // scrollTop can force style and layout across the whole document. Read
    // it only when we are actually going to modify the mounted list.
    let offset: number | undefined
    const remember = () => {
      offset ??= this.root.scrollTop
    }
    const window = render.window
    if (
      window &&
      (!Number.isFinite(window.rowHeight) ||
        window.rowHeight <= 0 ||
        !Number.isSafeInteger(window.overscan ?? 6) ||
        (window.overscan ?? 6) < 0 ||
        !Number.isSafeInteger(window.minimum ?? 64) ||
        (window.minimum ?? 64) < 1)
    )
      throw new RangeError('Expected a positive row height and valid window bounds')
    // Check cross-section collisions before installing any scroll observers.
    if (window && groups.length > 1) {
      const seen = new Set<K>()
      for (const group of groups) {
        if (render.collapsed?.has(group.title)) continue
        for (const item of group.items) {
          const key = render.key(item)
          if (seen.has(key)) throw new Error('Duplicate item key in SectionList')
          seen.add(key)
        }
      }
    }
    const nextGroups = new Map<string, Group<T, K>>(),
      nextCells = new Map<K, Cell>()
    let hasRelease = false
    const order: HTMLElement[] = []
    for (const group of groups) {
      let id = group.title
      while (nextGroups.has(id)) id += '\0'
      const collapsed = !!render.collapsed?.has(group.title)
      const last = this.groups.get(id)
      const section: Group<T, K> = last ?? {
        node: h('section', 'sl-section'),
        cells: h('div', 'sl-cells'),
        collapsed,
        rows: [],
      }
      let changed = !last || collapsed !== section.collapsed
      if (group.title) {
        const stamp = render.headerVersion?.(group.title, group.items)
        if (!matches(section.header?.stamp, stamp)) {
          section.header = { node: render.header(group.title, group.items), stamp }
          changed = true
        }
      }
      const bounded = !collapsed && window && group.items.length >= (window.minimum ?? 64)
      if (section.window && !bounded) {
        remember()
        section.window.dispose()
        section.window = undefined
      }
      if (bounded) {
        if (!section.window) {
          remember()
          section.rows = []
          section.window = createWindowRows(this.root, section.cells)
        }
        if (section.cells.style.height !== window.rowHeight * group.items.length + 'px') remember()
        section.window.set(
          group.items,
          render,
          window.rowHeight,
          window.overscan,
          undefined,
          window.measureRows,
        )
      } else if (!collapsed) {
        // Most edits replace just one row. Use the previous array to locate
        // replacements without walking live DOM siblings on either side.
        let nodes: HTMLElement[] | undefined
        let direct = section.rows.length === group.items.length
        for (let i = 0; i < group.items.length; i++) {
          const item = group.items[i]
          const key = render.key(item)
          if (nextCells.has(key)) throw new Error('Duplicate item key in SectionList')
          const old = this.cells.get(key),
            stamp = render.version?.(item)
          let current: Cell
          if (old && matches(old.stamp, stamp)) current = old
          else {
            const node = render.cell(item)
            current = { node, stamp, release: node === old?.node ? old.release : render.release }
          }
          if (current.release) hasRelease = true
          nextCells.set(key, current)
          if (section.rows[i] !== current.node) {
            nodes ??= section.rows.slice(0, group.items.length)
            nodes[i] = current.node
            if (direct && (current.node.parentNode || section.rows[i].parentNode !== section.cells))
              direct = false
          }
        }
        if (nodes || section.rows.length !== group.items.length) {
          remember()
          const next = nodes ?? section.rows.slice(0, group.items.length)
          if (direct) {
            for (let i = 0; i < next.length; i++) {
              if (next[i] !== section.rows[i]) section.cells.replaceChild(next[i], section.rows[i])
            }
          } else reconcileChildren(section.cells, next)
          section.rows = next
        }
      } else if (!section.collapsed) {
        remember()
        section.rows = []
        section.cells.replaceChildren()
      }
      if (changed) {
        remember()
        section.collapsed = collapsed
        reconcileChildren(section.node, [
          ...(section.header ? [section.header.node] : []),
          ...(collapsed ? [] : [section.cells]),
        ])
      }
      nextGroups.set(id, section)
      order.push(section.node)
    }
    if (groups.length && render.footer) {
      const stamp = render.footerVersion?.()
      if (!this.footer || !matches(this.footer.stamp, stamp)) this.footer = { node: render.footer(), stamp }
      order.push(this.footer.node)
    } else this.footer = undefined
    if (!groups.length) order.push(render.empty())
    for (const [id, section] of this.groups)
      if (!nextGroups.has(id)) {
        remember()
        section.window?.dispose()
      }
    const previous = this.hasRelease ? this.cells : undefined
    this.groups = nextGroups
    this.cells = nextCells
    this.hasRelease = hasRelease
    if (
      order.length !== this.root.childNodes.length ||
      order.some((el, i) => this.root.childNodes[i] !== el)
    ) {
      remember()
      reconcileChildren(this.root, order)
    }
    if (offset !== undefined && this.root.scrollTop !== offset) this.root.scrollTop = offset
    for (const section of nextGroups.values()) section.window?.paint()
    if (previous)
      for (const [key, cell] of previous)
        if (cell.release && nextCells.get(key)?.node !== cell.node) cell.release(cell.node)
  }
  /** Synchronously bring a row into the scroll window, including rows that
   * don't have a DOM node yet. Collapsed or filtered keys are left alone. */
  reveal(key: K): HTMLElement | undefined {
    const cell = this.cells.get(key)
    if (cell) {
      cell.node.scrollIntoView({ block: 'nearest' })
      return cell.node
    }
    for (const section of this.groups.values()) {
      const found = section.window?.reveal(key)
      if (found) return found
    }
  }
  clear() {
    for (const section of this.groups.values()) section.window?.dispose()
    this.root.replaceChildren()
    if (this.hasRelease) for (const cell of this.cells.values()) cell.release?.(cell.node)
    this.hasRelease = false
    this.cells.clear()
    this.groups.clear()
    this.footer = undefined
  }
}

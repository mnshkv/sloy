import { modelJson } from './model-json.js'
import type { IconAssets } from './symbol.js'
import type { AccessoryBar, bindAccessoryBar } from './accessory.js'
import type { ColorPanel, bindColorPanel } from './color-panel.js'
import type { Calendar, bindCalendar } from './calendar.js'
import type { DocumentView, EditorFactory, EditorHandle, EditorCommand } from './editor-model.js'
import { h } from './dom.js'
import {
  beginComposition,
  endComposition,
  cancelComposition,
  composing,
  type TextControl,
} from './text-composition.js'
import type { Search } from './search.js'
import type { pageSearch } from './search.js'
import type { SectionIndex, bindSectionIndex } from './section-index.js'
import { patchPicture, type Picture, type ImageAssets } from './picture.js'
import type { MenuView } from './action-menu.js'
import type { EditMenu, bindEditMenu } from './edit-menu.js'
import type { ActionGroup, ActionItem, bindActionButton, bindActions } from './actions.js'
import type { bindRefresh } from './refreshable.js'
import type { GrowingEditor, bindGrowingEditor } from './growing-editor.js'
import type { Glass } from './glass.js'
import type { RichText, bindRichText } from './rich-text.js'
import type { FormField } from './form-field.js'
import type {
  SidebarRow,
  SectionHeaderStyle,
  ListRow,
  ContentButton,
  bindSection,
  bindSidebarRow,
} from './list-row.js'
export type { MenuAction } from './action-menu.js'
import type { Anchor, Axis, Insets } from './layout.js'
import { patchStyle, type StyleState, type ViewStyle } from './style.js'
import { connect, type ModuleSource } from './bridge.js'
import { reconcileChildren } from './reconcile.js'
import { createWindowRows, type WindowRows, type WindowSlice } from './window.js'
import { readingHistory, type ListAnchor } from './reading.js'
import { columnChanges, wireParts } from './retained.js'
import type { FilterChip, ValueControl, Control, Transition } from './controls.js'
export type { Transition, FilterChip, RadioOption } from './controls.js'
import { CORE_KINDS } from './kinds.js'

export type UiEvent<M> = { action: M } | { input: [M, string] } | { toggle: [M, boolean] }
type Profile = 'page' | 'images' | 'full'
type ChildView<M, P extends Profile> = P extends 'page'
  ? PageView<M>
  : P extends 'images'
    ? ImageView<M>
    : View<M>
type Primitive<M, P extends Profile = 'full'> =
  | ValueControl<M>
  | { kind: 'row' | 'column' | 'card' | 'list'; children: Array<ChildView<M, P>> }
  | { kind: 'divider'; axis: Axis }
  | { kind: 'scroll'; axis: Axis; label: string; children: Array<ChildView<M, P>> }
  | { kind: 'zStack'; anchor: Anchor; children: Array<ChildView<M, P>> }
  | { kind: 'overlay'; anchor: Anchor; body: ChildView<M, P>; layer?: ChildView<M, P> }
  | { kind: 'grid'; minCellWidth: number; children: Array<ChildView<M, P>> }
  | { kind: 'adaptiveStack'; breakpoint: number; children: Array<ChildView<M, P>> }
  | { kind: 'padding'; insets: Insets; body: ChildView<M, P> }
  | { kind: 'spacer' }
  | {
      kind: 'lazyList'
      title: string
      scrollAnchor?: P extends 'full' ? ListAnchor : never
      rowHeight: number
      measureRows?: boolean
      start: number
      count: number
      focus?: number
      on: M
      children: Array<ChildView<M, P>>
    }
  | {
      kind: 'section'
      title: string
      headerAction?: P extends 'full' ? readonly [string, M] : never
      headerStyle?: P extends 'full' ? SectionHeaderStyle : never
      supertitle?: P extends 'full' ? string : never
      subtitle?: P extends 'full' ? string : never
      footer?: P extends 'full' ? string : never
      rowHeight?: number
      measureRows?: boolean
      children: Array<ChildView<M, P>>
    }
  | { kind: 'text' | 'heading'; text: string }
  | { kind: 'button'; text: string; pressed?: boolean; on: M }
  | { kind: 'navigationLink'; text: string; selected?: boolean; on: M }
  | { kind: 'field'; label: string; value: string; on: M; submit?: M | null }
  | ({ kind: 'searchField' } & Search<M>)
  | { kind: 'textEditor'; label: string; value: string; on: M }
  | { kind: 'picker'; label: string; value: string; options: readonly (readonly [string, string])[]; on: M }
  | { kind: 'toggle' | 'switch'; label: string; checked: boolean; on: M }
type ElementView<N> = N | { kind: 'styled'; style: ViewStyle; body: N }
type Tree<N> = ElementView<N> | { kind: 'keyed'; key: string; body: ElementView<N> }
export type PageView<M> = Tree<Primitive<M, 'page'>>
export type ImageView<M> = Tree<Primitive<M, 'images'> | Extract<Picture, { kind: 'image' }>>
export type ExtendedView<M> =
  | Control<M>
  | ListRow<M>
  | SidebarRow<M>
  | ({ kind: 'indexedList'; body: View<M> } & SectionIndex)
  | ContentButton<M>
  | FormField<M>
  | { kind: 'bottomToolbar'; label: string; leading?: View<M>[]; center?: View<M>[]; trailing?: View<M>[] }
  | ({ kind: 'accessoryBar' } & AccessoryBar<M>)
  | Calendar<M>
  | ColorPanel<M>
  | GrowingEditor<M>
  | { kind: 'glass'; material?: Glass; body: View<M> }
  | RichText<M>
  | Picture
  | MenuView<M>
  | EditMenu<M>
  | { kind: 'actionButton'; item: ActionItem<M> }
  | { kind: 'quickAction'; item: ActionItem<M> }
  | { kind: 'snackbar'; message: string; item: ActionItem<M> }
  | { kind: 'refreshable'; refreshing: boolean; item: ActionItem<M>; body: View<M> }
  | ({ kind: 'actions'; body: View<M> } & ActionGroup<M>)
  | DocumentView<M>
  | {
      kind: 'disclosure'
      label: string
      sidebarDetail?: string
      expanded: boolean
      on: M
      children: View<M>[]
    }
  | { kind: 'transition'; effect: Transition; value: string; body: View<M> }
  | {
      kind: 'meshGradient'
      height: number
      colors: readonly [number, number, number, number]
      animated: boolean
    }
  | { kind: 'colorPicker'; label: string; value: number; on: M }
  | { kind: 'colorWell'; label: string; value?: number; on: M }
export type NodeView<M> = Primitive<M> | ExtendedView<M>
export type View<M> = Tree<NodeView<M>>
export type Sink<M> = (event: UiEvent<M>) => void
type WindowHost<M> = (
  cells: HTMLElement,
  children: View<M>[],
  rowHeight: number,
  disabled: boolean,
  measureRows?: boolean,
  slice?: WindowSlice,
  previousRows?: readonly unknown[],
) => void
// Optional widgets are supplied by eager entries or loaded on demand.
export type Extensions = {
  owns(kind: string): boolean
  mount<M>(
    kind: NodeView<M>['kind'] | 'windowedList',
    key: string | undefined,
    sink: Sink<M>,
    host: ViewHost<M>,
  ): Mounted<M> | undefined
  patch<M>(node: Mounted<M>, view: NodeView<M>, sink: Sink<M>, host: ViewHost<M>): void
  cancelReveals(root?: HTMLElement): void
  bindSection?: typeof bindSection
}
export function combineExtensions(...all: Extensions[]): Extensions {
  return {
    owns: kind => all.some(ext => ext.owns(kind)),
    mount(kind, key, sink, host) {
      for (const ext of all) if (ext.owns(kind)) return ext.mount(kind, key, sink, host)
      return undefined
    },
    patch(node, view, sink, host) {
      for (const ext of all)
        if (ext.owns(view.kind)) {
          ext.patch(node, view, sink, host)
          return
        }
    },
    cancelReveals(root) {
      for (const ext of all) ext.cancelReveals(root)
    },
    bindSection: all.find(ext => ext.bindSection)?.bindSection,
  }
}
export type Editors = Map<HTMLElement, EditorHandle> & {
  command(command: EditorCommand, anchor: HTMLButtonElement): boolean
  prune(target?: HTMLElement): void
}
export type ViewHost<M> = {
  extensions?: Extensions
  images?: ImageAssets
  windowed?: WindowHost<M>
  jump?: (cells: HTMLElement, index: number) => void
  cleanups?: Map<HTMLElement, () => void>
  /** The closest vertical Scroll in the current patch traversal. */
  scrollRoot?: HTMLElement
  options?: ViewOptions
  editors?: Editors
  readings?: ReturnType<typeof readingHistory>
}
export type Mounted<M> = {
  kind: NodeView<M>['kind'] | 'windowedList'
  el: HTMLElement
  key?: string
  interacted?: boolean
  wasRetained?: boolean
  disabled?: boolean
  input?: HTMLInputElement | HTMLSelectElement
  style?: StyleState
  children?: Mounted<M>[]
  slots?: Partial<Record<'leading' | 'body' | 'trailing', Mounted<M>>>
  text?: string
  section?: ReturnType<typeof bindSection<M>>
  sidebar?: ReturnType<typeof bindSidebarRow<M>>
  indexBar?: ReturnType<typeof bindSectionIndex>
  selected?: boolean
  on?: M
  submit?: M | null
  value?: string
  search?: ReturnType<typeof pageSearch<M>>
  menu?: (view: MenuView<M>, disabled?: boolean) => void
  editMenu?: ReturnType<typeof bindEditMenu<M>>
  actions?: ReturnType<typeof bindActions<M>>
  actionButton?: ReturnType<typeof bindActionButton<M>>
  colorPanel?: ReturnType<typeof bindColorPanel<M>>
  calendar?: ReturnType<typeof bindCalendar<M>>
  accessoryBar?: ReturnType<typeof bindAccessoryBar<M>>
  refresh?: ReturnType<typeof bindRefresh<M>>
  growing?: ReturnType<typeof bindGrowingEditor<M>>
  rich?: ReturnType<typeof bindRichText<M>>
  chips?: (items: readonly FilterChip<M>[], disabled?: boolean) => void
  options?: { value: string; title: string; el: HTMLOptionElement }[] // Explicit import in stack-images. Reuse the same asset lookup, recycling
}
const applied = new WeakMap<HTMLElement, NodeView<unknown>>()
// A native input can change before the model accepts or rejects the edit.
// Revisit only component boundaries on the control's ancestor path.
export function nativeEdit(el: HTMLElement) {
  for (let p: HTMLElement | null = el; p; p = p.parentElement) applied.delete(p)
}
export function label(el: HTMLElement, text: string) {
  if (el.textContent !== text) el.textContent = text
}

export function unsupportedView(kind: string): never {
  throw new TypeError('Use @sloy/ui and base.css for ' + kind)
}
export function pictureElement(kind: Picture['kind']) {
  return h('span', 'sl-' + kind, h('span', { 'aria-hidden': 'true' }))
}

// Explicit import in stack-images. Reuse the same asset lookup, recycling
// rules and late-response checks as the full renderer.
export const imageControls: Extensions = {
  owns: kind => kind === 'image',
  mount(kind, key, _sink) {
    if (kind !== 'image') return undefined
    return { kind, key, el: pictureElement(kind), text: undefined }
  },
  patch(node, view, _sink, host) {
    if (view.kind === 'image') patchPicture(node.el, view, host.images)
  },
  cancelReveals() {},
}

function create(kind: NodeView<never>['kind'] | 'windowedList'): HTMLElement {
  switch (kind) {
    case 'spacer':
      return h('div', { class: 'sl-spacer', 'aria-hidden': 'true' })
    case 'divider':
      return h('div', { class: 'sl-divider', role: 'separator' })
    case 'card':
    case 'row':
    case 'column':
      return h('div', 'sl-' + kind)
    case 'list':
      return h('div', 'sl-form-list')
    case 'lazyList':
      return h('section', 'sl-form-section', h('h2'), h('div', 'sl-form-body'))
    case 'text':
      return h('p', 'sl-text')
    case 'heading':
      return h('h1', 'sl-heading')
    case 'button': {
      const button = h('button', 'sl-button')
      button.type = 'button'
      return button
    }
    case 'field':
      return h('input', { class: 'sl-field', type: 'text', autocomplete: 'off' })
    default:
      return unsupportedView(kind)
  }
}

// The mounted control is also its listener. All instances share handleEvent
// and a recycled control always reads its current binding.
class MountedControl<M> implements EventListenerObject {
  declare disabled?: boolean
  on?: M
  submit?: M | null
  value?: string
  declare input?: HTMLInputElement | HTMLSelectElement

  constructor(
    readonly kind: Mounted<M>['kind'],
    public key: string | undefined,
    readonly el: HTMLElement,
    readonly sink: Sink<M>,
  ) {}

  handleEvent(event: Event) {
    if (this.disabled) return
    const { kind, sink, el, on } = this
    if (kind === 'button') return sink({ action: on! })
    if (kind === 'field') {
      const field = event.currentTarget as TextControl
      if (field.disabled || composing(field)) return
      if (event.type === 'keydown') {
        const key = event as KeyboardEvent
        if (key.key === 'Enter' && !key.isComposing && key.keyCode !== 229 && this.submit != null) {
          key.preventDefault()
          sink({ action: this.submit })
        }
        return
      }
      if (field.readOnly || (event as InputEvent).isComposing) return
      const value = field.value
      if (value !== this.value) {
        // The final native input and the IME fallback can arrive in either
        // order. The next model replaces this value even on rejection.
        this.value = value
        nativeEdit(el)
        sink({ input: [on!, value] })
      }
    }
  }
}

function mountNode<M>(
  kind: Mounted<M>['kind'],
  key: string | undefined,
  sink: Sink<M>,
  host: ViewHost<M>,
): Mounted<M> {
  if (!CORE_KINDS.has(kind)) {
    const node = host.extensions?.mount(kind, key, sink, host)
    if (!node) unsupportedView(kind)
    if (key !== undefined && node.el.getAttribute('data-key') !== key) node.el.setAttribute('data-key', key)
    return node
  }
  const el = create(kind as NodeView<never>['kind'])
  if (key !== undefined) el.setAttribute('data-key', key)
  switch (kind) {
    case 'button': {
      const control = new MountedControl(kind, key, el, sink)
      el.addEventListener('click', control)
      return control
    }
    case 'field': {
      const control = new MountedControl(kind, key, el, sink)
      const input = el as HTMLInputElement
      input.addEventListener('compositionstart', beginComposition)
      input.addEventListener('compositionend', endComposition)
      input.addEventListener('keydown', control)
      input.addEventListener('input', control)
      return control
    }
    default:
      return { kind, key, el, text: undefined }
  }
}

export function patchChildren<M>(
  parent: HTMLElement,
  node: Mounted<M>,
  children: View<M>[],
  sink: Sink<M>,
  host: ViewHost<M>,
  lastRows?: readonly unknown[],
) {
  const old = node.children
  // Only a delta based on this exact applied column can bypass the scan.
  // A native edit, a remount or a failed update needs the ordinary walk.
  const changes = lastRows && columnChanges.get(children)?.get(lastRows)
  const count = changes?.length ?? children.length
  // An ordinary update from Wasm contains new objects but the same sequence
  // of keys. Don't build hash tables or touch the DOM for that sequence.
  let aligned = old?.length === children.length
  if (aligned) {
    for (let j = 0; j < count; j++) {
      const i = changes ? changes[j][0] : j
      const child = children[i]
      if (lastRows && lastRows[i] === child) continue
      if (old![i].key !== (child.kind === 'keyed' ? child.key : undefined)) {
        aligned = false
        break
      }
    }
  }
  if (old && aligned) {
    let replaced: Mounted<M>[] | undefined
    for (let j = 0; j < count; j++) {
      const i = changes ? changes[j][0] : j
      // Only immutable rows from a successfully applied Wasm frame can
      // share their identity. Native edits clear that frame up the tree.
      if (lastRows && lastRows[i] === children[i]) continue
      const child = patch(children[i], sink, old[i], host, node.disabled)
      if (child !== old[i]) (replaced ??= old.slice())[i] = child
    }
    if (replaced) {
      // Keep the mounted index in sync with the DOM if a later child throws.
      reconcileChildren(
        parent,
        replaced.map(child => child.el),
      )
      node.children = replaced
    }
    return
  }
  let seen: Set<string> | undefined
  for (const child of children) {
    if (child.kind !== 'keyed') continue
    seen ??= new Set()
    if (seen.has(child.key)) throw new Error('Duplicate sibling key: ' + child.key)
    seen.add(child.key)
  }
  let keyed: Map<string, Mounted<M>> | undefined
  if (old && seen) {
    keyed = new Map()
    for (const child of old) if (child.key !== undefined) keyed.set(child.key, child)
  }
  const next = children.map((child, i) => {
    const previous = child.kind === 'keyed' ? keyed?.get(child.key) : old?.[i]
    return patch(child, sink, previous, host, node.disabled)
  })
  reconcileChildren(
    parent,
    next.map(child => child.el),
  )
  node.children = next
}

export function patch<M>(
  tree: View<M>,
  sink: Sink<M>,
  previous: Mounted<M> | undefined,
  host: ViewHost<M>,
  parentDisabled = false,
): Mounted<M> {
  const element = tree.kind === 'keyed' ? tree.body : tree
  const view = element.kind === 'styled' ? element.body : element
  const key = tree.kind === 'keyed' ? tree.key : undefined
  // Changing from an ordinary section to a window must release the old
  // children and listeners, even when the public section key is unchanged.
  const kind =
    view.kind === 'section' && host.windowed && view.rowHeight !== undefined ? 'windowedList' : view.kind
  // Virtual lists bind to their scroller when mounted. A change of axis
  // changes that owner, even if the child keys remain the same.
  const reuse =
    previous?.kind === kind &&
    previous.key === key &&
    (view.kind !== 'lazyList' || previous.value === view.scrollAnchor?.id) &&
    (view.kind !== 'scroll' || previous.value === view.axis)
  const node = reuse ? previous : mountNode(kind, key, sink, host)
  const el = node.el
  // A style outside a retained builder may change even while the inner
  // controls are unchanged. Apply it directly to the existing DOM element.
  if (element.kind === 'styled') node.style = patchStyle(el, node.style, element.style)
  else if (node.style) node.style = patchStyle(el, node.style)
  const retained = wireParts.has(view)
  const disabled = parentDisabled || (element.kind === 'styled' && element.style.disabled === true)
  const changed = disabled !== !!node.disabled
  if (changed) {
    node.disabled = disabled
    // Native controls keep their semantics and leave the tab order. Compound
    // controls combine this flag with their own restrictions in their patch.
    const control = node.input ?? el
    if (
      'disabled' in control &&
      view.kind !== 'formField' &&
      view.kind !== 'slider' &&
      view.kind !== 'menu'
    )
      control.toggleAttribute('disabled', disabled)
  }
  // Only retained boundaries can have an entry. Native edits remove it
  // from the map, so the hint alone never authorizes skipping a patch.
  // A change to inherited availability invalidates the entire child walk,
  // including retained containers whose children are otherwise identical.
  if (changed && node.wasRetained) applied.delete(el)
  const last = node.wasRetained ? applied.get(el) : undefined
  if (retained && last === view) return node
  if (last) applied.delete(el)
  if ('on' in view) node.on = view.on
  switch (view.kind) {
    case 'spacer':
      break
    case 'divider':
      if (node.value !== view.axis) el.setAttribute('aria-orientation', (node.value = view.axis))
      break
    case 'lazyList': {
      if (!host.windowed) throw new TypeError('Lazy lists require createView or a scene')
      node.value = view.scrollAnchor?.id
      if (node.text !== view.title) el.firstElementChild!.textContent = node.text = view.title
      host.windowed(
        el.lastElementChild as HTMLElement,
        view.children,
        view.rowHeight,
        disabled,
        view.measureRows,
        {
          start: view.start,
          count: view.count,
          focus: view.focus,
          reading: view.scrollAnchor ? (host.readings ??= readingHistory())(view.scrollAnchor) : undefined,
          request: range => sink({ input: [node.on!, modelJson(range)] }),
        },
        retained && last?.kind === 'lazyList' ? last.children : undefined,
      )
      break
    }
    case 'card':
    case 'list':
    case 'column':
    case 'row': {
      patchChildren(
        el,
        node,
        view.children,
        sink,
        host,
        retained &&
          (last?.kind === 'column' ||
            last?.kind === 'row' ||
            last?.kind === 'card' ||
            last?.kind === 'list')
          ? last.children
          : undefined,
      )
      break
    }
    case 'button':
    case 'text':
    case 'heading':
      if (view.kind === 'button' && node.selected !== view.pressed) {
        if (view.pressed === undefined) el.removeAttribute('aria-pressed')
        else el.setAttribute('aria-pressed', String(view.pressed))
        node.selected = view.pressed
      }
      if (node.text !== view.text) {
        // Keep the existing text node on repeated updates. Empty labels
        // must still have no children, including for CSS :empty selectors.
        const child = node.text && el.firstChild
        if (view.text && child && child.nodeType === 3 && !child.nextSibling) child.nodeValue = view.text
        else el.textContent = view.text
        node.text = view.text
      }
      break
    case 'field': {
      const field = el as TextControl
      if (node.text !== view.label) {
        field.placeholder = node.text = view.label
        field.setAttribute('aria-label', view.label)
      }
      node.submit = view.submit
      node.value = view.value
      // Native editing can change a control even if the model rejected its event.
      if (field.disabled || field.readOnly) cancelComposition(field)
      if (!composing(field) && field.value !== view.value) field.value = view.value
      break
    }
    default:
      // Optional nodes can only have been created by this same host.
      host.extensions!.patch(node, view, sink, host)
  }
  if (retained) {
    node.wasRetained = true
    applied.set(el, view)
  }
  return node
}

export type ViewOptions = {
  icons?: IconAssets
  scrollRoot?: HTMLElement
  clearSearchLabel?: string
  editor?: EditorFactory
  images?: ImageAssets
  /** Rebind unstyled buttons that leave a fixed-height window during filtering. */
  recycleRowButtons?: boolean
}

export function createViewHost<M>(
  target: HTMLElement,
  sink: Sink<M>,
  options: ViewOptions = {},
  extensions?: Extensions,
) {
  let root: Mounted<M> | undefined
  let last: View<M> | undefined
  let lists: Map<HTMLElement, WindowRows<View<M>, string | number>> | undefined
  const controls = new WeakMap<HTMLElement, Mounted<M>>()
  const { recycleRowButtons } = options
  // Assets also belong to recycled rows. Lists and document editors have
  // separate lifetimes and remain owned by the enclosing view.
  const rowHost = { images: options.images, extensions, options }
  // Once a press has started, keep that button bound to its original
  // key. WebKit can synthesize a click after a filter has already run.
  function protect(this: HTMLElement) {
    controls.get(this)!.interacted = true
  }
  function recycle(item: View<M>, el: HTMLElement, cell: (item: View<M>, el: HTMLElement) => HTMLElement) {
    const node = controls.get(el)
    if (
      node?.kind !== 'button' ||
      node.key === undefined ||
      node.interacted ||
      node.style ||
      item.kind !== 'keyed' ||
      item.body.kind !== 'button'
    )
      return
    // Do not change a key until the other row renderers have succeeded.
    return () => {
      el.setAttribute('data-key', (node.key = item.key))
      cell(item, el)
    }
  }
  const renderRow = {
    key: (item: View<M>, index: number) => (item.kind === 'keyed' ? item.key : index),
    canReparent: (el: HTMLElement) => controls.get(el)?.kind === 'button',
    cell: (item: View<M>, previous?: HTMLElement, disabled = false) => {
      const row = patch(item, sink, previous && controls.get(previous), rowHost, disabled)
      if (previous !== row.el) {
        controls.set(row.el, row)
        if (recycleRowButtons && row.kind === 'button')
          row.el.addEventListener('pointerdown', protect, { capture: true, once: true })
      }
      return row.el
    },
  }
  const disabledRows = {
    ...renderRow,
    cell: (item: View<M>, previous?: HTMLElement) => renderRow.cell(item, previous, true),
  }
  const windowed: WindowHost<M> = (cells, children, height, disabled, measureRows, slice, previousRows) => {
    lists ??= new Map()
    let list = lists.get(cells)
    if (!list) {
      const scroller =
        host.scrollRoot ??
        options.scrollRoot ??
        target.closest<HTMLElement>('.sl-page-scroll,.sl-page-overlay,.sl-page-bottom,.sl-sheet-body') ??
        target
      list = createWindowRows(scroller, cells, recycleRowButtons ? recycle : undefined)
      lists.set(cells, list)
    }
    list.set(children, disabled ? disabledRows : renderRow, height, 6, slice, measureRows, previousRows)
  }
  const host: ViewHost<M> = {
    extensions,
    images: options.images,
    windowed,
    jump: (cells, index) => lists?.get(cells)?.scrollToRow(index),
    options,
  }
  return {
    editorCommand(command: EditorCommand, anchor: HTMLButtonElement) {
      return host.editors?.command(command, anchor) ?? false
    },
    update(tree: View<M>) {
      // An unchanged acknowledged root has already been reconciled. Visible
      // ranges still track scrolling and resizing through WindowRows.
      if (last === tree && root && applied.has(root.el) && root.el.parentNode === target) return
      root = patch(tree, sink, root, host)
      last = tree
      if (root.el.parentNode !== target) target.replaceChildren(root.el)
      extensions?.cancelReveals()
      host.editors?.prune(target)
      if (host.cleanups)
        for (const [el, stop] of host.cleanups)
          if (!target.contains(el)) {
            stop()
            host.cleanups.delete(el)
          }
      // Measure only once the tree, including preceding siblings, is in place.
      if (lists)
        for (const [cells, list] of lists) {
          if (target.contains(cells)) {
            try {
              list.paint()
            } catch (error) {
              // The tree was patched above, but its virtual children were
              // not committed. Retry even if the same wire frame returns.
              nativeEdit(cells)
              throw error
            }
          } else {
            list.dispose()
            lists.delete(cells)
          }
        }
    },
    dispose() {
      host.editors?.prune()
      host.editors = undefined
      if (host.cleanups) for (const stop of host.cleanups.values()) stop()
      host.cleanups = undefined
      if (lists) for (const list of lists.values()) list.dispose()
      lists = undefined
      if (root) extensions?.cancelReveals(root.el)
      root?.el.remove()
      root = undefined
      last = undefined
    },
  }
}

function actions<M>(dispatch: (msg: M) => void): Sink<M> {
  return event => {
    if (!('action' in event)) throw new TypeError('Use createView or mountScene for form events')
    dispatch(event.action)
  }
}
export async function mountView<M>(
  target: HTMLElement,
  source: ModuleSource,
  initial: M,
  extensions?: Extensions,
) {
  const send = await connect<M, View<M>>(source)
  const dispatch = (msg: M) => root.update(send(msg))
  const root = createViewHost(target, actions(dispatch), {}, extensions)
  dispatch(initial)
  return Object.assign(dispatch, { dispose: root.dispose })
}

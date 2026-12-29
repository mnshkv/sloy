import { modelJson } from './model-json.js'
import type { IconAssets } from './symbol.js'
import { bindAccessoryBar, type AccessoryBar } from './accessory.js'
import { bindColorPanel, type ColorPanel } from './color-panel.js'
import { bindCalendar, type Calendar } from './calendar.js'
import type { DocumentView, EditorFactory, EditorHandle, EditorCommand } from './editor-model.js'
import { h } from './dom.js'
import { pageSearch, type Search } from './search.js'
import { bindSectionIndex, type SectionIndex } from './section-index.js'
import { patchPicture, type Picture, type ImageAssets } from './picture.js'
import { bindMenu, type MenuView } from './action-menu.js'
import { bindEditMenu, type EditMenu } from './edit-menu.js'
import { bindActionButton, bindActions, type ActionGroup, type ActionItem } from './actions.js'
import { bindRefresh } from './refreshable.js'
import { bindGrowingEditor, growingElement, type GrowingEditor } from './growing-editor.js'
import { glassElement, patchGlass, type Glass } from './glass.js'
import { bindRichText, richElement, type RichText } from './rich-text.js'
import { clearOnEscape, formFieldElement, patchFormField, syncClear, type FormField } from './form-field.js'
import {
  bindSection,
  bindSidebarRow,
  type SidebarRow,
  patchDisclosureLabel,
  type SectionHeaderStyle,
  listRowElement,
  patchListRow,
  type ListRow,
  contentButtonElement,
  patchContentButton,
  slots,
  type ContentButton,
} from './list-row.js'
export type { MenuAction } from './action-menu.js'
import {
  patchAnchor,
  patchGrid,
  patchInsets,
  patchBreakpoint,
  type Anchor,
  type Axis,
  type Insets,
} from './layout.js'
import { colorHex, patchStyle, type StyleState, type ViewStyle } from './style.js'
import { connect, type ModuleSource } from './bridge.js'
import { reconcileChildren } from './reconcile.js'
import { createWindowRows, type WindowRows, type WindowSlice } from './window.js'
import { readingHistory, type ListAnchor } from './reading.js'
import { columnChanges, wireParts } from './retained.js'
import {
  bindSegments,
  bindChips,
  type FilterChip,
  cancelReveals,
  controlElement,
  dateElement,
  patchControl,
  syncSlider,
  syncPages,
  valueElement,
  patchValue,
  type ValueControl,
  reveal,
  type Control,
  type Transition,
} from './controls.js'
export type { Transition, FilterChip, RadioOption } from './controls.js'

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
type ExtendedView<M> =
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
type NodeView<M> = Primitive<M> | ExtendedView<M>
export type View<M> = Tree<NodeView<M>>
type Sink<M> = (event: UiEvent<M>) => void
type WindowHost<M> = (
  cells: HTMLElement,
  children: View<M>[],
  rowHeight: number,
  disabled: boolean,
  measureRows?: boolean,
  slice?: WindowSlice,
  previousRows?: readonly unknown[],
) => void
// Only the complete renderer owns these imports. Keep this object out of
// default parameters so the standalone page entry can drop it entirely.
const extendedControls = {
  bindSection,
  create: createExtended,
  bind: bindExtended,
  patch: patchExtended,
  cancelReveals,
}
type Extensions = Omit<typeof extendedControls, 'bindSection'> & { bindSection?: typeof bindSection }
type ViewHost<M> = {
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
type Mounted<M> = {
  kind: NodeView<M>['kind'] | 'windowedList'
  el: HTMLElement
  key?: string
  interacted?: boolean
  wasRetained?: boolean
  disabled?: boolean
  input?: HTMLInputElement | HTMLSelectElement
  style?: StyleState
  children?: Mounted<M>[]
  slots?: Partial<Record<(typeof slots)[number], Mounted<M>>>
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
  options?: { value: string; title: string; el: HTMLOptionElement }[]
}
const composing = new WeakSet<TextControl>()
const applied = new WeakMap<HTMLElement, NodeView<unknown>>()
// A native input can change before the model accepts or rejects the edit.
// Revisit only component boundaries on the control's ancestor path.
function nativeEdit(el: HTMLElement) {
  for (let p: HTMLElement | null = el; p; p = p.parentElement) applied.delete(p)
}
function label(el: HTMLElement, text: string) {
  if (el.textContent !== text) el.textContent = text
}

export function unsupportedView(kind: string): never {
  throw new TypeError('Use @sloy/ui and base.css for ' + kind)
}
function pictureElement(kind: Picture['kind']) {
  return h('span', 'sl-' + kind, h('span', { 'aria-hidden': 'true' }))
}

// Explicit import in stack-images. Reuse the same asset lookup, recycling
// rules and late-response checks as the full renderer.
export const imageControls: Extensions = {
  create(kind) {
    if (kind !== 'image') unsupportedView(kind)
    return pictureElement(kind)
  },
  bind() {},
  patch(node, view, _sink, host) {
    if (view.kind === 'image') patchPicture(node.el, view, host.images)
  },
  cancelReveals() {},
}

function createExtended(kind: ExtendedView<never>['kind']): HTMLElement {
  switch (kind) {
    case 'colorPanel':
      return h(
        'button',
        {
          type: 'button',
          class: 'sl-color-well sl-color-trigger',
          'aria-haspopup': 'dialog',
          'aria-expanded': 'false',
        },
        h('span'),
      )
    case 'calendar': {
      const el = dateElement('sloy-calendar')
      el.className = 'sl-calendar'
      return el
    }
    case 'accessoryBar':
    case 'bottomToolbar': {
      const toolbar = h('div', {
        class: kind === 'accessoryBar' ? 'sl-accessory-bar' : 'sl-bottom-toolbar',
        role: 'toolbar',
        'aria-orientation': 'horizontal',
      })
      toolbar.onkeydown = event => {
        const button = event.target
        if (
          !(button instanceof HTMLButtonElement) ||
          event.defaultPrevented ||
          event.altKey ||
          event.ctrlKey ||
          event.metaKey
        )
          return
        const key = event.key
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(key)) return
        const targets = Array.from(
          toolbar.querySelectorAll<HTMLElement>(
            'button:enabled,input:enabled,select:enabled,textarea:enabled',
          ),
        ).filter(x => !x.closest('[hidden],[inert]') && x.getClientRects().length > 0)
        const i = targets.indexOf(button)
        if (i < 0) return
        const step = (key === 'ArrowRight') !== toolbar.matches(':dir(rtl)') ? 1 : -1
        const next =
          key === 'Home'
            ? 0
            : key === 'End'
              ? targets.length - 1
              : (i + step + targets.length) % targets.length
        event.preventDefault()
        targets[next].focus()
      }
      return toolbar
    }
    case 'glass':
      return glassElement()
    case 'refreshable':
      return h('div', { class: 'sl-refreshable', role: 'group' })
    case 'editMenu':
      return h('div', { class: 'sl-edit-menu', role: 'group' })
    case 'quickAction':
      return h('button', { type: 'button', class: 'sl-quick-action sl-action-button' })
    case 'actionButton':
      return h('button', { type: 'button', class: 'sl-button sl-action-button' })
    case 'snackbar':
      return h('div', 'sl-snackbar')
    case 'actions':
      return h('div', { class: 'sl-actions', role: 'group' })
    case 'sidebarRow':
      return h('div', 'sl-sidebar-row')
    case 'indexedList':
      return h('div', 'sl-indexed')
    case 'actionRow':
    case 'checkRow':
    case 'switchRow':
    case 'infoRow':
      return listRowElement(kind)
    case 'contentButton':
      return contentButtonElement()
    case 'formField':
      return formFieldElement()
    case 'growingEditor':
      return growingElement()
    case 'richText':
      return richElement()

    case 'documentEditor':
      return h('div', 'sl-document-host')
    case 'transition':
      return h('div', 'sl-transition')
    case 'disclosure':
      return h(
        'div',
        'sl-disclosure',
        h('button', { type: 'button' }),
        h('div', 'sl-disclosure-panel', h('div', 'sl-disclosure-clip', h('div', 'sl-column'))),
      )
    case 'menu':
      return h('button', {
        type: 'button',
        class: 'sl-button sl-menu-trigger',
        'aria-haspopup': 'menu',
        'aria-expanded': 'false',
      })
    case 'radioGroup':
    case 'icon':
    case 'iconButton':
    case 'filterChips':
    case 'emptyState':
    case 'notice':
    case 'label':
    case 'badge':
    case 'datePicker':
    case 'pageControl':
    case 'activityIndicator':
    case 'segmented':
    case 'destination':
    case 'copyableText':
    case 'code':
      return controlElement(kind)
    case 'avatar':
    case 'image':
      return pictureElement(kind)
    case 'meshGradient': {
      const el = document.createElement('sloy-mesh')
      el.className = 'sl-mesh'
      el.setAttribute('aria-hidden', 'true')
      return el
    }
    case 'colorWell':
      return h('input', { type: 'color', class: 'sl-color-well' })
    case 'colorPicker':
      return h(
        'div',
        { class: 'sl-color-picker', role: 'group' },
        h('span'),
        h('input', { type: 'color' }),
        h('input', {
          type: 'text',
          autocomplete: 'off',
          autocapitalize: 'none',
          spellcheck: 'false',
          maxlength: 7,
          dir: 'ltr',
        }),
      )
  }
}

type TextControl = HTMLInputElement | HTMLTextAreaElement
function beginComposition(event: Event) {
  composing.add(event.currentTarget as TextControl)
}
function endComposition(event: Event) {
  const field = event.currentTarget as TextControl
  composing.delete(field)
  // Some keyboards send a final input before compositionend, others after.
  queueMicrotask(() => {
    if (field.isConnected) field.dispatchEvent(new Event('input'))
  })
}

function create(
  kind: Exclude<Mounted<unknown>['kind'], 'searchField'>,
  extensions?: Extensions,
): HTMLElement {
  switch (kind) {
    case 'spacer':
      return h('div', { class: 'sl-spacer', 'aria-hidden': 'true' })
    case 'zStack':
      return h('div', 'sl-zstack')
    case 'divider':
      return h('div', { class: 'sl-divider', role: 'separator' })
    case 'scroll':
      return h('div', { class: 'sl-scroll', role: 'region', tabindex: 0 })
    case 'adaptiveStack':
      return h('div', 'sl-adaptive')
    case 'card':
    case 'overlay':
    case 'grid':
    case 'padding':
    case 'row':
    case 'column':
      return h('div', 'sl-' + kind)
    case 'lazyList':
    case 'windowedList':
    case 'section':
      return h('section', 'sl-form-section', h('h2'), h('div', 'sl-form-body'))
    case 'list':
      return h('div', 'sl-form-list')
    case 'text':
      return h('p', 'sl-text')
    case 'heading':
      return h('h1', 'sl-heading')
    case 'button':
    case 'navigationLink': {
      const button = h('button', kind === 'button' ? 'sl-button' : 'sl-link')
      button.type = 'button'
      return button
    }
    case 'field':
    case 'textEditor': {
      const input =
        kind === 'field'
          ? h('input', { class: 'sl-field', type: 'text', autocomplete: 'off' })
          : h('textarea', { class: 'sl-field sl-editor', rows: 4 })
      return input
    }
    case 'picker':
      return h('label', 'sl-picker', h('span'), h('select'))
    case 'toggle':
      return h('label', 'sl-toggle', h('input', { type: 'checkbox' }), h('span'))
    case 'switch':
      return h('label', 'sl-switch', h('span'), h('input', { type: 'checkbox', role: 'switch' }))
    case 'labeled':
    case 'progress':
    case 'stepper':
    case 'slider':
      return valueElement(kind)
    default:
      if (!extensions) unsupportedView(kind)
      return extensions.create(kind)
  }
}

// The mounted control is also its listener. All instances share handleEvent
// and a recycled control always reads its current binding.
class MountedControl<M> implements EventListenerObject {
  declare disabled?: boolean
  on?: M
  text?: string
  selected?: boolean
  submit?: M | null
  value?: string
  options?: Mounted<M>['options']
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
    switch (kind) {
      case 'iconButton':
      case 'destination':
      case 'actionRow':
      case 'contentButton':
      case 'button':
      case 'navigationLink':
        return sink({ action: on! })
      case 'stepper': {
        const button = event.target
        if (button instanceof HTMLButtonElement && !button.disabled) sink({ input: [on!, button.value] })
        return
      }
      case 'field':
      case 'formField':
      case 'textEditor': {
        const field = event.currentTarget as TextControl
        if (field.disabled || composing.has(field)) return
        if (event.type === 'keydown') {
          const key = event as KeyboardEvent
          if (this.kind === 'formField' && key.key === 'Escape')
            clearOnEscape(field as HTMLInputElement, key)
          if (key.key === 'Enter' && !key.isComposing && key.keyCode !== 229 && this.submit != null) {
            key.preventDefault()
            sink({ action: this.submit })
          }
          return
        }
        if (field.readOnly || (event as InputEvent).isComposing) return
        if (this.kind === 'formField') syncClear(field as HTMLInputElement)
        const value = field.value
        if (value !== this.value) {
          // The final native input and the IME fallback can arrive in either
          // order. The next model replaces this value even on rejection.
          this.value = value
          nativeEdit(el)
          sink({ input: [on!, value] })
        }
        return
      }
      case 'slider':
        syncSlider(event.currentTarget as HTMLInputElement)
        break
      case 'switch':
      case 'checkRow':
      case 'switchRow':
      case 'toggle':
        nativeEdit(el)
        sink({ toggle: [on!, (event.currentTarget as HTMLInputElement).checked] })
        return
    }
    const input = event.currentTarget as TextControl | HTMLSelectElement
    nativeEdit(el)
    sink({ input: [on!, input.value] })
  }
}

function mountNode<M>(
  kind: Mounted<M>['kind'],
  key: string | undefined,
  sink: Sink<M>,
  host: ViewHost<M>,
): Mounted<M> {
  if (kind === 'searchField') {
    const search = pageSearch<M>(
      event => {
        if ('input' in event) nativeEdit(search.el)
        sink(event)
      },
      host.options?.clearSearchLabel ?? 'Очистить поиск',
      'inline',
      host.options?.icons,
    )
    if (key !== undefined) search.el.setAttribute('data-key', key)
    return { kind, key, el: search.el, search }
  }
  const { extensions } = host
  const el = create(kind, extensions)
  if (key !== undefined) el.setAttribute('data-key', key)
  switch (kind) {
    case 'iconButton':
    case 'destination':
    case 'actionRow':
    case 'contentButton':
    case 'button':
    case 'navigationLink':
    case 'stepper': {
      const control = new MountedControl(kind, key, el, sink)
      el.addEventListener('click', control)
      return control
    }
    case 'field':
    case 'formField':
    case 'textEditor': {
      const control = new MountedControl(kind, key, el, sink)
      const input = kind === 'formField' ? (control.input = el.querySelector('input')!) : el
      input.addEventListener('compositionstart', beginComposition)
      input.addEventListener('compositionend', endComposition)
      if (kind !== 'textEditor') input.addEventListener('keydown', control)
      input.addEventListener('input', control)
      return control
    }
    case 'switch':
    case 'checkRow':
    case 'switchRow':
    case 'picker':
    case 'toggle':
    case 'slider':
    case 'datePicker': {
      const control = new MountedControl(kind, key, el, sink)
      const input = (
        kind === 'datePicker'
          ? el.querySelector('input')
          : kind === 'toggle'
            ? el.firstElementChild
            : el.lastElementChild
      ) as HTMLInputElement | HTMLSelectElement
      control.input = input
      input.addEventListener(kind === 'slider' || kind === 'datePicker' ? 'input' : 'change', control)
      return control
    }
    case 'radioGroup':
    case 'filterChips':
    case 'emptyState':
    case 'notice':
    case 'pageControl':
    case 'segmented':
    case 'disclosure':
    case 'colorWell':
    case 'colorPicker': {
      const node = { kind, key, el }
      extensions!.bind(node, sink)
      return node
    }
    default:
      return { kind, key, el, text: undefined }
  }
}

function bindExtended<M>(node: Mounted<M>, sink: Sink<M>) {
  const { kind, el } = node
  switch (kind) {
    case 'filterChips':
      node.chips = bindChips<M>(el, (on, value) => sink({ toggle: [on, value] }))
      break
    case 'emptyState':
    case 'notice': {
      const button = el.lastElementChild as HTMLButtonElement
      button.onclick = () => {
        if (!button.hidden && !button.disabled) sink({ action: node.on! })
      }
      break
    }
    case 'pageControl': {
      const input = el.lastElementChild as HTMLInputElement
      input.oninput = () => {
        if (input.disabled) return
        syncPages(input)
        nativeEdit(el)
        sink({ input: [node.on!, input.value] })
      }
      break
    }
    case 'radioGroup':
    case 'segmented':
      bindSegments(el, value => sink({ input: [node.on!, value] }))
      break
    case 'disclosure': {
      const header = el.firstElementChild as HTMLButtonElement
      header.onclick = () => {
        if (!node.disabled) sink({ toggle: [node.on!, !node.selected] })
      }
      break
    }
    case 'colorWell': {
      const well = el as HTMLInputElement
      well.oninput = () => {
        if (well.disabled || !well.isConnected || well.value === node.value) return
        nativeEdit(el)
        well.removeAttribute('data-sl-empty')
        node.value = well.value
        sink({ input: [node.on!, well.value] })
      }
      break
    }
    case 'colorPicker': {
      const swatch = el.children[1] as HTMLInputElement
      const hex = el.lastElementChild as HTMLInputElement
      const accept = (value: string) => {
        if (node.disabled) return
        nativeEdit(el)
        sink({ input: [node.on!, value] })
      }
      swatch.oninput = () => accept(swatch.value)
      hex.oninput = () => {
        if (/^#?[a-f\d]{6}$/i.test(hex.value)) {
          hex.removeAttribute('aria-invalid')
          accept('#' + hex.value.slice(-6).toLowerCase())
        } else hex.setAttribute('aria-invalid', 'true')
      }
      hex.onblur = () => {
        hex.value = node.value!
        hex.removeAttribute('aria-invalid')
      }
      hex.onkeydown = e => {
        if (e.key !== 'Escape' && e.key !== 'Enter') return
        e.preventDefault()
        e.stopPropagation()
        hex.blur()
      }
      break
    }
  }
}

function patchChildren<M>(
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

function patch<M>(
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
    case 'labeled':
    case 'progress':
    case 'stepper':
    case 'slider':
      patchValue(el, view, disabled, host.options?.icons)
      break
    case 'spacer':
      break
    case 'searchField':
      node.search!.update(view, disabled)
      break
    case 'divider':
      if (node.value !== view.axis) el.setAttribute('aria-orientation', (node.value = view.axis))
      break
    case 'scroll': {
      if (node.value !== view.axis) el.dataset.slAxis = node.value = view.axis
      if (node.text !== view.label) el.setAttribute('aria-label', (node.text = view.label))
      // The subtree can still be detached at first render. closest() would
      // resolve the wrong scroller for a nested list until the second frame.
      const outer = host.scrollRoot
      if (view.axis === 'vertical') host.scrollRoot = el
      try {
        patchChildren(el, node, view.children, sink, host)
      } finally {
        host.scrollRoot = outer
      }
      break
    }
    case 'padding':
      patchInsets(el, view.insets)
      patchChildren(el, node, [view.body], sink, host)
      break
    case 'overlay': {
      patchAnchor(el, view.anchor)
      patchChildren(el, node, view.layer ? [view.body, view.layer] : [view.body], sink, host)
      // A full-width image has only the intrinsic width of its alt text.
      // A mesh has none. Carry the base's fill request through fit-content,
      // including when the model removes or replaces the floating layer.
      const first = node.children![0]
      const width = first.el.style.width
      el.toggleAttribute(
        'data-sl-fill-base',
        width === '100%' || (!width && (first.kind === 'image' || first.kind === 'meshGradient')),
      )
      break
    }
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
    case 'zStack':
    case 'card':
    case 'adaptiveStack':
    case 'grid':
    case 'section':
    case 'list':
    case 'column':
    case 'row': {
      if (view.kind === 'grid') patchGrid(el, view.minCellWidth)
      if (view.kind === 'adaptiveStack') patchBreakpoint(el, view.breakpoint)
      if (view.kind === 'zStack') patchAnchor(el, view.anchor)
      const section = view.kind === 'section'
      let parent = el
      if (section) {
        if (
          (view.headerAction || view.headerStyle || view.supertitle || view.subtitle || view.footer) &&
          !node.section
        )
          node.section = host.extensions?.bindSection?.(el, sink)
        if (node.section) parent = node.section(view, disabled)
        else {
          if (node.text !== (view.title ?? ''))
            el.firstElementChild!.textContent = node.text = view.title ?? ''
          parent = el.lastElementChild as HTMLElement
        }
      }
      if (section && host.windowed && view.rowHeight !== undefined)
        host.windowed(parent, view.children, view.rowHeight, disabled, view.measureRows)
      else
        patchChildren(
          parent,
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
    case 'navigationLink':
    case 'button':
    case 'text':
    case 'heading':
      if (view.kind === 'button' && node.selected !== view.pressed) {
        if (view.pressed === undefined) el.removeAttribute('aria-pressed')
        else el.setAttribute('aria-pressed', String(view.pressed))
        node.selected = view.pressed
      }
      if (view.kind === 'navigationLink' && node.selected !== view.selected) {
        if (view.selected) el.setAttribute('aria-current', 'page')
        else if (node.selected) el.removeAttribute('aria-current')
        node.selected = view.selected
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
    case 'field':
    case 'textEditor': {
      const field = el as TextControl
      if (node.text !== view.label) {
        field.placeholder = node.text = view.label
        field.setAttribute('aria-label', view.label)
      }
      node.submit = view.kind === 'field' ? view.submit : undefined
      node.value = view.value
      // Native editing can change a control even if the model rejected its event.
      if (!composing.has(field) && field.value !== view.value) field.value = view.value
      break
    }
    case 'picker': {
      const picker = node.input as HTMLSelectElement
      if (node.text !== view.label) {
        el.firstElementChild!.textContent = node.text = view.label
        picker.setAttribute('aria-label', view.label)
      }
      // Keep a primitive snapshot. A JS client may mutate its array in place.
      const old = node.options
      if (
        !old ||
        old.length !== view.options.length ||
        view.options.some(([value, title], i) => old[i].value !== value || old[i].title !== title)
      ) {
        const byValue = new Map(old?.map(option => [option.value, option.el]))
        const keys = new Set<string>()
        const options = view.options.map(([value, title]) => {
          if (keys.has(value)) throw new Error('Duplicate picker value: ' + value)
          keys.add(value)
          const el = byValue.get(value) ?? h('option', { value })
          label(el, title)
          return { value, title, el }
        })
        reconcileChildren(
          picker,
          options.map(option => option.el),
        )
        node.options = options
      }
      if (picker.value !== view.value) picker.value = view.value
      break
    }
    case 'switch':
    case 'toggle': {
      const setting = view.kind === 'switch'
      const box = node.input as HTMLInputElement
      if (box.checked !== view.checked) box.checked = view.checked
      if (node.text !== view.label) {
        const caption = setting ? el.firstElementChild : el.lastElementChild
        caption!.textContent = node.text = view.label
      }
      break
    }
    default:
      // An extended node can only have been created by this same host.
      host.extensions!.patch(node, view, sink, host)
  }
  if (retained) {
    node.wasRetained = true
    applied.set(el, view)
  }
  return node
}

// Allocated only when a full view actually mounts a document editor.
class Editors extends Map<HTMLElement, EditorHandle> {
  command(command: EditorCommand, anchor: HTMLButtonElement) {
    const active = document.activeElement
    let current: EditorHandle | undefined
    for (const [el, editor] of this) {
      current ??= editor
      if (el.contains(active)) {
        current = editor
        break
      }
    }
    if (!current) return false
    current.command(command, anchor)
    return true
  }

  prune(target?: HTMLElement) {
    for (const [el, editor] of this) {
      if (!target?.contains(el)) {
        editor.dispose()
        this.delete(el)
      }
    }
  }
}

function patchExtended<M>(node: Mounted<M>, view: ExtendedView<M>, sink: Sink<M>, host: ViewHost<M>) {
  const el = node.el
  switch (view.kind) {
    case 'colorPanel': {
      const update = (node.colorPanel ??= bindColorPanel<M>(el, event => {
        if ('input' in event) nativeEdit(el)
        sink(event)
      }))
      update(view, !!node.disabled)
      break
    }
    case 'calendar': {
      const update = (node.calendar ??= bindCalendar<M>(el, (on, value) => {
        nativeEdit(el)
        sink({ input: [on, value] })
      }))
      update(view, !!node.disabled)
      break
    }
    case 'accessoryBar': {
      const update = (node.accessoryBar ??= bindAccessoryBar<M>(
        el,
        event => {
          if ('input' in event) nativeEdit(el)
          sink(event)
        },
        host.options?.clearSearchLabel ?? 'Очистить поиск',
        host.options?.icons,
      ))
      update(view, !!node.disabled)
      break
    }
    case 'bottomToolbar': {
      if (node.text !== view.label) el.setAttribute('aria-label', (node.text = view.label))
      // Always patch all three slots, including empty ones. A sibling
      // entering or leaving must not replace an active search or its IME.
      patchChildren(
        el,
        node,
        [
          { kind: 'row', children: view.leading ?? [] },
          { kind: 'row', children: view.center ?? [] },
          { kind: 'row', children: view.trailing ?? [] },
        ],
        sink,
        host,
      )
      break
    }
    case 'glass':
      patchChildren(patchGlass(el, view.material), node, [view.body], sink, host)
      break
    case 'contentButton': {
      patchContentButton(el, view)
      const old = (node.slots ??= {})
      for (const [i, key] of slots.entries()) {
        const container = el.firstElementChild!.children[i] as HTMLElement
        const value = view[key]
        if (container.hidden !== !value) container.hidden = !value
        if (value) {
          const child = (old[key] = patch(value, sink, old[key], host, node.disabled))
          if (child.el.parentElement !== container) container.replaceChildren(child.el)
        } else if (old[key]) {
          container.replaceChildren()
          delete old[key]
        }
      }
      break
    }

    case 'richText': {
      const update = (node.rich ??= bindRichText<M>(el, action => sink({ action })))
      const end = update(view, node.disabled)
      if (end && view.trailing) patchChildren(end, node, [view.trailing], sink, host)
      else node.children = undefined
      break
    }
    case 'growingEditor':
      ;(node.growing ??= bindGrowingEditor<M>(el, sink, nativeEdit))(view, node.disabled)
      break
    case 'refreshable': {
      const group = (node.refresh ??= bindRefresh<M>(el, action => sink({ action }), host.options?.icons))
      group.update(view.item, view.refreshing, node.disabled)
      patchChildren(group.content, node, [view.body], sink, host)
      break
    }
    case 'editMenu':
      if (!node.editMenu) {
        node.editMenu = bindEditMenu(el, action => sink({ action }), host.options?.icons)
        ;(host.cleanups ??= new Map()).set(el, node.editMenu.dispose)
      }
      node.editMenu.update(view, !!node.disabled)
      break
    case 'quickAction':
    case 'actionButton':
    case 'snackbar': {
      const update = (node.actionButton ??= bindActionButton<M>(
        el,
        action => sink({ action }),
        host.options?.icons,
      ))
      update(view.item, node.disabled, view.kind === 'snackbar' ? view.message : undefined)
      break
    }
    case 'actions': {
      const group = (node.actions ??= bindActions<M>(
        el,
        sink,
        (target, send) =>
          createViewHost(
            target,
            send,
            {
              images: host.images,
              icons: host.options?.icons,
              editor: host.options?.editor,
              scrollRoot: target,
            },
            host.extensions,
          ),
        host.options?.icons,
      ))
      patchChildren(group.content, node, [view.body], sink, host)
      group.update(view, !!node.children![0].disabled)
      break
    }
    case 'indexedList': {
      if (!node.indexBar) {
        node.indexBar = bindSectionIndex(el, (cells, index) => host.jump?.(cells, index))
        ;(host.cleanups ??= new Map()).set(el, node.indexBar.dispose)
      }
      const bar = node.indexBar
      bar.update(view, !!node.disabled)
      const outer = host.scrollRoot
      host.scrollRoot = bar.scroll
      try {
        patchChildren(bar.scroll, node, [view.body], sink, host)
      } finally {
        host.scrollRoot = outer
      }
      break
    }
    case 'sidebarRow': {
      const update = (node.sidebar ??= bindSidebarRow<M>(el, sink))
      update(view, !!node.disabled, host.options?.icons)
      break
    }
    case 'actionRow':
    case 'checkRow':
    case 'switchRow':
    case 'infoRow':
      patchListRow(el, view, host.options?.icons)
      break
    case 'formField': {
      const input = node.input as HTMLInputElement
      const previousType = input.type
      patchFormField(input, view, node.disabled, composing)
      if (previousType !== input.type || input.readOnly || input.disabled) composing.delete(input)
      node.submit = view.submit
      node.value = view.value
      if (!composing.has(input) && input.value !== view.value) input.value = view.value
      syncClear(input)
      break
    }
    case 'avatar':
    case 'image':
      patchPicture(el, view, host.images)
      break
    case 'meshGradient': {
      const height = Math.min(4096, Math.max(1, view.height)) + 'px'
      if (el.style.height !== height) el.style.height = height
      const colors = view.colors.map(colorHex)
      const palette = colors.join('')
      if (el.dataset.colors !== palette) {
        colors.forEach((value, i) => el.style.setProperty('--sl-mesh-' + i, value))
        el.dataset.colors = palette
      }
      el.toggleAttribute('data-animated', view.animated)
      break
    }
    case 'documentEditor': {
      if (!host.options) throw new TypeError('Document editors require createView or a scene')
      if (!host.options.editor)
        throw new TypeError('Enable document editing with mountRecords() or editor: documentEditor()')
      const editors = (host.editors ??= new Editors())
      let handle = editors.get(el)
      if (!handle) {
        handle = host.options.editor(el, value => sink({ input: [node.on!, value] }))
        editors.set(el, handle)
      }
      handle.update(node.disabled ? { ...view, autofocus: false, readOnly: true } : view)
      break
    }
    case 'menu':
      ;(node.menu ??= bindMenu(el as HTMLButtonElement, action => sink({ action }), host.options?.icons))(
        view,
        node.disabled,
      )
      break
    case 'filterChips':
      node.chips!(view.items, node.disabled)
      patchControl(el, view)
      break
    case 'emptyState':
    case 'notice':
      node.on = view.action?.[1]
      patchControl(el, view, node.disabled, host.options?.icons)
      break
    case 'radioGroup':
    case 'icon':
    case 'iconButton':
    case 'label':
    case 'badge':
    case 'pageControl':
    case 'activityIndicator':
    case 'datePicker':
    case 'copyableText':
    case 'code':
    case 'segmented':
    case 'destination':
      patchControl(el, view, node.disabled, host.options?.icons)
      break
    case 'disclosure': {
      const button = el.firstElementChild as HTMLButtonElement
      if (button.disabled !== !!node.disabled) button.disabled = !!node.disabled
      const panel = el.lastElementChild as HTMLElement
      if (node.text !== view.label || node.value !== view.sidebarDetail) {
        patchDisclosureLabel(button, view.label, view.sidebarDetail)
        node.text = view.label
        node.value = view.sidebarDetail
      }
      if (node.selected !== view.expanded) {
        if (!view.expanded && panel.contains(document.activeElement)) button.focus({ preventScroll: true })
        button.setAttribute('aria-expanded', String(view.expanded))
        panel.inert = !view.expanded
        if (view.expanded) panel.removeAttribute('aria-hidden')
        else panel.setAttribute('aria-hidden', 'true')
        node.selected = view.expanded
      }
      patchChildren(
        panel.firstElementChild!.firstElementChild as HTMLElement,
        node,
        view.children,
        sink,
        host,
      )
      break
    }
    case 'transition': {
      const play = node.value !== undefined && node.value !== view.value
      patchChildren(el, node, [view.body], sink, host)
      if (play) reveal(el, view.effect)
      node.value = view.value
      break
    }
    case 'colorWell': {
      const well = el as HTMLInputElement
      if (node.text !== view.label) well.setAttribute('aria-label', (node.text = view.label))
      const rgb = view.value == null ? undefined : colorHex(view.value)
      well.toggleAttribute('data-sl-empty', rgb === undefined)
      if (well.value !== (rgb ?? '#000000')) well.value = rgb ?? '#000000'
      node.value = rgb
      break
    }
    case 'colorPicker': {
      const swatch = el.children[1] as HTMLInputElement
      const hex = el.lastElementChild as HTMLInputElement
      if (swatch.disabled !== !!node.disabled) swatch.disabled = hex.disabled = !!node.disabled
      const changed = node.text !== view.label
      if (changed) {
        el.firstElementChild!.textContent = node.text = view.label
        el.setAttribute('aria-label', view.label)
        swatch.setAttribute('aria-label', view.label)
        hex.setAttribute('aria-label', view.label + ' · HEX')
      }
      const value = colorHex(view.value)
      if (swatch.value !== value) swatch.value = value
      // An incomplete edit stays local until all six digits are present.
      if (changed || node.value !== value || !hex.hasAttribute('aria-invalid')) {
        if (hex.value !== value) hex.value = value
        hex.removeAttribute('aria-invalid')
      }
      node.value = value
      break
    }
  }
}

type ViewOptions = {
  icons?: IconAssets
  scrollRoot?: HTMLElement
  clearSearchLabel?: string
  editor?: EditorFactory
  images?: ImageAssets
  /** Rebind unstyled buttons that leave a fixed-height window during filtering. */
  recycleRowButtons?: boolean
}

/** A retained tree. A new frame updates text and event handlers in place.
 * Identity is local to a parent, as in a keyed ForEach. */
export function createView<M>(target: HTMLElement, sink: Sink<M>, options: ViewOptions = {}) {
  return createViewHost(target, sink, options, extendedControls)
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
/** For simple, button-driven views. Use createView or mountScene for bindings. */
export function render<M>(view: View<M>, dispatch: (msg: M) => void): HTMLElement {
  return patch(view, actions(dispatch), undefined, { extensions: extendedControls }).el
}
export function mount<M>(target: HTMLElement, source: ModuleSource, initial: M) {
  return mountView(target, source, initial, extendedControls)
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

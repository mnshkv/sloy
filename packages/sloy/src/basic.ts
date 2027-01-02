import { h } from './dom.js'
import {
  beginComposition,
  cancelComposition,
  composing,
  endComposition,
  type TextControl,
} from './text-composition.js'
import { pageSearch } from './search.js'
import { reconcileChildren } from './reconcile.js'
import { patchValue, syncSlider, valueElement } from './controls.js'
import { patchAnchor, patchBreakpoint, patchGrid, patchInsets } from './layout-patches.js'
import { layoutBinding } from './layout.js'
import { registerLayoutBinding } from './style.js'
import {
  label,
  nativeEdit,
  patchChildren,
  unsupportedView,
  type Extensions,
  type Mounted,
  type NodeView,
  type Sink,
  type ViewHost,
} from './view.js'
import { BASIC_KINDS } from './kinds.js'

function createBasic(kind: NodeView<never>['kind'] | 'windowedList'): HTMLElement {
  switch (kind) {
    case 'zStack':
      return h('div', 'sl-zstack')
    case 'scroll':
      return h('div', { class: 'sl-scroll', role: 'region', tabindex: 0 })
    case 'adaptiveStack':
      return h('div', 'sl-adaptive')
    case 'overlay':
    case 'grid':
    case 'padding':
      return h('div', 'sl-' + kind)
    case 'section':
    case 'windowedList':
      return h('section', 'sl-form-section', h('h2'), h('div', 'sl-form-body'))
    case 'navigationLink': {
      const button = h('button', 'sl-link')
      button.type = 'button'
      return button
    }
    case 'textEditor':
      return h('textarea', { class: 'sl-field sl-editor', rows: 4 })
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
      return unsupportedView(kind)
  }
}

class BasicControl<M> implements EventListenerObject {
  declare disabled?: boolean
  on?: M
  submit?: M | null
  value?: string
  selected?: boolean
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
      case 'navigationLink':
        return sink({ action: on! })
      case 'stepper': {
        const button = event.target
        if (button instanceof HTMLButtonElement && !button.disabled) sink({ input: [on!, button.value] })
        return
      }
      case 'textEditor': {
        const field = event.currentTarget as TextControl
        if (field.disabled || composing(field)) return
        if (field.readOnly || (event as InputEvent).isComposing) return
        const value = field.value
        if (value !== this.value) {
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

function mountBasic<M>(
  kind: Mounted<M>['kind'],
  key: string | undefined,
  sink: Sink<M>,
  host: ViewHost<M>,
): Mounted<M> | undefined {
  if (!BASIC_KINDS.has(kind)) return undefined
  if (kind === 'searchField') {
    const search = pageSearch<M>(
      event => {
        if ('input' in event) nativeEdit((search as ReturnType<typeof pageSearch<M>>).el)
        sink(event)
      },
      host.options?.clearSearchLabel ?? 'Очистить поиск',
      'inline',
      host.options?.icons,
    )
    if (key !== undefined) search.el.setAttribute('data-key', key)
    return { kind, key, el: search.el, search }
  }
  const el = createBasic(kind)
  if (key !== undefined) el.setAttribute('data-key', key)
  switch (kind) {
    case 'navigationLink':
    case 'stepper': {
      const control = new BasicControl(kind, key, el, sink)
      el.addEventListener('click', control)
      return control
    }
    case 'textEditor': {
      const control = new BasicControl(kind, key, el, sink)
      const input = el as HTMLTextAreaElement
      input.addEventListener('compositionstart', beginComposition)
      input.addEventListener('compositionend', endComposition)
      input.addEventListener('input', control)
      return control
    }
    case 'picker':
    case 'switch':
    case 'toggle':
    case 'slider': {
      const control = new BasicControl(kind, key, el, sink)
      const input = (kind === 'toggle' ? el.firstElementChild : el.lastElementChild) as
        | HTMLInputElement
        | HTMLSelectElement
      control.input = input
      input.addEventListener(kind === 'slider' ? 'input' : 'change', control)
      return control
    }
    default:
      return { kind, key, el, text: undefined }
  }
}

function patchBasic<M>(node: Mounted<M>, view: NodeView<M>, sink: Sink<M>, host: ViewHost<M>) {
  const el = node.el
  switch (view.kind) {
    case 'labeled':
    case 'progress':
    case 'stepper':
    case 'slider':
      patchValue(el, view, !!node.disabled, host.options?.icons)
      break
    case 'searchField':
      node.search!.update(view, !!node.disabled)
      break
    case 'scroll': {
      if (node.value !== view.axis) el.dataset.slAxis = node.value = view.axis
      if (node.text !== view.label) el.setAttribute('aria-label', (node.text = view.label))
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
      const first = node.children![0]
      const width = first.el.style.width
      el.toggleAttribute(
        'data-sl-fill-base',
        width === '100%' || (!width && (first.kind === 'image' || first.kind === 'meshGradient')),
      )
      break
    }
    case 'zStack':
    case 'adaptiveStack':
    case 'grid': {
      if (view.kind === 'grid') patchGrid(el, view.minCellWidth)
      if (view.kind === 'adaptiveStack') patchBreakpoint(el, view.breakpoint)
      if (view.kind === 'zStack') patchAnchor(el, view.anchor)
      patchChildren(el, node, view.children, sink, host)
      break
    }
    case 'section': {
      const disabled = !!node.disabled
      let parent = el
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
      if (host.windowed && view.rowHeight !== undefined)
        host.windowed(parent, view.children, view.rowHeight, disabled, view.measureRows)
      else patchChildren(parent, node, view.children, sink, host)
      break
    }
    case 'navigationLink':
      if (node.selected !== view.selected) {
        if (view.selected) el.setAttribute('aria-current', 'page')
        else if (node.selected) el.removeAttribute('aria-current')
        node.selected = view.selected
      }
      if (node.text !== view.text) {
        const child = node.text && el.firstChild
        if (view.text && child && child.nodeType === 3 && !child.nextSibling) child.nodeValue = view.text
        else el.textContent = view.text
        node.text = view.text
      }
      break
    case 'textEditor': {
      const field = el as TextControl
      if (node.text !== view.label) {
        field.placeholder = node.text = view.label
        field.setAttribute('aria-label', view.label)
      }
      node.submit = undefined
      node.value = view.value
      if (field.disabled || field.readOnly) cancelComposition(field)
      if (!composing(field) && field.value !== view.value) field.value = view.value
      break
    }
    case 'picker': {
      const picker = node.input as HTMLSelectElement
      if (node.text !== view.label) {
        el.firstElementChild!.textContent = node.text = view.label
        picker.setAttribute('aria-label', view.label)
      }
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
  }
}

registerLayoutBinding(layoutBinding)

export const basicControls: Extensions = {
  owns: kind => BASIC_KINDS.has(kind),
  mount: mountBasic,
  patch: patchBasic,
  cancelReveals() {},
}

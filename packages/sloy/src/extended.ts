import { h } from './dom.js'
import {
  beginComposition,
  cancelComposition,
  composing,
  endComposition,
  type TextControl,
} from './text-composition.js'
import { colorHex } from './style.js'
import { bindAccessoryBar } from './accessory.js'
import { bindColorPanel } from './color-panel.js'
import { bindCalendar } from './calendar.js'
import type { EditorCommand, EditorHandle } from './editor-model.js'
import { bindSectionIndex } from './section-index.js'
import { patchPicture } from './picture.js'
import { bindMenu } from './action-menu.js'
import { bindEditMenu } from './edit-menu.js'
import { bindActionButton, bindActions } from './actions.js'
import { bindRefresh } from './refreshable.js'
import { bindGrowingEditor, growingElement } from './growing-editor.js'
import { glassElement, patchGlass } from './glass.js'
import { bindRichText, richElement } from './rich-text.js'
import { clearOnEscape, formFieldElement, patchFormField, syncClear } from './form-field.js'
import {
  bindSection,
  bindSidebarRow,
  patchDisclosureLabel,
  listRowElement,
  patchListRow,
  contentButtonElement,
  patchContentButton,
  slots,
} from './list-row.js'
import {
  bindSegments,
  bindChips,
  cancelReveals,
  controlElement,
  dateElement,
  patchControl,
  syncPages,
  reveal,
} from './controls-extended.js'
import {
  createViewHost,
  nativeEdit,
  patch,
  patchChildren,
  pictureElement,
  type ExtendedView,
  type Extensions,
  type Mounted,
  type NodeView,
  type Sink,
  type ViewHost,
} from './view.js'
import { BASIC_KINDS, CORE_KINDS } from './kinds.js'

// The full entry owns these imports. Keep this object out of default
// parameters so basic views and the standalone page entry can drop it.
function ownsExtended(kind: string) {
  return !CORE_KINDS.has(kind) && !BASIC_KINDS.has(kind)
}

class ExtendedControl<M> implements EventListenerObject {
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
      case 'iconButton':
      case 'destination':
      case 'actionRow':
      case 'contentButton':
        return sink({ action: on! })
      case 'formField': {
        const field = event.currentTarget as TextControl
        if (field.disabled || composing(field)) return
        if (event.type === 'keydown') {
          const key = event as KeyboardEvent
          if (key.key === 'Escape') clearOnEscape(field as HTMLInputElement, key)
          if (key.key === 'Enter' && !key.isComposing && key.keyCode !== 229 && this.submit != null) {
            key.preventDefault()
            sink({ action: this.submit })
          }
          return
        }
        if (field.readOnly || (event as InputEvent).isComposing) return
        syncClear(field as HTMLInputElement)
        const value = field.value
        if (value !== this.value) {
          this.value = value
          nativeEdit(el)
          sink({ input: [on!, value] })
        }
        return
      }
      case 'checkRow':
      case 'switchRow':
        nativeEdit(el)
        sink({ toggle: [on!, (event.currentTarget as HTMLInputElement).checked] })
        return
    }
    const input = event.currentTarget as TextControl | HTMLSelectElement
    nativeEdit(el)
    sink({ input: [on!, input.value] })
  }
}

function mountExtended<M>(
  kind: Mounted<M>['kind'],
  key: string | undefined,
  sink: Sink<M>,
  _host: ViewHost<M>,
): Mounted<M> | undefined {
  if (!ownsExtended(kind)) return undefined
  const el = createExtended(kind as ExtendedView<never>['kind'])
  if (key !== undefined) el.setAttribute('data-key', key)
  switch (kind) {
    case 'iconButton':
    case 'destination':
    case 'actionRow':
    case 'contentButton': {
      const control = new ExtendedControl(kind, key, el, sink)
      el.addEventListener('click', control)
      return control
    }
    case 'formField': {
      const control = new ExtendedControl(kind, key, el, sink)
      const input = (control.input = el.querySelector('input')!)
      input.addEventListener('compositionstart', beginComposition)
      input.addEventListener('compositionend', endComposition)
      input.addEventListener('keydown', control)
      input.addEventListener('input', control)
      return control
    }
    case 'checkRow':
    case 'switchRow':
    case 'datePicker': {
      const control = new ExtendedControl(kind, key, el, sink)
      const input = (
        kind === 'datePicker' ? el.querySelector('input') : el.lastElementChild
      ) as HTMLInputElement | HTMLSelectElement
      control.input = input
      input.addEventListener(kind === 'datePicker' ? 'input' : 'change', control)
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
      bindExtended(node, sink)
      return node
    }
    default:
      return { kind, key, el, text: undefined }
  }
}

function patchAny<M>(node: Mounted<M>, view: NodeView<M>, sink: Sink<M>, host: ViewHost<M>) {
  patchExtended(node, view as ExtendedView<M>, sink, host)
}

export const extendedControls: Extensions = {
  owns: ownsExtended,
  mount: mountExtended,
  patch: patchAny,
  cancelReveals,
  bindSection,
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
      patchFormField(input, view, node.disabled)
      if (previousType !== input.type || input.readOnly || input.disabled) cancelComposition(input)
      node.submit = view.submit
      node.value = view.value
      if (!composing(input) && input.value !== view.value) input.value = view.value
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


import { h } from './dom.js'
import { revealRect } from './viewport.js'
import type { View } from './view.js'

// Each page, split column and sheet owns its own input accessory. In
// particular the keyboard height isn't evidence of which page is editing.
const editors = new WeakMap<HTMLElement, HTMLElement>()
const refresh = new WeakMap<HTMLElement, () => void>()
const editable = [
  'input:not([type])',
  ...['text', 'search', 'email', 'url', 'tel', 'password', 'number'].map(t => 'input[type=' + t + ']'),
  'textarea',
  '[contenteditable=true]',
  '[contenteditable=plaintext-only]',
].join(',')
const scope = '.sl-page,.sl-sheet'

function belongs(root: HTMLElement, target: HTMLElement) {
  return (
    root.contains(target) &&
    target.closest(scope) === root &&
    !target.closest('[inert],[hidden],[readonly],[aria-readonly=true],:disabled')
  )
}

export function formNavigation(el: HTMLElement, sync: (first: boolean, last: boolean) => void) {
  function neighbors() {
    const panel = el.closest<HTMLElement>('.sl-keyboard-panel')
    const root = el.closest<HTMLElement>(scope)
    const field = panel ? editors.get(panel) : document.activeElement
    if (!root || !(field instanceof HTMLElement) || !belongs(root, field)) return []
    // Avoid forcing layout on the entire form for every keystroke. Usually
    // only the fields immediately next to the active one require a read.
    const fields = root.querySelectorAll<HTMLElement>(editable)
    const position = Array.prototype.indexOf.call(fields, field) as number
    const nearest = (step: number) => {
      for (let i = position + step; i >= 0 && i < fields.length; i += step) {
        const other = fields[i]
        if (
          !other.closest('.sl-keyboard-panel') &&
          belongs(root, other) &&
          other.getClientRects().length &&
          getComputedStyle(other).visibility !== 'hidden'
        )
          return other
      }
    }
    return position < 0 ? [] : [nearest(-1), nearest(1)]
  }
  function update() {
    const [previous, next] = neighbors()
    sync(!previous, !next)
  }
  refresh.set(el, update)
  return (direction: 0 | 1) => {
    // Resolve again at activation. An input may have disappeared or become
    // read-only after a validation pass, without a change of focus.
    neighbors()[direction]?.focus({ preventScroll: true })
  }
}

type Tree<M> = { update(view: View<M>): void; dispose(): void }

export function keyboardBar<M>(root: HTMLElement, mount: (panel: HTMLElement) => Tree<M>) {
  const panel = h('div', 'sl-keyboard-panel')
  panel.hidden = true
  const tree = mount(panel)
  const controller = new AbortController()
  const { signal } = controller
  let frame = 0
  const sync = () => {
    if (signal.aborted) return
    const target = document.activeElement
    const field =
      target instanceof HTMLElement && panel.contains(target)
        ? editors.get(panel)
        : target instanceof HTMLElement
          ? target.closest<HTMLElement>(editable)
          : null
    if (!field || !belongs(root, field)) {
      if (!panel.hidden) panel.hidden = true
      editors.delete(panel)
      return
    }
    const changed = panel.hidden || editors.get(panel) !== field
    if (changed) {
      editors.set(panel, field)
      panel.hidden = false
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (!field.isConnected || editors.get(panel) !== field) return
        // The wide toolbar keeps its search in the same DOM node above the scrollport.
        const search = field.closest('.sl-search[data-sl-toolbar-search]')
        if (search && getComputedStyle(search).position === 'absolute') return
        const scroll = field.closest<HTMLElement>('.sl-page-scroll,.sl-sheet-body')
        if (!scroll || scroll.scrollHeight <= scroll.clientHeight) return
        const rect = field.getBoundingClientRect()
        if (rect.height <= scroll.clientHeight) revealRect(scroll, rect)
      })
    }
    for (const form of panel.querySelectorAll<HTMLElement>('[data-accessory=form]')) refresh.get(form)?.()
  }
  root.addEventListener('focusin', sync, { signal })
  root.addEventListener('focusout', () => queueMicrotask(sync), { signal })
  return {
    panel,
    update(view: View<M>) {
      tree.update(view)
      sync()
    },
    dispose() {
      controller.abort()
      cancelAnimationFrame(frame)
      editors.delete(panel)
      tree.dispose()
      panel.remove()
    },
  }
}

import type { IconAssets } from './symbol.js'
import { h } from './dom.js'
import { bindActionButton, type ActionItem } from './actions.js'
import { closeSwipe, edge, panY } from './gestures.js'
import { activeScope, editingTarget } from './shortcuts.js'

// Never convert a scroll that reached the top halfway through a drag into
// a refresh. A nested scroll area and its containing page must both be at rest.
function atTop(target: Element) {
  for (let el: Element | null = target; el; el = el.parentElement) {
    if (el.scrollTop > 0) return false
    if (el.matches('.sl-page-scroll,.sl-page-overlay,.sl-sheet-body')) break
  }
  return true
}

const threshold = 72
/** Pulling only changes a local progress indicator. An accepted release and
 * the always-available button invoke the same current model action once. */
export function bindRefresh<M>(root: HTMLElement, send: (action: M) => void, icons?: IconAssets) {
  const button = h('button', { type: 'button', class: 'sl-action-button' })
  const progress = h('span', { class: 'sl-refresh-progress', 'aria-hidden': true })
  const head = h('div', 'sl-refresh-head', button, progress)
  const content = h('div', 'sl-refresh-content')
  root.append(head, content)
  let refreshing = false
  let id: string | undefined
  let origin: Element | undefined
  const updateButton = bindActionButton<M>(
    button,
    action => {
      if (!refreshing) send(action)
    },
    icons,
  )
  const clear = () => {
    origin = undefined
    head.removeAttribute('data-pulling')
    head.removeAttribute('data-ready')
    head.style.removeProperty('--sl-pull')
  }
  const eligible = () =>
    !!origin &&
    root.contains(origin) &&
    !refreshing &&
    !button.disabled &&
    activeScope(button) &&
    atTop(origin)
  panY(root, {
    direction: 'down',
    start(touch) {
      clear()
      const target = touch.target
      if (
        touch.clientX < edge ||
        !(target instanceof Element) ||
        target.closest('.sl-refreshable') !== root ||
        editingTarget(target) ||
        target.closest('.sl-action-tray,[role=slider],.sl-document-host')
      )
        return false
      origin = target
      if (eligible()) return true
      origin = undefined
      return false
    },
    abandon() {
      origin = undefined
    },
    claim() {
      if (!eligible()) return false
      closeSwipe()
      head.setAttribute('data-pulling', '')
      return true
    },
    move(distance) {
      if (!origin) return
      head.style.setProperty('--sl-pull', String(Math.max(0, Math.min(1, distance / threshold))))
      head.toggleAttribute('data-ready', distance >= threshold)
    },
    finish(distance, _, cancelled) {
      const accept = !cancelled && distance >= threshold && eligible()
      clear()
      if (accept) button.click()
    },
  })
  return {
    content,
    update(item: ActionItem<M>, busy: boolean, disabled = false) {
      if (item.id !== id || busy || disabled || item.disabled) clear()
      const changed = id === undefined || busy !== refreshing
      id = item.id
      refreshing = busy
      updateButton(item.symbol ? item : { ...item, symbol: { icon: 'refresh' } }, disabled)
      if (busy && progress.getAttribute('aria-label') !== item.label)
        progress.setAttribute('aria-label', item.label)
      if (!changed) return
      // Use aria-disabled while the operation is running so keyboard focus
      // stays on the trigger. The model can still disable it permanently.
      if (busy) button.setAttribute('aria-disabled', 'true')
      else button.removeAttribute('aria-disabled')
      root.setAttribute('aria-busy', String(busy))
      if (busy) {
        progress.setAttribute('role', 'progressbar')
        progress.removeAttribute('aria-hidden')
      } else {
        progress.setAttribute('aria-hidden', 'true')
        progress.removeAttribute('role')
        progress.removeAttribute('aria-label')
      }
    },
  }
}

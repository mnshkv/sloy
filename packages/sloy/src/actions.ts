import { h, keyId } from './dom.js'
import { checkAction, menuButton, presentationChanged, type MenuAction } from './action-menu.js'
import { bindActionSwipe } from './action-swipe.js'
import { closeSwipe, contextActions } from './gestures.js'
import { activeScope, editingTarget, runShortcut, shortcutText } from './shortcuts.js'
import { setSymbol, type IconAssets } from './symbol.js'
import { mountMenuPanel, type MenuPanel, type PanelMount } from './menu-panel.js'
import type { UiEvent } from './view.js'

export type SwipeEdge = 'leading' | 'trailing'
export type SwipeTint = 'neutral' | 'accent' | 'success' | 'warning'
export type ActionItem<M> = MenuAction<M> & {
  id: string
  swipe?: SwipeEdge
  swipeTint?: SwipeTint
}
export type ActionGroup<M> = { label: string; items: readonly ActionItem<M>[]; panel?: MenuPanel<M> }

/** Standalone actions and snackbar actions share one native button. Update the
 * event even if only the Rust payload changed, without moving focus or
 * announcing the same status on every render. */
export function bindActionButton<M>(el: HTMLElement, send: (action: M) => void, icons?: IconAssets) {
  const button =
    el instanceof HTMLButtonElement ? el : h('button', { type: 'button', class: 'sl-action-button' })
  const status = button === el ? undefined : h('span', { role: 'status', 'aria-atomic': 'true' })
  if (status) {
    status.id = 'sl-snackbar-' + keyId()
    button.setAttribute('aria-describedby', status.id)
    el.append(status, button)
  }
  const icon = h('span', { 'aria-hidden': 'true' })
  const label = h('span')
  button.append(icon, label)
  let item: ActionItem<M>
  const invoke = () => {
    if (button.disabled || !activeScope(button)) return
    closeSwipe()
    send(item.on)
  }
  button.onclick = invoke
  button.onkeydown = event => {
    if (item.shortcut) runShortcut(event, [item], invoke)
  }
  return (next: ActionItem<M>, disabled = false, message?: string) => {
    if (!item || presentationChanged(item, next)) {
      button.dataset.slAction = checkAction(next)
      if (label.textContent !== next.label) label.textContent = next.label
      setSymbol(icon, next.symbol ?? '', icons)
      button.toggleAttribute('data-destructive', !!next.destructive)
      if (next.selected === undefined) button.removeAttribute('aria-pressed')
      else button.setAttribute('aria-pressed', String(next.selected))
      if (next.shortcut) button.setAttribute('aria-keyshortcuts', shortcutText(next.shortcut).aria)
      else button.removeAttribute('aria-keyshortcuts')
    }
    item = next
    const blocked = disabled || !!item.disabled
    if (button.disabled !== blocked) button.disabled = blocked
    if (status && status.textContent !== message) status.textContent = message ?? ''
  }
}

/** The content and More button are siblings. Never put action buttons
 * inside a native button, label or editable element. */
export function bindActions<M>(
  row: HTMLElement,
  send: (event: UiEvent<M>) => void,
  mount: PanelMount<M>,
  icons?: IconAssets,
) {
  const content = h('div', 'sl-action-content')
  const more = h(
    'button',
    {
      class: 'sl-action-more',
      type: 'button',
      'aria-haspopup': 'menu',
      'aria-expanded': 'false',
    },
    h('span', { 'aria-hidden': true }, '•••'),
  )
  const front = h('div', 'sl-action-front', content, more)
  row.append(front)
  const menu = menuButton<M>(more, action => send({ action }), row, icons)
  let active: ReturnType<typeof mountMenuPanel<M>> | undefined
  let items: readonly ActionItem<M>[] = []
  let stopContext: (() => void) | undefined
  let stopSwipe: (() => void) | undefined
  const accepts = (target: EventTarget | null) =>
    !more.disabled &&
    target instanceof Element &&
    target.closest('.sl-actions') === row &&
    !target.closest('.sl-rich-run[role],a[href]') &&
    !editingTarget(target) &&
    !target.closest('.sl-action-tray')
  return {
    content,
    update(group: ActionGroup<M>, disabled: boolean) {
      const panel = group.panel
      const extra = panel && {
        interactive: !!panel.accessory,
        mount(dismiss: () => void) {
          const current = (active = mountMenuPanel(row, more, panel, mount, send, dismiss))
          return {
            el: current.el,
            dispose() {
              current.dispose()
              active = undefined
            },
          }
        },
      }
      const changed =
        menu.update(group.label, group.items, disabled, extra) ||
        items.some(
          (old, i) => old.swipe !== group.items[i].swipe || old.swipeTint !== group.items[i].swipeTint,
        )
      if (panel) active?.update(panel)
      items = group.items
      if (!changed) return
      stopSwipe?.()
      stopContext?.()
      stopSwipe = stopContext = undefined
      row.setAttribute('aria-label', group.label)
      more.setAttribute('aria-label', group.label)
      more.title = group.label
      more.hidden = !items.length && !extra?.interactive
      if (more.disabled) return
      stopContext = contextActions(front, menu.show, undefined, accepts)
      if (items.some(item => item.swipe && !item.disabled)) {
        stopSwipe = bindActionSwipe(row, front, more, () => items, accepts, menu.pick, menu.show, icons)
      }
    },
  }
}

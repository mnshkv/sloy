import { h } from './dom.js'
import { menuButton, type MenuAction } from './action-menu.js'
import { bindActionSwipe } from './action-swipe.js'
import { contextActions } from './gestures.js'
import { editingTarget } from './shortcuts.js'

export type SwipeEdge = 'leading' | 'trailing'
export type ActionItem<M> = MenuAction<M> & {
  id: string
  swipe?: SwipeEdge
}
export type ActionGroup<M> = { label: string; items: readonly ActionItem<M>[] }

/** The content and More button are siblings. Never put action buttons
 * inside a native button, label or editable element. */
export function bindActions<M>(row: HTMLElement, send: (action: M) => void) {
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
  const menu = menuButton(more, send, row)
  let items: readonly ActionItem<M>[] = []
  let stopContext: (() => void) | undefined
  let stopSwipe: (() => void) | undefined
  const accepts = (target: EventTarget | null) =>
    !more.disabled &&
    target instanceof Element &&
    target.closest('.sl-actions') === row &&
    !editingTarget(target) &&
    !target.closest('.sl-action-tray')
  return {
    content,
    update(group: ActionGroup<M>, disabled: boolean) {
      const changed =
        menu.update(group.label, group.items, disabled) ||
        items.some((old, i) => old.swipe !== group.items[i].swipe)
      items = group.items
      if (!changed) return
      stopSwipe?.()
      stopContext?.()
      stopSwipe = stopContext = undefined
      row.setAttribute('aria-label', group.label)
      more.setAttribute('aria-label', group.label)
      more.title = group.label
      more.hidden = !items.length
      if (more.disabled) return
      stopContext = contextActions(front, menu.show, undefined, accepts)
      if (items.some(item => item.swipe && !item.disabled)) {
        stopSwipe = bindActionSwipe(row, front, more, () => items, accepts, menu.pick, menu.show)
      }
    },
  }
}

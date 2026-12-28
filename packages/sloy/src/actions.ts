import { h } from './dom.js'
import { menuButton, presentationChanged, type MenuAction } from './action-menu.js'
import { bindActionSwipe } from './action-swipe.js'
import { closeSwipe, contextActions } from './gestures.js'
import {
  activeScope,
  checkShortcut,
  editingTarget,
  runShortcut,
  shortcutText,
  type Shortcut,
} from './shortcuts.js'

export type SwipeEdge = 'leading' | 'trailing'
export type ActionItem<M> = MenuAction<M> & {
  id: string
  swipe?: SwipeEdge
  shortcut?: Shortcut
}
export type ActionGroup<M> = { label: string; items: readonly ActionItem<M>[] }

function validate<M>({ label, items }: ActionGroup<M>) {
  if (!label.trim()) throw new TypeError('An action group requires a label')
  const ids = new Set<string>()
  for (const item of items) {
    if (!item.id.trim() || !item.label.trim()) throw new TypeError('An action requires an ID and a label')
    if (ids.has(item.id)) throw new TypeError('Duplicate action ID: ' + item.id)
    ids.add(item.id)
    if (item.shortcut) checkShortcut(item.shortcut)
  }
}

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
  const menu = menuButton(more, send)
  let items: readonly ActionItem<M>[] = []
  let stopContext: (() => void) | undefined
  let stopSwipe: (() => void) | undefined
  const accepts = (target: EventTarget | null) =>
    !more.disabled &&
    target instanceof Element &&
    target.closest('.sl-actions') === row &&
    !editingTarget(target) &&
    !target.closest('.sl-action-tray')
  const pick = (id: string) => {
    const item = items.find(item => item.id === id)
    if (!item || item.disabled || more.disabled || !activeScope(row)) return
    closeSwipe()
    send(item.on)
  }
  row.addEventListener('keydown', event => {
    if (!(event.target instanceof Element) || event.target.closest('.sl-actions') !== row) return
    if (!event.metaKey && !event.ctrlKey) return
    runShortcut(event, items, item => pick(item.id))
  })
  return {
    content,
    update(group: ActionGroup<M>, disabled: boolean) {
      const changed =
        !more.hasAttribute('title') ||
        more.title !== group.label ||
        items.length !== group.items.length ||
        items.some(
          (old, i) => old.swipe !== group.items[i].swipe || presentationChanged(old, group.items[i]),
        )
      if (changed) validate(group)
      const wasDisabled = more.disabled
      items = group.items
      menu.update(group.label, items, disabled)
      if (!changed && wasDisabled === more.disabled) return
      stopSwipe?.()
      stopContext?.()
      stopSwipe = stopContext = undefined
      row.setAttribute('aria-label', group.label)
      more.setAttribute('aria-label', group.label)
      more.title = group.label
      more.hidden = !items.length
      const keys = items.flatMap(item =>
        item.shortcut && !item.disabled ? [shortcutText(item.shortcut).aria] : [],
      )
      if (!more.disabled && keys.length) row.setAttribute('aria-keyshortcuts', keys.join(' '))
      else row.removeAttribute('aria-keyshortcuts')
      if (more.disabled) return
      stopContext = contextActions(front, menu.show, undefined, accepts)
      if (items.some(item => item.swipe && !item.disabled)) {
        stopSwipe = bindActionSwipe(row, front, more, () => items, accepts, pick, menu.show)
      }
    },
  }
}

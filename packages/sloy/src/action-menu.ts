import { h } from './dom.js'
import { visibleTrigger } from './back.js'
import { closeSwipe } from './gestures.js'
import { menu, type Anchor, type Surface } from './surfaces.js'
import { setSymbol, type IconAssets, type SymbolContent } from './symbol.js'
import { activeScope, checkShortcut, runShortcut, shortcutText, type Shortcut } from './shortcuts.js'

export type MenuAction<M> = {
  id?: string
  shortcut?: Shortcut
  label: string
  on: M
  symbol?: SymbolContent
  disabled?: boolean
  selected?: boolean
  destructive?: boolean
}
export type MenuView<M> = { kind: 'menu'; label: string; items: readonly MenuAction<M>[] }
type Panel = {
  interactive: boolean
  mount(dismiss: () => void): { el: HTMLElement; dispose(): void }
}

export function checkAction(item: MenuAction<unknown>) {
  if (!item.id?.trim() || !item.label.trim()) throw new TypeError('An action requires an ID and a label')
  if (item.shortcut) checkShortcut(item.shortcut)
  return item.id
}

function validate<M>(label: string, items: readonly MenuAction<M>[], contextual: boolean) {
  if (contextual && !label.trim()) throw new TypeError('An action group requires a label')
  let ids: Set<string> | undefined
  for (const item of items) {
    if (contextual || item.id !== undefined) {
      const id = checkAction(item)
      if (ids?.has(id)) throw new TypeError('Duplicate action ID: ' + id)
      ;(ids ??= new Set()).add(id)
    } else if (item.shortcut) checkShortcut(item.shortcut)
  }
}

/** Never compare the opaque event payload. A retained command can change its
 * binding while a menu or swipe tray is visible. */
export function presentationChanged<M>(old: MenuAction<M>, item: MenuAction<M>) {
  return (
    old.id !== item.id ||
    old.label !== item.label ||
    old.selected !== item.selected ||
    old.disabled !== item.disabled ||
    old.destructive !== item.destructive ||
    old.shortcut?.key !== item.shortcut?.key ||
    old.shortcut?.shift !== item.shortcut?.shift ||
    old.shortcut?.alt !== item.shortcut?.alt ||
    (old.symbol !== item.symbol &&
      (typeof old.symbol !== 'object' ||
        typeof item.symbol !== 'object' ||
        old.symbol.icon !== item.symbol.icon ||
        old.symbol.asset !== item.symbol.asset))
  )
}

/** The button and secondary input methods use the same modal lifetime. */
export function menuButton<M>(
  el: HTMLButtonElement,
  send: (action: M) => void,
  scope: HTMLElement = el,
  icons?: IconAssets,
) {
  let label: string | undefined
  let items: readonly MenuAction<M>[] = []
  let open: Surface | undefined
  let panel: Panel | undefined
  const invoke = (item: MenuAction<M>) => {
    if (item.disabled || el.disabled || !activeScope(el)) return
    closeSwipe()
    send(item.on)
  }
  const keydown = (event: KeyboardEvent) => {
    if (!event.metaKey && !event.ctrlKey) return
    if (
      scope !== el &&
      (!(event.target instanceof Element) || event.target.closest('.sl-actions') !== scope)
    )
      return
    runShortcut(event, items, invoke)
  }
  const show = (anchor: Anchor = el) => {
    if (label === undefined || open || !activeScope(el) || el.disabled) return
    const owner = new MutationObserver(() => {
      if (!visibleTrigger(el)) open?.close()
    })
    const choices = items.map((item, index) => {
      const icon = item.symbol ? h('span', { class: 'sl-menu-symbol', 'aria-hidden': true }) : undefined
      if (icon && item.symbol) setSymbol(icon, item.symbol, icons)
      return {
        icon,
        text: item.label,
        actionId: item.id,
        shortcut: item.shortcut,
        selected: item.selected,
        disabled: item.disabled,
        danger: item.destructive,
        action: () => {
          const current = items[index]
          if (current && current.id === item.id) invoke(current)
        },
      }
    })
    const extra = panel?.mount(() => open?.close())
    open = menu(
      extra ? scope : anchor,
      choices,
      label,
      () => {
        owner.disconnect()
        extra?.dispose()
        el.setAttribute('aria-expanded', 'false')
        open = undefined
      },
      extra?.el,
    )
    el.setAttribute('aria-expanded', 'true')
    owner.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['hidden', 'inert'],
    })
  }
  el.onclick = () => show()
  el.onkeydown = event => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    show()
    const choices = open?.el.querySelectorAll<HTMLButtonElement>('.sl-menu > button:enabled')
    if (choices?.length) choices[event.key === 'ArrowUp' ? choices.length - 1 : 0].focus()
  }
  return {
    show,
    pick(id: string) {
      const item = items.find(item => item.id === id)
      if (item) invoke(item)
    },
    update(title: string, next: readonly MenuAction<M>[], blocked: boolean, extra?: Panel) {
      const changed =
        label !== title ||
        panel?.interactive !== extra?.interactive ||
        items.length !== next.length ||
        items.some((old, i) => presentationChanged(old, next[i]))
      if (changed) validate(title, next, scope !== el)
      if (open && (changed || blocked)) open.close()
      items = next
      label = title
      panel = extra
      const disabled = blocked || (!panel?.interactive && !next.some(item => !item.disabled))
      if (!changed && el.disabled === disabled) return false
      if (el.disabled !== disabled) el.disabled = disabled
      const keys = items.flatMap(item =>
        item.shortcut && !item.disabled ? [shortcutText(item.shortcut).aria] : [],
      )
      if (!disabled && keys.length) scope.setAttribute('aria-keyshortcuts', keys.join(' '))
      else scope.removeAttribute('aria-keyshortcuts')
      // Even disabled local bindings mask the corresponding page command.
      if (items.some(item => item.shortcut)) scope.addEventListener('keydown', keydown)
      else scope.removeEventListener('keydown', keydown)
      return true
    },
  }
}

export function bindMenu<M>(el: HTMLButtonElement, send: (action: M) => void, icons?: IconAssets) {
  const button = menuButton(el, send, el, icons)
  return (next: MenuView<M>, blocked = false) => {
    if (el.textContent !== next.label) el.textContent = next.label
    button.update(next.label, next.items, blocked)
  }
}

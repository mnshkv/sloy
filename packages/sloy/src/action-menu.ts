import { h } from './dom.js'
import { visibleTrigger } from './back.js'
import { menu, type Anchor, type Surface } from './surfaces.js'
import { setSymbol, type SymbolContent } from './symbol.js'
import { activeScope, type Shortcut } from './shortcuts.js'

export type MenuAction<M> = {
  label: string
  on: M
  symbol?: SymbolContent
  disabled?: boolean
  selected?: boolean
  destructive?: boolean
}
export type MenuView<M> = { kind: 'menu'; label: string; items: readonly MenuAction<M>[] }
type Entry<M> = MenuAction<M> & { id?: string; shortcut?: Shortcut }

/** Never compare the opaque event payload. A retained command can change its
 * binding while a menu or swipe tray is visible. */
export function presentationChanged<M>(old: Entry<M>, item: Entry<M>) {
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
        old.symbol.icon !== item.symbol.icon))
  )
}

/** The button and secondary input methods use the same modal lifetime. */
export function menuButton<M>(el: HTMLButtonElement, send: (action: M) => void) {
  let label = ''
  let items: readonly Entry<M>[] = []
  let open: Surface | undefined
  const show = (anchor: Anchor = el) => {
    if (open || !activeScope(el) || el.disabled) return
    const owner = new MutationObserver(() => {
      if (!visibleTrigger(el)) open?.close()
    })
    const choices = items.map((item, index) => {
      const icon = item.symbol ? h('span', { class: 'sl-menu-symbol', 'aria-hidden': true }) : undefined
      if (icon && item.symbol) setSymbol(icon, item.symbol)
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
          if (activeScope(el) && !el.disabled && current && !current.disabled && current.id === item.id)
            send(current.on)
        },
      }
    })
    open = menu(anchor, choices, label, () => {
      owner.disconnect()
      el.setAttribute('aria-expanded', 'false')
      open = undefined
    })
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
    const choices = open?.el.querySelectorAll<HTMLButtonElement>('button:enabled')
    if (choices?.length) choices[event.key === 'ArrowUp' ? choices.length - 1 : 0].focus()
  }
  return {
    show,
    update(title: string, next: readonly Entry<M>[], blocked: boolean) {
      if (
        open &&
        (blocked ||
          label !== title ||
          items.length !== next.length ||
          items.some((old, i) => presentationChanged(old, next[i])))
      )
        open.close()
      items = next
      label = title
      const disabled = blocked || !next.some(item => !item.disabled)
      if (el.disabled !== disabled) el.disabled = disabled
    },
  }
}

export function bindMenu<M>(el: HTMLButtonElement, send: (action: M) => void) {
  const button = menuButton(el, send)
  return (next: MenuView<M>, blocked = false) => {
    if (el.textContent !== next.label) el.textContent = next.label
    button.update(next.label, next.items, blocked)
  }
}

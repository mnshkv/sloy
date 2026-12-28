import { h } from './dom.js'
import { visibleTrigger } from './back.js'
import { menu, type Surface } from './surfaces.js'
import { setSymbol, type SymbolContent } from './symbol.js'

export type MenuAction<M> = {
  label: string
  on: M
  symbol?: SymbolContent
  disabled?: boolean
  selected?: boolean
  destructive?: boolean
}
export type MenuView<M> = { kind: 'menu'; label: string; items: readonly MenuAction<M>[] }

/** An open menu is scoped to its visible trigger. Deliver the current action
 * even when a render only changed the payload, e.g. a selected record ID. */
export function bindMenu<M>(el: HTMLButtonElement, send: (action: M) => void) {
  let model: MenuView<M>
  let open: Surface | undefined
  const visible = () => visibleTrigger(el)
  const show = () => {
    if (open || !visible() || el.disabled) return
    const owner = new MutationObserver(() => {
      if (!visible()) open?.close()
    })
    const items = model.items.map((item, index) => {
      const icon = item.symbol ? h('span', { class: 'sl-menu-symbol', 'aria-hidden': true }) : undefined
      if (icon && item.symbol) setSymbol(icon, item.symbol)
      return {
        icon,
        text: item.label,
        selected: item.selected,
        disabled: item.disabled,
        danger: item.destructive,
        action: () => {
          const current = model.items[index]
          if (visible() && !el.disabled && current && !current.disabled) send(current.on)
        },
      }
    })
    open = menu(el, items, model.label, () => {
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
  el.onclick = show
  el.onkeydown = event => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    show()
    const items = open?.el.querySelectorAll<HTMLButtonElement>('button:enabled')
    if (items?.length) items[event.key === 'ArrowUp' ? items.length - 1 : 0].focus()
  }
  return (next: MenuView<M>, blocked = false) => {
    if (
      open &&
      (blocked ||
        model.label !== next.label ||
        model.items.length !== next.items.length ||
        model.items.some((old, i) => {
          const item = next.items[i]
          return (
            old.label !== item.label ||
            old.selected !== item.selected ||
            old.disabled !== item.disabled ||
            old.destructive !== item.destructive ||
            JSON.stringify(old.symbol) !== JSON.stringify(item.symbol)
          )
        }))
    )
      open.close()
    model = next
    if (el.textContent !== next.label) el.textContent = next.label
    const disabled = blocked || !next.items.some(item => !item.disabled)
    if (el.disabled !== disabled) el.disabled = disabled
  }
}

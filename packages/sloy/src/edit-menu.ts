import { menuButton } from './action-menu.js'
import type { ActionItem } from './actions.js'
import { h } from './dom.js'
import { shortcutText } from './shortcuts.js'
import type { IconAssets } from './symbol.js'

export type EditMenu<M> = { kind: 'editMenu'; label: string; items: readonly ActionItem<M>[] }

/** A strip of app commands, separate from the browser's text-editing UI.
 * A command has just one model binding even if it appears in both places. */
export function bindEditMenu<M>(el: HTMLElement, send: (action: M) => void, icons?: IconAssets) {
  const more = h('button', {
    type: 'button',
    class: 'sl-edit-more',
    'aria-haspopup': 'menu',
    'aria-expanded': 'false',
  })
  const bar = h('div', 'sl-edit-strip', more)
  el.append(bar)
  const menu = menuButton(more, send, el, icons, schedule)
  const buttons = new Map<string, HTMLButtonElement>()
  let count = 0,
    frame = 0,
    disposed = false
  function schedule() {
    if (!frame && !disposed)
      frame = requestAnimationFrame(() => {
        frame = 0
        fit()
      })
  }
  function fit() {
    if (!el.isConnected || !el.clientWidth || !count) return
    const focused = document.activeElement
    const direct = Array.from(buttons.values())
    for (const b of direct) b.hidden = false
    const open = more.getAttribute('aria-expanded') === 'true'
    more.hidden = !open && count === direct.length
    const width = el.getBoundingClientRect().width
    const full = bar.getBoundingClientRect().width
    // Compute the whole prefix from one read of intrinsic widths. Do not
    // drop the currently focused command just to create a truncated label.
    const clipped = full > width + 0.1
    if (clipped) {
      more.hidden = false
      let used = more.getBoundingClientRect().width + parseFloat(getComputedStyle(more).marginInlineStart)
      const widths = direct.map(b => b.getBoundingClientRect().width)
      for (const [index, b] of direct.entries()) {
        used += widths[index]
        if (used > width + 0.1) b.hidden = true
      }
    }
    el.toggleAttribute('data-sl-condensed', clipped)
    if (focused === more && more.hidden) direct.find(b => !b.disabled)?.focus({ preventScroll: true })
    else if (direct.some(b => b === focused && b.hidden)) more.focus({ preventScroll: true })
  }
  // Collapsing a button changes the observed strip. Never do that inside
  // a ResizeObserver delivery, even when the outer width is unchanged.
  const observer = new ResizeObserver(schedule)
  observer.observe(el)
  observer.observe(bar)
  return {
    dispose() {
      disposed = true
      observer.disconnect()
      cancelAnimationFrame(frame)
    },
    update({ label, items }: EditMenu<M>, blocked: boolean) {
      if (!menu.update(label, items, blocked)) return
      el.setAttribute('aria-label', label)
      more.setAttribute('aria-label', label)
      count = items.length
      bar.hidden = !count
      const previous = new Map(buttons)
      buttons.clear()
      let index = 0
      for (const item of items) {
        if (index === 3 || item.menuStyle?.path?.length || item.menuStyle?.section !== undefined) break
        const id = item.id
        const b = previous.get(id) ?? h('button', { type: 'button', 'data-sl-action': id })
        previous.delete(id)
        buttons.set(id, b)
        b.disabled = blocked || !!item.disabled
        if (item.shortcut) b.setAttribute('aria-keyshortcuts', shortcutText(item.shortcut).aria)
        else b.removeAttribute('aria-keyshortcuts')
        b.classList.toggle('sl-danger', !!item.destructive)
        if (b.textContent !== item.label) b.textContent = item.label
        if (item.selected === undefined) b.removeAttribute('aria-pressed')
        else b.setAttribute('aria-pressed', String(item.selected))
        b.onclick = () => {
          if (b.parentElement === bar && !b.hidden) menu.pick(id)
        }
        if (bar.children[index] !== b) bar.insertBefore(b, bar.children[index])
        index++
      }
      for (const b of previous.values()) b.remove()
      schedule()
    },
  }
}

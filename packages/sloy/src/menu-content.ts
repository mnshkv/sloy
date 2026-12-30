import { h, keyId, type Child } from './dom.js'
import { runShortcut, shortcutText, type Shortcut } from './shortcuts.js'

type MenuLabel = { text: string; icon?: Child; subtitle?: string }
export type MenuItem = MenuLabel & {
  actionId?: string
  shortcut?: Shortcut
  action: () => unknown
  selected?: boolean
  danger?: boolean
  hint?: string
  disabled?: boolean
  section?: string
  control?: boolean
  path?: readonly MenuLabel[]
  expanded?: boolean
}
type Branch = { name: string; trigger: HTMLButtonElement; menu: HTMLElement }
type Bounds = { x: number; y: number; left: number; right: number; top: number; bottom: number }

// Keep the submenu in its original keyboard and Back hierarchy. A manual
// popover lets its first level escape the dialog's scrolling clip, without
// adding a second focus trap. Smaller windows keep the inline disclosure.
function inline(menu: HTMLElement) {
  if (!menu.hasAttribute('popover')) return
  menu.removeAttribute('popover')
  menu.style.left = menu.style.top = menu.style.maxHeight = ''
}

function placeSubmenu(body: HTMLElement, { trigger, menu }: Branch, bounds: Bounds) {
  if (!menu.showPopover) return
  const width = parseFloat(getComputedStyle(body).getPropertyValue('--sl-submenu-width'))
  const { x, y, left, right, top, bottom } = bounds
  const after = x + body.offsetWidth - 8
  const before = x + 8 - width
  const fitsRight = after + width <= right - 10
  const fitsLeft = before >= left + 10
  const focus = document.activeElement
  if (width && (fitsRight || fitsLeft) && bottom - top >= 100) {
    if (!menu.hasAttribute('popover')) {
      menu.popover = 'manual'
      menu.showPopover()
    }
    menu.style.left = (fitsRight && (!fitsLeft || !body.matches(':dir(rtl)')) ? after : before) + 'px'
    menu.style.maxHeight = bottom - top - 20 + 'px'
    const start = y + trigger.offsetTop - body.parentElement!.scrollTop - 10
    menu.style.top = Math.max(top + 10, Math.min(start, bottom - menu.offsetHeight - 10)) + 'px'
  } else inline(menu)
  if (focus instanceof HTMLElement && menu.contains(focus) && focus !== document.activeElement)
    focus.focus({ preventScroll: true })
}

function label({ text, subtitle }: MenuLabel) {
  return h('span', 'sl-menu-text', text, subtitle && h('span', 'sl-menu-subtitle', subtitle))
}

/** Project consecutive action paths into nested menus. Only leaves carry a
 * model binding. Moving between levels never opens a second modal. */
export function menuContent(
  body: HTMLElement,
  items: readonly (MenuItem | false | null | undefined | 'line')[],
  close: () => void,
) {
  const parents = new Map<HTMLElement, Branch>()
  const branches: Branch[] = []
  const opened: Branch[] = []
  let bounds: Bounds | undefined
  function reveal(item: Element) {
    item.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
  }
  const place = (area?: Bounds) => {
    if (area) bounds = area
    if (bounds && opened.length) placeSubmenu(body, opened[0], bounds)
    // Resizing can clip the focused command without another key event.
    // Ordinary scrolling only repositions a flyout and must not snap back.
    const active = area && document.activeElement
    if (active && body.contains(active)) reveal(active)
  }
  const shortcuts: { shortcut: Shortcut; disabled?: boolean; entry: HTMLButtonElement }[] = []
  const choices = (level: HTMLElement) =>
    Array.from(level.querySelectorAll<HTMLButtonElement>('button:enabled')).filter(
      button => button.closest('[role=menu]') === level,
    )
  function focusItem(item?: HTMLButtonElement) {
    if (!item) return
    // WebKit can move focus without revealing an inline submenu in a
    // scrolling dialog. Reveal just the active item, including on Home/End.
    item.focus({ preventScroll: true })
    reveal(item)
  }
  function collapse(restore: boolean) {
    const branch = opened.pop()
    if (!branch) return false
    branch.trigger.setAttribute('aria-expanded', 'false')
    branch.menu.hidden = true
    inline(branch.menu)
    place()
    if (restore) focusItem(branch.trigger)
    return true
  }
  function open(branch: Branch, focus: boolean, restoring = false) {
    if (branch.trigger.disabled && !restoring) return
    if (branch.menu.hidden) {
      while (opened.length && !opened.at(-1)!.menu.contains(branch.trigger)) collapse(false)
      branch.menu.hidden = false
      branch.trigger.setAttribute('aria-expanded', 'true')
      opened.push(branch)
      place()
    }
    if (focus) focusItem(choices(branch.menu)[0])
  }
  function section(level: HTMLElement, name?: string) {
    if (name === undefined) return
    if (level.lastElementChild && !level.lastElementChild.matches('hr')) level.append(h('hr'))
    if (name) level.append(h('div', { class: 'sl-menu-section', role: 'presentation' }, name))
  }
  function addBranch(level: HTMLElement, part: MenuLabel) {
    const id = 'sl-submenu-' + keyId()
    const menu = h('div', { class: 'sl-submenu', role: 'menu', 'aria-label': part.text, id, hidden: true })
    const trigger = h(
      'button',
      {
        type: 'button',
        role: 'menuitem',
        'aria-label': part.text,
        'aria-description': part.subtitle || undefined,
        'aria-haspopup': 'menu',
        'aria-expanded': 'false',
        'aria-controls': id,
        disabled: true,
      },
      part.icon,
      label(part),
      h('span', { class: 'sl-menu-chevron', 'aria-hidden': true }),
    )
    const branch = { name: part.text, trigger, menu }
    parents.set(menu, branch)
    trigger.onclick = e => {
      if (!trigger.isConnected || trigger.disabled) return
      if (menu.hidden) open(branch, e.detail === 0)
      else {
        while (opened.length && opened.at(-1) !== branch) collapse(false)
        collapse(true)
      }
    }
    level.append(trigger, menu)
    return branch
  }
  for (const item of items) {
    if (!item) continue
    if (item === 'line') {
      branches.length = 0
      body.append(h('hr'))
      continue
    }
    let group = item.section
    const path = item.path ?? []
    let depth = 0
    while (depth < path.length && depth < branches.length && branches[depth].name === path[depth].text)
      depth++
    branches.length = depth
    let level = branches.at(-1)?.menu ?? body
    for (; depth < path.length; depth++) {
      section(level, group)
      group = undefined
      const branch = addBranch(level, path[depth])
      branches.push(branch)
      level = branch.menu
    }
    section(level, group)
    if (item.expanded && !opened.length) for (const branch of branches) open(branch, false, true)
    if (!item.disabled) for (const branch of branches) branch.trigger.disabled = false
    const keys = item.shortcut && shortcutText(item.shortcut)
    const entry = h(
      'button',
      {
        type: 'button',
        role: item.selected === undefined ? 'menuitem' : 'menuitemcheckbox',
        'aria-label': item.text,
        'aria-description': item.subtitle || undefined,
        'aria-keyshortcuts': keys?.aria ?? item.hint?.replace('⌘', 'Meta+'),
        'data-sl-action': item.actionId,
        'aria-checked': item.selected === undefined ? null : String(item.selected),
        class: item.danger ? 'sl-danger' : '',
        disabled: item.disabled,
        onclick: () => {
          if (!entry.isConnected || entry.disabled) return
          close()
          item.action()
        },
      },
      item.icon,
      label(item),
      !item.control && (keys || item.hint) && h('small', { dir: 'ltr' }, keys?.hint ?? item.hint),
      !item.control && item.selected && h('span', { class: 'sl-mark', 'aria-hidden': true }, '✓'),
    )
    if (item.shortcut) shortcuts.push({ shortcut: item.shortcut, disabled: item.disabled, entry })
    if (item.control) {
      let strip = level.lastElementChild
      if (!strip?.classList.contains('sl-menu-controls')) {
        strip = h('div', { class: 'sl-menu-controls', role: 'group' })
        level.append(strip)
      }
      strip.append(entry)
    } else {
      if (item.selected !== undefined) level.toggleAttribute('data-sl-selection', true)
      level.append(entry)
    }
  }
  function keydown(e: KeyboardEvent) {
    if (e.isComposing) return
    if (shortcuts.length) runShortcut(e, shortcuts, command => command.entry.click())
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return
    // Consecutive dismissals can make a native dialog's cancel event
    // non-cancelable. Handle the inner levels before the dialog sees Esc.
    if (e.key === 'Escape' && opened.length) {
      e.preventDefault()
      collapse(true)
      return
    }
    const target = document.activeElement as HTMLButtonElement
    const level = target?.closest<HTMLElement>('[role=menu]') ?? body
    const parent = parents.get(level)
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const forward = (e.key === 'ArrowRight') !== level.matches(':dir(rtl)')
      const child = target?.nextElementSibling as HTMLElement | null
      const branch = child && parents.get(child)
      const controls = target?.closest('.sl-menu-controls')
      if (forward && branch && branch.trigger === target) open(branch, true)
      else if (controls) {
        const buttons = Array.from(controls.querySelectorAll<HTMLButtonElement>('button:enabled'))
        focusItem(buttons[(buttons.indexOf(target) + (forward ? 1 : -1) + buttons.length) % buttons.length])
      } else if (!forward && (parent || (branch && !branch.menu.hidden))) {
        const group = branch && !branch.menu.hidden ? branch : parent
        while (opened.length && opened.at(-1) !== group) collapse(false)
        collapse(true)
      } else return
      e.preventDefault()
      return
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
    e.preventDefault()
    const enabled = choices(level)
    if (!enabled.length) return
    const current = enabled.indexOf(target)
    const n =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? enabled.length - 1
          : current < 0
            ? e.key === 'ArrowDown'
              ? 0
              : enabled.length - 1
            : (current + (e.key === 'ArrowDown' ? 1 : -1) + enabled.length) % enabled.length
    focusItem(enabled[n])
  }
  return { keydown, back: () => collapse(true), place }
}

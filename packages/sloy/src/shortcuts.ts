import { backOwner, visibleTrigger } from './back.js'

/** The primary modifier is Command on Apple devices and Control elsewhere. */
export type Shortcut = { key: string; shift?: boolean; alt?: boolean }

const apple = () => /Mac|iPhone|iPad|iPod/.test(navigator.platform)

export function shortcutText(shortcut: Shortcut) {
  const mac = apple()
  const key = shortcut.key.toUpperCase()
  const suffix = (shortcut.alt ? 'Alt+' : '') + (shortcut.shift ? 'Shift+' : '') + key
  return {
    aria: (mac ? 'Meta+' : 'Control+') + suffix,
    hint: mac ? (shortcut.alt ? '⌥' : '') + (shortcut.shift ? '⇧' : '') + '⌘' + key : 'Ctrl+' + suffix,
  }
}

/** An underlying page still exists while a sheet, alert or menu owns input. */
export function activeScope(el: HTMLElement) {
  if (!visibleTrigger(el) || el.closest('[inert]') || document.hidden) return false
  const owner = backOwner(el)
  return !owner || (owner.enabled && (!owner.top || owner.top.el.contains(el)))
}

export function editingTarget(target: EventTarget | null) {
  return (
    target instanceof Element &&
    !!target.closest(
      'input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=textbox],audio,video',
    )
  )
}

export function checkShortcut(shortcut: Shortcut) {
  if (!/^[\p{Alphabetic}\p{Number}]$/u.test(shortcut.key))
    throw new TypeError('A shortcut requires one letter or digit')
}

/** Resolve from the nearest focused group. A blocked or ambiguous local
 * binding must never fall through to a less specific page command. */
export function runShortcut<T extends { shortcut?: Shortcut; disabled?: boolean }>(
  event: KeyboardEvent,
  commands: readonly T[],
  invoke: (item: T) => void,
) {
  if (
    event.defaultPrevented ||
    event.repeat ||
    event.isComposing ||
    event.keyCode === 229 ||
    event.getModifierState('AltGraph') ||
    editingTarget(event.target) ||
    !(event.target instanceof HTMLElement) ||
    !activeScope(event.target) ||
    (apple() ? !event.metaKey || event.ctrlKey : !event.ctrlKey || event.metaKey)
  )
    return

  const key = event.key.toLowerCase()
  let match: T | undefined
  let exact = false,
    ambiguous = false
  for (const item of commands) {
    const chord = item.shortcut
    if (!chord || !!chord.shift !== event.shiftKey || !!chord.alt !== event.altKey) continue
    const expected = chord.key.toLowerCase()
    // Keep Latin shortcuts reachable on a Cyrillic keyboard. Prefer text
    // from the selected layout for ordinary Latin letters (including Dvorak).
    const literal = expected === key
    if (!literal) {
      if (exact) continue
      const latin =
        /^[a-z]$/.test(expected) &&
        /^[^\x00-\x7F]$/u.test(key) &&
        event.code === 'Key' + expected.toUpperCase()
      // Shift+1 can report "!" and the number row on AZERTY can report
      // "&". A literal binding on the current layout always wins.
      const digit = /^[0-9]$/.test(expected) && event.code === 'Digit' + expected
      if (!latin && !digit) continue
    }
    ambiguous = !!match && literal === exact
    match = item
    exact = literal
  }
  if (!match) return
  event.stopPropagation()
  if (ambiguous || match.disabled) return
  event.preventDefault()
  invoke(match)
}

// Before the first focus, only a single interactive page can own a command.
// The registry contains pages with shortcuts, never individual controls.
type Handler = (event: KeyboardEvent) => void
const pages = /* @__PURE__ */ new Map<HTMLElement, Handler>()
function initialShortcut(event: KeyboardEvent) {
  if (
    !(event.metaKey || event.ctrlKey) ||
    (event.target !== document.body && event.target !== document.documentElement) ||
    document.querySelector('dialog[open]')
  )
    return
  let active: Handler | undefined
  for (const [page, handler] of pages) {
    if (!activeScope(page)) continue
    if (active) return
    active = handler
  }
  active?.(event)
}

export function pageShortcuts(page: HTMLElement, handler: Handler) {
  if (!pages.size) document.addEventListener('keydown', initialShortcut)
  pages.set(page, handler)
  page.addEventListener('keydown', handler)
  return () => {
    page.removeEventListener('keydown', handler)
    pages.delete(page)
    if (!pages.size) document.removeEventListener('keydown', initialShortcut)
  }
}

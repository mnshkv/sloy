import { backOwner } from './back.js'

export type Announcement = { polite: string } | { assertive: string }
type Priority = 'polite' | 'assertive'
type Target = HTMLElement & {
  ariaNotify?: (message: string, options: { priority: 'normal' | 'high' }) => void
}

// A modal has its own accessibility tree. A host behind another application's
// modal must never send that application's user a message.
function target(root: HTMLElement): Target | undefined {
  const owner = backOwner(root)
  if (!root.isConnected || owner?.enabled === false || root.closest('[hidden],[inert],[aria-hidden=true]'))
    return
  const el = owner?.top?.el ?? root
  const dialog = document.activeElement?.closest('dialog[open]')
  if (!dialog || dialog.contains(el)) return el
}

export function announcer(root: HTMLElement) {
  const pending = new Map<Priority, { el: HTMLElement; text: string[]; dispose: () => void }>()
  function fallback(host: HTMLElement, priority: Priority, message: string) {
    const parent = host.closest('dialog[open]') ?? document.body
    const previous = pending.get(priority)
    // Combine related updates before the next paint. A subsequent event can
    // repeat the exact same sentence, even when the scene did not change.
    if (previous?.el.parentNode === parent && previous.text.length) {
      previous.text.push(message)
      return
    }
    previous?.dispose()
    const el = document.createElement('span')
    el.setAttribute('aria-live', priority)
    el.setAttribute('aria-atomic', 'true')
    const lang = root.closest('[lang]')?.getAttribute('lang')
    if (lang) el.lang = lang
    el.style.cssText =
      'position:fixed;left:0;top:0;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;pointer-events:none'
    // Leave the scene's managed children alone. Expose an empty live region
    // for one paint before populating it, then discard the transient text.
    parent.append(el)
    const text = [message]
    let timer: number
    const dispose = () => {
      cancelAnimationFrame(frame)
      clearTimeout(timer)
      el.remove()
      pending.delete(priority)
    }
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        if (!el.isConnected || target(root) !== host) return dispose()
        el.textContent = text.join('\n')
        text.length = 0
        timer = window.setTimeout(dispose, 5000)
      })
    })
    pending.set(priority, { el, text, dispose })
  }
  return {
    send(request: Announcement) {
      const urgent = 'assertive' in request
      const message = urgent ? request.assertive : request.polite
      const host = target(root)
      if (!host || !message.trim()) return
      if (host.ariaNotify) {
        try {
          host.ariaNotify(message, { priority: urgent ? 'high' : 'normal' })
          return
        } catch {
          // Embedded browsers may expose the method without allowing it.
        }
      }
      fallback(host, urgent ? 'assertive' : 'polite', message)
    },
    clear() {
      for (const item of pending.values()) item.dispose()
    },
  }
}

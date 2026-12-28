import { backOwner } from './back.js'
import type { Anchor } from './surfaces.js'
const edge = 28
type Pan = {
  start?: (touch: Touch) => boolean
  move: (distance: number) => void
  finish: (distance: number, velocity: number, cancelled: boolean) => void
  direction?: 'left' | 'right'
}
/** Claim one axis only after the user has established intent. A second
 * finger, a lost touch or a layout change always unwinds the current drag. */
export function panX(node: HTMLElement, handlers: Pan) {
  const controller = new AbortController(),
    { signal } = controller
  let x = 0,
    y = 0,
    prev = 0,
    time = 0,
    velocity = 0,
    active = false,
    maybe = false,
    suppressUntil = 0
  let width = 0
  // Subscribe only while tracking a finger. A resize can arrive before
  // touchend, and some WebKit transitions never send touchcancel at all.
  const abortPan = () => end(true)
  const resize = () => {
    if (width !== window.innerWidth) abortPan()
  }
  const end = (cancel: boolean) => {
    window.removeEventListener('resize', resize)
    window.removeEventListener('pagehide', abortPan)
    const wasActive = active
    active = maybe = false
    if (!wasActive) return
    suppressUntil = cancel ? 0 : performance.now() + 400
    handlers.finish(prev - x, performance.now() - time < 106 ? velocity : 0, cancel)
  }
  node.addEventListener(
    'touchstart',
    e => {
      end(true)
      if (e.touches.length !== 1) return
      suppressUntil = 0
      const point = e.touches[0]
      maybe = handlers.start?.(point) ?? true
      if (!maybe) return
      width = window.innerWidth
      window.addEventListener('resize', resize)
      window.addEventListener('pagehide', abortPan)
      x = prev = point.clientX
      y = point.clientY
      time = performance.now()
      velocity = 0
    },
    { passive: true, signal },
  )
  node.addEventListener(
    'touchmove',
    e => {
      if (!maybe) return
      if (e.touches.length !== 1 || e.defaultPrevented || width !== window.innerWidth) {
        end(true)
        return
      }
      const p = e.touches[0],
        dx = p.clientX - x,
        dy = p.clientY - y
      if (!active) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 7) return
        if (
          Math.abs(dy) * 1.15 >= Math.abs(dx) ||
          (handlers.direction === 'right' && dx < 0) ||
          (handlers.direction === 'left' && dx > 0)
        ) {
          end(true)
          return
        }
        active = true
      }
      if (e.cancelable) e.preventDefault()
      const now = performance.now()
      velocity = (p.clientX - prev) / Math.max(8, now - time)
      prev = p.clientX
      time = now
      handlers.move(dx)
    },
    { passive: false, signal },
  )
  node.addEventListener('touchend', e => end(e.touches.length > 0 || width !== window.innerWidth), {
    signal,
  })
  node.addEventListener('touchcancel', () => end(true), { signal })
  // Some engines omit the click following a pan. Never eat a new pointer
  // press or a keyboard activation just because the old click didn't arrive.
  node.addEventListener(
    'pointerdown',
    () => {
      suppressUntil = 0
    },
    { capture: true, passive: true, signal },
  )
  node.addEventListener(
    'click',
    e => {
      if (performance.now() < suppressUntil && e.detail !== 0) {
        e.stopImmediatePropagation()
        e.preventDefault()
        suppressUntil = 0
      }
    },
    { capture: true, signal },
  )
  return () => {
    end(true)
    controller.abort()
  }
}

let opened: (() => void) | null = null
export function closeSwipe() {
  opened?.()
  opened = null
}

/** An optional action tray is created once, only when horizontal dragging
 * actually starts. A tap, long press, edge gesture or scroll won't build it. */
export function swipeActions(
  row: HTMLElement,
  front: HTMLElement,
  left: number,
  right: number,
  tray?: () => HTMLElement,
) {
  let start = 0,
    offset = 0
  const shift = (distance: number, animate = true) => {
    front.style.transition = animate ? 'transform .29s var(--sl-ease)' : 'none'
    front.style.transform = distance ? `translate3d(${distance}px,0,0)` : ''
    row.toggleAttribute('data-sliding', !!distance)
    offset = distance
  }
  const reset = () => {
    if (offset) shift(0)
    if (opened === reset) opened = null
  }
  const destroy = panX(row, {
    start: p => {
      if (opened !== reset) closeSwipe()
      start = offset
      return p.clientX >= edge && !(p.target instanceof Element && p.target.closest('.slide-actions'))
    },
    move: dx => {
      if (tray) {
        row.insertBefore(tray(), front)
        tray = undefined
      }
      const raw = dx + start
      const from = Math.min(left, Math.max(-right, raw))
      shift(from + (raw - from) * 0.16, false)
    },
    finish: (dx, v, cancel) => {
      const x = start + dx + v * 65
      const dest = cancel ? 0 : x > left * 0.42 ? left : x < -right * 0.34 ? -right : 0
      shift(dest)
      opened = dest ? reset : null
    },
  })
  const close = (e: MouseEvent) => {
    if (offset) {
      e.stopImmediatePropagation()
      e.preventDefault()
      reset()
    }
  }
  front.addEventListener('click', close, true)
  return () => {
    destroy()
    reset()
    front.removeEventListener('click', close, true)
  }
}

/** Horizontal pages slide as a unit. A vertical stack has a stationary
 * toolbar and a separate, clipped content layer. */
export function motionTarget(panel: HTMLElement): HTMLElement {
  const host = panel.parentElement
  if (
    host?.dataset.axis !== 'vertical' ||
    !(host.classList.contains('sl-stack') || host.dataset.layout === 'stack')
  )
    return panel
  return panel.querySelector<HTMLElement>(':scope > .sl-motion-clip > .sl-motion-body') ?? panel
}

/** Interactive stack transition. Only one snapshot is animated — the live DOM.
 * The previous pane stays mounted with its scroll position and selection. */
export function backSwipe(
  panel: HTMLElement,
  canPop: () => boolean,
  onPop: () => unknown,
  under?: HTMLElement,
) {
  let width = 0,
    front = panel,
    behind = under
  const release = () => {
    front.style.removeProperty('transform')
    behind?.style.removeProperty('transform')
    for (const pane of [panel, under])
      if (pane) {
        pane.removeAttribute('data-dragging')
        pane.removeAttribute('data-underlay')
      }
  }
  let completing = false
  const allowed = () => {
    const owner = backOwner(panel)
    return (!owner || (owner.enabled && !owner.top)) && canPop()
  }
  const dispose = panX(panel, {
    direction: 'right',
    start: p => {
      if (completing || p.clientX < 0 || p.clientX >= edge || !allowed()) return false
      front = motionTarget(panel)
      behind = under && motionTarget(under)
      width = front.clientWidth
      closeSwipe()
      return width > 0
    },
    move: x => {
      if (!allowed()) {
        release()
        return
      }
      const dx = Math.max(0, Math.min(x, width))
      panel.toggleAttribute('data-dragging', true)
      front.style.transform = `translate3d(${dx}px,0,0)`
      if (under && behind) {
        under.toggleAttribute('data-underlay', true)
        const distance = (dx - width) * 0.23
        behind.style.transform = `translate3d(${distance}px,0,0)`
      }
    },
    finish: async (x, velocity, cancel) => {
      const commit = !cancel && x > 18 && velocity > -0.4 && (x > width * 0.34 || velocity > 0.52)
      completing = true
      try {
        if (commit && allowed()) await onPop()
      } finally {
        completing = false
        release()
      }
    },
  })
  const cancel = () => release()
  window.addEventListener('pagehide', cancel)
  return () => {
    dispose()
    release()
    window.removeEventListener('pagehide', cancel)
  }
}

/** Present one contextual command menu from touch, pen, mouse or a keyboard.
 * Do not claim a pan, text selection, a second finger or a cancelled touch.
 * Event listeners belong to the element, never to a per-row global listener. */
export function contextActions(node: HTMLElement, open: (anchor: Anchor) => void, delay = 470) {
  const controller = new AbortController(),
    { signal } = controller
  let timer: ReturnType<typeof setTimeout> | undefined,
    hold: { id: number; x: number; y: number } | undefined
  let suppressUntil = 0
  const clear = () => {
    clearTimeout(timer)
    hold = undefined
  }
  const show = (anchor: Anchor) => {
    clear()
    if (!node.isConnected || node.closest('[inert]') || document.hidden) return
    suppressUntil = performance.now() + 850
    closeSwipe()
    // Pointer coordinates position the popup, but its owner is still the
    // originating row, which can belong to a tab or to another dialog.
    open(anchor instanceof HTMLElement ? anchor : { ...anchor, owner: node })
  }
  node.setAttribute('data-context-actions', '')
  node.setAttribute('aria-haspopup', 'menu')
  node.addEventListener(
    'pointerdown',
    event => {
      clear()
      suppressUntil = 0
      if (event.pointerType === 'mouse' || !event.isPrimary || event.button !== 0) return
      const x = event.clientX,
        y = event.clientY
      if (
        x < edge ||
        (event.target instanceof Element && event.target.closest('input,textarea,video,audio'))
      )
        return
      hold = { x, y, id: event.pointerId }
      timer = setTimeout(() => show({ x, y }), delay)
    },
    { signal, passive: true },
  )
  node.addEventListener(
    'pointermove',
    event => {
      if (
        hold &&
        (hold.id !== event.pointerId || Math.hypot(event.clientX - hold.x, event.clientY - hold.y) > 9)
      )
        clear()
    },
    { signal, passive: true },
  )
  for (const event of ['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture', 'dragstart']) {
    node.addEventListener(event, clear, { signal, passive: true })
  }
  node.addEventListener(
    'contextmenu',
    event => {
      event.preventDefault()
      if (performance.now() < suppressUntil) return
      show(event.clientX || event.clientY ? { x: event.clientX, y: event.clientY } : node)
    },
    { signal },
  )
  node.addEventListener(
    'keydown',
    event => {
      if (!event.repeat && (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey))) {
        event.preventDefault()
        show(node)
      }
    },
    { signal },
  )
  node.addEventListener(
    'click',
    event => {
      if (event.detail && performance.now() < suppressUntil) {
        event.preventDefault()
        event.stopImmediatePropagation()
      }
    },
    { signal, capture: true },
  )
  return () => {
    clear()
    controller.abort()
    node.removeAttribute('data-context-actions')
    node.removeAttribute('aria-haspopup')
  }
}

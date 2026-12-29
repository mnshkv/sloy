import { backOwner } from './back.js'
import type { Anchor } from './surfaces.js'
export const edge = 28
const panThreshold = 7
type Pan<Direction extends string> = {
  start?: (touch: Touch) => boolean
  /** Drop any reference kept by start when no drag was claimed. */
  abandon?: () => void
  /** Decline an unsupported edge before cancelling native scrolling. */
  claim?: (distance: number) => boolean
  move: (distance: number) => void
  finish: (distance: number, velocity: number, cancelled: boolean) => void
  direction?: Direction
}
export function panX(node: HTMLElement, handlers: Pan<'left' | 'right'>) {
  return trackPan(node, handlers, false)
}
/** Positive distances are downward. Return false from claim to allow native scrolling. */
export function panY(node: HTMLElement, handlers: Pan<'up' | 'down'>) {
  return trackPan(node, handlers, true)
}
/** Claim one axis only after the user has established intent. A second
 * finger, a lost touch or a layout change always unwinds the current drag. */
function trackPan(node: HTMLElement, handlers: Pan<'left' | 'right' | 'up' | 'down'>, vertical: boolean) {
  const controller = new AbortController(),
    { signal } = controller
  let origin = 0,
    cross = 0,
    prev = 0,
    time = 0,
    velocity = 0,
    active = false,
    maybe = false,
    suppressUntil = 0
  let width = 0,
    height = 0
  const changed = () => width !== window.innerWidth || (vertical && height !== window.innerHeight)
  const positive = handlers.direction === 'right' || handlers.direction === 'down'
  const negative = handlers.direction === 'left' || handlers.direction === 'up'
  // Subscribe only while tracking a finger. A resize can arrive before
  // touchend, and some WebKit transitions never send touchcancel at all.
  const abortPan = () => end(true)
  const resize = () => {
    if (changed()) abortPan()
  }
  const end = (cancel: boolean) => {
    if (!maybe) return
    window.removeEventListener('touchstart', abortPan, true)
    window.removeEventListener('resize', resize)
    window.removeEventListener('pagehide', abortPan)
    window.removeEventListener('blur', abortPan)
    document.removeEventListener('visibilitychange', abortPan)
    const wasActive = active
    active = maybe = false
    if (!wasActive) {
      handlers.abandon?.()
      return
    }
    suppressUntil = cancel ? 0 : performance.now() + 400
    handlers.finish(prev - origin, performance.now() - time < 106 ? velocity : 0, cancel)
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
      height = window.innerHeight
      // A second touch can start and end on a different row. In that
      // case the original element never receives a multi-touch event.
      window.addEventListener('touchstart', abortPan, { passive: true, capture: true })
      window.addEventListener('resize', resize)
      window.addEventListener('pagehide', abortPan)
      window.addEventListener('blur', abortPan)
      document.addEventListener('visibilitychange', abortPan)
      origin = prev = vertical ? point.clientY : point.clientX
      cross = vertical ? point.clientX : point.clientY
      time = performance.now()
      velocity = 0
    },
    { passive: true, signal },
  )
  node.addEventListener(
    'touchmove',
    e => {
      if (!maybe) return
      if (e.touches.length !== 1 || e.defaultPrevented || changed()) {
        end(true)
        return
      }
      const p = e.touches[0],
        position = vertical ? p.clientY : p.clientX,
        distance = position - origin,
        drift = (vertical ? p.clientX : p.clientY) - cross
      if (!active) {
        if (Math.max(Math.abs(distance), Math.abs(drift)) < panThreshold) return
        if (
          Math.abs(drift) * 1.15 >= Math.abs(distance) ||
          (positive && distance < 0) ||
          (negative && distance > 0) ||
          (handlers.claim && (!e.cancelable || !handlers.claim(distance)))
        ) {
          end(true)
          return
        }
        active = true
      }
      if (e.cancelable) e.preventDefault()
      const now = performance.now()
      velocity = (position - prev) / Math.max(8, now - time)
      prev = position
      time = now
      handlers.move(distance)
    },
    { passive: false, signal },
  )
  node.addEventListener('touchend', e => end(e.touches.length > 0 || changed()), {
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

/** Share the open tray with imperative collections and edge navigation. */
export function claimSwipe(reset: () => void) {
  if (opened !== reset) closeSwipe()
  opened = reset
  return () => {
    if (opened === reset) opened = null
  }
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
export function contextActions(
  node: HTMLElement,
  open: (anchor: Anchor) => void,
  delay = 470,
  accepts?: (target: EventTarget | null) => boolean,
) {
  const controller = new AbortController(),
    { signal } = controller
  let timer: ReturnType<typeof setTimeout> | undefined,
    hold: { id: number; x: number; y: number; listeners: AbortController } | undefined
  let suppressUntil = 0
  const clear = () => {
    clearTimeout(timer)
    hold?.listeners.abort()
    hold = undefined
  }
  // A compatibility click after touchend can be retargeted to the new
  // dialog's backdrop, outside the node's click capture path. Cancel just
  // the release of a recognized hold. Scrolling and fresh taps stay native.
  const consumeRelease = (event: TouchEvent) => {
    if (event.cancelable && event.touches.length === 0) event.preventDefault()
  }
  const selecting = () => {
    const selection = document.getSelection()
    return (
      selection &&
      !selection.isCollapsed &&
      selection.rangeCount > 0 &&
      selection.getRangeAt(0).intersectsNode(node)
    )
  }
  const show = (anchor: Anchor) => {
    const held = !!hold
    clear()
    if (!node.isConnected || node.closest('[inert]') || document.hidden || (held && selecting())) return
    if (held) node.addEventListener('touchend', consumeRelease, { passive: false, once: true, signal })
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
      node.removeEventListener('touchend', consumeRelease)
      suppressUntil = 0
      if (
        event.pointerType === 'mouse' ||
        !event.isPrimary ||
        event.button !== 0 ||
        (accepts && !accepts(event.target))
      )
        return
      const x = event.clientX,
        y = event.clientY
      if (
        x < edge ||
        selecting() ||
        (event.target instanceof Element && event.target.closest('input,textarea,video,audio'))
      )
        return
      // A second finger may land on a different row. Watch only for the
      // lifetime of this particular hold, never once per mounted row.
      const listeners = new AbortController()
      const pending = { signal: listeners.signal, capture: true, passive: true }
      hold = { x, y, id: event.pointerId, listeners }
      document.addEventListener('pointerdown', clear, pending)
      document.addEventListener(
        'selectionchange',
        () => {
          if (selecting()) clear()
        },
        pending,
      )
      document.addEventListener('scroll', clear, pending)
      window.addEventListener('pagehide', clear, pending)
      window.addEventListener('blur', clear, { signal: listeners.signal })
      window.addEventListener('resize', clear, pending)
      timer = setTimeout(() => show({ x, y }), delay)
    },
    { signal, passive: true },
  )
  node.addEventListener(
    'pointermove',
    event => {
      if (
        hold &&
        (hold.id !== event.pointerId ||
          Math.hypot(event.clientX - hold.x, event.clientY - hold.y) >= panThreshold)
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
      if (event.defaultPrevented || selecting() || (accepts && !accepts(event.target))) return
      event.preventDefault()
      if (performance.now() < suppressUntil) return
      show(event.clientX || event.clientY ? { x: event.clientX, y: event.clientY } : node)
    },
    { signal },
  )
  node.addEventListener(
    'keydown',
    event => {
      if (event.defaultPrevented || event.isComposing || (accepts && !accepts(event.target))) return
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

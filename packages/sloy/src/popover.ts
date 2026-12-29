export type PopoverEdge = 'top' | 'bottom' | 'leading' | 'trailing'
export type PopoverAlignment = 'start' | 'center' | 'end'
export type Popover = {
  anchor: string
  edge?: PopoverEdge
  alignment?: PopoverAlignment
  width?: number
  height?: number
}

type Side = 'top' | 'bottom' | 'left' | 'right'
const reverse: Record<Side, Side> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' }
const clamp = (value: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, value))
const arrow = 13

function source(root: HTMLElement, name: string) {
  if (!name.trim()) return
  let match: HTMLElement | undefined
  for (const el of root.querySelectorAll<HTMLElement>('[data-sl-popover-anchor]')) {
    if (
      el.dataset.slPopoverAnchor !== name ||
      el.closest('[inert],[hidden],[aria-hidden=true]') ||
      !el.getClientRects().length ||
      getComputedStyle(el).visibility !== 'visible'
    )
      continue
    if (match) return // The app should never guess between two live records.
    match = el
  }
  return match
}

function set(el: HTMLElement, token: string, value: number | undefined) {
  const property = '--sl-popover-' + token
  const next = value == null ? '' : value + 'px'
  if (el.style.getPropertyValue(property) !== next) el.style.setProperty(property, next)
}

/** Attach the existing modal to its source. Resize, fold, scrolling and
 * keyboard changes may reposition it but never recreate the editor. */
export function bindPopover(
  el: HTMLDialogElement,
  root: HTMLElement,
  present?: (attached: boolean) => void,
  kind: 'sheet' | 'actions' = 'sheet',
) {
  const events = new AbortController()
  const { signal } = events
  const html = document.documentElement
  let model: Popover
  let frame = 0
  let anchor: HTMLElement | undefined
  let clipped = false
  const schedule = () => {
    if (!frame && !signal.aborted)
      frame = requestAnimationFrame(() => {
        frame = 0
        place()
      })
  }
  const observer = new ResizeObserver(schedule)
  const visibility = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (entry.target === anchor && clipped === entry.isIntersecting) {
        clipped = !entry.isIntersecting
        schedule()
      }
    }
  })
  const changes = new MutationObserver(schedule)
  const reset = () => {
    if (el.dataset.slPopover) {
      delete el.dataset.slPopover
      for (const p of ['x', 'y', 'width', 'height', 'room', 'arrow']) set(el, p, undefined)
      present?.(false)
    }
  }
  const place = () => {
    if (!el.open || signal.aborted) return
    const vv = window.visualViewport
    const width = vv?.width || html.clientWidth
    const height = vv?.height || innerHeight
    const compact = width < 681
    const actions = kind === 'actions'
    const next = (!compact || actions) && !html.dataset.slDuo ? source(root, model.anchor) : undefined
    if (next !== anchor) {
      if (anchor) observer.unobserve(anchor)
      visibility.disconnect()
      clipped = false
      anchor = next
      if (anchor) {
        observer.observe(anchor)
        visibility.observe(anchor)
      }
    }
    if (!anchor || clipped) return reset()
    const pos = anchor.getBoundingClientRect()
    const gutter = actions && compact ? 4 : 10
    const left = (vv?.offsetLeft ?? 0) + gutter
    const right = left + width - 2 * gutter
    const safe = getComputedStyle(html)
    const top = (vv?.offsetTop ?? 0) + Math.max(10, parseFloat(safe.getPropertyValue('--sl-safe')) || 0)
    const bottom =
      (vv?.offsetTop ?? 0) + height - Math.max(10, parseFloat(safe.getPropertyValue('--sl-bottom')) || 0)
    if (
      pos.right <= left ||
      pos.left >= right ||
      pos.bottom <= top ||
      pos.top >= bottom ||
      bottom - top < 148
    )
      return reset()
    if (actions) {
      // Action sheets cover the invoking control on a compact display.
      // In regular width they open next to it and leave it visible.
      if (el.offsetWidth > right - left || el.offsetHeight > bottom - top) return reset()
      const x = clamp((pos.left + pos.right - el.offsetWidth) / 2, left, right - el.offsetWidth)
      const below = compact ? pos.top : pos.bottom + 8
      const above = (compact ? pos.bottom : pos.top - 8) - el.offsetHeight
      const y = below + el.offsetHeight <= bottom || above < top ? below : above
      el.dataset.slPopover = 'actions'
      set(el, 'x', x)
      set(el, 'y', clamp(y, top, bottom - el.offsetHeight))
      return
    }
    const rtl = getComputedStyle(anchor).direction === 'rtl'
    const edge = model.edge
    let side: Side =
      edge === 'leading'
        ? rtl
          ? 'right'
          : 'left'
        : edge === 'trailing'
          ? rtl
            ? 'left'
            : 'right'
          : edge === 'bottom'
            ? 'bottom'
            : 'top'
    const align = model.alignment
    const available: Record<Side, number> = {
      top: bottom - pos.bottom - arrow,
      bottom: pos.top - top - arrow,
      left: right - pos.right - arrow,
      right: pos.left - left - arrow,
    }
    const w = clamp(model.width || 320, 160, right - left)
    const h = model.height ? clamp(model.height, 128, bottom - top) : undefined
    if (Math.max(available.top, available.bottom) < 128 && Math.max(available.left, available.right) < w)
      return reset()
    if (!el.dataset.slPopover) {
      el.dataset.slPopover = side
      present?.(true)
    }
    set(el, 'width', w)
    set(el, 'height', h)
    // An automatic height may already be clamped. Include the scrollable
    // overflow when the keyboard closes and more space becomes available.
    const scroller = el.querySelector<HTMLElement>('.sl-sheet-body')!
    const natural = h ?? el.offsetHeight + Math.max(0, scroller.scrollHeight - scroller.clientHeight)
    const horizontal = (s: Side) => s === 'top' || s === 'bottom'
    const fits = (s: Side) => available[s] >= (horizontal(s) ? natural : w)
    if (!fits(side)) {
      const cross = horizontal(side) ? (['left', 'right'] as const) : (['top', 'bottom'] as const)
      const other = reverse[side]
      const fallback = [other, ...cross].find(fits)
      if (fallback) side = fallback
      else {
        side = available.top >= available.bottom ? 'top' : 'bottom'
        if (available[side] < 128) return reset()
      }
    }
    const across = horizontal(side)
    const room = across ? available[side] : bottom - top
    set(el, 'room', room)
    const d = el.offsetHeight
    const extent = across ? w : d
    const inset = Math.min(72, extent / 2)
    const fromEnd = (align === 'end') !== (across && rtl)
    const offset = align === 'start' || align === 'end' ? (fromEnd ? extent - inset : inset) : extent / 2
    const centerX = (pos.left + pos.right) / 2,
      centerY = (pos.top + pos.bottom) / 2
    const x = across
      ? clamp(centerX - offset, left, right - w)
      : side === 'left'
        ? pos.right + arrow
        : pos.left - w - arrow
    const y = across
      ? side === 'top'
        ? pos.bottom + arrow
        : pos.top - d - arrow
      : clamp(centerY - offset, top, bottom - d)
    if (el.dataset.slPopover !== side) el.dataset.slPopover = side
    set(el, 'arrow', clamp(across ? centerX - x : centerY - y, inset, extent - inset))
    set(el, 'x', x)
    set(el, 'y', y)
  }
  observer.observe(el)
  observer.observe(root)
  changes.observe(root, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['data-sl-popover-anchor', 'hidden', 'inert', 'aria-hidden', 'dir'],
  })
  changes.observe(html, { attributes: true, attributeFilter: ['data-sl-duo', 'dir'] })
  window.addEventListener('resize', schedule, { signal })
  window.addEventListener(
    'scroll',
    e => {
      if (!(e.target instanceof Node) || !el.contains(e.target)) schedule()
    },
    { signal, capture: true, passive: true },
  )
  window.visualViewport?.addEventListener('resize', schedule, { signal })
  window.visualViewport?.addEventListener('scroll', schedule, { signal })
  return {
    update(next: Popover) {
      model = next
      schedule()
    },
    place,
    dispose() {
      events.abort()
      observer.disconnect()
      visibility.disconnect()
      changes.disconnect()
      cancelAnimationFrame(frame)
      reset()
    },
  }
}

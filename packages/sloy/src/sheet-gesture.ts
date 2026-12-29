/** A bottom sheet can be pulled down by its title. The sheet body keeps its
 * native scroll view. A fold or a second contact always cancels a drag. */
export function sheetGesture(
  el: HTMLDialogElement,
  mayDismiss: () => boolean,
  close: () => void,
  resize?: (expanded: boolean) => boolean,
) {
  const compact = matchMedia('(max-width: 680px)')
  const reduce = matchMedia('(prefers-reduced-motion: reduce)')
  let pointer: number | undefined
  let capture: Element | undefined
  let mode: string | undefined
  let width = 0
  let start = 0,
    x = 0,
    last = 0,
    at = 0,
    speed = 0,
    distance = 0
  let motion: Animation | undefined,
    exiting = false,
    claimed = false
  let suppressClick = false
  const reset = () => {
    const id = pointer
    pointer = undefined
    if (id != null && capture?.hasPointerCapture(id)) capture.releasePointerCapture(id)
    capture = undefined
    el.style.removeProperty('translate')
    el.removeAttribute('data-pulling')
    claimed = false
  }
  const cancel = () => {
    motion?.cancel()
    motion = undefined
    exiting = false
    reset()
  }
  const settle = (complete: boolean) => {
    const from = distance
    reset()
    if (reduce.matches || !el.animate || !from) {
      if (complete) close()
      return
    }
    exiting = complete
    const to = complete ? el.offsetHeight + 32 : 0
    motion = el.animate([{ translate: '0 ' + from + 'px' }, { translate: '0 ' + to + 'px' }], {
      easing: complete ? 'cubic-bezier(.35,.1,.9,.6)' : 'cubic-bezier(.2,.82,.21,1)',
      duration: complete ? 145 : 220,
      fill: 'forwards',
    })
    const running = motion
    running.onfinish = () => {
      if (motion !== running) return
      running.cancel()
      motion = undefined
      exiting = false
      if (complete) close()
    }
  }
  const startDrag = (e: PointerEvent) => {
    if (pointer != null) {
      cancel()
      return
    }
    suppressClick = false
    if (
      (!compact.matches &&
        !el.hasAttribute('data-collapsible') &&
        !el.querySelector('.sl-grabber')?.getClientRects().length) ||
      el.dataset.detent === 'fullScreen' ||
      el.dataset.slPopover ||
      exiting ||
      !e.isPrimary ||
      e.button !== 0 ||
      (el.hasAttribute('data-dismiss-disabled') && !el.hasAttribute('data-collapsible')) ||
      el.firstElementChild?.getAttribute('aria-busy') === 'true'
    )
      return
    const target = e.target
    if (
      !(target instanceof Element) ||
      !target.closest('.sl-sheet-head') ||
      target.closest('button:not(.sl-sheet-toggle), input, select, textarea, a, [contenteditable]')
    )
      return
    // Keep the focused form field and virtual keyboard in place during a drag.
    if (!target.closest('.sl-sheet-toggle')) e.preventDefault()
    cancel()
    mode = el.dataset.detent
    width = window.innerWidth
    start = last = e.clientY
    x = e.clientX
    at = e.timeStamp
    speed = distance = 0
    pointer = e.pointerId
    capture = target.closest('.sl-sheet-toggle') || el
    capture.setPointerCapture(e.pointerId)
  }
  const move = (e: PointerEvent) => {
    if (pointer !== e.pointerId) return
    const dx = Math.abs(e.clientX - x),
      dy = e.clientY - start
    if (!claimed) {
      if (Math.max(dx, Math.abs(dy)) < 7) return
      if ((mode === 'small' ? Math.abs(dy) : dy) <= dx) return cancel()
      if (dy > 0 && mode === 'small' && el.hasAttribute('data-dismiss-disabled')) return cancel()
      claimed = suppressClick = true
      el.setAttribute('data-pulling', '')
    }
    speed = (e.clientY - last) / Math.max(8, e.timeStamp - at)
    last = e.clientY
    distance = mode === 'small' ? Math.max(-el.offsetHeight, dy) : Math.max(0, dy)
    at = e.timeStamp
    if (!reduce.matches) el.style.translate = '0 ' + distance + 'px'
  }
  const end = (e: PointerEvent) => {
    if (e.pointerId !== pointer) return
    // Layout can switch before the queued resize event reaches this window.
    // Releasing the old drag on the new presentation must never dismiss it.
    if (width !== window.innerWidth || mode !== el.dataset.detent) return cancel()
    const limit = Math.max(54, Math.min(128, el.offsetHeight * 0.26))
    const flick = e.timeStamp - at < 98 && speed > 0.55 && distance > 34
    const commit = e.type === 'pointerup' && claimed && (distance > limit || flick)
    if (e.type === 'pointerup' && claimed && (commit || distance < -32) && resize?.(distance < 0)) {
      reset()
      return
    }
    settle(commit && !el.hasAttribute('data-dismiss-disabled') && mayDismiss())
  }
  const controller = new AbortController()
  const { signal } = controller
  el.addEventListener('pointerdown', startDrag, { signal, capture: true })
  el.addEventListener('pointermove', move, { signal })
  el.addEventListener('pointerup', end, { signal })
  el.addEventListener('pointercancel', end, { signal })
  el.addEventListener('lostpointercapture', end, { signal })
  // Prevent a release below the sheet being interpreted as a backdrop click.
  el.addEventListener(
    'click',
    e => {
      if (
        exiting ||
        (e.target === el && (motion || suppressClick)) ||
        (e.detail && suppressClick && e.target instanceof Element && e.target.closest('.sl-sheet-toggle'))
      ) {
        e.preventDefault()
        e.stopImmediatePropagation()
      }
    },
    { capture: true, signal },
  )
  window.addEventListener('resize', cancel, { signal, passive: true })
  window.addEventListener('pagehide', cancel, { signal })
  return () => {
    controller.abort()
    cancel()
  }
}

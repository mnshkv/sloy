import { pinchZoom } from './visible-viewport.js'

/** Geometry, not a model name, decides how much space a scene can use. */
export type BarAxis = 'horizontal' | 'vertical'
export type BarPreference = BarAxis | 'automatic'
/** The system column can be part of the web view or outside its hit-test area. */
export type SideBarSpace = 'shared' | 'reserved' | 'none'
/** Position of this app in iOS Split View, independent of its own columns. */
export type WindowSide = 'full' | 'left' | 'right'
export type Layout = 'stack' | 'split' | 'columns'
export interface SceneGeometry {
  width: number
  height: number
  displayWidth: number
  displayHeight: number
  touch: boolean
  sideInset: number
  rightInset?: number
  leftInset?: number
  windowX?: number
  outerWidth?: number
  segmented: boolean
}
export type SceneTraits = {
  layout: Layout
  axis: BarAxis
  sideBar: SideBarSpace
  windowSide: WindowSide
  keyboard: boolean
  width: number
  height: number
}

/** Only a narrow window on the landscape inner display can have a sibling.
 * WebKit may report either the display or just this app as screen.width.
 * The inner halves are 469 × 669, separated by a 13 pt divider. A folded
 * 466 × 678 window must never flip left just because screenX is zero. */
export function windowSide(g: SceneGeometry): WindowSide {
  const { width: w, height: h, windowX: x } = g
  if (!g.touch || w > 510 || w < 300 || h < 530 || h > 735) return 'full'
  const display = Math.max(g.displayWidth, g.displayHeight, g.outerWidth ?? 0)
  const ratio = w / h
  const half = ratio >= 0.68 && ratio <= 0.72
  const cropped = ratio >= 0.55 && ratio <= 0.6
  if (!half && !cropped) return 'full'
  const visibleHalf = w + (cropped ? 84 : 0)
  const beside =
    Math.abs(display - 2 * visibleHalf - 13) < 12 && Math.abs(visibleHalf / h - 469 / 669) < 0.007
  const innerPanel = Math.abs(h - 669) <= 1 && Math.abs(visibleHalf - 469) <= 1
  // Some engines hide the other window's coordinates. A positive offset
  // close to one pane plus the divider is still a strong signal on zoomed displays.
  const atRight =
    x != null && Math.abs(x - visibleHalf - 13) < 18 && Math.abs(visibleHalf / h - 469 / 669) < 0.009
  if (!beside && !innerPanel && !atRight) return 'full'
  if (cropped || atRight || (g.rightInset ?? 0) >= 64) return 'right'
  if ((g.leftInset ?? 0) >= 64 || x === 0) return 'left'
  // If the origin is unavailable, leave the area under the clock clear.
  return 'right'
}

// With the outer display rotated, the camera moves to the bottom of the
// rail. Require matching display geometry so small landscape phones keep
// their horizontal navigation. A clipped web view can be one rail narrower.
function outerLandscape(g: SceneGeometry) {
  const { width: w, height: h } = g
  if (!g.touch || h < 395 || h > 510 || w <= h) return false
  const display = Math.max(g.displayWidth, g.displayHeight)
  const full = Math.abs(w / h - 678 / 466) < 0.016
  const cropped = Math.abs((w + 84) / h - 678 / 466) < 0.016
  return (
    (full && (Math.abs(display - w) < 3 || g.segmented)) ||
    (cropped && (Math.abs(display - w - 84) < 12 || g.segmented))
  )
}

/** Screen metrics can describe the previous panel during a fold. The layout
 * viewport determines the tappable edge. A large trailing safe inset within
 * that viewport is usable below the system indicators, unlike a missing strip. */
export function sideBarSpace(g: SceneGeometry): SideBarSpace {
  return spaceFor(g, windowSide(g), outerLandscape(g))
}

function spaceFor(g: SceneGeometry, side: WindowSide, landscape: boolean): SideBarSpace {
  const { width: w, height: h, displayWidth: dw, displayHeight: dh } = g
  if (!g.touch || w > 1060 || h > 750 || Math.min(w, h) < 300) return 'none'
  if (side !== 'full') return w / h < 0.6 ? 'reserved' : 'shared'
  const gap = (w > h ? Math.max(dw, dh) : Math.min(dw, dh)) - w
  if (gap >= 64 && gap <= 108) return 'reserved'
  if (landscape) return w / h < 1.4 ? 'reserved' : 'shared'
  if ((g.rightInset ?? g.sideInset) >= 64) return 'shared'
  // On full-bleed Home Screen windows the safe inset can be zero. Recognise
  // the two compact display proportions, including Display Zoom. Don't put
  // a status column on a regular phone, tablet or resizable desktop window.
  const ratio = w / h
  const outer = w >= 400 && w <= 500 && ratio >= 0.67 && ratio <= 0.71
  const inner = w >= 800 && ratio >= 1.395 && ratio <= 1.45
  if ((outer || inner) && (Math.abs(gap) < 3 || g.segmented)) return 'shared'
  if (g.segmented) {
    const croppedOuter = w <= 430 && ratio >= 0.54 && ratio <= 0.59
    const croppedInner = w >= 770 && ratio >= 1.27 && ratio <= 1.33
    if (croppedOuter || croppedInner) return 'reserved'
  }
  return 'none'
}

/** A short display with a system strip at its side, or a wide touch layout.
 * A tall display keeps horizontal bars even when the keyboard covers half of it. */
export function barAxis(g: SceneGeometry): BarAxis {
  return axisFor(g, windowSide(g), outerLandscape(g))
}

function axisFor(g: SceneGeometry, side: WindowSide, landscape: boolean): BarAxis {
  const { width: w, height: h, displayWidth: dw, displayHeight: dh } = g
  if (!g.touch || w > 1060 || Math.min(w, h) < 300) return 'horizontal'
  const gap = (w > h ? Math.max(dw, dh) : Math.min(dw, dh)) - w
  if (side !== 'full' || landscape) return 'vertical'
  const sideChrome = g.sideInset >= 64 || (gap >= 64 && gap <= 108)
  const wideTouch = w > h && h <= 708 && w / h < 1.85 && (w >= 710 || sideChrome || g.segmented)
  const shortTouch = w <= 495 && h <= 735 && (sideChrome || w / h > 0.65 || g.segmented)
  return wideTouch || shortTouch ? 'vertical' : 'horizontal'
}

function editable(el: EventTarget | null) {
  return el instanceof Element && el.matches('input,textarea,[contenteditable=true]')
}

// Keep keyboard samples local to one observer. The layout baseline drives
// navigation. The visible rectangle drives the editor and its overlays.
function viewportReader(root: HTMLElement, probe: HTMLElement, vv: VisualViewport | null) {
  const html = document.documentElement
  const keyboardThreshold = 96
  let editor: Element | null = null
  let beforeJump: { height: number; until: number } | undefined
  let otherPanel: { width: number; height: number } | undefined
  let layoutWidth = 0,
    panelWidth = 0,
    baseline = 0,
    editingHeight = 0,
    folding = false
  return (now: number, touch: boolean) => {
    // WebKit can resize a fixed layer before it extends hit testing to the
    // same edge. Constrain both the scene and its overlays to the intersection.
    const cssWidth = html.clientWidth || innerWidth
    const w = Math.min(probe.offsetWidth || innerWidth, cssWidth)
    // Safari may shrink the layout and visual viewports together a frame
    // before the fixed layer. Browser bars aren't a software keyboard.
    const fixedHeight = probe.offsetHeight || html.clientHeight || innerHeight
    const h = Math.min(fixedHeight, html.clientHeight || fixedHeight)
    if (!w || !h) return
    const zoom = vv && pinchZoom(vv, w)
    if (zoom && layoutWidth === w) return
    const active = document.activeElement
    const field = editable(active) ? active : null
    const focused = field !== null
    if (editor !== field) {
      editor = field
      editingHeight = 0
      folding = false
      beforeJump = undefined
      otherPanel = undefined
    }
    // During a fold, WebKit may report the new layout width together with
    // the old panel's window and visual viewport. Its positive height is
    // just as unreliable as the negative heights in the following frames.
    const editing = !!vv && !zoom && focused && editingHeight > 0
    const mixed = editing && Math.abs(vv.width - cssWidth) > 3 && Math.abs(innerWidth - cssWidth) > 3
    // Folding changes the touch window's width without swapping dimensions
    // like a rotation. A transient height jump can precede orientationchange.
    // Accept it normally, but keep the preceding sample for this transition.
    if (beforeJump && now > beforeJump.until) beforeJump = undefined
    if (
      editing &&
      touch &&
      Math.abs(h - baseline) < keyboardThreshold &&
      Math.max(cssWidth, panelWidth) > Math.min(cssWidth, panelWidth) * 1.5
    ) {
      // The keyboard can leave less room on the outer screen. Keep just
      // the other panel of this session, with no cross-field/device cache.
      const leavingHeight = beforeJump?.height ?? editingHeight
      editingHeight = otherPanel?.width === cssWidth ? otherPanel.height : leavingHeight
      otherPanel = { width: panelWidth, height: leavingHeight }
      folding = true
      beforeJump = undefined
    }
    panelWidth = cssWidth
    // Until a coherent sample arrives, the reported height can cover part
    // of the keyboard, or only a thin strip on the smaller panel.
    const inconsistent =
      folding &&
      editing &&
      (vv.height < keyboardThreshold ||
        (vv.height > editingHeight + keyboardThreshold &&
          vv.height < h - 1 &&
          (h - vv.height > keyboardThreshold || window.scrollY > 0) &&
          Math.abs(innerHeight + window.scrollY - h) < 3))
    const measured = vv && !zoom && !mixed && !inconsistent && vv.height > 0
    let keepKeyboard = editing && !measured
    // A zero height with a stale pan can remain after keyboard dismissal.
    // A negative height with a live keyboard can instead last until Return.
    // Never reset that pan or discard the last usable editor height.
    if (
      vv &&
      !zoom &&
      !mixed &&
      (!keepKeyboard || vv.height === 0) &&
      (!measured || vv.height >= h) &&
      window.scrollY > 0 &&
      html.scrollHeight <= h + 1 &&
      getComputedStyle(root).position === 'fixed'
    ) {
      window.scrollTo({ top: 0, behavior: 'instant' })
      keepKeyboard = false
      baseline = h
    }
    const visible = Math.min(h, keepKeyboard ? editingHeight : measured ? vv.height : h)
    // Safari can pan the document again without fixing visualViewport.
    // Follow only the displacement beyond the document's own scroll range.
    const pan = keepKeyboard
      ? window.scrollY - Math.max(0, html.scrollHeight - h)
      : measured
        ? vv.offsetTop
        : 0
    const top = Math.max(0, Math.min(pan, h - visible))
    if (!focused || layoutWidth !== w || !baseline) baseline = h
    else baseline = Math.max(baseline, h)
    layoutWidth = w
    const keyboard = keepKeyboard || baseline - visible > keyboardThreshold
    if (!keepKeyboard) {
      if (
        !focused ||
        !keyboard ||
        folding ||
        (beforeJump && visible <= beforeJump.height + keyboardThreshold)
      ) {
        beforeJump = undefined
      } else if (editing && touch && visible > editingHeight + keyboardThreshold) {
        beforeJump ??= { height: editingHeight, until: now + 500 }
      }
      folding = false
      editingHeight = focused && keyboard && measured ? visible : 0
      if (!editingHeight) otherPanel = undefined
    }
    return { w, baseline, visible, top, keyboard, fixedHeight }
  }
}

/** Observe both viewports. Safari can report scale != 1 while unfolding even if
 * the CSS and visual viewport widths agree. Don't mistake that for pinch zoom. */
export function observeViewport(
  root: HTMLElement,
  change: (traits: SceneTraits) => void,
  options: {
    axis?: () => BarPreference
    splitAt?: number
    columnsAt?: number
  } = {},
) {
  const vv = window.visualViewport,
    html = document.documentElement
  const probe = document.createElement('div')
  probe.setAttribute('aria-hidden', 'true')
  // Keep the fixed border box at the full viewport size. Encode the two
  // insets on separate axes. Keep the empty box transparent and outside hit
  // testing. With visibility:hidden WebKit can stop delivering size changes
  // after the first swap until the next user interaction.
  probe.style.cssText =
    'position:fixed;inset:0;pointer-events:none;background:none;padding:env(safe-area-inset-left,0px) env(safe-area-inset-right,0px) 0 0'
  const insetProbe = document.createElement('div')
  insetProbe.style.cssText = 'width:100%;height:100%;pointer-events:none;background:none'
  probe.append(insetProbe)
  document.body.append(probe)
  const media = matchMedia('(pointer:coarse)')
  const segments = matchMedia('(horizontal-viewport-segments: 2)')
  const verticalSegments = matchMedia('(vertical-viewport-segments: 2)')
  const controller = new AbortController()
  const { signal } = controller
  let previous: SceneTraits | undefined
  let lastSide: WindowSide = 'full',
    swapped = false
  let originTimer: number | undefined, touchOrigin: number | undefined
  const windowOrigin = () => window.screenX ?? window.screenLeft
  let lastOrigin = windowOrigin()
  // A same-size window move has no standard event. While paired and visible,
  // check just the origin, without measuring the DOM unless it actually moved.
  const watchOrigin = (paired: boolean) => {
    if (!paired || document.hidden) {
      window.clearInterval(originTimer)
      originTimer = undefined
    } else if (originTimer == null) {
      originTimer = window.setInterval(() => {
        if (lastOrigin !== windowOrigin()) request()
      }, 400)
    }
  }
  const readViewport = viewportReader(root, probe, vv)
  let pending = 0,
    hasSideDisplay = false
  const set = (name: string, value: string) => {
    if (html.style.getPropertyValue(name) !== value) html.style.setProperty(name, value)
  }
  const measure = (now = 0) => {
    pending = 0
    const touch = media.matches || navigator.maxTouchPoints > 0
    const size = readViewport(now, touch)
    if (!size) return
    const { w, baseline, visible, top, keyboard, fixedHeight } = size
    const css = getComputedStyle(probe)
    const layout =
      w < (options.splitAt ?? 640) ? 'stack' : w < (options.columnsAt ?? 1041) ? 'split' : 'columns'
    const preference = options.axis?.() || 'automatic'
    const origin = windowOrigin()
    if (origin !== lastOrigin || previous?.width !== w) touchOrigin = undefined
    lastOrigin = origin
    const leftInset = parseFloat(css.paddingTop)
    const rightInset = parseFloat(css.paddingRight)
    const geometry = {
      width: w,
      height: baseline,
      displayWidth: screen.width,
      displayHeight: screen.height,
      touch,
      sideInset: Math.max(leftInset, rightInset),
      leftInset,
      rightInset,
      outerWidth: window.outerWidth,
      windowX: touchOrigin ?? origin,
      segmented: hasSideDisplay || segments.matches || verticalSegments.matches,
    }
    const detected = windowSide(geometry)
    const landscape = outerLandscape(geometry)
    if (detected !== lastSide) swapped = false
    lastSide = detected
    watchOrigin(detected !== 'full')
    const side = swapped ? (detected === 'left' ? 'right' : 'left') : detected
    const sideBar = spaceFor(geometry, detected, landscape)
    const axis = preference === 'automatic' ? axisFor(geometry, detected, landscape) : preference
    html.toggleAttribute('data-sl-outer-landscape', axis === 'vertical' && landscape)
    // The portrait inner display has horizontal navigation and no side
    // status area. A matched display (or a fold signal) distinguishes it
    // from a regular resizable window around the split-layout breakpoint.
    const innerPortrait =
      geometry.touch &&
      w >= 590 &&
      w <= 750 &&
      Math.abs(w / baseline - 669 / 951) < 0.012 &&
      (geometry.segmented || Math.abs(Math.min(screen.width, screen.height) - w) < 3)
    const duo = innerPortrait
      ? 'inner'
      : axis !== 'vertical' || sideBar === 'none'
        ? undefined
        : side !== 'full'
          ? 'paired'
          : w >= 750 && !landscape
            ? 'inner'
            : 'outer'
    if (html.dataset.slDuo !== duo) {
      if (duo) html.dataset.slDuo = duo
      else delete html.dataset.slDuo
    }
    // On a fold, screen.width can still describe the previous panel.
    if (sideBar !== 'none') hasSideDisplay = true
    set('--sl-height', visible + 'px')
    set('--sl-width', w + 'px')
    set('--sl-top', top + 'px')
    set('--sl-covered', Math.max(0, fixedHeight - visible - top) + 'px')
    set('--sl-bottom', keyboard ? '0px' : 'var(--sl-host-safe-bottom, env(safe-area-inset-bottom, 0px))')
    const next: SceneTraits = {
      width: w,
      height: visible,
      axis,
      sideBar,
      windowSide: side,
      layout,
      keyboard,
    }
    if (
      !previous ||
      Object.keys(next).some(key => next[key as keyof SceneTraits] !== previous![key as keyof SceneTraits])
    ) {
      if (previous?.layout !== layout) root.dataset.layout = html.dataset.slLayout = layout
      if (previous?.axis !== axis) root.dataset.axis = html.dataset.slAxis = axis
      if (previous?.keyboard !== keyboard) {
        root.toggleAttribute('data-keyboard', keyboard)
        html.toggleAttribute('data-sl-keyboard', keyboard)
      }
      if (previous?.windowSide !== side || previous.axis !== axis) {
        if (side !== 'full' && axis === 'vertical') html.dataset.slWindowSide = side
        else delete html.dataset.slWindowSide
      }
      if (previous?.sideBar !== sideBar || previous.axis !== axis) {
        if (sideBar !== 'none' && axis === 'vertical') html.dataset.slSideBar = sideBar
        else delete html.dataset.slSideBar
      }
      previous = next
      change(next)
    }
  }
  const request = () => {
    if (!pending) pending = requestAnimationFrame(measure)
  }
  const opts = { passive: true, signal }
  vv?.addEventListener('resize', request, opts)
  vv?.addEventListener('scroll', request, opts)
  for (const event of ['resize', 'scroll', 'pageshow', 'orientationchange', 'focus'])
    window.addEventListener(event, request, opts)
  const focusChange = (event: Event) => {
    if (editable(event.target)) request()
  }
  window.addEventListener('focusin', focusChange, opts)
  window.addEventListener('focusout', focusChange, opts)
  for (const m of [media, segments, verticalSegments]) m.addEventListener('change', request, opts)
  // Swapping equal windows can change the screen origin or the insets
  // without resizing this viewport. Recheck on foregrounding and interaction.
  document.addEventListener('visibilitychange', request, opts)
  window.addEventListener(
    'pointerup',
    event => {
      if (!previous || previous.windowSide === 'full' || event.pointerType !== 'touch') return
      // Some hosts mask window.screenX but give touch events screen coordinates.
      // Trust a zero offset only after seeing physical coordinates on the right.
      const offset = event.screenX - event.clientX
      const right = previous.width + 13
      const before = touchOrigin
      if (Math.abs(offset - right) < 18) touchOrigin = right
      else if (touchOrigin != null && Math.abs(offset) <= 1) touchOrigin = 0
      if (touchOrigin !== before || lastOrigin !== windowOrigin()) request()
    },
    opts,
  )
  const observer = new ResizeObserver(request)
  observer.observe(probe)
  observer.observe(insetProbe)
  observer.observe(html)
  measure()
  return {
    refresh: request,
    // An equal-size swap can be indistinguishable when WebKit masks screenX.
    // Scope a manual correction to this window, until its position changes.
    swapSide() {
      if (lastSide === 'full') return
      swapped = !swapped
      request()
    },
    dispose() {
      controller.abort()
      watchOrigin(false)
      observer.disconnect()
      cancelAnimationFrame(pending)
      probe.remove()
      for (const key of ['height', 'width', 'top', 'bottom', 'covered'])
        html.style.removeProperty('--sl-' + key)
      delete html.dataset.slAxis
      delete html.dataset.slLayout
      delete html.dataset.slWindowSide
      delete html.dataset.slSideBar
      delete html.dataset.slDuo
      html.removeAttribute('data-sl-keyboard')
      html.removeAttribute('data-sl-outer-landscape')
    },
  }
}

/** Move only the owning scroll container. Calling scrollIntoView on an editor
 * can pan the entire iOS visual viewport and move a fixed toolbar with it. */
export function revealRect(scroll: HTMLElement, rect: Pick<DOMRect, 'top' | 'bottom'>, padding = 12) {
  const area = scroll.getBoundingClientRect()
  const space = Math.min(padding, Math.max(0, (area.height - (rect.bottom - rect.top)) / 2))
  const above = rect.top - area.top - space,
    below = rect.bottom - area.bottom + space
  if (above < 0) scroll.scrollTop += above
  else if (below > 0) scroll.scrollTop += below
}

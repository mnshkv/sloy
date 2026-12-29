import { backdropFor, glassProgram, type Lens } from './glass-program.js'
import { bound, meshFrames } from './shader-common.js'

export interface GlassOptions {
  /** Combined drawing area of the visible lenses. Default 192,000. */
  maxPixels?: number
  /** Additional visible surfaces keep their CSS treatment. Default 8, at most 16. */
  maxSurfaces?: number
}

interface Surface {
  el: HTMLElement
  container: HTMLElement | null
  visible: boolean
  lens?: Lens
  ctx?: CanvasRenderingContext2D
  events?: AbortController
  width: number
  height: number
  hover: number
  press: number
  dirty: boolean
}

interface Host {
  observe(el: HTMLElement): void
  unobserve(el: HTMLElement): void
  dispose(): void
}
let active: Host | undefined

function reset(item: Surface) {
  item.events?.abort()
  item.events = undefined
  item.lens = undefined
  item.hover = item.press = 0
  item.ctx?.canvas.remove()
  item.ctx = undefined
  item.el.removeAttribute('data-ready')
  item.el.removeAttribute('data-sampled')
}

function track(item: Surface, request: () => void, disabled: boolean) {
  const wrapper = item.el.parentElement!
  if (!item.el.hasAttribute('data-interactive') || disabled) {
    item.events?.abort()
    item.events = undefined
    item.hover = item.press = 0
    item.lens?.contact.fill(0, 2)
    return
  }
  if (item.events) return
  item.events = new AbortController()
  // A tab selector is deliberately behind the controls. Track their common
  // bar without redirecting pointer events or installing a second gesture.
  const bar = wrapper.parentElement?.matches('[role="tablist"]') ? wrapper.parentElement : null
  const control = bar ?? wrapper
  const options = { passive: true, signal: item.events.signal }
  let bounds: DOMRect | undefined
  let measured: Element | undefined
  const point = (event: PointerEvent) => {
    if (!item.lens || !event.isPrimary) return
    const type = event.type
    const selected =
      bar && event.target instanceof Element
        ? event.target.closest<HTMLElement>('[role="tab"][aria-selected="true"]')
        : null
    const exit =
      (bar && !selected) ||
      type === 'pointerleave' ||
      type === 'pointercancel' ||
      (type === 'pointerup' && event.pointerType !== 'mouse')
    item.hover = exit ? 0 : 1
    if (!exit && type === 'pointerdown') {
      item.press = 1
      // A short touch may be released before the next animation frame.
      item.lens.contact[2] = Math.max(0.7, item.lens.contact[2])
      item.lens.contact[3] = Math.max(0.5, item.lens.contact[3])
    }
    if (exit || type === 'pointerup') item.press = 0
    if (exit) bounds = undefined
    else {
      const target = selected ?? item.el
      if (!bounds || measured !== target || type === 'pointerenter' || type === 'pointerdown') {
        measured = target
        bounds = target.getBoundingClientRect()
      }
      item.lens.contact[0] = (event.clientX - bounds.left) / Math.max(bounds.width, 1)
      item.lens.contact[1] = (event.clientY - bounds.top) / Math.max(bounds.height, 1)
    }
    item.dirty = true
    request()
  }
  for (const event of [
    'pointerenter',
    'pointermove',
    'pointerleave',
    'pointerdown',
    'pointerup',
    'pointercancel',
  ] as const)
    control.addEventListener(event, point, options)
}

function approach(from: number, to: number, amount: number) {
  return Math.abs(from - to) < 0.005 ? to : from + (to - from) * amount
}

/** Enable the optional, demand-driven liquid glass host. One offscreen WebGL
 * context shades all visible lenses. Only the decorative layer gets a bitmap. */
export function enableLiquidGlass(options: GlassOptions = {}): { dispose(): void } {
  if (active) return active
  if (
    typeof window === 'undefined' ||
    !window.customElements ||
    !window.IntersectionObserver ||
    !window.ResizeObserver
  )
    return { dispose() {} }

  const maxPixels = bound(options.maxPixels, 192_000, 512_000)
  const limit = Math.min(maxPixels, bound(options.maxSurfaces, 8, 16))
  const surfaces = new Map<HTMLElement, Surface>()
  const drawing = new Set<Surface>()
  const media = [
    '(prefers-reduced-motion: reduce)',
    '(prefers-reduced-transparency: reduce)',
    '(prefers-contrast: more)',
    '(forced-colors: active)',
  ].map(query => matchMedia(query))
  const connection = (navigator as Navigator & { connection?: EventTarget & { saveData?: boolean } })
    .connection
  const events = new AbortController()
  const listen = { signal: events.signal }
  const canvas = document.createElement('canvas')
  let gl: WebGL2RenderingContext | null = null
  let program: ReturnType<typeof glassProgram>
  let ready = false
  let suspended = false
  let lost = false
  let failed = false
  let geometry = false
  let pending = 0
  let previous = 0

  function stop() {
    if (pending) cancelAnimationFrame(pending)
    pending = previous = 0
    content.disconnect()
    for (const item of drawing) reset(item)
    drawing.clear()
    program?.retain(new Set())
  }

  function request() {
    if (!pending) pending = requestAnimationFrame(frame)
  }

  function invalidate() {
    if (
      !surfaces.size ||
      lost ||
      failed ||
      suspended ||
      document.hidden ||
      connection?.saveData ||
      media.some(query => query.matches)
    )
      return stop()
    geometry = true
    request()
  }

  function layout() {
    geometry = false
    content.disconnect()
    const modal = document.querySelector('dialog[open]')
    const images = new Set<HTMLImageElement>()
    let width = 0,
      height = 0,
      area = 0
    const chosen = new Set<Surface>()
    for (const item of surfaces.values()) {
      const { el } = item
      if (chosen.size === limit) break
      if (
        !item.visible ||
        el.closest('[hidden],[inert]') ||
        el.parentElement?.hasAttribute('data-glass-inactive') ||
        (modal && !el.closest('dialog[open]'))
      )
        continue
      const rect = el.getBoundingClientRect()
      if (rect.width < 1 || rect.height < 1) continue
      const style = getComputedStyle(el)
      if (style.visibility !== 'visible') continue
      const radius = Math.min(rect.width / 2, rect.height / 2, parseFloat(style.borderTopLeftRadius) || 0)
      // Glass Prominent has its own colored backing. Only the specular
      // layer is transparent, so a photo texture would never be visible.
      const wrapper = el.parentElement!
      const button = wrapper.querySelector(':scope > .sl-glass-content > .sl-button')
      const disabled = !!button?.matches(':disabled')
      const backdrop =
        wrapper.hasAttribute('data-prominent') && !disabled ? undefined : backdropFor(wrapper, rect)
      // A replacement background, changed inset or corner radius can keep the
      // same measured size. Observe these boundaries only for active lenses.
      const styles = { attributes: true, attributeFilter: ['style'] }
      content.observe(wrapper, styles)
      // A local control can be replaced or disabled without changing size.
      if (el.nextElementSibling) content.observe(el.nextElementSibling, { childList: true })
      if (button) content.observe(button, { attributeFilter: ['disabled'] })
      if (item.container) {
        content.observe(item.container, { ...styles, childList: true })
        for (
          let branch = el.parentElement!.parentElement;
          branch && branch !== item.container;
          branch = branch.parentElement
        )
          content.observe(branch, { ...styles, childList: true })
      }
      if (backdrop) content.observe(backdrop.layer, styles)
      if (backdrop?.image) images.add(backdrop.image)
      item.lens = {
        rect,
        radius,
        backdrop,
        strength: Number(el.dataset.refraction ?? 70) / 100,
        blur: parseFloat(style.getPropertyValue('--sl-lens-blur')) || 6,
        light: parseFloat(style.getPropertyValue('--sl-lens-light')) || 0.25,
        contact: item.lens?.contact ?? new Float32Array([0.5, 0.5, 0, 0]),
      }
      track(item, request, disabled)
      chosen.add(item)
      area += rect.width * rect.height
      width = Math.max(width, rect.width)
      height = Math.max(height, rect.height)
    }
    for (const item of drawing) if (!chosen.has(item)) reset(item)
    drawing.clear()
    program?.retain(images)
    if (!chosen.size) return
    // Bound both the shared scratch buffer and the sum of every visible bitmap.
    const scale = Math.min(
      1.5,
      devicePixelRatio || 1,
      1024 / Math.max(width, height),
      Math.sqrt(maxPixels / Math.max(area, width * height)),
    )
    const w = Math.max(1, Math.min(maxPixels, Math.floor(width * scale)))
    const h = Math.max(1, Math.min(Math.floor(maxPixels / w), Math.floor(height * scale)))
    if (canvas.width !== w) canvas.width = w
    if (canvas.height !== h) canvas.height = h
    let budget = maxPixels
    for (const item of chosen) {
      const { rect } = item.lens!
      const available = budget - (chosen.size - drawing.size - 1)
      item.width = Math.max(1, Math.min(w, available, Math.floor(rect.width * scale)))
      item.height = Math.max(
        1,
        Math.min(h, Math.floor(available / item.width), Math.floor(rect.height * scale)),
      )
      budget -= item.width * item.height
      item.dirty = true
      drawing.add(item)
    }
  }

  function draw(item: Surface, amount: number) {
    const { el, width, height, lens } = item
    if (!lens || !program) return
    const contact = lens.contact
    contact[2] = approach(contact[2], item.hover, amount)
    contact[3] = approach(contact[3], item.press, amount)
    item.dirty = contact[2] !== item.hover || contact[3] !== item.press
    if (item.dirty) request()
    const ctx = (item.ctx ??= document.createElement('canvas').getContext('2d') ?? undefined)
    if (!ctx) return
    if (ctx.canvas.width !== width) ctx.canvas.width = width
    if (ctx.canvas.height !== height) ctx.canvas.height = height
    const sampled = program.draw(lens, width, height)
    ctx.globalCompositeOperation = 'copy'
    ctx.drawImage(canvas, 0, canvas.height - height, width, height, 0, 0, width, height)
    if (!ctx.canvas.parentElement) el.append(ctx.canvas)
    el.toggleAttribute('data-ready', true)
    el.toggleAttribute('data-sampled', sampled)
  }

  function frame(now: number) {
    pending = 0
    try {
      if (geometry) layout()
      if (!drawing.size) return
      if (!ready) {
        gl ??= canvas.getContext('webgl2', {
          alpha: true,
          antialias: false,
          depth: false,
          stencil: false,
          premultipliedAlpha: true,
          powerPreference: 'low-power',
        })
        if (gl) program ??= glassProgram(gl)
        const status = program?.prepare()
        if (status === 'pending') return request()
        if (status !== 'ready') return fail()
        ready = true
      }
      const amount = 1 - Math.exp(-Math.min(32, previous ? now - previous : 16) / 68)
      for (const item of drawing) if (item.dirty) draw(item, amount)
      previous = pending ? now : 0
    } catch {
      // Privacy modes can throw on context creation or cross-canvas copies.
      fail()
    }
  }

  function fail() {
    failed = true
    stop()
    program?.dispose()
    program = undefined
  }

  const size = new ResizeObserver(invalidate)
  const visibility = new IntersectionObserver(
    entries => {
      for (const entry of entries) {
        const item = surfaces.get(entry.target as HTMLElement)
        if (item) item.visible = entry.isIntersecting && entry.intersectionRatio > 0
      }
      invalidate()
    },
    { threshold: [0, 0.001] },
  )
  const layers = new MutationObserver(invalidate)
  const content = new MutationObserver(invalidate)
  const containers = new Map<HTMLElement, number>()
  const host: Host = {
    observe(el) {
      if (surfaces.has(el)) return
      if (!surfaces.size)
        layers.observe(document, {
          subtree: true,
          attributes: true,
          attributeFilter: [
            'hidden',
            'inert',
            'open',
            'data-glass',
            'data-glass-size',
            'data-glass-inactive',
            'data-prominent',
            'data-refraction',
            'data-interactive',
            'data-colors',
            'data-fit',
            'data-loaded',
            'data-sl-anchor',
            'data-theme',
            'data-sl-theme',
          ],
        })
      const container = el.closest<HTMLElement>('.sl-zstack,.sl-overlay')
      if (container) {
        containers.set(container, (containers.get(container) ?? 0) + 1)
        size.observe(container)
      }
      surfaces.set(el, {
        el,
        container,
        visible: false,
        dirty: false,
        width: 0,
        height: 0,
        hover: 0,
        press: 0,
      })
      visibility.observe(el)
      size.observe(el)
    },
    unobserve(el) {
      const item = surfaces.get(el)
      if (!item) return
      const { container } = item
      if (container) {
        const count = containers.get(container)! - 1
        if (count) containers.set(container, count)
        else {
          size.unobserve(container)
          containers.delete(container)
        }
      }
      surfaces.delete(el)
      drawing.delete(item)
      reset(item)
      visibility.unobserve(el)
      size.unobserve(el)
      if (!surfaces.size) layers.disconnect()
      invalidate()
    },
    dispose() {
      if (active !== host) return
      active = undefined
      meshFrames.changed = undefined
      events.abort()
      layers.disconnect()
      size.disconnect()
      visibility.disconnect()
      stop()
      surfaces.clear()
      containers.clear()
      program?.dispose()
      gl?.getExtension('WEBGL_lose_context')?.loseContext()
    },
  }
  meshFrames.changed = source => {
    for (const item of drawing) {
      if (item.lens?.backdrop?.layer !== source) continue
      item.dirty = true
      request()
    }
  }
  canvas.addEventListener(
    'webglcontextlost',
    event => {
      event.preventDefault()
      lost = true
      ready = false
      program = undefined
      stop()
    },
    listen,
  )
  canvas.addEventListener(
    'webglcontextrestored',
    () => {
      failed = lost = false
      invalidate()
    },
    listen,
  )
  window.addEventListener(
    'pagehide',
    () => {
      suspended = true
      stop()
    },
    listen,
  )
  window.addEventListener(
    'pageshow',
    () => {
      suspended = false
      invalidate()
    },
    listen,
  )
  window.addEventListener('resize', invalidate, listen)
  document.addEventListener('visibilitychange', invalidate, listen)
  for (const query of media) query.addEventListener('change', invalidate, listen)
  connection?.addEventListener('change', invalidate, listen)
  active = host
  if (!customElements.get('sloy-glass')) {
    customElements.define(
      'sloy-glass',
      class extends HTMLElement {
        connectedCallback() {
          active?.observe(this)
        }
        disconnectedCallback() {
          active?.unobserve(this)
        }
      },
    )
  }
  for (const el of document.querySelectorAll<HTMLElement>('sloy-glass')) host.observe(el)
  return host
}

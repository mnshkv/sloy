import { setMeshEnabled } from './display.js'
import { bound, createProgram, meshField, meshFrames } from './shader-common.js'
import { enableLiquidGlass, type GlassOptions } from './glass-shader.js'

export { enableLiquidGlass, type GlassOptions }

/** Activate the optional renderers. Both keep their CSS fallback until a successful draw. */
export function enableShaders(options: { mesh?: MeshOptions | false; glass?: GlassOptions | false } = {}) {
  const mesh = options.mesh === false ? undefined : enableMeshGradients(options.mesh)
  const glass = options.glass === false ? undefined : enableLiquidGlass(options.glass)
  return {
    dispose() {
      glass?.dispose()
      mesh?.dispose()
    },
  }
}

/**
 * Optional host-side animation. No WebGL code is imported by the main entry.
 * All instances have a CSS background, so they can share one drawing surface.
 */
export interface MeshOptions {
  /** Upper bound on the drawing buffer, independent of screen density. Default 96,000. */
  maxPixels?: number
  /** Target draw rate, 1–60 Hz. Defaults to 30. */
  frameRate?: number
  /** Optional instrumentation. Submission time measures JavaScript, not GPU execution. */
  onFrame?: (timestamp: number, submissionMs: number) => void
}

const fragment =
  meshField +
  `
void main() {
  result = vec4(meshColor(uv), 1.0);
}`

interface Surface {
  el: HTMLElement
  visible: boolean
  width: number
  height: number
  palette: string
}
type Host = {
  observe(el: HTMLElement): void
  unobserve(el: HTMLElement): void
  change(el: HTMLElement): void
  dispose(): void
}
let active: Host | undefined

/** Call once in the browser host. The first visible animated mesh gets the canvas. */
export function enableMeshGradients(options: MeshOptions = {}): { dispose(): void } {
  if (active) return active
  if (
    typeof window === 'undefined' ||
    !window.customElements ||
    !window.IntersectionObserver ||
    !window.ResizeObserver
  )
    return { dispose() {} }

  const maxPixels = bound(options.maxPixels, 96_000, 512_000)
  const interval = 1000 / bound(options.frameRate, 30, 60)
  const onFrame = options.onFrame
  const surfaces = new Map<HTMLElement, Surface>()
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  const connection = (navigator as Navigator & { connection?: EventTarget & { saveData?: boolean } })
    .connection
  const canvas = document.createElement('canvas')
  const events = new AbortController()
  const listen = { signal: events.signal }
  let gl: WebGL2RenderingContext | null = null
  let program: ReturnType<typeof createProgram>
  let ready = false
  let failed = false
  let lost = false
  let suspended = false
  let current: Surface | undefined
  let request = 0
  let due = 0
  let last = 0
  let elapsed = 0
  let sizeChanged = true

  function stop() {
    if (request) cancelAnimationFrame(request)
    request = due = last = 0
    if (current && current.el === meshFrames.source) {
      meshFrames.source = undefined
      meshFrames.changed?.(current.el)
    }
    current = undefined
    canvas.remove()
  }

  function frame(now: number) {
    request = 0
    if (!current) return
    if (!ready) {
      try {
        gl ??= canvas.getContext('webgl2', {
          alpha: false,
          antialias: false,
          depth: false,
          stencil: false,
          powerPreference: 'low-power',
        })
        if (gl) program ??= createProgram(gl, fragment)
        const status = program?.prepare()
        if (status === 'pending') {
          request = requestAnimationFrame(frame)
          return
        }
        ready = status === 'ready'
      } catch {
        // Some privacy settings reject context creation instead of returning null.
      }
      if (!ready) {
        failed = true
        setMeshEnabled(false)
        program?.dispose()
        program = undefined
        return stop()
      }
    }
    request = requestAnimationFrame(frame)
    // WebKit can round rAF timestamps to whole milliseconds. A deadline at
    // 33.33 ms must not defer a 32–33 ms frame to the next display refresh.
    if (now + 2.5 < due) return
    due = (due && now - due < interval ? due : now) + interval
    const start = onFrame ? performance.now() : 0
    if (sizeChanged) {
      const { width, height } = current
      const scale = Math.min(1, Math.sqrt(maxPixels / (width * height)), 1024 / width, 1024 / height)
      const w = Math.max(1, Math.min(maxPixels, Math.floor(width * scale)))
      const h = Math.max(1, Math.min(Math.floor(maxPixels / w), Math.floor(height * scale)))
      if (canvas.width !== w) canvas.width = w
      if (canvas.height !== h) canvas.height = h
      gl!.viewport(0, 0, w, h)
      sizeChanged = false
    }
    if (last) elapsed += Math.min(now - last, 1000)
    last = now
    program!.setMesh(current.palette, elapsed / 1000)
    gl!.drawArrays(gl!.TRIANGLES, 0, 3)
    meshFrames.source = current.el
    meshFrames.seconds = elapsed / 1000
    meshFrames.changed?.(current.el)
    if (canvas.parentElement !== current.el) current.el.append(canvas)
    onFrame?.(now, performance.now() - start)
  }

  function select() {
    if (failed || lost || suspended || document.hidden || motion.matches || connection?.saveData)
      return stop()
    let next: Surface | undefined
    const modal = document.querySelector('dialog[open]')
    for (const surface of surfaces.values()) {
      if (!surface.visible || surface.width <= 0 || surface.height <= 0 || !surface.palette) continue
      if (surface.el.closest('[hidden],[inert]') || (modal && !surface.el.closest('dialog[open]'))) continue
      next = surface
      break
    }
    if (current === next) return
    stop()
    if (next) {
      current = next
      sizeChanged = true
      request = requestAnimationFrame(frame)
    }
  }

  const size = new ResizeObserver(entries => {
    for (const { target, contentRect } of entries) {
      const item = surfaces.get(target as HTMLElement)
      if (item) {
        item.width = contentRect.width
        item.height = contentRect.height
        if (item === current) sizeChanged = true
      }
    }
    select()
  })
  const visibility = new IntersectionObserver(
    entries => {
      for (const entry of entries) {
        const item = surfaces.get(entry.target as HTMLElement)
        if (item) item.visible = entry.isIntersecting && entry.intersectionRatio > 0
      }
      select()
    },
    { threshold: [0, 0.001] },
  )
  const layers = new MutationObserver(select)

  const host: Host = {
    observe(el) {
      if (surfaces.has(el) || !el.hasAttribute('data-animated')) return
      if (!surfaces.size)
        layers.observe(document, {
          subtree: true,
          attributes: true,
          attributeFilter: ['hidden', 'inert', 'open'],
        })
      surfaces.set(el, { el, visible: false, width: 0, height: 0, palette: el.dataset.colors ?? '' })
      visibility.observe(el)
      size.observe(el)
    },
    unobserve(el) {
      if (!surfaces.delete(el)) return
      visibility.unobserve(el)
      size.unobserve(el)
      if (!surfaces.size) layers.disconnect()
      select()
    },
    change(el) {
      if (!el.isConnected || !el.hasAttribute('data-animated')) return host.unobserve(el)
      const item = surfaces.get(el)
      if (!item) return host.observe(el)
      item.palette = el.dataset.colors ?? ''
      select()
    },
    dispose() {
      if (active !== host) return
      active = undefined
      setMeshEnabled(false)
      stop()
      events.abort()
      layers.disconnect()
      size.disconnect()
      visibility.disconnect()
      surfaces.clear()
      program?.dispose()
      gl?.getExtension('WEBGL_lose_context')?.loseContext()
    },
  }
  canvas.addEventListener(
    'webglcontextlost',
    e => {
      e.preventDefault()
      lost = true
      setMeshEnabled(false)
      program = undefined
      ready = false
      stop()
    },
    listen,
  )
  canvas.addEventListener(
    'webglcontextrestored',
    () => {
      failed = lost = false
      setMeshEnabled(true)
      select()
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
      select()
    },
    listen,
  )
  document.addEventListener('visibilitychange', select, listen)
  motion.addEventListener('change', select, listen)
  connection?.addEventListener('change', select, listen)
  active = host
  setMeshEnabled(true)
  if (!customElements.get('sloy-mesh')) {
    customElements.define(
      'sloy-mesh',
      class extends HTMLElement {
        static observedAttributes = ['data-animated', 'data-colors']
        connectedCallback() {
          active?.observe(this)
        }
        disconnectedCallback() {
          active?.unobserve(this)
        }
        attributeChangedCallback() {
          active?.change(this)
        }
      },
    )
  }
  for (const el of document.querySelectorAll<HTMLElement>('sloy-mesh')) host.observe(el)
  return host
}

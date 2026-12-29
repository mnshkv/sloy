import { createProgram, meshFrames } from './shader-common.js'
import { liquidGlass } from './glass-optics.js'

export interface Backdrop {
  layer: HTMLElement
  image?: HTMLImageElement
  rect: DOMRect
}

export interface Lens {
  rect: DOMRect
  radius: number
  strength: number
  blur: number
  light: number
  contact: Float32Array
  backdrop?: Backdrop
}

// Sample only the layer immediately behind this overlay. Never capture
// arbitrary DOM or issue an additional request for the image.
export function backdropFor(element: HTMLElement, lens: DOMRect): Backdrop | undefined {
  let branch = element
  while (branch.parentElement && !branch.parentElement.matches('.sl-zstack,.sl-overlay')) {
    if (!branch.parentElement.matches('.sl-padding,.sl-row,.sl-column,.sl-grid,.sl-adaptive')) return
    branch = branch.parentElement
  }
  const layer = branch.previousElementSibling
  if (!(layer instanceof HTMLElement) || !layer.matches('.sl-image[data-loaded],.sl-mesh[data-colors]'))
    return
  const box = layer.getBoundingClientRect()
  function covers(rect: DOMRect) {
    return (
      rect.left <= lens.left + 0.25 &&
      rect.top <= lens.top + 0.25 &&
      rect.right >= lens.right - 0.25 &&
      rect.bottom >= lens.bottom - 0.25
    )
  }
  if (!covers(box)) return
  if (layer.matches('.sl-mesh')) return { layer, rect: box }
  const image = layer.querySelector('img')
  if (!image?.complete || !image.naturalWidth || !image.naturalHeight) return
  const url = new URL(image.currentSrc || image.src, document.baseURI)
  if (url.protocol !== 'data:' && (url.origin !== location.origin || url.origin === 'null')) return
  const fit = layer.dataset.fit === 'contain' ? Math.min : Math.max
  const scale = fit(box.width / image.naturalWidth, box.height / image.naturalHeight)
  const w = image.naturalWidth * scale
  const h = image.naturalHeight * scale
  const rect = new DOMRect(box.left + (box.width - w) / 2, box.top + (box.height - h) / 2, w, h)
  if (covers(rect)) return { layer, image, rect }
}

function upload(gl: WebGL2RenderingContext, image: HTMLImageElement) {
  // Keep a bounded texture even when the original photo is much larger.
  const scale = Math.min(1, 1024 / Math.max(image.naturalWidth, image.naturalHeight))
  const w = Math.max(1, Math.round(image.naturalWidth * scale))
  const h = Math.max(1, Math.round(image.naturalHeight * scale))
  const texture = gl.createTexture()
  if (!texture) return
  try {
    let pixels: HTMLImageElement | HTMLCanvasElement = image
    if (scale < 1) {
      pixels = document.createElement('canvas')
      pixels.width = w
      pixels.height = h
      const ctx = pixels.getContext('2d')
      if (!ctx) {
        gl.deleteTexture(texture)
        return
      }
      ctx.drawImage(image, 0, 0, w, h)
    }
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
    gl.generateMipmap(gl.TEXTURE_2D)
    if (gl.getError() === gl.NO_ERROR) return { texture, width: w }
  } catch {
    // Cross-origin redirects, revoked blobs and restricted images keep CSS blur.
  }
  gl.deleteTexture(texture)
}

export function glassProgram(gl: WebGL2RenderingContext) {
  const shader = createProgram(gl, liquidGlass)
  if (!shader) return
  const textures = new Map<HTMLImageElement, ReturnType<typeof upload>>()
  let empty: WebGLTexture | null = null
  const location = (name: string) => gl.getUniformLocation(shader.program, name)
  function uniforms() {
    return {
      extent: location('extent'),
      radius: location('radius'),
      strength: location('strength'),
      light: location('lightIntensity'),
      contact: location('contact'),
      sourceKind: location('sourceKind'),
      region: location('region'),
      meshSize: location('meshSize'),
      softness: location('softness'),
    }
  }
  let u: ReturnType<typeof uniforms>
  return {
    prepare() {
      const status = shader.prepare()
      if (status !== 'ready') return status
      u = uniforms()
      // The sampler must always be complete, including on a mesh or DOM background.
      empty = gl.createTexture()
      if (!empty) return 'failed'
      gl.bindTexture(gl.TEXTURE_2D, empty)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
      return 'ready'
    },
    draw(lens: Lens, w: number, h: number) {
      const { rect, radius, contact, strength, backdrop } = lens
      let mode = 0
      let texture = empty
      if (backdrop) {
        const { layer, image, rect: box } = backdrop
        gl.uniform4f(
          u.region,
          (rect.x - box.x) / box.width,
          (rect.y - box.y) / box.height,
          rect.width / box.width,
          rect.height / box.height,
        )
        if (image) {
          if (!textures.has(image)) textures.set(image, upload(gl, image))
          const photo = textures.get(image)
          if (photo) {
            mode = 1
            texture = photo.texture
            gl.uniform1f(u.softness, Math.log2((lens.blur * photo.width) / box.width))
          }
        } else {
          mode = meshFrames.source === layer ? 3 : 2
          shader.setMesh(layer.dataset.colors!, meshFrames.seconds)
          gl.uniform2f(u.meshSize, box.width, box.height)
        }
      }
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.uniform1i(u.sourceKind, mode)
      gl.uniform2f(u.extent, rect.width, rect.height)
      gl.uniform1f(u.radius, radius)
      gl.uniform1f(u.strength, strength)
      gl.uniform1f(u.light, lens.light)
      gl.uniform4fv(u.contact, contact)
      gl.viewport(0, 0, w, h)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      return mode !== 0
    },
    retain(images: ReadonlySet<HTMLImageElement>) {
      for (const [image, photo] of textures) {
        if (images.has(image)) continue
        if (photo) gl.deleteTexture(photo.texture)
        textures.delete(image)
      }
    },
    dispose() {
      this.retain(new Set())
      gl.deleteTexture(empty)
      shader.dispose()
    },
  }
}

import { h } from './dom.js'
import { colorVariables, type ColorRole } from './roles.js'
import { baseControlSize, type ControlSize } from './style.js'

/** Optical styling only. The content remains ordinary, accessible HTML. */
export interface Glass {
  clear?: boolean
  /** Optical profile, independent of the size of the hit target. */
  size?: ControlSize
  /** Inactive surfaces retain their content without requesting a shader. */
  active?: boolean
  /** Accent-backed regular glass, with the highlight above the tint. */
  prominent?: boolean
  tint?: ColorRole
  /** CSS pixels, clamped to half the shorter side. */
  radius?: number
  /** Percent, 0–100. */
  refraction?: number
  interactive?: boolean
}

export function glassElement() {
  const lens = document.createElement('sloy-glass')
  lens.setAttribute('aria-hidden', 'true')
  return h('div', 'sl-glass', lens, h('div', 'sl-glass-content'))
}

export function patchGlass(el: HTMLElement, material?: Glass) {
  const lens = el.firstElementChild as HTMLElement
  const type = material && (material.clear && !material.prominent ? 'clear' : 'regular')
  if (el.dataset.glass !== type) {
    if (type) el.dataset.glass = type
    else delete el.dataset.glass
  }
  if (lens.hidden === !!material) lens.hidden = !material
  const size = baseControlSize(material?.size)
  if (el.dataset.glassSize !== size) {
    if (size) el.dataset.glassSize = size
    else delete el.dataset.glassSize
  }
  el.toggleAttribute('data-glass-inactive', material?.active === false)
  const variable = (name: string, value: string) => {
    if (el.style.getPropertyValue(name) === value) return
    if (value) el.style.setProperty(name, value)
    else el.style.removeProperty(name)
  }
  const tint =
    material?.tint && Object.hasOwn(colorVariables, material.tint)
      ? material.tint
      : material?.prominent
        ? 'accent'
        : undefined
  if (material?.prominent && material.active !== false) {
    if (el.dataset.prominent !== tint) el.dataset.prominent = tint
  } else if (el.hasAttribute('data-prominent')) delete el.dataset.prominent
  variable('--sl-glass-tint', tint ? 'var(' + colorVariables[tint] + ')' : '')
  const radius = material?.radius
  variable(
    '--sl-glass-radius',
    radius !== undefined && Number.isFinite(radius) ? Math.min(65535, Math.max(0, radius)) + 'px' : '',
  )
  const amount = material?.refraction
  const strength = amount !== undefined && Number.isFinite(amount) ? Math.min(100, Math.max(0, amount)) : 70
  if (lens.dataset.refraction !== String(strength)) lens.dataset.refraction = String(strength)
  lens.toggleAttribute('data-interactive', !!material?.interactive && material.active !== false)
  return el.lastElementChild as HTMLElement
}

import { h } from './dom.js'
import { colorVariables, type ColorRole } from './roles.js'

/** Optical styling only. The content remains ordinary, accessible HTML. */
export interface Glass {
  clear?: boolean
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
  const type = material && (material.clear ? 'clear' : 'regular')
  if (el.dataset.glass !== type) {
    if (type) el.dataset.glass = type
    else delete el.dataset.glass
  }
  if (lens.hidden === !!material) lens.hidden = !material
  const variable = (name: string, value: string) => {
    if (el.style.getPropertyValue(name) === value) return
    if (value) el.style.setProperty(name, value)
    else el.style.removeProperty(name)
  }
  const tint = material?.tint
  variable(
    '--sl-glass-tint',
    tint && Object.hasOwn(colorVariables, tint) ? 'var(' + colorVariables[tint] + ')' : '',
  )
  const radius = material?.radius
  variable(
    '--sl-glass-radius',
    radius !== undefined && Number.isFinite(radius) ? Math.min(65535, Math.max(0, radius)) + 'px' : '',
  )
  const amount = material?.refraction
  const strength =
    amount !== undefined && Number.isFinite(amount)
      ? Math.min(100, Math.max(0, amount))
      : material?.clear
        ? 85
        : 65
  if (lens.dataset.refraction !== String(strength)) lens.dataset.refraction = String(strength)
  lens.toggleAttribute('data-interactive', !!material?.interactive)
  return el.lastElementChild as HTMLElement
}

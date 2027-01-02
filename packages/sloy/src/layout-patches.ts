import type { Anchor, Insets } from './layout.js'

function unit(n: number) {
  return Math.max(0, Math.min(65535, Math.round(n)))
}
function px(n?: number) {
  return n != null && Number.isFinite(n) ? unit(n) + 'px' : undefined
}
function set(el: HTMLElement, property: string, value?: string) {
  const existing = el.style.getPropertyValue(property)
  if (value === undefined) {
    if (existing) el.style.removeProperty(property)
  } else if (existing !== value) el.style.setProperty(property, value)
}
function role(el: HTMLElement, attribute: string, value?: string) {
  if (value) {
    if (el.getAttribute(attribute) !== value) el.setAttribute(attribute, value)
  } else if (el.hasAttribute(attribute)) el.removeAttribute(attribute)
}

export function patchInsets(el: HTMLElement, [top, end, bottom, start]: Insets) {
  set(el, 'padding-block-start', px(top))
  set(el, 'padding-inline-end', px(end))
  set(el, 'padding-block-end', px(bottom))
  set(el, 'padding-inline-start', px(start))
}
export function patchGrid(el: HTMLElement, min: number) {
  set(el, '--sl-cell-width', px(Math.max(1, min)))
}
export function patchBreakpoint(el: HTMLElement, breakpoint: number) {
  set(el, '--sl-adaptive-at', px(breakpoint))
}
export function patchAnchor(el: HTMLElement, anchor: Anchor) {
  role(el, 'data-sl-anchor', anchor)
}

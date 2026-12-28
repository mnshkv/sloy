/** Lengths are CSS pixels. Alignment uses logical start/end in both directions. */
export type Axis = 'horizontal' | 'vertical'
export type Align = 'start' | 'center' | 'end' | 'stretch' | 'baseline'
export type Justify = 'start' | 'center' | 'end' | 'spaceBetween' | 'spaceAround' | 'spaceEvenly'
export type Anchor =
  'topStart' | 'top' | 'topEnd' | 'start' | 'center' | 'end' | 'bottomStart' | 'bottom' | 'bottomEnd'
export type Surface = 'panel' | 'soft' | 'tint' | 'accent'
export type TextStyle = 'title' | 'headline' | 'body' | 'label' | 'caption'
export type Length = 'fill' | number
export type Insets = readonly [top: number, end: number, bottom: number, start: number]
export type Layout = {
  gap?: number
  align?: Align
  justify?: Justify
  wrap?: boolean
  weight?: number
  width?: Length
  height?: Length
  maxWidth?: number
  minHeight?: number
  cornerRadius?: number
  surface?: Surface
  textStyle?: TextStyle
  /** A local stacking context. The host leaves isolation untouched when omitted. */
  isolation?: boolean
}

const alignment = {
  start: 'flex-start',
  center: 'center',
  end: 'flex-end',
  stretch: 'stretch',
  baseline: 'baseline',
}
const distribution = {
  start: 'flex-start',
  center: 'center',
  end: 'flex-end',
  spaceBetween: 'space-between',
  spaceAround: 'space-around',
  spaceEvenly: 'space-evenly',
}

function unit(n: number) {
  return Math.max(0, Math.min(65535, Math.round(n)))
}
function px(n?: number) {
  return n != null && Number.isFinite(n) ? unit(n) + 'px' : undefined
}
function length(n?: Length) {
  return n === 'fill' ? '100%' : px(n)
}
function set(el: HTMLElement, property: string, value?: string) {
  // Work only on style declarations. A repeated render performs no layout reads.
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

export function layoutBinding(el: HTMLElement) {
  // A form control may have user-resized dimensions or app-authored inline
  // styles. Restore only declarations this binding has taken over.
  const owned = new Map<string, { value: string; original: string; priority: string }>()
  const apply = (property: string, value?: string) => {
    const previous = owned.get(property)
    if (value === undefined) {
      if (!previous) return
      if (previous.original) el.style.setProperty(property, previous.original, previous.priority)
      else el.style.removeProperty(property)
      owned.delete(property)
    } else if (previous?.value !== value) {
      const state = previous ?? {
        value,
        original: el.style.getPropertyValue(property),
        priority: el.style.getPropertyPriority(property),
      }
      state.value = value
      owned.set(property, state)
      el.style.setProperty(property, value, state.priority)
    }
  }
  return (layout: Layout = {}) => {
    // Only these fields can enter the host, never arbitrary CSS from the wire.
    const { gap, align, justify, wrap, weight, width, height, maxWidth, minHeight, cornerRadius } = layout
    const max = px(maxWidth)
    apply('gap', px(gap))
    apply('align-items', align && Object.hasOwn(alignment, align) ? alignment[align] : undefined)
    apply(
      'justify-content',
      justify && Object.hasOwn(distribution, justify) ? distribution[justify] : undefined,
    )
    apply('flex-wrap', wrap === undefined ? undefined : wrap ? 'wrap' : 'nowrap')
    apply(
      'flex',
      weight != null && Number.isFinite(weight)
        ? unit(weight) === 0
          ? '0 0 auto'
          : unit(weight) + ' 1 0px'
        : undefined,
    )
    apply('width', length(width))
    apply('height', length(height))
    apply('max-width', max ? 'min(100%, ' + max + ')' : width !== undefined ? '100%' : undefined)
    apply('min-height', px(minHeight))
    apply('border-radius', px(cornerRadius))
    apply('isolation', layout.isolation === undefined ? undefined : layout.isolation ? 'isolate' : 'auto')
    role(el, 'data-sl-surface', layout.surface)
    role(el, 'data-sl-text-style', layout.textStyle)
  }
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
export function patchAnchor(el: HTMLElement, anchor: Anchor) {
  role(el, 'data-sl-anchor', anchor)
}

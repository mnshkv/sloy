import { colorVariables, type ColorRole } from './roles.js'

/** Lengths are CSS pixels. Alignment uses logical start/end in both directions. */
export type Axis = 'horizontal' | 'vertical'
export type Align = 'start' | 'center' | 'end' | 'stretch' | 'baseline'
export type Justify = 'start' | 'center' | 'end' | 'spaceBetween' | 'spaceAround' | 'spaceEvenly'
export type Anchor =
  'topStart' | 'top' | 'topEnd' | 'start' | 'center' | 'end' | 'bottomStart' | 'bottom' | 'bottomEnd'
export type Surface = 'panel' | 'soft' | 'tint' | 'accent'
export type TextStyle = 'title' | 'headline' | 'body' | 'label' | 'caption'
export type TextAlign = 'start' | 'center' | 'end' | 'justify'
export type FontWeight = 'light' | 'regular' | 'medium' | 'semibold' | 'bold' | 'heavy'
export type Shadow = 'none' | 'small' | 'medium' | 'large'
export type Border = { width: number; color: ColorRole }
export type Length = 'fill' | number
export type Insets = readonly [top: number, end: number, bottom: number, start: number]
export type Layout = {
  gap?: number
  listRowInsets?: readonly [leading: number, trailing: number]
  align?: Align
  alignSelf?: Align
  pushToEnd?: boolean
  justify?: Justify
  wrap?: boolean
  weight?: number
  width?: Length
  height?: Length
  minWidth?: number
  maxWidth?: number
  minHeight?: number
  maxHeight?: number
  aspectRatio?: readonly [width: number, height: number]
  cornerRadius?: number
  surface?: Surface
  textStyle?: TextStyle
  textAlign?: TextAlign
  fontWeight?: FontWeight
  italic?: boolean
  monospacedDigits?: boolean
  underline?: boolean
  strikethrough?: boolean
  /** Visible lines for text and headings. Zero restores unrestricted text. */
  lineLimit?: number
  foreground?: ColorRole
  background?: ColorRole
  border?: Border
  shadow?: Shadow
  opacity?: number
  clipped?: boolean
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
const weights = { light: '300', regular: '400', medium: '500', semibold: '600', bold: '700', heavy: '800' }
const textAlignment = { start: 'start', center: 'center', end: 'end', justify: 'justify' }
function color(role?: ColorRole) {
  return role && Object.hasOwn(colorVariables, role)
    ? 'var(' + colorVariables[role] + ', currentColor)'
    : undefined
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
  const adaptive = el.classList.contains('sl-adaptive')
  const card = el.classList.contains('sl-card')
  const gapProperty = adaptive ? '--sl-adaptive-gap' : 'gap'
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
    const min = px(layout.minWidth)
    apply(gapProperty, px(gap))
    const row = layout.listRowInsets
    apply('--sl-list-leading', px(row?.[0]))
    apply('--sl-list-trailing', px(row?.[1]))
    role(el, 'data-sl-row-insets', row ? 'custom' : undefined)
    apply('align-items', align && Object.hasOwn(alignment, align) ? alignment[align] : undefined)
    const self = layout.alignSelf
    apply('align-self', self && Object.hasOwn(alignment, self) ? alignment[self] : undefined)
    apply('margin-inline-start', layout.pushToEnd ? 'auto' : undefined)
    apply(
      'justify-content',
      justify && Object.hasOwn(distribution, justify) ? distribution[justify] : undefined,
    )
    // Adaptive groups own wrapping. Forcing nowrap would expose the
    // over-width column gap that moves a narrow group onto separate lines.
    apply('flex-wrap', adaptive || wrap === undefined ? undefined : wrap ? 'wrap' : 'nowrap')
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
    apply('min-width', min ? 'min(100%, ' + min + ')' : undefined)
    apply('max-width', max ? 'min(100%, ' + max + ')' : width !== undefined ? '100%' : undefined)
    apply('min-height', px(minHeight))
    apply('max-height', px(layout.maxHeight))
    const ratio = layout.aspectRatio
    apply(
      'aspect-ratio',
      Array.isArray(ratio) &&
        ratio.length === 2 &&
        ratio.every(n => Number.isInteger(n) && n > 0 && n <= 65535)
        ? ratio[0] + ' / ' + ratio[1]
        : undefined,
    )
    apply('border-radius', px(cornerRadius))
    const { textAlign, fontWeight, lineLimit, opacity, border } = layout
    apply(
      'text-align',
      textAlign && Object.hasOwn(textAlignment, textAlign) ? textAlignment[textAlign] : undefined,
    )
    apply('font-weight', fontWeight && Object.hasOwn(weights, fontWeight) ? weights[fontWeight] : undefined)
    const { italic, monospacedDigits, underline, strikethrough } = layout
    apply('font-style', italic == null ? undefined : italic ? 'italic' : 'normal')
    apply(
      'font-variant-numeric',
      monospacedDigits == null ? undefined : monospacedDigits ? 'tabular-nums' : 'normal',
    )
    apply(
      'text-decoration-line',
      underline == null && strikethrough == null
        ? undefined
        : [underline && 'underline', strikethrough && 'line-through'].filter(Boolean).join(' ') || 'none',
    )
    apply('color', color(layout.foreground))
    apply('background-color', color(layout.background))
    // Let the card's supporting text inherit an explicit ink and avoid
    // painting a second outline inside an app-supplied border.
    if (card) {
      role(el, 'data-sl-card-foreground', layout.foreground)
      role(el, 'data-sl-card-border', border ? 'custom' : undefined)
    }
    apply(
      'opacity',
      opacity != null && Number.isFinite(opacity) ? String(Math.max(0, Math.min(1, opacity))) : undefined,
    )
    // Preserve independent authored declarations (e.g. a bottom border or a
    // horizontal scroller) when a modifier is removed from a reused element.
    apply('overflow-x', layout.clipped ? 'clip' : undefined)
    apply('overflow-y', layout.clipped ? 'clip' : undefined)
    if (border || owned.has('border-top-width')) {
      const ink = color(border?.color)
      const stroke = ink && px(border?.width)
      for (const side of ['top', 'right', 'bottom', 'left']) {
        const prefix = 'border-' + side
        apply(prefix + '-width', stroke)
        apply(prefix + '-style', stroke ? 'solid' : undefined)
        apply(prefix + '-color', stroke ? ink : undefined)
      }
    }
    const lines = lineLimit != null && Number.isFinite(lineLimit) ? unit(lineLimit) : 0
    apply('--sl-line-limit', lines ? String(lines) : undefined)
    role(el, 'data-sl-limited', lines ? 'true' : undefined)
    role(el, 'data-sl-shadow', layout.shadow)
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
export function patchBreakpoint(el: HTMLElement, breakpoint: number) {
  set(el, '--sl-adaptive-at', px(breakpoint))
}
export function patchAnchor(el: HTMLElement, anchor: Anchor) {
  role(el, 'data-sl-anchor', anchor)
}

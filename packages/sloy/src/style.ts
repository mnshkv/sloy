import { layoutBinding, type Layout } from './layout.js'

/** A theme supplies defaults. Applications can override just the colors
 * they own with pairs of 24-bit RGB values for the two color schemes. */
export const colorVariables = {
  accent: '--sl-accent',
  onAccent: '--sl-on-accent',
  background: '--sl-soft',
  panel: '--sl-panel',
  text: '--sl-text',
  muted: '--sl-muted',
  divider: '--sl-line',
  danger: '--sl-danger',
  onDanger: '--sl-on-danger',
  outline: '--sl-outline',
  secondaryContainer: '--sl-secondary',
  onSecondaryContainer: '--sl-on-secondary',
} as const
export type ColorRole = keyof typeof colorVariables
export type ColorPair = readonly [light: number, dark: number]
const inkOn: Partial<Record<ColorRole, ColorRole>> = {
  onAccent: 'accent',
  onDanger: 'danger',
  onSecondaryContainer: 'secondaryContainer',
}
const roles = Object.keys(colorVariables) as ColorRole[]
export function colorHex(value: number) {
  return '#' + (value & 0xffffff).toString(16).padStart(6, '0')
}
export function colorLuminance(value: number) {
  const linear = (component: number) => {
    const c = (component & 255) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * linear(value >> 16) + 0.7152 * linear(value >> 8) + 0.0722 * linear(value)
}
export function contrastingInk(value: number) {
  const brightness = colorLuminance(value) + 0.05
  return brightness / 0.05 >= 1.05 / brightness ? 0 : 0xffffff
}
function valid(pair?: ColorPair): pair is ColorPair {
  return !!pair && Number.isInteger(pair[0]) && Number.isInteger(pair[1])
}

/** Metrics in CSS pixels. Theme names are selectors, never raw CSS. */
export type Theme = {
  name?: string
  radius?: number
  spacing?: number
  controlHeight?: number
  colors?: Partial<Record<ColorRole, ColorPair>>
}
export type ButtonStyle = 'prominent' | 'tinted' | 'bordered' | 'plain' | 'destructive'
export type ViewStyle = { name?: string; buttonStyle?: ButtonStyle; theme?: Theme; layout?: Layout }

const dimensions = [
  ['radius', '--sl-radius', 0, 48],
  ['spacing', '--sl-spacing', 0, 64],
  ['controlHeight', '--sl-control-height', 44, 88],
] as const

function modifier<T extends string | undefined>(el: HTMLElement, key: string, previous: T, value: T): T {
  if (previous !== value) {
    if (value) el.setAttribute(key, value)
    else el.removeAttribute(key)
  }
  return value
}

/** Own only the named theme and the explicit overrides while they are in use.
 * A theme can be cleared without erasing the developer's existing inline CSS. */
export function createThemeScope(el: HTMLElement) {
  const overrides = new Map<string, [string, string]>()
  let original: string | null | undefined
  let hasColors = false
  function property(name: string, value?: string) {
    const previous = overrides.get(name)
    if (value !== undefined) {
      const old = el.style.getPropertyValue(name)
      if (!previous) overrides.set(name, [old, el.style.getPropertyPriority(name)])
      if (old !== value) el.style.setProperty(name, value, overrides.get(name)![1])
    } else if (previous) {
      if (previous[0]) el.style.setProperty(name, previous[0], previous[1])
      else el.style.removeProperty(name)
      overrides.delete(name)
    }
  }
  function update(theme?: Theme) {
    if (theme?.name) {
      if (original === undefined) original = el.getAttribute('data-sl-theme')
      if (el.getAttribute('data-sl-theme') !== theme.name) el.setAttribute('data-sl-theme', theme.name)
    } else if (original !== undefined) {
      if (original === null) el.removeAttribute('data-sl-theme')
      else el.setAttribute('data-sl-theme', original)
      original = undefined
    }
    for (const [key, name, min, max] of dimensions) {
      const value = theme?.[key]
      property(
        name,
        value != null && Number.isFinite(value)
          ? Math.min(max, Math.max(min, Math.round(value))) + 'px'
          : undefined,
      )
    }
    const colors = theme?.colors
    if (colors || hasColors) {
      for (const role of roles) {
        let pair = colors?.[role]
        const on = inkOn[role]
        const background = on && colors?.[on]
        if (!pair && valid(background)) {
          pair = [contrastingInk(background[0]), contrastingInk(background[1])]
        }
        property(
          colorVariables[role],
          valid(pair) ? 'light-dark(' + colorHex(pair[0]) + ', ' + colorHex(pair[1]) + ')' : undefined,
        )
      }
      hasColors = !!colors
    }
  }
  return { update, dispose: () => update() }
}

// Snapshot primitive modifiers independently. A JavaScript client can edit
// the same style object between frames. Layout and theme own their own CSS.
export type StyleState = {
  name?: string
  buttonStyle?: ButtonStyle
  scope?: ReturnType<typeof createThemeScope>
  layout?: ReturnType<typeof layoutBinding>
}
export function patchStyle(el: HTMLElement, previous?: StyleState, style?: ViewStyle) {
  const state = previous ?? {}
  state.name = modifier(el, 'data-sl-style', state.name, style?.name)
  if (style?.layout) (state.layout ??= layoutBinding(el))(style.layout)
  else if (state.layout) {
    state.layout()
    state.layout = undefined
  }
  state.buttonStyle = modifier(el, 'data-sl-button-style', state.buttonStyle, style?.buttonStyle)
  if (style?.theme) (state.scope ??= createThemeScope(el)).update(style.theme)
  else if (state.scope) {
    state.scope.dispose()
    state.scope = undefined
  }
  return style ? state : undefined
}

export type Appearance = 'system' | 'light' | 'dark'

/** Own the document's color scheme while the application is mounted.
 * Resolve theme-color from the actual CSS, including light-dark() and
 * custom palettes. Leave media-specific meta tags to the author. */
export function bindAppearance(mode: Appearance = 'system') {
  const root = document.documentElement
  const previous = root.getAttribute('data-theme')
  const meta = document.head.querySelector<HTMLMetaElement>('meta[name="theme-color"]:not([media])')
  const initialColor = meta?.getAttribute('content')
  const system = matchMedia('(prefers-color-scheme: dark)')
  let disposed = false
  function refresh() {
    if (disposed || !meta) return
    const style = getComputedStyle(meta)
    // A module can run before its CSS. Preserve the declared launch color
    // until the stylesheet supplies a background, even on a black theme.
    if (!style.getPropertyValue('--sl-soft')) return
    const color = style.color
    if (color && color !== meta.content) meta.content = color
  }
  function apply() {
    if (disposed) return
    const scheme = mode === 'system' ? (system.matches ? 'dark' : 'light') : mode
    if (root.dataset.theme !== scheme) root.dataset.theme = scheme
    refresh()
  }
  // Viewport and keyboard updates also write root styles. Recompute browser
  // chrome only when the theme or its background override changes.
  let background = root.style.getPropertyValue('--sl-soft')
  const observer = meta
    ? new MutationObserver(records => {
        const next = root.style.getPropertyValue('--sl-soft')
        if (next !== background || records.some(record => record.attributeName === 'data-sl-theme'))
          refresh()
        background = next
      })
    : undefined
  observer?.observe(root, { attributes: true, attributeFilter: ['data-sl-theme', 'style'] })
  system.addEventListener('change', apply)
  if (meta && document.readyState !== 'complete') window.addEventListener('load', refresh, { once: true })
  apply()
  return {
    setMode(next: Appearance) {
      mode = next
      apply()
    },
    refresh,
    dispose() {
      if (disposed) return
      disposed = true
      observer?.disconnect()
      system.removeEventListener('change', apply)
      window.removeEventListener('load', refresh)
      if (previous === null) root.removeAttribute('data-theme')
      else root.setAttribute('data-theme', previous)
      if (meta) {
        if (initialColor == null) meta.removeAttribute('content')
        else meta.content = initialColor
      }
    },
  }
}

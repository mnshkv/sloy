import { layoutBinding, type Layout } from './layout.js'

/** Metrics in CSS pixels. Theme names are selectors, never raw CSS. */
export type Theme = {
  name?: string
  radius?: number
  spacing?: number
  controlHeight?: number
}
export type ButtonStyle = 'prominent' | 'tinted' | 'bordered' | 'plain' | 'destructive'
export type ViewStyle = { name?: string; buttonStyle?: ButtonStyle; theme?: Theme; layout?: Layout }

const dimensions = [
  ['radius', '--sl-radius', 0, 48],
  ['spacing', '--sl-spacing', 0, 64],
  ['controlHeight', '--sl-control-height', 44, 88],
] as const

function attribute(el: HTMLElement, key: string, value?: string | null) {
  if (value) {
    if (el.getAttribute(key) !== value) el.setAttribute(key, value)
  } else if (el.hasAttribute(key)) el.removeAttribute(key)
}

/** Own only the named theme and the metric overrides while they are in use.
 * A theme can be cleared without erasing the developer's existing inline CSS. */
export function createThemeScope(el: HTMLElement) {
  const overrides = new Map<string, [string, string]>()
  let original: string | null | undefined
  function update(theme?: Theme) {
    if (theme?.name) {
      if (original === undefined) original = el.getAttribute('data-sl-theme')
      attribute(el, 'data-sl-theme', theme.name)
    } else if (original !== undefined) {
      if (original === null) el.removeAttribute('data-sl-theme')
      else el.setAttribute('data-sl-theme', original)
      original = undefined
    }
    for (const [key, property, min, max] of dimensions) {
      const value = theme?.[key]
      if (value != null && Number.isFinite(value)) {
        const next = Math.min(max, Math.max(min, Math.round(value))) + 'px'
        const old = el.style.getPropertyValue(property)
        if (!overrides.has(property)) overrides.set(property, [old, el.style.getPropertyPriority(property)])
        // WebKit can ignore a plain write over an inline !important custom
        // property. Keep its original priority through updates and cleanup.
        if (old !== next) el.style.setProperty(property, next, overrides.get(property)![1])
      } else if (overrides.has(property)) {
        const [old, priority] = overrides.get(property)!
        if (old) el.style.setProperty(property, old, priority)
        else el.style.removeProperty(property)
        overrides.delete(property)
      }
    }
  }
  return { update, dispose: () => update() }
}

export function styleBinding(el: HTMLElement) {
  let scope: ReturnType<typeof createThemeScope> | undefined
  let layout: ReturnType<typeof layoutBinding> | undefined
  return (style?: ViewStyle) => {
    attribute(el, 'data-sl-style', style?.name)
    if (style?.layout) (layout ??= layoutBinding(el))(style.layout)
    else if (layout) {
      layout()
      layout = undefined
    }
    attribute(el, 'data-sl-button-style', style?.buttonStyle)
    if (style?.theme) (scope ??= createThemeScope(el)).update(style.theme)
    else if (scope) {
      scope.dispose()
      scope = undefined
    }
  }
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
    const color = getComputedStyle(meta).color
    if (color && color !== meta.content) meta.content = color
  }
  function apply() {
    if (disposed) return
    const scheme = mode === 'system' ? (system.matches ? 'dark' : 'light') : mode
    if (root.dataset.theme !== scheme) root.dataset.theme = scheme
    refresh()
  }
  const observer = meta ? new MutationObserver(refresh) : undefined
  observer?.observe(root, { attributes: true, attributeFilter: ['data-sl-theme'] })
  system.addEventListener('change', apply)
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
      if (previous === null) root.removeAttribute('data-theme')
      else root.setAttribute('data-theme', previous)
      if (meta) {
        if (initialColor == null) meta.removeAttribute('content')
        else meta.content = initialColor
      }
    },
  }
}

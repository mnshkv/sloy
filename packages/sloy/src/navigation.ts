import { button, h, type Child } from './dom.js'
import { backSwipe, closeSwipe, panX } from './gestures.js'
import { observeViewport, type BarPreference, type SceneTraits } from './viewport.js'
import { platformBack, type BackResult } from './back.js'
export { platformBack } from './back.js'

/** Keep a side toolbar at the edge while its page slides. The clipping
 * boundary belongs to the content, so even a partly revealed page can't
 * paint or intercept taps in the rail. The nodes stay mounted on a fold. */
export function navigationContent(...children: Child[]) {
  return h('div', 'sl-motion-clip', h('div', 'sl-motion-body', ...children))
}

export type Column = 'sidebar' | 'content' | 'detail'
export interface SplitOptions {
  root: HTMLElement
  panes: Record<Column, HTMLElement>
  current: Column
  sidebar?: boolean
  dismissLabel?: string
  axis?: () => BarPreference
  splitAt?: number
  columnsAt?: number
  externalBack?: boolean
  onBack: () => unknown
  onDismissSidebar: () => unknown
  onChange?: (traits: SceneTraits, previous: SceneTraits) => void
}

// A paired window reuses the content → detail transition and has no drawer.
type MountedSplitOptions = Omit<SplitOptions, 'panes'> & {
  panes: Pick<SplitOptions['panes'], 'content' | 'detail'> & { sidebar?: HTMLElement }
}

/** A two- or three-column scene with one set of live views. The application owns its
 * selection. Layout changes never destroy the views or modify the route. */
export class NavigationSplitView {
  private readonly backdrop: HTMLButtonElement
  private readonly viewport?: ReturnType<typeof observeViewport>
  private readonly cleanups: Array<() => void> = []
  private current: Column
  private sidebar: boolean
  private focused = false
  private readonly back?: ReturnType<typeof platformBack>
  private pending?: Promise<unknown>
  private disposed = false
  traits!: SceneTraits
  get stacked() {
    return this.traits.layout === 'stack'
  }
  get overlay() {
    return this.traits.layout === 'split' && this.current === 'sidebar'
  }
  get detailOnly() {
    return this.focused && !this.stacked && this.current === 'detail'
  }
  get canGoBack() {
    return (
      !this.disposed &&
      (this.overlay ||
        this.detailOnly ||
        (this.stacked && this.current !== (this.options.panes.sidebar ? 'sidebar' : 'content')))
    )
  }
  handleBack(): BackResult {
    if (this.disposed || this.pending) return 'blocked'
    if (!this.canGoBack) return 'unhandled'
    const result = this.overlay ? this.options.onDismissSidebar() : this.options.onBack()
    if (result instanceof Promise)
      this.pending = result.finally(() => {
        this.pending = undefined
      })
    return 'handled'
  }
  get vertical() {
    return this.traits.axis === 'vertical'
  }
  constructor(
    private readonly options: MountedSplitOptions,
    parent?: SceneTraits,
  ) {
    const { root, panes } = options
    const drawer = panes.sidebar
    this.current = options.current === 'sidebar' && !drawer ? 'content' : options.current
    this.sidebar = !!drawer && (options.sidebar ?? true)
    const goBack = () => {
      this.handleBack()
      return this.pending
    }
    if (!options.externalBack) this.back = platformBack(() => this.canGoBack, goBack)
    this.backdrop = button(options.dismissLabel || 'Close sidebar', null, goBack, 'sl-scrim')
    this.backdrop.tabIndex = -1
    root.classList.add('sl-split')
    for (const [column, el] of Object.entries(panes)) {
      el.classList.add('sl-pane')
      el.dataset.column = column
    }
    if (drawer) root.replaceChildren(drawer, panes.content, panes.detail, this.backdrop)
    else root.replaceChildren(panes.content, panes.detail)
    if (parent) this.updateFromParent(parent)
    else this.viewport = observeViewport(root, traits => this.applyTraits(traits), options)
    // History entries in standalone WebKit trigger a second, system-owned
    // edge animation. Route changes stay internal on that platform.
    this.cleanups.push(
      backSwipe(panes.detail, () => this.stacked && this.current === 'detail', goBack, panes.content),
    )
    if (drawer)
      this.cleanups.push(
        backSwipe(panes.content, () => this.stacked && this.current === 'content', goBack, drawer),
        panX(drawer, {
          direction: 'left',
          start: () => this.overlay,
          move: dx => {
            drawer.toggleAttribute('data-dragging', true)
            drawer.style.transform = `translate3d(${Math.min(0, dx)}px,0,0)`
          },
          finish: (dx, v, cancel) => {
            drawer.removeAttribute('data-dragging')
            drawer.style.removeProperty('transform')
            if (!cancel && this.overlay && (dx < -80 || v < -0.45)) goBack()
          },
        }),
      )
    const reset = () => {
      for (const pane of Object.values(panes)) {
        if (pane.hasAttribute('data-dragging') || pane.hasAttribute('data-underlay')) {
          pane.style.removeProperty('transform')
          pane.removeAttribute('data-dragging')
          pane.removeAttribute('data-underlay')
        }
      }
    }
    const resize = () => {
      if (root.clientWidth !== this.traits.width) reset()
    }
    window.addEventListener('resize', resize)
    this.cleanups.push(() => window.removeEventListener('resize', resize))
    const frame = requestAnimationFrame(() => {
      if (!this.disposed) root.classList.add('sl-mounted')
    })
    this.cleanups.push(() => cancelAnimationFrame(frame))
  }
  private applyTraits(traits: SceneTraits) {
    const previous = this.traits
    this.traits = traits
    if (!previous || traits.layout !== previous.layout) {
      closeSwipe()
      this.focused = false
      this.layout()
    }
    if (previous) this.options.onChange?.(traits, previous)
  }
  /** A split inside a tab shares the outer viewport and Back owner. It
   * chooses columns from the panel width left after a leading tab bar. */
  updateFromParent(parent: SceneTraits) {
    if (this.viewport || this.disposed) return
    const { root, splitAt = 640, columnsAt = 1041 } = this.options
    const width = root.clientWidth || parent.width
    const layout = width < splitAt ? 'stack' : width < columnsAt ? 'split' : 'columns'
    root.dataset.axis = parent.axis
    root.dataset.layout = layout
    root.toggleAttribute('data-keyboard', parent.keyboard)
    this.applyTraits({ ...parent, width, layout })
  }
  private layout() {
    const { panes, root } = this.options
    const wide = this.traits.layout === 'columns'
    const sidebar = wide ? this.sidebar && !this.detailOnly : this.current === 'sidebar'
    if (root.dataset.current !== this.current) root.dataset.current = this.current
    root.toggleAttribute('data-sidebar', sidebar)
    root.toggleAttribute('data-expanded', this.detailOnly)
    if (this.backdrop.hidden !== !this.overlay) this.backdrop.hidden = !this.overlay
    const contentInert = this.stacked ? this.current !== 'content' : this.overlay || this.detailOnly
    const detailInert = this.stacked ? this.current !== 'detail' : this.overlay
    if (panes.sidebar && panes.sidebar.inert !== !sidebar) panes.sidebar.inert = !sidebar
    if (panes.content.inert !== contentInert) panes.content.inert = contentInert
    if (panes.detail.inert !== detailInert) panes.detail.inert = detailInert
    this.back?.refresh()
  }
  select(column: Column, showSidebar = this.sidebar) {
    if (!this.options.panes.sidebar) {
      if (column === 'sidebar') column = 'content'
      showSidebar = false
    }
    if (this.current === column && this.sidebar === showSidebar && (!this.focused || column === 'detail'))
      return
    closeSwipe()
    this.current = column
    this.sidebar = showSidebar
    if (column !== 'detail') this.focused = false
    this.layout()
  }
  setDetailOnly(value: boolean) {
    if (this.focused !== value) {
      this.focused = value
      this.layout()
    }
  }
  swapSide() {
    this.viewport?.swapSide()
  }
  refresh() {
    this.viewport?.refresh()
  }
  dispose() {
    this.disposed = true
    this.back?.dispose()
    this.viewport?.dispose()
    for (const cleanup of this.cleanups) cleanup()
    this.backdrop.remove()
    for (const el of Object.values(this.options.panes)) {
      el.inert = false
      el.classList.remove('sl-pane')
      delete el.dataset.column
    }
    const root = this.options.root
    root.classList.remove('sl-split', 'sl-mounted')
    for (const key of ['axis', 'layout', 'current', 'keyboard', 'sidebar', 'expanded'])
      root.removeAttribute('data-' + key)
  }
}

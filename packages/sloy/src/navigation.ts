import { button, h, type Child } from './dom.js'
import { backSwipe, closeSwipe, panX } from './gestures.js'
import { observeViewport, type BarPreference, type SceneTraits } from './viewport.js'

/** Keep platform Back tied to the model. An open native dialog owns its
 * higher-priority watcher. WebKit needs no duplicate history entries. */
export function platformBack(enabled: () => boolean, back: () => unknown) {
  let watcher: (EventTarget & { destroy(): void }) | undefined
  let disposed = false
  const refresh = () => {
    if (disposed || !('CloseWatcher' in window)) return
    if (!enabled()) {
      watcher?.destroy()
      watcher = undefined
      return
    }
    if (watcher) return
    const Watcher = window.CloseWatcher as new () => EventTarget & { destroy(): void }
    watcher = new Watcher()
    watcher.addEventListener('close', async () => {
      watcher = undefined
      try {
        await back()
      } finally {
        refresh()
      }
    })
  }
  return {
    refresh,
    dispose() {
      disposed = true
      watcher?.destroy()
      watcher = undefined
    },
  }
}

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
  onBack: () => unknown
  onDismissSidebar: () => unknown
  onChange?: (traits: SceneTraits, previous: SceneTraits) => void
}

/** A three-column scene with one set of live views. The application owns its
 * selection. Layout changes never destroy the views or modify the route. */
export class NavigationSplitView {
  private readonly backdrop: HTMLButtonElement
  private readonly viewport: ReturnType<typeof observeViewport>
  private readonly cleanups: Array<() => void> = []
  private current: Column
  private sidebar: boolean
  private focused = false
  private readonly back = platformBack(
    () => this.overlay || this.detailOnly || (this.stacked && this.current !== 'sidebar'),
    () => (this.overlay ? this.options.onDismissSidebar() : this.options.onBack()),
  )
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
  get vertical() {
    return this.traits.axis === 'vertical'
  }
  constructor(private readonly options: SplitOptions) {
    const { root, panes, onBack, onDismissSidebar } = options
    this.current = options.current
    this.sidebar = options.sidebar ?? true
    this.backdrop = button(options.dismissLabel || 'Close sidebar', null, onDismissSidebar, 'sl-scrim')
    this.backdrop.tabIndex = -1
    root.classList.add('sl-split')
    for (const [column, el] of Object.entries(panes)) {
      el.classList.add('sl-pane')
      el.dataset.column = column
    }
    root.replaceChildren(panes.sidebar, panes.content, panes.detail, this.backdrop)
    this.viewport = observeViewport(
      root,
      traits => {
        const previous = this.traits
        this.traits = traits
        if (!previous || traits.layout !== previous.layout) {
          closeSwipe()
          this.focused = false
          this.layout()
        }
        if (previous) options.onChange?.(traits, previous)
      },
      options,
    )
    // History entries in standalone WebKit trigger a second, system-owned
    // edge animation. Route changes stay internal on that platform.
    this.cleanups.push(
      backSwipe(panes.detail, () => this.stacked && this.current === 'detail', onBack, panes.content),
      backSwipe(panes.content, () => this.stacked && this.current === 'content', onBack, panes.sidebar),
      panX(panes.sidebar, {
        direction: 'left',
        start: () => this.overlay,
        move: dx => {
          panes.sidebar.toggleAttribute('data-dragging', true)
          panes.sidebar.style.transform = `translate3d(${Math.min(0, dx)}px,0,0)`
        },
        finish: (dx, v, cancel) => {
          panes.sidebar.removeAttribute('data-dragging')
          panes.sidebar.style.removeProperty('transform')
          if (!cancel && this.overlay && (dx < -80 || v < -0.45)) onDismissSidebar()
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
    requestAnimationFrame(() => {
      if (!this.disposed) root.classList.add('sl-mounted')
    })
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
    if (panes.sidebar.inert !== !sidebar) panes.sidebar.inert = !sidebar
    if (panes.content.inert !== contentInert) panes.content.inert = contentInert
    if (panes.detail.inert !== detailInert) panes.detail.inert = detailInert
    this.back.refresh()
  }
  select(column: Column, showSidebar = this.sidebar) {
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
    this.viewport.swapSide()
  }
  refresh() {
    this.viewport.refresh()
  }
  dispose() {
    this.disposed = true
    this.back.dispose()
    this.viewport.dispose()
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

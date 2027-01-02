import { alertHost, type Alert } from './alert.js'
export type { Alert, AlertAction } from './alert.js'
import { tabHost, type Tabs } from './tabs.js'
export type { Tab, TabBar, TabBarMinimizeBehavior, TabRole, Tabs } from './tabs.js'
import type { IconAssets, SymbolContent } from './symbol.js'
import type { EditorCommand, EditorFactory } from './editor-model.js'
import type { ImageAssets } from './picture.js'
import type { Theme } from './style.js'
import { NavigationSplitView, type Column } from './navigation.js'
import { sceneBack } from './back.js'
import type { BackResult } from './back.js'
export type { BackResult } from './back.js'
import type { Shortcut } from './shortcuts.js'
import type { Placement } from './toolbar.js'
import { keyboardBar } from './keyboard-bar.js'
import { sheetHost, type Sheet } from './sheet-host.js'
export type { Sheet, SheetDetent } from './sheet-host.js'
import { pageSearch, type Search } from './search.js'
import { scrollEdges, type ScrollEdgeEffect } from './scroll-edges.js'
import { colorVariables, type ColorRole } from './roles.js'
import type { View } from './view.js'
import type { ModuleSource } from './bridge.js'
import { mountLocalHost, mountSceneHost } from './mount.js'
import { createView as createViewFull } from './view-full.js'
import { observeViewport, type BarPreference, type SceneTraits } from './viewport.js'
import {
  clearScene,
  pageHost,
  sceneChanges,
  sceneTheme,
  showPage,
  type PageFeatures,
  type Sink,
} from './page-core.js'
import { pageTools } from './page-features.js'
import { stackHost, withBack } from './stack-scene.js'

export interface Tool<M> {
  id?: string
  shortcut?: Shortcut
  selected?: boolean
  label: string
  symbol: SymbolContent
  on: M
  placement: Placement
  group?: string
  priority?: number
  disabled?: boolean
  collapsedOnly?: boolean
  menuOnly?: boolean
  editorCommand?: EditorCommand
  whenEditing?: boolean
  destructive?: boolean
}
export type TitleDisplayMode = 'large' | 'inlineLarge' | 'inlineLeading' | 'inline'
export type SidebarStyle = 'standard' | 'floating'
export interface Page<M> {
  title: string
  inlineTitle?: boolean
  titleDisplayMode?: TitleDisplayMode
  sidebarStyle?: SidebarStyle
  background?: ColorRole
  topEdge?: ScrollEdgeEffect
  bottomEdge?: ScrollEdgeEffect
  subtitle?: string
  body: View<M>
  /** Nonmodal sibling of the scrolling body. Omit to dismiss. */
  overlay?: View<M>
  /** Uses the actual space below this page's scrollport, including safe area. */
  bottomBar?: View<M>
  /** Shown while an editable field in this page owns input. */
  keyboardBar?: View<M>
  toolbar?: Tool<M>[]
  search?: Search<M>
  onAppear?: M
}
export interface Stack<M> {
  kind: 'stack'
  pages: readonly { id: string; page: Page<M> }[]
  back: M
  backLabel?: string
}
export type Split<M> = {
  kind: 'split'
  current: Column
  showSidebar: boolean
  back: M
  dismiss: M
} & Record<Column, Page<M>>
export interface SidebarSplit<M> {
  kind: 'sidebarSplit'
  sidebar: Page<M>
  detail: Page<M>
  showDetail?: boolean
  back: M
  backLabel?: string
  sidebarWidth?: number
  windowed?: boolean
  active?: boolean
}
export type SplitContent<M> = Split<M> | SidebarSplit<M>
type BaseScene<M> = ({ kind: 'page' } & Page<M>) | Stack<M> | Tabs<M> | SplitContent<M>
type Underlay<M> = BaseScene<M> | { kind: 'presented'; base: BaseScene<M>; sheet: Sheet<M> }
type ContentScene<M> = Underlay<M> | { kind: 'alert'; base: Underlay<M>; alert: Alert<M> }
export type Scene<M> = ContentScene<M> | { kind: 'themed'; theme: Theme; base: ContentScene<M> }
export type SceneOptions = {
  /** A container supplies Back events instead of the browser's CloseWatcher. */
  externalBack?: boolean
  onNavigationChange?: () => void
  signal?: AbortSignal
  /** Maps stable Rust image names to URLs supplied by a bundler or the host. */
  images?: ImageAssets
  icons?: IconAssets
  editor?: EditorFactory
  axis?: () => BarPreference
  splitAt?: number
  columnsAt?: number
  overflowLabel?: string
  dismissLabel?: string
  clearSearchLabel?: string
  /** Allow removed, untouched plain buttons to serve new fixed-height rows. */
  recycleRowButtons?: boolean
  onChange?: (traits: SceneTraits) => void
}

const fullPage: PageFeatures = {
  createView: createViewFull,
  pageTools,
  keyboardBar,
  scrollEdges,
  colors: colorVariables,
  search: pageSearch,
}

// Top-level and tab-owned splits share exactly the same panes, gestures and
// action lifetimes. Only the outermost host observes the physical viewport.
function splitHost<M>(
  root: HTMLElement,
  sink: Sink<M>,
  options: SceneOptions,
  initial: SplitContent<M>,
  changed?: (traits: SceneTraits) => void,
  parent?: SceneTraits,
) {
  let scene = initial
  const pair = initial.kind === 'sidebarSplit'
  const panes = {
    sidebar: pair ? undefined : pageHost(sink, options, fullPage),
    content: pageHost(sink, options, fullPage),
    detail: pageHost(sink, options, fullPage),
  }
  const current = (s: SplitContent<M>): Column =>
    s.kind === 'split' ? s.current : s.showDetail ? 'detail' : 'content'
  const focusMaterial = () => {
    if (scene.kind === 'sidebarSplit')
      root.toggleAttribute('data-sl-window-inactive', !(scene.active ?? document.hasFocus()))
  }
  if (pair) {
    root.setAttribute('data-sl-sidebar-split', '')
    window.addEventListener('focus', focusMaterial)
    window.addEventListener('blur', focusMaterial)
  }
  const layout = (traits: SceneTraits) => {
    const collapsed = traits.layout === 'stack'
    panes.detail.axis(traits.axis, collapsed)
    panes.content.axis(collapsed ? traits.axis : 'horizontal', collapsed)
    panes.sidebar?.axis(collapsed ? traits.axis : 'horizontal', collapsed)
    changed?.(traits)
  }
  const split = new NavigationSplitView(
    {
      ...options,
      externalBack: true,
      root,
      current: current(initial),
      sidebar: initial.kind === 'split' && initial.showSidebar,
      panes: {
        ...(panes.sidebar ? { sidebar: panes.sidebar.el } : {}),
        content: panes.content.el,
        detail: panes.detail.el,
      },
      dismissLabel: options.dismissLabel ?? 'Скрыть боковую панель',
      onBack: () => sink({ action: scene.back }),
      onDismissSidebar: () => {
        if (scene.kind === 'split') sink({ action: scene.dismiss })
      },
      onChange: layout,
    },
    parent,
  )
  layout(split.traits)
  return {
    kind: initial.kind,
    get canGoBack() {
      return split.canGoBack
    },
    handleBack: () => split.handleBack(),
    refresh: () => split.refresh(),
    swapSide: () => split.swapSide(),
    layout: (traits: SceneTraits) => split.updateFromParent(traits),
    update(next: SplitContent<M>) {
      const from = current(scene)
      const to = current(next)
      const changed = split.stacked && from !== to
      const returning = to === 'sidebar' || from === 'detail'
      const keyboard = changed && !!panes[from]?.leave(!returning)
      scene = next
      split.select(current(next), next.kind === 'split' && next.showSidebar)
      if (next.kind === 'split') {
        panes.sidebar!.update(next.sidebar)
        panes.content.update(next.content)
      } else {
        focusMaterial()
        root.toggleAttribute('data-sl-windowed', !!next.windowed)
        const width = next.sidebarWidth
        const size =
          width && Number.isFinite(width) && width > 0 ? Math.min(65535, Math.trunc(width)) + 'px' : ''
        if (root.style.getPropertyValue('--sl-pair-width') !== size)
          root.style.setProperty('--sl-pair-width', size)
        panes.content.update(next.sidebar)
      }
      // A fold changes the toolbar only. Replaying a previous model frame
      // here would overwrite native edits still awaiting acknowledgement.
      panes.detail.update(next.kind === 'sidebarSplit' ? withBack(next.detail, next, true) : next.detail)
      if (changed) panes[to]?.enter(keyboard, returning)
    },
    dispose() {
      if (pair) {
        window.removeEventListener('focus', focusMaterial)
        window.removeEventListener('blur', focusMaterial)
        root.removeAttribute('data-sl-windowed')
        root.removeAttribute('data-sl-window-inactive')
        root.removeAttribute('data-sl-sidebar-split')
        root.style.removeProperty('--sl-pair-width')
      }
      split.dispose()
      for (const pane of Object.values(panes)) pane?.dispose()
    },
  }
}

function tabPanel<M>(root: HTMLElement, sink: Sink<M>, options: SceneOptions) {
  let stack: ReturnType<typeof stackHost<M>> | undefined
  let split: ReturnType<typeof splitHost<M>> | undefined
  let traits: SceneTraits
  return {
    get canGoBack() {
      return (stack ?? split)?.canGoBack ?? false
    },
    handleBack: (): BackResult => (stack ?? split)?.handleBack() ?? 'unhandled',
    suspend() {
      stack?.suspend()
    },
    layout(next: SceneTraits) {
      traits = next
      if (split) split.layout(next)
      else {
        root.dataset.axis = next.axis
        stack?.axis(next.axis)
      }
    },
    update(next: Stack<M> | SplitContent<M>) {
      if (next.kind !== 'stack') {
        if (split && split.kind !== next.kind) {
          split.dispose()
          split = undefined
        }
        stack?.dispose()
        stack = undefined
        split ??= splitHost(root, sink, options, next, undefined, traits)
        split.update(next)
      } else {
        split?.dispose()
        split = undefined
        if (!stack) {
          root.dataset.axis = traits.axis
          stack = stackHost(root, sink, options, fullPage)
          stack.axis(traits.axis)
        }
        stack.update(next)
      }
    },
    dispose() {
      stack?.dispose()
      split?.dispose()
    },
  }
}

/** Retains a page, path or set of columns until the root kind changes.
 * For custom persistence or effects, send events to your own store. */
export function createScene<M>(root: HTMLElement, sink: Sink<M>, options: SceneOptions = {}) {
  type Host = ReturnType<typeof pageHost<M>>
  let single: Host | undefined
  let viewport: ReturnType<typeof observeViewport> | undefined
  let split: ReturnType<typeof splitHost<M>> | undefined
  let stack: ReturnType<typeof stackHost<M>> | undefined
  let tabs: ReturnType<typeof tabHost<M>> | undefined
  const back = sceneBack(root, () => stack ?? tabs ?? split, options)
  const theme = sceneTheme()
  const changes = sceneChanges(options)
  let current: BaseScene<M> | undefined
  const forms: ReturnType<typeof sheetHost<M>>[] = []
  let prompt: ReturnType<typeof alertHost<M>> | undefined
  const layout = (traits: SceneTraits) => {
    stack?.axis(traits.axis)
    tabs?.layout(traits)
    back.refresh()
    changes?.change(traits)
  }
  const reset = () => {
    changes?.reset()
    theme()
    prompt?.dispose()
    prompt = undefined
    while (forms.length) forms.pop()!.dispose()
    tabs?.dispose()
    tabs = undefined
    stack?.dispose()
    split?.dispose()
    viewport?.dispose()
    single?.dispose()
    current = single = viewport = split = stack = undefined
    clearScene(root)
  }
  return {
    get canGoBack() {
      return back.canGoBack
    },
    handleBack: back.handleBack,
    setInputEnabled: back.setInputEnabled,
    update(frame: Scene<M>) {
      if (options.signal?.aborted) return
      const outer = frame.kind === 'themed' ? frame.base : frame
      const content = outer.kind === 'alert' ? outer.base : outer
      const alert = outer.kind === 'alert' ? outer.alert : undefined
      const scene = content.kind === 'presented' ? content.base : content
      const presented = content.kind === 'presented' ? content.sheet : undefined
      // JS clients can pass an object graph. Rust frames are always trees.
      if (presented?.sheet) {
        const seen = new Set<Sheet<M>>()
        for (let layer: Sheet<M> | undefined = presented; layer; layer = layer.sheet) {
          if (seen.has(layer)) throw new Error('Cyclic sheet presentation')
          seen.add(layer)
        }
      }
      if (current && current.kind !== scene.kind) reset()
      // Full-screen scenes and their modal surfaces share a single document.
      theme(frame.kind === 'themed' ? frame.theme : undefined)
      // Retain the common prefix. Removing children top-down lets the
      // browser restore focus in its native dialog stack, even under an alert.
      let kept = 0
      let next = presented
      while (next && forms[kept]?.id === next.id && forms[kept].el.open) {
        kept++
        next = next.sheet
      }
      if (prompt && (prompt.id !== alert?.id || !prompt.el.open || kept < forms.length || next)) {
        prompt.dispose()
        prompt = undefined
      }
      while (forms.length > kept) forms.pop()!.dispose()
      if (!current) {
        back.mount()
        root.classList.add('sl-scene')
      }
      current = scene
      if (scene.kind === 'page') {
        if (!single) {
          single = pageHost(sink, options, fullPage, false)
          viewport = showPage(root, single, options, changes)
        }
        single.update(scene)
      } else if (scene.kind === 'tabs') {
        if (!tabs) {
          tabs = tabHost(root, sink, (el, send) => tabPanel(el, send, options), options.icons)
          viewport = observeViewport(root, layout, options)
        }
        tabs.update(scene)
      } else if (scene.kind === 'stack') {
        if (!stack) {
          stack = stackHost(root, sink, options, fullPage)
          viewport = observeViewport(root, layout, options)
        }
        stack.update(scene)
      } else {
        split ??= splitHost(root, sink, options, scene, layout)
        split.update(scene)
      }
      let depth = 0
      for (let layer = presented; layer; layer = layer.sheet) {
        let form = forms[depth]
        if (form) form.update(layer)
        else {
          form = sheetHost(layer, sink, options, root, depth ? forms[depth - 1].el : root)
          forms.push(form)
        }
        form.el.toggleAttribute('data-stacked', depth > 0)
        form.el.toggleAttribute('data-under-sheet', !!layer.sheet)
        depth++
      }
      if (alert) {
        if (prompt) prompt.update(alert)
        else prompt = alertHost(alert, sink, forms.at(-1)?.el ?? root, options.signal)
      }
      back.refresh()
      changes?.commit()
    },
    swapSide() {
      viewport?.swapSide()
      split?.swapSide()
    },
    refresh() {
      viewport?.refresh()
      tabs?.refresh()
      split?.refresh()
    },
    dispose() {
      reset()
      back.dispose()
    },
  }
}


export type { LocalSceneOptions } from './mount.js'
import type { LocalSceneOptions } from './mount.js'

/** Mount a Rust UiApp through the eager scene factory. */
export function mountScene<M>(
  root: HTMLElement,
  source: ModuleSource,
  initial: M,
  options: SceneOptions = {},
) {
  return mountSceneHost(root, source, initial, options, createScene)
}

/** Optional synchronous snapshots for this eager scene factory. */
export function mountLocal<M, S = unknown>(
  root: HTMLElement,
  source: ModuleSource,
  initial: M,
  options: LocalSceneOptions,
) {
  return mountLocalHost<M, S>(root, source, initial, options, createScene)
}

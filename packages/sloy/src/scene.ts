import type { ImageAssets } from './picture.js'
import { alertHost, type Alert } from './alert.js'
export type { Alert, AlertAction } from './alert.js'
import { tabHost, type Tabs } from './tabs.js'
export type { Tab, TabBar, TabBarMinimizeBehavior, TabRole, Tabs } from './tabs.js'
import { setSymbol, type IconAssets, type SymbolContent } from './symbol.js'
import type { EditorCommand, EditorFactory } from './editor-model.js'
import { createThemeScope, type Theme } from './style.js'
import type { ModuleSource } from './bridge.js'
import { sceneBridge, type LocalUpdate } from './retained.js'
import { StorageConflictError, storageSource, unsavedGuard } from './storage-failure.js'
import { lockedSnapshots, readLockedSnapshot, requireWriteLock } from './local-lock.js'
import { button, h, keyId } from './dom.js'
import { navigationContent, NavigationSplitView, type Column } from './navigation.js'
import { sceneBack, type BackResult } from './back.js'
import {
  activeScope,
  checkShortcut,
  pageShortcuts,
  runShortcut,
  shortcutText,
  type Shortcut,
} from './shortcuts.js'
import { presentationChanged } from './action-menu.js'
export type { BackResult } from './back.js'
import { backSwipe, motionTarget } from './gestures.js'
import { Toolbar, type Placement, type ToolbarItem } from './toolbar.js'
import { sheetHost, type Sheet } from './sheet-host.js'
import { keyboardBar } from './keyboard-bar.js'
export type { Sheet, SheetDetent } from './sheet-host.js'
import { pageSearch, type Search } from './search.js'
import { scrollEdges, type ScrollEdgeEffect } from './scroll-edges.js'
import { colorVariables, type ColorRole } from './roles.js'
import { createView, createViewHost, unsupportedView, type UiEvent, type View } from './view.js'
import { observeViewport, type BarAxis, type BarPreference, type SceneTraits } from './viewport.js'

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
type Sink<M> = (event: UiEvent<M>) => void

function pageTools<M>(
  el: HTMLElement,
  tree: ReturnType<typeof createView<M>>,
  sink: Sink<M>,
  options: SceneOptions,
  overlay: () => typeof tree | undefined,
) {
  const bar = new Toolbar({ label: 'Действия', overflowLabel: options.overflowLabel ?? 'Ещё' })
  type Control = ToolbarItem & {
    id?: string
    disabled?: boolean
    selected?: boolean
    destructive?: boolean
    label: string
    on: M
    symbol: SymbolContent
    editorCommand?: EditorCommand
  }
  let controls: Control[] = []
  let hasTitle = false
  let collapsed = true
  let editing = false
  let overlayEditor = false
  let editingTools = false
  let blurFrame = 0
  let items: Tool<M>[] = []
  let stopShortcuts: (() => void) | undefined
  bar.el.hidden = true
  const controlFor = (tool: Tool<M>): Control => {
    const run = (anchor: HTMLButtonElement) => {
      if (control.disabled || !controls.includes(control) || !activeScope(el)) return
      if (control.editorCommand) {
        const floating = overlay()
        const first = overlayEditor && floating ? floating : tree
        const other = first === tree ? floating : tree
        if (
          first.editorCommand(control.editorCommand, anchor) ||
          other?.editorCommand(control.editorCommand, anchor)
        )
          return
      }
      sink({ action: control.on })
    }
    const control: Control = {
      id: tool.id,
      button: button(tool.label, h('span', { 'aria-hidden': 'true' }), () => run(control.button)),
      overflow: run,
      label: tool.label,
      symbol: tool.symbol,
      on: tool.on,
      placement: tool.placement,
    }
    setSymbol(control.button.firstElementChild!, tool.symbol, options.icons)
    control.button.onmousedown = e => {
      if (control.editorCommand) e.preventDefault()
    }
    return control
  }
  const identity = (item: Tool<M> | Control) =>
    item.id === undefined ? item.placement + '-' + item.label : 'id:' + item.id
  const updateBar = () => {
    const tools =
      collapsed && !editingTools
        ? items
        : items.filter(
            t =>
              (collapsed || !t.collapsedOnly) && (t.whenEditing === undefined || t.whenEditing === editing),
          )
    // Fitting a toolbar measures the layout of the entire scene. A change
    // to a command's payload, enabled state or glyph doesn't change its slot.
    const rebuild =
      tools.length !== controls.length ||
      tools.some((tool, i) => {
        const old = controls[i]
        return (
          tool.id !== old.id ||
          tool.label !== old.label ||
          (tool.symbol === tool.label) !== (old.symbol === old.label) ||
          tool.placement !== old.placement ||
          tool.group !== old.group ||
          tool.priority !== old.priority ||
          tool.menuOnly !== old.menuOnly ||
          (bar.menuOpen && presentationChanged(old, tool))
        )
      })
    if (rebuild) {
      // Index once. A consumed ID also detects duplicates in the new toolbar.
      const available = new Map<string, Control | null>()
      for (const old of controls) available.set(identity(old), old)
      controls = tools.map(tool => {
        if (tool.id !== undefined && (!tool.id.trim() || !tool.label.trim()))
          throw new TypeError('A toolbar action requires an ID and a label')
        const id = identity(tool)
        const old = available.get(id)
        if (old === null) throw new Error('Duplicate toolbar action: ' + tool.label)
        available.set(id, null)
        const control = old ?? controlFor(tool)
        control.button.toggleAttribute('data-sl-text-item', tool.symbol === tool.label)
        control.placement = tool.placement
        if (control.label !== tool.label) {
          control.button.setAttribute('aria-label', tool.label)
          control.button.title = control.label = tool.label
        }
        control.group = tool.group
        control.priority = tool.priority
        control.menuOnly = tool.menuOnly
        return control
      })
    }
    for (let i = 0; i < tools.length; i++) {
      const tool = tools[i],
        control = controls[i]
      control.on = tool.on
      control.editorCommand = tool.editorCommand
      control.disabled = tool.disabled
      control.destructive = tool.destructive
      if (tool.id !== undefined && control.button.dataset.slAction !== tool.id)
        control.button.dataset.slAction = tool.id
      if (control.selected !== tool.selected) {
        control.selected = tool.selected
        if (tool.selected === undefined) control.button.removeAttribute('aria-pressed')
        else control.button.setAttribute('aria-pressed', String(tool.selected))
      }
      if (tool.shortcut) {
        checkShortcut(tool.shortcut)
        const { aria } = shortcutText(tool.shortcut)
        if (control.button.getAttribute('aria-keyshortcuts') !== aria)
          control.button.setAttribute('aria-keyshortcuts', aria)
      } else if (control.shortcut) control.button.removeAttribute('aria-keyshortcuts')
      control.shortcut = tool.shortcut
      control.button.classList.toggle('sl-danger', !!tool.destructive)
      if (control.symbol !== tool.symbol)
        setSymbol(control.button.firstElementChild!, (control.symbol = tool.symbol), options.icons)
      if (control.button.disabled !== !!tool.disabled) control.button.disabled = !!tool.disabled
    }
    if (rebuild) {
      bar.el.hidden = !tools.length && !hasTitle
      bar.set(controls)
    }
    if (controls.some(tool => tool.shortcut)) stopShortcuts ??= pageShortcuts(el, shortcut)
    else if (stopShortcuts) {
      stopShortcuts()
      stopShortcuts = undefined
    }
  }
  const updateEditing = () => {
    const active = (el.getRootNode() as Partial<DocumentOrShadowRoot>).activeElement ?? null
    // Tab and a pointer down may move focus to a command before its click.
    // Keep the same slots under the finger until the action runs.
    if (editing && (bar.el.contains(active) || bar.menuOpen)) return
    const local = active && el.contains(active)
    if (local && active.closest('.sl-document-host')) overlayEditor = !!active.closest('.sl-page-overlay')
    const next =
      !!local &&
      active.matches(
        'input:is([type=text],[type=search],[type=email],[type=url],[type=tel],[type=password]):not([readonly]), textarea:not([readonly]), [contenteditable=true]',
      )
    if (editing === next) return
    editing = next
    if (editingTools) updateBar()
  }
  const focusIn = () => {
    cancelAnimationFrame(blurFrame)
    updateEditing()
  }
  const focusOut = () => {
    // A focus transfer (for instance between table cells) is one change.
    cancelAnimationFrame(blurFrame)
    blurFrame = requestAnimationFrame(updateEditing)
  }
  bar.el.onmousedown = e => {
    if (editing && editingTools && (e.target as Element).closest('button')) e.preventDefault()
  }
  el.addEventListener('focusin', focusIn)
  el.addEventListener('focusout', focusOut)
  const shortcut = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey) runShortcut(event, controls, control => control.button.click())
  }
  // A single page can gain its first toolbar while a field is focused.
  if (el.isConnected) updateEditing()
  return {
    el: bar.el,
    get hasCommands() {
      return items.length > 0 && (collapsed || items.some(t => !t.collapsedOnly))
    },
    heading(value?: HTMLElement) {
      hasTitle = !!value
      bar.el.hidden = !hasTitle && !controls.length
      bar.setHeading(value)
    },
    axis(axis: BarAxis, stacked: boolean) {
      bar.setAxis(axis)
      if (collapsed !== stacked) {
        collapsed = stacked
        if (items.some(t => t.collapsedOnly)) updateBar()
      }
    },
    overlayChanged() {
      overlayEditor = false
      // Removing a focused element doesn't always deliver a blur event.
      updateEditing()
    },
    update(next: Tool<M>[]) {
      items = next
      editingTools = items.some(t => t.whenEditing !== undefined)
      if (items.length || controls.length) updateBar()
    },
    dispose() {
      el.removeEventListener('focusin', focusIn)
      el.removeEventListener('focusout', focusOut)
      stopShortcuts?.()
      cancelAnimationFrame(blurFrame)
      controls = []
      bar.dispose()
    },
  }
}

type PageFeatures = {
  createView: typeof createView
  pageTools: typeof pageTools
  keyboardBar?: typeof keyboardBar
  scrollEdges?: typeof scrollEdges
  colors?: typeof colorVariables
}
const fullPage: PageFeatures = { createView, pageTools, keyboardBar, scrollEdges, colors: colorVariables }

function destinationKey<M>(view: View<M>) {
  const body = view.kind === 'transition' ? view.body : view
  return body.kind === 'keyed' ? body.key : undefined
}

// A shadow tree owns its focused descendant. Its host is the only element
// visible to document.activeElement when the framework is embedded.
function activeElement(el: HTMLElement) {
  return (el.getRootNode() as Partial<DocumentOrShadowRoot>).activeElement ?? el.ownerDocument.activeElement
}

function pageHost<M>(sink: Sink<M>, options: SceneOptions, features?: typeof fullPage, moving = true) {
  const heading = h('h1', 'sl-page-title')
  const content = h('div', 'sl-page-body')
  const mount = (target: HTMLElement) => (features?.createView ?? createViewHost)<M>(target, sink, options)
  const tree = mount(content)
  let overlay: { el: HTMLElement; tree: typeof tree; key?: string } | undefined
  let bottom: { el: HTMLElement; tree: typeof tree } | undefined
  let keyboard: ReturnType<typeof keyboardBar<M>> | undefined
  let edges: ReturnType<typeof scrollEdges> | undefined
  let fill: ColorRole | undefined
  let search: ReturnType<typeof pageSearch<M>> | undefined
  const scroll = h('div', 'sl-page-scroll', heading, content)
  const el = h('section', 'sl-page')
  // Only routes and panes need clipping layers for independent motion.
  // A standalone page keeps its scrollport, focus and caret even when its
  // first command arrives after the initial render.
  const floating = () => overlay?.tree
  let bar = moving ? features?.pageTools<M>(el, tree, sink, options, floating) : undefined
  if (bar) el.append(bar.el, navigationContent(scroll))
  else el.append(scroll)
  let title: string | undefined
  let subtitle: HTMLElement | undefined
  let mode: TitleDisplayMode | undefined
  let inline = false
  let folded = false
  let stopFolding: (() => void) | undefined
  const placeHeading = () => {
    const pinned = inline || folded
    const inBar = pinned && bar && el.dataset.bar !== 'vertical'
    const shown = folded ? 'inline' : mode
    if (shown) heading.dataset.slTitle = shown
    else heading.removeAttribute('data-sl-title')
    heading.className = pinned ? 'sl-inline-title' : 'sl-page-title'
    bar?.heading(inBar ? heading : undefined)
    if (!pinned) scroll.prepend(heading)
    else if (!inBar) scroll.before(heading)
  }
  const syncFolding = () => {
    const active = mode === 'large' && !!title && el.dataset.bar !== 'vertical' && !!bar?.hasCommands
    if (active === !!stopFolding) return
    if (!active) {
      stopFolding?.()
      stopFolding = undefined
      if (folded) {
        folded = false
        placeHeading()
      }
      return
    }
    // A single heading travels between the scrollport and its toolbar. The
    // marker keeps its place in the document, including when the title wraps.
    const marker = h('div', { class: 'sl-title-threshold', 'aria-hidden': true })
    heading.after(marker)
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.rootBounds?.height || !marker.isConnected || el.inert) return
        const next = !entry.isIntersecting && entry.boundingClientRect.bottom < entry.rootBounds.top
        if (folded === next) return
        folded = next
        marker.style.height = next ? heading.getBoundingClientRect().height + 'px' : ''
        placeHeading()
      },
      { root: scroll },
    )
    observer.observe(marker)
    stopFolding = () => {
      observer.disconnect()
      marker.remove()
    }
  }
  let bodyKey: string | undefined
  let returnFocus: HTMLElement | undefined
  function focusPage(keyboard: boolean, trigger?: HTMLElement) {
    const active = activeElement(el)
    // Another host, a sheet or an explicit focus request takes precedence.
    if (active && active !== el.ownerDocument.body && !active.closest('[inert]')) return
    if (el.inert || !el.isConnected) return
    if (trigger && el.contains(trigger) && trigger.matches('button,a')) {
      trigger.focus({ preventScroll: true })
      if (activeElement(el) === trigger) return
    }
    if (keyboard) {
      const target = title ? heading : el
      target.tabIndex = -1
      target.focus({ preventScroll: true })
    }
  }
  let appear: M | undefined
  let showing = false
  let visibility: MutationObserver | undefined
  const appeared = () => {
    if (appear === undefined || !el.isConnected || el.inert) {
      showing = false
      return
    }
    if (showing) return
    showing = true
    sink({ action: appear })
  }
  return {
    el,
    leave(remember: boolean) {
      const active = activeElement(el)
      const origin = active instanceof HTMLElement && el.contains(active) ? active : undefined
      returnFocus = remember ? origin : undefined
      // Capture keyboard modality before the losing layer becomes inert.
      return !!origin?.matches(':focus-visible')
    },
    enter(keyboard: boolean, returning: boolean) {
      const trigger = returnFocus
      returnFocus = undefined
      focusPage(keyboard, returning ? trigger : undefined)
    },
    axis(axis: BarAxis, stacked = true) {
      const changed = el.dataset.bar !== axis
      if (changed) el.dataset.bar = axis
      bar?.axis(axis, stacked)
      if (inline && changed) placeHeading()
      syncFolding()
    },
    update(page: Page<M>) {
      if (page.keyboardBar && !features?.keyboardBar) unsupportedView('keyboardBar')
      const active = activeElement(el)
      const command =
        active && content.contains(active) && active.matches('button:focus-visible,a:focus-visible')
      if (fill !== page.background) {
        const colors = features?.colors
        if (page.background && !colors) unsupportedView('page background')
        fill = page.background
        if (colors && fill && Object.hasOwn(colors, fill))
          el.style.setProperty('--sl-page-fill', 'var(' + colors[fill] + ')')
        else el.style.removeProperty('--sl-page-fill')
      }
      const detail = page.title && page.subtitle
      if (title !== page.title || (subtitle?.textContent ?? '') !== (detail || '')) {
        title = page.title
        if (detail) {
          if (!subtitle) {
            subtitle = h('span', { class: 'sl-page-subtitle', id: 'sl-subtitle-' + keyId() })
            heading.replaceChildren(h('span', 'sl-page-name'), subtitle)
            heading.setAttribute('aria-describedby', subtitle.id)
          }
          heading.setAttribute('aria-label', title)
          if (heading.firstElementChild!.textContent !== title)
            heading.firstElementChild!.textContent = title
          if (subtitle.textContent !== detail) subtitle.textContent = detail
        } else {
          subtitle = undefined
          if (title) heading.replaceChildren(h('span', 'sl-page-name', title))
          else heading.replaceChildren()
          heading.removeAttribute('aria-describedby')
          heading.removeAttribute('aria-label')
        }
        el.setAttribute('aria-label', title)
        bar?.el.setAttribute('aria-label', title)
      }
      if (el.dataset.slSidebar !== page.sidebarStyle) {
        if (page.sidebarStyle) el.dataset.slSidebar = page.sidebarStyle
        else delete el.dataset.slSidebar
      }
      const nextMode = page.titleDisplayMode ?? (page.inlineTitle ? 'inline' : undefined)
      const modeChanged = mode !== nextMode
      mode = nextMode
      const createBar = !bar && features && !!page.toolbar?.length
      if (createBar) {
        bar = features.pageTools(el, tree, sink, options, floating)
        bar.el.setAttribute('aria-label', title)
        el.prepend(bar.el)
        bar.axis(el.dataset.bar === 'vertical' ? 'vertical' : 'horizontal', true)
      }
      const nextInline = !!mode && mode !== 'large' && !!title
      if (modeChanged || inline !== nextInline || (inline && createBar)) {
        inline = nextInline
        placeHeading()
      }
      bar?.update(page.toolbar ?? [])
      syncFolding()
      // A late native input belongs to the original search field. A title
      // edit or a resize keeps the same owner, a new destination does not.
      const key = destinationKey(page.body)
      if (search && (!page.search || (key !== bodyKey && !search.echoes(page.search)))) {
        search.dispose()
        search = undefined
      }
      if (page.search) {
        if (!search) {
          search = pageSearch(sink, options.clearSearchLabel ?? 'Очистить поиск', 'page', options.icons)
          scroll.insertBefore(search.el, content)
        }
        search.update(page.search)
      }
      if (features?.scrollEdges && (page.topEdge || page.bottomEdge)) {
        edges ??= features.scrollEdges(scroll, content, heading)
        edges.update(page.topEdge, page.bottomEdge, search?.el)
      } else if (edges) {
        edges.dispose()
        edges = undefined
      }
      // A keyed page body identifies a destination. A title edit, a
      // transition update or a resize alone must keep the reading position.
      if (key !== bodyKey) {
        bodyKey = key
        scroll.scrollTop = 0
      }
      // Sizing the panel before painting the body gives virtual lists their
      // actual viewport on the first frame. No keyboard or height messages
      // round-trip through the app. Neither sibling ever reparents the other.
      if (page.bottomBar) {
        if (!bottom) {
          const panel = h('div', 'sl-page-bottom')
          scroll.after(panel)
          bottom = { el: panel, tree: mount(panel) }
          scroll.setAttribute('data-sl-docked', '')
        }
        bottom.tree.update(page.bottomBar)
      } else if (bottom) {
        bottom.tree.dispose()
        bottom.el.remove()
        bottom = undefined
        scroll.removeAttribute('data-sl-docked')
      }
      tree.update(page.body)
      if (page.keyboardBar && features?.keyboardBar) {
        if (!keyboard) {
          keyboard = features.keyboardBar<M>(el, mount)
          ;(bottom?.el ?? scroll).after(keyboard.panel)
        }
        keyboard.update(page.keyboardBar)
      } else if (keyboard) {
        keyboard.dispose()
        keyboard = undefined
      }
      // Keep floating content out of the scroller's layout, but inside
      // the page's own motion / inert boundary, including during a pop.
      if (page.overlay) {
        const key = destinationKey(page.overlay)
        const changed = overlay && key !== overlay.key
        if (!overlay) {
          const layer = h('div', 'sl-page-overlay')
          scroll.after(layer)
          overlay = { el: layer, tree: mount(layer), key }
        } else if (changed) {
          overlay.key = key
          overlay.el.scrollTop = 0
        }
        overlay.tree.update(page.overlay)
        if (changed) bar?.overlayChanged()
      } else if (overlay) {
        overlay.tree.dispose()
        overlay.el.remove()
        overlay = undefined
        bar?.overlayChanged()
      }
      appear = page.onAppear
      if (appear !== undefined && !visibility) {
        // Wait until the entire host frame is applied and acknowledged.
        visibility = new MutationObserver(appeared)
        visibility.observe(el, { attributes: true, attributeFilter: ['inert'] })
        queueMicrotask(appeared)
      } else if (appear === undefined && visibility) {
        visibility.disconnect()
        showing = false
        visibility = undefined
      }
      // A destructive action can remove the button the native dialog just
      // refocused. Let the closing menu restore a surviving row first. Only
      // fall back to the heading if no other control took focus this turn.
      if (command && !active.isConnected) queueMicrotask(() => focusPage(true))
    },
    dispose() {
      stopFolding?.()
      bar?.dispose()
      edges?.dispose()
      appear = undefined
      visibility?.disconnect()
      search?.dispose()
      overlay?.tree.dispose()
      bottom?.tree.dispose()
      keyboard?.dispose()
      tree.dispose()
      el.remove()
    },
  }
}

function withBack<M>(
  page: Page<M>,
  route: { back: M; backLabel?: string },
  collapsedOnly = false,
): Page<M> {
  const items = page.toolbar ?? []
  return items.some(t => t.placement === 'navigation')
    ? page
    : {
        ...page,
        toolbar: [
          {
            placement: 'navigation',
            symbol: '‹',
            label: route.backLabel || 'Назад',
            on: route.back,
            collapsedOnly,
          },
          ...items,
        ],
      }
}

function stackHost<M>(root: HTMLElement, sink: Sink<M>, options: SceneOptions, features: typeof fullPage) {
  type Layer = {
    id: string
    host: ReturnType<typeof pageHost<M>>
    release?: () => void
  }
  const layers: Layer[] = [],
    retiring = new Set<Layer>()
  let model: Stack<M>,
    axis: BarAxis = 'horizontal'
  const canGoBack = () => !root.hidden && layers.length > 1
  const pop = (): BackResult => {
    if (!canGoBack()) return 'unhandled'
    sink({ action: model.back })
    return 'handled'
  }
  const remove = (layer: Layer) => {
    if (retiring.delete(layer)) layer.host.dispose()
  }
  const unmount = (layer: Layer, animate: boolean) => {
    layer.release?.()
    if (!animate) {
      layer.host.dispose()
      return
    }
    // Leave only the outgoing surface until its own transition completes.
    // It is inert immediately, and no detached page holds a gesture listener.
    const el = layer.host.el
    el.inert = true
    el.setAttribute('data-exiting', '')
    retiring.add(layer)
    const animations = motionTarget(el).getAnimations()
    if (!animations.length) remove(layer)
    else void Promise.allSettled(animations.map(a => a.finished)).then(() => remove(layer))
  }
  root.replaceChildren()
  root.classList.add('sl-stack')
  return {
    get canGoBack() {
      return canGoBack()
    },
    handleBack: pop,
    axis(value: BarAxis) {
      axis = value
      for (const layer of layers) layer.host.axis(value)
    },
    suspend() {
      const top = layers.at(-1)
      if (top) top.host.el.inert = true
    },
    update(next: Stack<M>) {
      if (!next.pages.length) throw new Error('A navigation stack needs a root page')
      model = next
      // Identity is scoped to the path. The same id after a changed ancestor
      // denotes a different page. Preserve the entire common prefix in place.
      let shared = 0
      while (
        shared < layers.length &&
        shared < next.pages.length &&
        layers[shared].id === next.pages[shared].id
      )
        shared++
      const oldLength = layers.length
      const returning = shared === next.pages.length && shared < oldLength
      const pushing = shared > 0 && shared === oldLength && shared < next.pages.length
      const changing = shared !== next.pages.length || shared !== oldLength
      const keyboard = changing && !!layers.at(-1)?.host.leave(pushing)
      if (changing) {
        for (const layer of retiring) remove(layer)
      }
      for (let i = oldLength - 1; i >= shared; i--) unmount(layers.pop()!, returning && i === oldLength - 1)
      for (const [i, { id, page }] of next.pages.entries()) {
        const top = i === next.pages.length - 1
        if (i >= shared) {
          const host = pageHost(sink, options, features)
          const layer: Layer = { id, host }
          if (i > 0)
            layer.release = backSwipe(
              host.el,
              () => !root.hidden && layers.at(-1) === layer,
              pop,
              layers[i - 1].host.el,
            )
          host.el.dataset.route = id
          if (pushing && top) host.el.setAttribute('data-pushed', '')
          host.axis(axis)
          layers.push(layer)
          root.append(host.el)
        }
        const { host } = layers[i]
        if (host.el.inert !== !top) host.el.inert = !top
        host.update(i === 0 ? page : withBack(page, next))
      }
      if (changing && oldLength) layers.at(-1)!.host.enter(keyboard, returning)
      if (oldLength !== layers.length) root.dataset.depth = String(layers.length)
    },
    dispose() {
      for (const layer of retiring) remove(layer)
      for (const layer of layers) unmount(layer, false)
      layers.length = 0
      root.classList.remove('sl-stack')
      delete root.dataset.depth
    },
  }
}

// Measure immediately, but let application code replace or dispose this scene
// only after we own its observer and have applied the entire first frame.
function sceneChanges(options: SceneOptions) {
  if (!options.onChange) return
  let ready = false
  let initial: SceneTraits | undefined
  return {
    change(traits: SceneTraits) {
      if (ready) options.onChange?.(traits)
      else initial = traits
    },
    commit() {
      if (ready) return
      ready = true
      const first = initial
      initial = undefined
      if (first) options.onChange?.(first)
    },
    reset() {
      ready = false
      initial = undefined
    },
  }
}

function showPage<M>(
  root: HTMLElement,
  page: ReturnType<typeof pageHost<M>>,
  options: SceneOptions,
  changes: ReturnType<typeof sceneChanges>,
) {
  root.classList.add('sl-single')
  root.replaceChildren(page.el)
  return observeViewport(
    root,
    traits => {
      page.axis(traits.axis)
      changes?.change(traits)
    },
    options,
  )
}

function sceneTheme() {
  let theme: ReturnType<typeof createThemeScope> | undefined
  return (value?: Theme) => {
    if (value) (theme ??= createThemeScope(document.documentElement)).update(value)
    else if (theme) {
      theme.dispose()
      theme = undefined
    }
  }
}

function clearScene(root: HTMLElement) {
  root.classList.remove('sl-scene', 'sl-single')
  for (const attr of ['axis', 'layout', 'keyboard']) root.removeAttribute('data-' + attr)
}

// The page entry mounts the same content and viewport without pulling
// route, presentation and split-view state into the application bundle.
export function createPageScene<M>(root: HTMLElement, sink: Sink<M>, options: SceneOptions = {}) {
  const theme = sceneTheme()
  const changes = sceneChanges(options)
  let page: ReturnType<typeof pageHost<M>> | undefined
  let viewport: ReturnType<typeof observeViewport> | undefined
  let enabled = true
  return {
    canGoBack: false,
    handleBack: (): BackResult => (enabled && !options.signal?.aborted ? 'unhandled' : 'blocked'),
    setInputEnabled(value: boolean) {
      enabled = value
    },
    update(frame: Scene<M>) {
      if (options.signal?.aborted) return
      const outer = frame.kind === 'themed' ? frame.base : frame
      if (outer.kind !== 'page' || outer.toolbar?.length) {
        const feature = outer.kind === 'page' ? 'toolbars' : outer.kind
        unsupportedView(feature)
      }
      theme(frame.kind === 'themed' ? frame.theme : undefined)
      if (!page) {
        enabled = true
        root.classList.add('sl-scene')
        page = pageHost(sink, options)
        viewport = showPage(root, page, options, changes)
      }
      page.update(outer)
      changes?.commit()
    },
    refresh() {
      viewport?.refresh()
    },
    swapSide() {
      viewport?.swapSide()
    },
    dispose() {
      enabled = false
      changes?.reset()
      theme()
      viewport?.dispose()
      page?.dispose()
      page = viewport = undefined
      clearScene(root)
    },
  }
}

// Keep the same navigation, toolbar and input lifetimes as the full scene.
// Passing the basic view factory explicitly leaves extended controls, sheets,
// split views and tabs outside the stack entry's dependency graph.
export function createStackScene<M>(
  root: HTMLElement,
  sink: Sink<M>,
  options: SceneOptions = {},
  makeView: typeof createView = createViewHost,
) {
  const features = { createView: makeView, pageTools }
  const theme = sceneTheme()
  const changes = sceneChanges(options)
  let single: ReturnType<typeof pageHost<M>> | undefined
  let stack: ReturnType<typeof stackHost<M>> | undefined
  let viewport: ReturnType<typeof observeViewport> | undefined
  const back = sceneBack(root, () => stack, options)
  const needsEditor = (page: Page<M>) => page.toolbar?.some(tool => tool.editorCommand)
  const reset = () => {
    changes?.reset()
    theme()
    viewport?.dispose()
    single?.dispose()
    stack?.dispose()
    single = stack = viewport = undefined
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
      const scene = frame.kind === 'themed' ? frame.base : frame
      const page = scene.kind === 'page'
      if (!page && scene.kind !== 'stack') unsupportedView(scene.kind)
      if (page ? needsEditor(scene) : scene.pages.some(p => needsEditor(p.page)))
        unsupportedView('editor commands')
      if (page ? stack : single) reset()
      theme(frame.kind === 'themed' ? frame.theme : undefined)
      if (!single && !stack) {
        back.mount()
        root.classList.add('sl-scene')
      }
      if (page) {
        if (!single) {
          single = pageHost(sink, options, features, false)
          viewport = showPage(root, single, options, changes)
        }
        single.update(scene)
      } else {
        if (!stack) {
          stack = stackHost(root, sink, options, features)
          viewport = observeViewport(
            root,
            traits => {
              stack?.axis(traits.axis)
              changes?.change(traits)
            },
            options,
          )
        }
        stack.update(scene)
      }
      back.refresh()
      changes?.commit()
    },
    refresh() {
      viewport?.refresh()
    },
    swapSide() {
      viewport?.swapSide()
    },
    dispose() {
      reset()
      back.dispose()
    },
  }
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

/** Mount a Rust UiApp. Rust owns state and navigation, the host owns input,
 * scroll, placement, the actual nodes and their lifetime. */
export function mountScene<M>(
  root: HTMLElement,
  source: ModuleSource,
  initial: M,
  options: SceneOptions = {},
) {
  return mountSceneHost(root, source, initial, options, createScene)
}

export async function mountSceneHost<M>(
  root: HTMLElement,
  source: ModuleSource,
  initial: M,
  options: SceneOptions,
  create: typeof createScene,
) {
  const bridge = await sceneBridge<M, UiEvent<M>, Scene<M> | { scene: Scene<M> } | { unchanged: true }>(
    source,
    true,
    options.signal,
  )
  options.signal?.throwIfAborted()
  let disposed = false
  const dispatch = (event: UiEvent<M>) => {
    if (!disposed) bridge.update(event, scene.update)
  }
  const scene = create<M>(root, dispatch, options)
  try {
    dispatch({ action: initial })
  } catch (error) {
    disposed = true
    bridge.clear()
    scene.dispose()
    throw error
  }
  return {
    dispatch,
    refresh: scene.refresh,
    swapSide: scene.swapSide,
    get canGoBack() {
      return !disposed && scene.canGoBack
    },
    handleBack: scene.handleBack,
    setInputEnabled: scene.setInputEnabled,
    dispose: () => {
      if (disposed) return
      disposed = true
      bridge.clear()
      scene.dispose()
    },
  }
}

function abortable<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return promise
  if (signal.aborted) return Promise.reject(signal.reason)
  let abort!: () => void
  const aborted = new Promise<never>((_, reject) => {
    abort = () => reject(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
  })
  return Promise.race([promise, aborted]).finally(() => signal.removeEventListener('abort', abort))
}

export type LocalSceneOptions = SceneOptions & {
  /** Choose a unique name and include the schema version. No encryption. */
  key: string
  storage?: Pick<Storage, 'getItem' | 'setItem'>
  onStorageError?: (error: unknown) => void
  /** Serialize compare-and-set writes across tabs with Web Locks. */
  writeLock?: boolean
}

/** Optional synchronous snapshots for small, non-sensitive state. A damaged
 * snapshot fails the initial mount instead of silently replacing user data. */
export function mountLocal<M, S = unknown>(
  root: HTMLElement,
  source: ModuleSource,
  initial: M,
  options: LocalSceneOptions,
) {
  return mountLocalHost<M, S>(root, source, initial, options, createScene)
}

export async function mountLocalHost<M, S = unknown>(
  root: HTMLElement,
  source: ModuleSource,
  initial: M,
  options: LocalSceneOptions,
  create: typeof createScene,
) {
  const lockMode = options.writeLock === true
  if (lockMode) requireWriteLock()
  const bridge = await sceneBridge<M, UiEvent<M> | { restore: S }, LocalUpdate<M, S>>(
    source,
    true,
    options.signal,
  )
  options.signal?.throwIfAborted()
  let disposed = false
  const storage = options.storage ?? localStorage
  const key = options.key
  const guard = unsavedGuard()
  const reporter = storageSource(options.onStorageError)
  let saved: string | null
  let markerState: { expected: string | undefined; unconfirmed?: boolean } | undefined
  try {
    if (lockMode) {
      let browserStorage = false
      try {
        browserStorage = storage === localStorage
      } catch {
        browserStorage = false
      }
      if (browserStorage) {
        const initial = await readLockedSnapshot(storage, key, options.signal)
        saved = initial.saved
        markerState = { expected: initial.marker, unconfirmed: !initial.verified }
      } else {
        saved = storage.getItem(key)
      }
    } else {
      saved = storage.getItem(key)
    }
  } catch (error) {
    bridge.clear()
    guard(false)
    throw error
  }
  let pending: { text: string; version?: string | null; reason: unknown } | undefined
  function clearPending() {
    if (!pending) return
    pending = undefined
    guard(false)
    reporter?.saved()
  }
  function persist(text: string, version?: string | null) {
    try {
      if (text !== saved) {
        // Detect an already changed value without claiming an atomic
        // compare-and-swap: another writer can still race between these calls.
        const current = storage.getItem(key)
        if (current === saved) {
          storage.setItem(key, text)
          saved = text
        } else if (current === text) saved = text
        else throw new StorageConflictError()
      }
    } catch (reason) {
      pending = { text, version, reason }
      guard(true)
      if (reporter) reporter.report(reason)
      else throw reason
      return
    }
    bridge.saved(version)
    clearPending()
  }
  const locked = lockMode
    ? lockedSnapshots(
        storage,
        key,
        saved,
        {
          saved: version => bridge.saved(version),
          error: reason => reporter?.report(reason),
          cleared: () => reporter?.saved(),
          unsaved: active => guard(active),
        },
        markerState,
      )
    : undefined
  const dispatch = (event: UiEvent<M> | { restore: S }) => {
    if (disposed) return
    const frame = bridge.update(event, scene.update)
    // A retained model omits the snapshot only when it matches the last
    // acknowledged version. Reverting an unsaved edit must cancel its retry.
    if ('snapshot' in frame) {
      const text = JSON.stringify(frame.snapshot)
      if (locked) locked.request(text, frame.snapshotVersion)
      else persist(text, frame.snapshotVersion)
    } else if (frame.snapshotVersion != null) {
      if (locked) locked.cancel(frame.snapshotVersion)
      else clearPending()
    }
  }
  let scene!: ReturnType<typeof create<M>>
  try {
    scene = create<M>(root, dispatch, options)
    dispatch(saved === null ? { action: initial } : { restore: JSON.parse(saved) })
    if (locked) {
      try {
        await abortable(locked.flush(), options.signal)
      } catch (error) {
        if (!options.onStorageError || options.signal?.aborted) throw error
      }
      options.signal?.throwIfAborted()
    }
  } catch (error) {
    disposed = true
    locked?.dispose()
    reporter?.released()
    guard(false)
    bridge.clear()
    scene?.dispose()
    throw error
  }
  const ready = scene
  return {
    dispatch,
    refresh: ready.refresh,
    swapSide: ready.swapSide,
    get canGoBack() {
      return !disposed && ready.canGoBack
    },
    handleBack: ready.handleBack,
    setInputEnabled: ready.setInputEnabled,
    get dirty() {
      return locked ? locked.dirty : !!pending
    },
    async flush() {
      if (locked) return locked.flush()
      if (pending) throw pending.reason
    },
    async retry() {
      if (locked) return locked.retry()
      if (disposed || !pending) return
      persist(pending.text, pending.version)
      if (pending) throw pending.reason
    },
    dispose: () => {
      if (disposed) return
      disposed = true
      locked?.dispose()
      reporter?.released()
      guard(false)
      bridge.clear()
      ready.dispose()
    },
  }
}

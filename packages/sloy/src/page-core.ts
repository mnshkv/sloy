import { h, keyId } from './dom.js'
import type { Theme } from './style.js'
import { createThemeScope } from './style.js'
import { createViewHost, unsupportedView, type UiEvent, type View } from './view.js'
import { observeViewport, type BarAxis, type SceneTraits } from './viewport.js'
import type { pageTools } from './page-features.js'
import type { keyboardBar } from './keyboard-bar.js'
import type { scrollEdges } from './scroll-edges.js'
import type { ColorRole, colorVariables } from './roles.js'
import type { pageSearch } from './search.js'
import type { BackResult } from './back.js'
import type { Scene, SceneOptions, Page, TitleDisplayMode } from './scene.js'

export type Sink<M> = (event: UiEvent<M>) => void

export type PageFeatures = {
  createView?: typeof createViewHost
  pageTools?: typeof pageTools
  keyboardBar?: typeof keyboardBar
  scrollEdges?: typeof scrollEdges
  colors?: typeof colorVariables
  search?: typeof pageSearch
}

export function destinationKey<M>(view: View<M>) {
  const body = view.kind === 'transition' ? view.body : view
  return body.kind === 'keyed' ? body.key : undefined
}

// A shadow tree owns its focused descendant. Its host is the only element
// visible to document.activeElement when the framework is embedded.
function activeElement(el: HTMLElement) {
  return (el.getRootNode() as Partial<DocumentOrShadowRoot>).activeElement ?? el.ownerDocument.activeElement
}

export function pageHost<M>(sink: Sink<M>, options: SceneOptions, features?: PageFeatures, moving = true) {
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
  let bar = moving ? features?.pageTools?.<M>(el, tree, sink, options, floating) : undefined
  if (bar) el.append(bar.el, h('div', 'sl-motion-clip', h('div', 'sl-motion-body', scroll)))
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
      const createBar = !bar && features?.pageTools && !!page.toolbar?.length
      if (createBar) {
        bar = features.pageTools!(el, tree, sink, options, floating)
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
          const createSearch = features?.search
          if (!createSearch) unsupportedView('search')
          search = createSearch(sink, options.clearSearchLabel ?? 'Очистить поиск', 'page', options.icons)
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

// Measure immediately, but let application code replace or dispose this scene
// only after we own its observer and have applied the entire first frame.
export function sceneChanges(options: SceneOptions) {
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

export function showPage<M>(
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

export function sceneTheme() {
  let theme: ReturnType<typeof createThemeScope> | undefined
  return (value?: Theme) => {
    if (value) (theme ??= createThemeScope(document.documentElement)).update(value)
    else if (theme) {
      theme.dispose()
      theme = undefined
    }
  }
}

export function clearScene(root: HTMLElement) {
  root.classList.remove('sl-scene', 'sl-single')
  for (const attr of ['axis', 'layout', 'keyboard']) root.removeAttribute('data-' + attr)
}

// The page entry mounts the same content and viewport without pulling
// route, presentation and split-view state into the application bundle.
export function createPageScene<M>(
  root: HTMLElement,
  sink: Sink<M>,
  options: SceneOptions = {},
  features?: PageFeatures,
) {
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
        page = pageHost(sink, options, features)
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



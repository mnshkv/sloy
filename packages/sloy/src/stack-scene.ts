import { createViewHost, unsupportedView } from './view.js'
import { createViewBasic } from './view-basic.js'
import { pageSearch } from './search.js'
import { backSwipe, motionTarget } from './gestures.js'
import { sceneBack, type BackResult } from './back.js'
import { observeViewport, type BarAxis } from './viewport.js'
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
import type { Page, Scene, SceneOptions, Stack } from './scene.js'

export function withBack<M>(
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

export function stackHost<M>(
  root: HTMLElement,
  sink: Sink<M>,
  options: SceneOptions,
  features: PageFeatures,
) {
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

// Keep the same navigation, toolbar and input lifetimes as the full scene.
// Passing the basic view factory explicitly leaves extended controls, sheets,
// split views and tabs outside the stack entry's dependency graph.
export function createStackScene<M>(
  root: HTMLElement,
  sink: Sink<M>,
  options: SceneOptions = {},
  makeView: typeof createViewHost = createViewBasic,
) {
  const features: PageFeatures = { createView: makeView, pageTools, search: pageSearch }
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

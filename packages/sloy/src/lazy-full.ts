import { lazySceneFactory } from './lazy-scene.js'
import { baseOf, pageHasFullFeatures, pageNeeds } from './lazy-plan.js'
import { mountLocalHost, mountSceneHost, type LocalSceneOptions } from './mount.js'
import type { ModuleSource } from './bridge.js'
import type { SceneOptions } from './scene.js'

// The full entry renders plain core pages immediately. Toolbars, search,
// navigation, sheets, tabs and extended widgets upgrade to the full host.
export const createLazyFullScene = lazySceneFactory({
  plan(frame) {
    const base = baseOf(frame)
    if (base.kind !== 'page') return 'eager'
    if (pageHasFullFeatures(base as never)) return 'eager'
    const needs = pageNeeds(base as never)
    return needs === 'extended' ? 'eager' : needs === 'basic' ? 'basic' : 'core'
  },
  loadBasic: () =>
    import('./view-basic.js').then(module => ({
      createView: module.createViewBasic,
      search: module.pageSearch,
    })),
  loadBasicStyles: () =>
    import('./styles.js').then(module => module.loadStyles(module.BASIC_FEATURE_STYLES)),
  loadEager: () => import('./scene.js').then(module => module.createScene),
  loadStyles: () =>
    import('./styles.js').then(module => module.loadStyles(module.FULL_FEATURE_STYLES)),
})

export function mountScene<M>(
  root: HTMLElement,
  source: ModuleSource,
  initial: M,
  options: SceneOptions = {},
) {
  return mountSceneHost(root, source, initial, options, createLazyFullScene)
}

export function mountLocal<M, S = unknown>(
  root: HTMLElement,
  source: ModuleSource,
  initial: M,
  options: LocalSceneOptions,
) {
  return mountLocalHost<M, S>(root, source, initial, options, createLazyFullScene)
}

export type { LocalSceneOptions }

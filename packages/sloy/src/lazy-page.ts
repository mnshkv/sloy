import { lazySceneFactory } from './lazy-scene.js'
import { baseOf, pageNeeds } from './lazy-plan.js'

// Page search and optional basic controls load together on demand.
export const createLazyPageScene = lazySceneFactory({
  plan(frame) {
    const base = baseOf(frame)
    if (base.kind !== 'page' || base.toolbar?.length || base.background || base.keyboardBar)
      return 'core'
    if (base.search) return 'basic'
    return pageNeeds(base as never) === 'basic' ? 'basic' : 'core'
  },
  loadBasic: () =>
    import('./view-basic.js').then(module => ({
      createView: module.createViewBasic,
      search: module.pageSearch,
    })),
  loadBasicStyles: () =>
    import('./styles.js').then(module => module.loadStyles(module.BASIC_FEATURE_STYLES)),
})

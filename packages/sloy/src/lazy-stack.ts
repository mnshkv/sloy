import { lazySceneFactory } from './lazy-scene.js'
import { baseOf, pageNeeds } from './lazy-plan.js'

// A plain page renders from the core; stacks and toolbar/search pages load
// the Stack host together with its navigation, toolbar and back handling.
export const createLazyStackScene = lazySceneFactory({
  plan(frame) {
    const base = baseOf(frame)
    if (base.kind !== 'page') return 'eager'
    if (base.toolbar?.length || base.search) return 'eager'
    return pageNeeds(base as never) === 'basic' ? 'basic' : 'core'
  },
  loadBasic: () =>
    import('./view-basic.js').then(module => ({
      createView: module.createViewBasic,
      search: module.pageSearch,
    })),
  loadBasicStyles: () =>
    import('./styles.js').then(module => module.loadStyles(module.BASIC_FEATURE_STYLES)),
  loadEager: () => import('./stack-scene.js').then(module => module.createStackScene),
  loadStyles: () =>
    import('./styles.js').then(module => module.loadStyles(module.STACK_FEATURE_STYLES)),
})

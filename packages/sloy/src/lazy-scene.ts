import { createPageScene, type PageFeatures } from './page-core.js'
import type { SceneFactory, SceneHandle } from './mount.js'
import type { Sink } from './page-core.js'
import type { Scene, SceneOptions } from './scene.js'
import type { BackResult } from './back.js'
import type { createViewHost } from './view.js'
import type { pageSearch } from './search.js'

export type LazyPlan = 'core' | 'basic' | 'eager'

/** Render plain pages from the core immediately and load optional controls,
 * page search or the eager host only when a frame actually needs them. */
export function lazySceneFactory(config: {
  plan(frame: Scene<unknown>): LazyPlan
  loadBasic?: () => Promise<{ createView: typeof createViewHost; search?: typeof pageSearch }>
  loadBasicStyles?: () => Promise<void>
  loadEager?: () => Promise<SceneFactory>
  loadStyles?: () => Promise<void>
}): SceneFactory {
  return <M>(root: HTMLElement, sink: Sink<M>, options: SceneOptions): SceneHandle<M> => {
    let core: SceneHandle<M> | undefined
    let eager: SceneHandle<M> | undefined
    let disposed = false
    const features: PageFeatures = {}
    let basicLoad: Promise<void> | undefined
    const ensureBasic = () => {
      if (features.createView) return Promise.resolve()
      if (!config.loadBasic) throw new Error('Missing lazy basic loader')
      const styles = config.loadBasicStyles?.() ?? Promise.resolve()
      basicLoad ??= Promise.all([config.loadBasic(), styles]).then(([module]) => {
        features.createView = module.createView
        if (module.search) features.search = module.search
        // The mounted tree was built with the core view host. Recreate it
        // with the newly available optional controls.
        core?.dispose()
        core = undefined
      })
      return basicLoad
    }
    const applyCore = (frame: Scene<M>) => {
      if (disposed) return
      core ??= createPageScene<M>(root, sink, options, features)
      return core.update(frame)
    }
    const applyEager = (frame: Scene<M>) => {
      if (eager) return eager.update(frame)
      if (!config.loadEager) throw new Error('Missing lazy scene loader')
      const styles = config.loadStyles?.() ?? Promise.resolve()
      return Promise.all([config.loadEager(), styles]).then(([factory]) => {
        if (disposed) return
        core?.dispose()
        core = undefined
        eager = factory<M>(root, sink, options)
        return eager!.update(frame)
      })
    }
    return {
      get canGoBack() {
        return (eager ?? core)?.canGoBack ?? false
      },
      handleBack(): BackResult {
        return (eager ?? core)?.handleBack() ?? 'unhandled'
      },
      setInputEnabled(value) {
        eager?.setInputEnabled(value)
        core?.setInputEnabled(value)
      },
      refresh() {
        ;(eager ?? core)?.refresh()
      },
      swapSide() {
        ;(eager ?? core)?.swapSide()
      },
      update(frame) {
        if (options.signal?.aborted) return
        const plan = config.plan(frame as unknown as Scene<unknown>)
        if (plan === 'eager') return applyEager(frame)
        if (plan === 'basic') {
          if (features.createView) return applyCore(frame)
          return ensureBasic().then(() => applyCore(frame))
        }
        return applyCore(frame)
      },
      dispose() {
        disposed = true
        core?.dispose()
        eager?.dispose()
        core = eager = undefined
      },
    }
  }
}

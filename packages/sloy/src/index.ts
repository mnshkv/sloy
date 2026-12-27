export * from './surfaces.js'
export * from './tool-surface.js'
export * from './gestures.js'
export * from './dom.js'
export * from './view.js'
export type { Align, Anchor, Insets, Justify, Layout, Length, Surface, TextStyle } from './layout.js'
export {
  bindAppearance,
  createThemeScope,
  type Appearance,
  type Theme,
  type ViewStyle,
  type ButtonStyle,
} from './style.js'
export { bindSearch, type Search } from './search.js'
export * from './scene.js'

export { compileModule, connect, type ModuleSource } from './bridge.js'

export * from './collection.js'

/** Serialize writes even if an earlier operation failed. */
export class Queue {
  private tail: Promise<unknown> = Promise.resolve()
  run<T>(job: () => Promise<T>): Promise<T> {
    const p = this.tail.then(job)
    this.tail = p.catch(() => {})
    return p
  }
  async flush() {
    await this.tail
  }
}
export * from './pwa.js'

export * from './navigation.js'
export * from './viewport.js'
export * from './toolbar.js'

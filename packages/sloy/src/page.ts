/** Single-page host for forms, text and windowed lists. Import page.css
 * alongside this entry. Use @sloy/ui with base.css for the full renderer. */
import type { ModuleSource } from './bridge.js'
import type { Theme } from './style.js'
import { mountView, type UiEvent, type PageView as View } from './view.js'
import { createViewBasic, pageSearch } from './view-basic.js'
import { basicControls } from './basic.js'
import { createPageScene } from './page-core.js'
import { createLazyPageScene } from './lazy-page.js'
import { mountLocalHost, mountSceneHost } from './mount.js'
import type { BackResult } from './back.js'
import type {
  SceneOptions as FullOptions,
  LocalSceneOptions as FullLocalOptions,
  Page as FullPage,
} from './scene.js'

function pageScene<M>(
  root: HTMLElement,
  sink: (event: UiEvent<M>) => void,
  options: SceneOptions = {},
) {
  return createPageScene(root, sink, options, { createView: createViewBasic, search: pageSearch })
}

export type { ModuleSource, UiEvent, View }
export { launchApp } from './application.js'
export type Page<M> = Omit<FullPage<M>, 'toolbar' | 'body' | 'overlay'> & {
  body: View<M>
  overlay?: View<M>
  inlineTitle?: never
  titleDisplayMode?: never
  subtitle?: never
  bottomBar?: never
  keyboardBar?: never
  toolbar?: never
}
type Screen<M> = { kind: 'page' } & Page<M>
export type Scene<M> = Screen<M> | { kind: 'themed'; theme: Theme; base: Screen<M> }
export type SceneOptions = Pick<
  FullOptions,
  | 'axis'
  | 'splitAt'
  | 'columnsAt'
  | 'clearSearchLabel'
  | 'icons'
  | 'onChange'
  | 'recycleRowButtons'
  | 'externalBack'
  | 'onNavigationChange'
  | 'signal'
>
export type LocalSceneOptions = SceneOptions &
  Pick<FullLocalOptions, 'key' | 'storage' | 'onStorageError' | 'writeLock'>

export function mount<M>(target: HTMLElement, source: ModuleSource, initial: M) {
  return mountView(target, source, initial, basicControls)
}

export function createView<M>(
  target: HTMLElement,
  sink: (event: UiEvent<M>) => void,
  options: Pick<SceneOptions, 'recycleRowButtons' | 'clearSearchLabel' | 'icons'> & {
    scrollRoot?: HTMLElement
  } = {},
): { update(view: View<M>): void; dispose(): void } {
  return createViewBasic(target, sink, options)
}

export function createScene<M>(
  root: HTMLElement,
  sink: (event: UiEvent<M>) => void,
  options: SceneOptions = {},
): {
  update(frame: Scene<M>): void
  refresh(): void
  swapSide(): void
  readonly canGoBack: boolean
  handleBack(): BackResult
  setInputEnabled(enabled: boolean): void
  dispose(): void
} {
  return pageScene(root, sink, options)
}

export function mountScene<M>(
  root: HTMLElement,
  source: ModuleSource,
  initial: M,
  options: SceneOptions = {},
) {
  return mountSceneHost(root, source, initial, options, createLazyPageScene)
}

export function mountLocal<M, S = unknown>(
  root: HTMLElement,
  source: ModuleSource,
  initial: M,
  options: LocalSceneOptions,
) {
  return mountLocalHost<M, S>(root, source, initial, options, createLazyPageScene)
}

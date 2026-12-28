/** Basic pages, native-feeling navigation and adaptive toolbars. Import
 * stack.css alongside this entry. The full renderer also supports split
 * views, tabs, sheets, alerts and the document editor. */
import type { ModuleSource } from './bridge.js'
import type { Theme } from './style.js'
import type {
  SceneOptions as PageOptions,
  LocalSceneOptions as LocalPageOptions,
  UiEvent,
  View,
} from './page.js'
import {
  createStackScene,
  mountLocalHost,
  mountSceneHost,
  type BackResult,
  type SceneOptions as FullOptions,
  type Page as FullPage,
  type Tool as FullTool,
  type Stack as FullStack,
} from './scene.js'

export { createView, launchApp, mount } from './page.js'
export type { ModuleSource, UiEvent, View }
export type Tool<M> = Omit<FullTool<M>, 'editorCommand'> & { editorCommand?: never }
export type Page<M> = Omit<FullPage<M>, 'body' | 'overlay' | 'toolbar'> & {
  body: View<M>
  overlay?: View<M>
  toolbar?: Tool<M>[]
}
export type Stack<M> = Omit<FullStack<M>, 'pages'> & { pages: readonly { id: string; page: Page<M> }[] }
type Content<M> = ({ kind: 'page' } & Page<M>) | Stack<M>
export type Scene<M> = Content<M> | { kind: 'themed'; theme: Theme; base: Content<M> }
export type SceneOptions = PageOptions & Pick<FullOptions, 'overflowLabel'>
export type LocalSceneOptions = SceneOptions & LocalPageOptions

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
  return createStackScene(root, sink, options)
}

export function mountScene<M>(
  root: HTMLElement,
  source: ModuleSource,
  initial: M,
  options: SceneOptions = {},
) {
  return mountSceneHost(root, source, initial, options, createStackScene)
}

export function mountLocal<M, S = unknown>(
  root: HTMLElement,
  source: ModuleSource,
  initial: M,
  options: LocalSceneOptions,
) {
  return mountLocalHost<M, S>(root, source, initial, options, createStackScene)
}

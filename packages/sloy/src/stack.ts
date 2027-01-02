/** Basic pages, native-feeling navigation and adaptive toolbars. Import
 * stack.css alongside this entry. The full renderer also supports split
 * views, tabs, sheets, alerts and the document editor. */
import type { ModuleSource } from './bridge.js'
import type * as StackTypes from './stack-types.js'
import { mountDataHost } from './effects.js'
import type { RecordSceneOptions } from './record-host.js'
import type {
  SceneOptions as PageOptions,
  LocalSceneOptions as LocalPageOptions,
  UiEvent,
  View,
} from './page.js'
import { createStackScene } from './stack-scene.js'
import { createLazyStackScene } from './lazy-stack.js'
import { mountLocalHost, mountSceneHost } from './mount.js'
import type { SceneOptions as FullOptions } from './scene.js'

export { createView, launchApp, mount } from './page.js'
export type { ModuleSource, UiEvent, View }
export type { Tool } from './stack-types.js'
export type Page<M> = StackTypes.Page<M, View<M>>
export type Stack<M> = StackTypes.Stack<M, View<M>>
export type Scene<M> = StackTypes.Scene<M, View<M>>
export type SceneOptions = PageOptions & Pick<FullOptions, 'overflowLabel' | 'icons'>
export type LocalSceneOptions = SceneOptions & LocalPageOptions

export function createScene<M>(
  root: HTMLElement,
  sink: (event: UiEvent<M>) => void,
  options: SceneOptions = {},
): StackTypes.Handle<M, View<M>> {
  return createStackScene(root, sink, options)
}

export function mountScene<M>(
  root: HTMLElement,
  source: ModuleSource,
  initial: M,
  options: SceneOptions = {},
) {
  return mountSceneHost(root, source, initial, options, createLazyStackScene)
}

export function mountLocal<M, S = unknown>(
  root: HTMLElement,
  source: ModuleSource,
  initial: M,
  options: LocalSceneOptions,
) {
  return mountLocalHost<M, S>(root, source, initial, options, createLazyStackScene)
}

export type ApplicationOptions = SceneOptions & Pick<RecordSceneOptions, 'key' | 'onStorageError'>

/** HTTP, timers and persistent records for a Stack. Native platform requests
 * and the photo picker complete with unavailable in this profile. */
export function mountApplication<M = unknown, R = unknown>(
  root: HTMLElement,
  source: ModuleSource,
  _initial: unknown,
  options: ApplicationOptions,
) {
  return mountDataHost<M, R>(root, source, options, createStackScene)
}

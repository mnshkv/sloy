/** Opt-in Stack renderer. Import stack-images.css instead of stack.css and
 * enable the stack-images feature in the matching Rust dependency. */
import type { ModuleSource } from './bridge.js'
import type { ImageAssets } from './picture.js'
import type { UiEvent, ImageView as View } from './view.js'
import { combineExtensions, createViewHost, imageControls, mountView } from './view.js'
import { basicControls } from './basic.js'
import type * as StackTypes from './stack-types.js'
import type * as Base from './stack.js'
import { createStackScene } from './stack-scene.js'
import { mountLocalHost, mountSceneHost } from './mount.js'
import { mountDataHost } from './effects.js'

export type { Tool } from './stack-types.js'
export type { ModuleSource, ImageAssets, UiEvent, View }
export { launchApp } from './application.js'
export type Page<M> = StackTypes.Page<M, View<M>>
export type Stack<M> = StackTypes.Stack<M, View<M>>
export type Scene<M> = StackTypes.Scene<M, View<M>>
type Assets = { images?: ImageAssets }
export type SceneOptions = Base.SceneOptions & Assets
export type LocalSceneOptions = Base.LocalSceneOptions & Assets
export type ApplicationOptions = Base.ApplicationOptions & Assets

const imageStackControls = combineExtensions(basicControls, imageControls)

function viewHost<M>(
  target: HTMLElement,
  sink: (event: UiEvent<M>) => void,
  options: Parameters<typeof createViewHost>[2],
) {
  return createViewHost(target, sink, options, imageStackControls)
}
function stackHost<M>(root: HTMLElement, sink: (event: UiEvent<M>) => void, options: SceneOptions = {}) {
  return createStackScene(root, sink, options, viewHost)
}

export function createView<M>(
  target: HTMLElement,
  sink: (event: UiEvent<M>) => void,
  options: Assets & {
    scrollRoot?: HTMLElement
    recycleRowButtons?: boolean
    clearSearchLabel?: string
  } = {},
): { update(view: View<M>): void; dispose(): void } {
  return viewHost(target, sink, options)
}
export function createScene<M>(
  root: HTMLElement,
  sink: (event: UiEvent<M>) => void,
  options: SceneOptions = {},
): StackTypes.Handle<M, View<M>> {
  return stackHost(root, sink, options)
}
export function mount<M>(target: HTMLElement, source: ModuleSource, initial: M) {
  return mountView(target, source, initial, imageStackControls)
}
export function mountScene<M>(
  root: HTMLElement,
  source: ModuleSource,
  initial: M,
  options: SceneOptions = {},
) {
  return mountSceneHost(root, source, initial, options, stackHost)
}
export function mountLocal<M, S = unknown>(
  root: HTMLElement,
  source: ModuleSource,
  initial: M,
  options: LocalSceneOptions,
) {
  return mountLocalHost<M, S>(root, source, initial, options, stackHost)
}
export function mountApplication<M = unknown, R = unknown>(
  root: HTMLElement,
  source: ModuleSource,
  _initial: unknown,
  options: ApplicationOptions,
) {
  return mountDataHost<M, R>(root, source, options, stackHost)
}

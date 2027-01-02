import { createLazyFullScene } from './lazy-full.js'
import type { ModuleSource } from './bridge.js'
import type { EditorFactory, EditorOptions } from './editor-model.js'
import type { RecordSceneOptions } from './record-host.js'
import { mountDataHost } from './effects.js'
import { requestPlatform } from './platform.js'
import { PhotoPicker } from './photos.js'

export type ApplicationOptions = RecordSceneOptions & {
  /** Pass documentEditor to opt in to document editing with persistent media. */
  makeEditor?: (options: EditorOptions) => EditorFactory
}

/** Use with sloy::app!(Model). The Rust start hook replaces a synthetic
 * initial action. The third argument preserves launchApp compatibility. */
export function mountApplication<M = unknown, R = unknown>(
  root: HTMLElement,
  source: ModuleSource,
  _initial: unknown,
  options: ApplicationOptions,
) {
  return mountDataHost<M, R>(
    root,
    source,
    options,
    createLazyFullScene,
    { picker: PhotoPicker, platform: requestPlatform },
    options.makeEditor,
  )
}

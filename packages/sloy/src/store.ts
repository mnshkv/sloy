import { createLazyFullScene } from './lazy-full.js'
import { documentEditor } from './editor.js'
import { mountRecordHost, type RecordSceneOptions } from './record-host.js'
import type { ModuleSource } from './bridge.js'
import type { Records } from './record-db.js'

export type { RecordSceneOptions, StorageOperation } from './record-host.js'

/** Use with `sloy::export!(Stored<App>, reactive)`. Only the startup index is
 * restored eagerly. A load can complete after the user changes selection. */
export async function mountRecords<M, R = unknown>(
  root: HTMLElement,
  source: ModuleSource,
  initial: M,
  options: RecordSceneOptions,
) {
  return mountRecordHost<M, R, { restore: Records<R> } | { action: M }, never>(
    root,
    source,
    options,
    () => ({ initial: ({ revision, rows }) => (revision ? { restore: rows } : { action: initial }) }),
    createLazyFullScene,
    documentEditor,
  )
}

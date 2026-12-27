import { documentEditor } from './editor.js'
import { createScene, type Scene, type SceneOptions } from './scene.js'
import type { ModuleSource } from './bridge.js'
import { sceneBridge } from './retained.js'
import {
  openRecordStore,
  type RecordWrite,
  type RecordQuery,
  type Records,
  type FileWrite,
} from './record-db.js'
import type { UiEvent } from './view.js'

export type RecordSceneOptions = SceneOptions & {
  key: string
  onStorageError?: (reason: unknown) => void
}
type StoredFrame<M, R> = ({ scene: Scene<M> } | { unchanged: true }) & {
  changes?: { writes?: RecordWrite<R>[]; load?: string; search?: RecordQuery }
}
type StoredEvent<M, R> =
  UiEvent<M> | { restore: Records<R> } | { loaded: [string, Records<R>] } | { matches: [string, string[]] }

/** Use with `sloy::export!(Stored<App>, reactive)`. Only the startup index is
 * restored eagerly. A load can complete after the user changes selection. */
export async function mountRecords<M, R = unknown>(
  root: HTMLElement,
  source: ModuleSource,
  initial: M,
  options: RecordSceneOptions,
) {
  const report = options.onStorageError ?? ((e: unknown) => console.error(e))
  const [moduleResult, storageResult] = await Promise.allSettled([
    sceneBridge<M, StoredEvent<M, R>, StoredFrame<M, R>>(source, true),
    openRecordStore<R>(options.key, report, { recoverOnReload: true }),
  ])
  if (storageResult.status === 'rejected') throw storageResult.reason
  const db = storageResult.value
  if (moduleResult.status === 'rejected') {
    await db.close()
    throw moduleResult.reason
  }
  const bridge = moduleResult.value
  let disposed = false
  let request = 0
  let timer: number | undefined
  let searching: AbortController | undefined
  const cancelSearch = () => {
    clearTimeout(timer)
    searching?.abort()
    searching = undefined
  }
  let loading: Promise<void> | undefined
  const dispatch = (event: StoredEvent<M, R>, files: FileWrite[] = []) => {
    if (disposed) return
    const frame = bridge.update(event, scene.update)
    const { writes, load, search } = frame.changes ?? {}
    if (writes?.length || files.length) db.enqueue(writes ?? [], files)
    if (search) {
      cancelSearch()
      if (search.text.trim()) {
        searching = new AbortController()
        const { signal } = searching
        timer = window.setTimeout(async () => {
          try {
            const names = await db.search(search, signal)
            if (!signal.aborted) dispatch({ matches: [search.text, names] })
          } catch (reason) {
            if (!signal.aborted) report(reason)
          }
        }, 100)
      }
    }
    if (load !== undefined) {
      const token = ++request
      loading = db
        .load(load)
        .then(rows => {
          if (!disposed && request === token) dispatch({ loaded: [load, rows] })
        })
        .catch(reason => {
          if (!disposed && request === token) report(reason)
        })
    }
  }
  let staged: FileWrite[] | undefined
  const editor =
    options.editor ??
    documentEditor({
      file: db.file,
      submit: (files, send) => {
        staged = files
        try {
          send()
        } finally {
          staged = undefined
        }
      },
    })
  const scene = createScene<M>(root, event => dispatch(event, staged), { ...options, editor })
  try {
    dispatch(db.initial.revision ? { restore: db.initial.rows } : { action: initial })
    // The Rust model now owns these values. Do not retain a duplicate copy.
    db.initial.rows.length = 0
  } catch (error) {
    cancelSearch()
    scene.dispose()
    await db.close()
    throw error
  }
  return {
    dispatch,
    refresh: scene.refresh,
    swapSide: scene.swapSide,
    async flush() {
      let read
      do {
        read = loading
        await read
      } while (read !== loading)
      await db.flush()
    },
    retry: db.retry,
    async dispose() {
      if (disposed) return
      disposed = true
      cancelSearch()
      bridge.clear()
      scene.dispose()
      await db.close()
    },
  }
}

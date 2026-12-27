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

export type StorageOperation = 'write' | 'load' | 'search'
export type RecordSceneOptions = SceneOptions & {
  key: string
  onStorageError?: (reason: unknown, operation: StorageOperation) => void
}
type StoredFrame<M, R> = ({ scene: Scene<M> } | { unchanged: true }) & {
  changes?: { writes?: RecordWrite<R>[]; load?: string; search?: RecordQuery; idle?: boolean }
}
type StoredEvent<M, R> =
  | UiEvent<M>
  | { idle: null }
  | { restore: Records<R> }
  | { loaded: [string, Records<R>] }
  | { matches: [string, string[]] }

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
    openRecordStore<R>(options.key, reason => report(reason, 'write'), { recoverOnReload: true }),
  ])
  if (storageResult.status === 'rejected') throw storageResult.reason
  const db = storageResult.value
  if (moduleResult.status === 'rejected') {
    await db.close()
    throw moduleResult.reason
  }
  const bridge = moduleResult.value
  let disposed = false
  let cancelIdle: (() => void) | undefined
  const prepare = () => {
    if (cancelIdle) return
    const run = () => {
      cancelIdle = undefined
      if (!disposed) dispatch({ idle: null })
    }
    // A browser can run many idle callbacks before one paint. Limit each
    // instance to one slice per frame, also on hosts without idle callbacks.
    const frame = requestAnimationFrame(() => {
      if (typeof window.requestIdleCallback === 'function') {
        const id = window.requestIdleCallback(run)
        cancelIdle = () => window.cancelIdleCallback(id)
      } else {
        const id = window.setTimeout(run, 0)
        cancelIdle = () => window.clearTimeout(id)
      }
    })
    cancelIdle = () => cancelAnimationFrame(frame)
  }
  let request = 0
  let timer: number | undefined
  let searching: AbortController | undefined
  let failedSearch: RecordQuery | undefined
  let failedLoad: string | undefined
  const cancelSearch = () => {
    failedSearch = undefined
    clearTimeout(timer)
    searching?.abort()
    searching = undefined
  }
  let loading: Promise<void> | undefined
  const searchFor = async (query: RecordQuery, signal: AbortSignal): Promise<void> => {
    failedSearch = undefined
    try {
      const names = await db.search(query, signal)
      if (!signal.aborted) dispatch({ matches: [query.text, names] })
    } catch (reason) {
      if (!signal.aborted) {
        failedSearch = query
        report(reason, 'search')
      }
    }
  }
  const loadRows = (collection: string) => {
    failedLoad = undefined
    const token = ++request
    loading = db
      .load(collection)
      .then(rows => {
        if (!disposed && request === token) dispatch({ loaded: [collection, rows] })
      })
      .catch(reason => {
        if (!disposed && request === token) {
          failedLoad = collection
          report(reason, 'load')
        }
      })
    return loading
  }
  const dispatch = (event: StoredEvent<M, R>, files: FileWrite[] = []): void => {
    if (disposed) return
    const frame = bridge.update(event, scene.update)
    const { writes, load, search, idle } = frame.changes ?? {}
    if (idle) prepare()
    if (writes?.length || files.length) db.enqueue(writes ?? [], files)
    if (search) {
      cancelSearch()
      if (search.text.trim()) {
        searching = new AbortController()
        const { signal } = searching
        timer = window.setTimeout(() => searchFor(search, signal), 100)
      }
    }
    if (load !== undefined) void loadRows(load)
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
    cancelIdle?.()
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
    async retry() {
      await db.retry()
      if (disposed) return
      if (failedLoad !== undefined) await loadRows(failedLoad)
      if (failedSearch && searching) await searchFor(failedSearch, searching.signal)
      if (failedLoad !== undefined || failedSearch) throw new Error('Storage retry failed')
      await db.flush()
    },
    async dispose() {
      if (disposed) return
      disposed = true
      cancelSearch()
      cancelIdle?.()
      bridge.clear()
      scene.dispose()
      await db.close()
    },
  }
}

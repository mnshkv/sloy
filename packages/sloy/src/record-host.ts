import type { EditorFactory, EditorOptions } from './editor-model.js'
import type { Scene, SceneOptions } from './scene.js'
import type { SceneFactory, SceneHandle } from './mount.js'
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
import { StorageRecoveryError, storageSource, unsavedGuard } from './storage-failure.js'

export type StorageOperation = 'write' | 'load' | 'search'
export type RecordSceneOptions = SceneOptions & {
  key: string
  onStorageError?: (reason: unknown, operation: StorageOperation) => void
}
type StoredFrame<M, R, C> = ({ scene: Scene<M> } | { unchanged: true }) & {
  commands?: C[]
  changes?: { writes?: RecordWrite<R>[]; load?: string; search?: RecordQuery; idle?: boolean }
}
export type StoredEvent<M, R> =
  UiEvent<M> | { idle: null } | { loaded: [string, Records<R>] } | { matches: [string, string[]] }

export type HostDriver<E, R, C> = {
  initial: (data: { rows: Records<R>; revision: number }) => E
  run?: (commands: C[]) => void
  setSuspended?: (value: boolean) => void
  dispose?: () => void
}

/** One instance owns its database, scene, bridge and asynchronous work. */
export async function mountRecordHost<M, R, E, C>(
  root: HTMLElement,
  source: ModuleSource,
  options: RecordSceneOptions,
  driver: (send: (event: E) => void) => HostDriver<E, R, C>,
  create: SceneFactory,
  makeEditor?: (options: EditorOptions) => EditorFactory,
) {
  const report: (reason: unknown, operation: StorageOperation) => void =
    options.onStorageError ?? ((e: unknown) => console.error(e))
  const reporter = storageSource(report)
  const guard = unsavedGuard()
  let disposed = false
  let writeFailed = false
  const writeReport = (reason: unknown) => {
    if (reason instanceof StorageRecoveryError) {
      reporter?.report(reason, 'load')
      return
    }
    if (!disposed) {
      writeFailed = true
      guard(true)
    }
    reporter?.report(reason, 'write')
  }
  const [moduleResult, storageResult] = await Promise.allSettled([
    sceneBridge<M, StoredEvent<M, R> | E, StoredFrame<M, R, C>>(source, true, options.signal),
    openRecordStore<R>(options.key, writeReport, {
      recoverOnReload: true,
      signal: options.signal,
    }),
  ])
  if (storageResult.status === 'rejected') {
    reporter?.released()
    guard(false)
    throw storageResult.reason
  }
  const db = storageResult.value
  if (moduleResult.status === 'rejected') {
    reporter?.released()
    guard(false)
    await db.close()
    throw moduleResult.reason
  }
  const bridge = moduleResult.value
  let scene: SceneHandle<M>
  let host: HostDriver<E, R, C>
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
        reporter?.report(reason, 'search')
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
          reporter?.report(reason, 'load')
        }
      })
    return loading
  }
  const commit = (frame: StoredFrame<M, R, C>, files: FileWrite[]) => {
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
    if (frame.commands) host.run?.(frame.commands)
    return frame
  }
  const dispatch = (event: StoredEvent<M, R> | E, files: FileWrite[] = []) => {
    if (disposed) return
    const result = bridge.update(event, scene.update)
    if (result instanceof Promise) return result.then(frame => commit(frame, files))
    return commit(result, files)
  }
  let staged: FileWrite[] | undefined
  async function dispose() {
    if (disposed) return
    disposed = true
    writeFailed = false
    guard(false)
    cancelSearch()
    cancelIdle?.()
    bridge.clear()
    try {
      host?.dispose?.()
    } finally {
      try {
        scene?.dispose()
      } finally {
        try {
          await db.close()
        } finally {
          reporter?.released()
        }
      }
    }
  }
  try {
    options.signal?.throwIfAborted()
    const editor =
      options.editor ??
      makeEditor?.({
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
    scene = create<M>(root, event => dispatch(event, staged), { ...options, editor })
    host = driver(event => dispatch(event))
    await dispatch(host.initial(db.initial))
    // The Rust model now owns these values. Do not retain a duplicate copy.
    db.initial.rows.length = 0
  } catch (error) {
    await dispose()
    throw error
  }
  async function flush() {
    let read
    do {
      read = loading
      await read
      await db.flush()
    } while (read !== loading || db.dirty)
  }
  return {
    dispatch,
    refresh: scene.refresh,
    swapSide: scene.swapSide,
    get canGoBack() {
      return !disposed && scene.canGoBack
    },
    handleBack: scene.handleBack,
    setInputEnabled: scene.setInputEnabled,
    setSuspended: host.setSuspended,
    get dirty() {
      return db.dirty
    },
    flush,
    async retry() {
      try {
        await db.retry()
      } catch (error) {
        if (writeFailed && !disposed) guard(true)
        throw error
      }
      const saved = writeFailed
      if (saved) {
        writeFailed = false
        guard(false)
      }
      if (disposed) return
      if (saved) reporter?.saved()
      if (failedLoad !== undefined) await loadRows(failedLoad)
      if (failedSearch && searching) await searchFor(failedSearch, searching.signal)
      // A loaded collection can request the next collection synchronously.
      await flush()
      if (failedLoad !== undefined || failedSearch) throw new Error('Storage retry failed')
    },
    dispose,
  }
}

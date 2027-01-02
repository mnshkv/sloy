import { sceneBridge, type LocalUpdate } from './retained.js'
import type { ModuleSource } from './bridge.js'
import type { UiEvent } from './view.js'
import { lockedSnapshots, readLockedSnapshot, requireWriteLock } from './local-lock.js'
import { StorageConflictError, storageSource, unsavedGuard } from './storage-failure.js'
import type { BackResult } from './back.js'
import type { Scene, SceneOptions } from './scene.js'
import type { Sink } from './page-core.js'

export type SceneHandle<M> = {
  update(frame: Scene<M>): void | Promise<void>
  refresh(): void
  swapSide(): void
  readonly canGoBack: boolean
  handleBack(): BackResult
  setInputEnabled(value: boolean): void
  dispose(): void
}
export type SceneFactory = <M>(root: HTMLElement, sink: Sink<M>, options: SceneOptions) => SceneHandle<M>

/** Mount a Rust UiApp. Rust owns state and navigation, the host owns input,
 * scroll, placement, the actual nodes and their lifetime. */
export async function mountSceneHost<M>(
  root: HTMLElement,
  source: ModuleSource,
  initial: M,
  options: SceneOptions,
  create: SceneFactory,
) {
  const bridge = await sceneBridge<M, UiEvent<M>, Scene<M> | { scene: Scene<M> } | { unchanged: true }>(
    source,
    true,
    options.signal,
  )
  options.signal?.throwIfAborted()
  let disposed = false
  const dispatch = (event: UiEvent<M>) => {
    if (disposed) return
    return bridge.update(event, scene.update)
  }
  const scene = create<M>(root, dispatch, options)
  try {
    await dispatch({ action: initial })
  } catch (error) {
    disposed = true
    bridge.clear()
    scene.dispose()
    throw error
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
    dispose: () => {
      if (disposed) return
      disposed = true
      bridge.clear()
      scene.dispose()
    },
  }
}

function abortable<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return promise
  if (signal.aborted) return Promise.reject(signal.reason)
  let abort!: () => void
  const aborted = new Promise<never>((_, reject) => {
    abort = () => reject(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
  })
  return Promise.race([promise, aborted]).finally(() => signal.removeEventListener('abort', abort))
}

export type LocalSceneOptions = SceneOptions & {
  /** Choose a unique name and include the schema version. No encryption. */
  key: string
  storage?: Pick<Storage, 'getItem' | 'setItem'>
  onStorageError?: (error: unknown) => void
  /** Serialize compare-and-set writes across tabs with Web Locks. */
  writeLock?: boolean
}

/** Optional synchronous snapshots for small, non-sensitive state. A damaged
 * snapshot fails the initial mount instead of silently replacing user data. */
export async function mountLocalHost<M, S = unknown>(
  root: HTMLElement,
  source: ModuleSource,
  initial: M,
  options: LocalSceneOptions,
  create: SceneFactory,
) {
  const lockMode = options.writeLock === true
  if (lockMode) requireWriteLock()
  const bridge = await sceneBridge<M, UiEvent<M> | { restore: S }, LocalUpdate<M, S>>(
    source,
    true,
    options.signal,
  )
  options.signal?.throwIfAborted()
  let disposed = false
  const storage = options.storage ?? localStorage
  const key = options.key
  const guard = unsavedGuard()
  const reporter = storageSource(options.onStorageError)
  let saved: string | null
  let markerState: { expected: string | undefined; unconfirmed?: boolean } | undefined
  try {
    if (lockMode) {
      let browserStorage = false
      try {
        browserStorage = storage === localStorage
      } catch {
        browserStorage = false
      }
      if (browserStorage) {
        const initial = await readLockedSnapshot(storage, key, options.signal)
        saved = initial.saved
        markerState = { expected: initial.marker, unconfirmed: !initial.verified }
      } else {
        saved = storage.getItem(key)
      }
    } else {
      saved = storage.getItem(key)
    }
  } catch (error) {
    bridge.clear()
    guard(false)
    throw error
  }
  let pending: { text: string; version?: string | null; reason: unknown } | undefined
  function clearPending() {
    if (!pending) return
    pending = undefined
    guard(false)
    reporter?.saved()
  }
  function persist(text: string, version?: string | null) {
    try {
      if (text !== saved) {
        // Detect an already changed value without claiming an atomic
        // compare-and-swap: another writer can still race between these calls.
        const current = storage.getItem(key)
        if (current === saved) {
          storage.setItem(key, text)
          saved = text
        } else if (current === text) saved = text
        else throw new StorageConflictError()
      }
    } catch (reason) {
      pending = { text, version, reason }
      guard(true)
      if (reporter) reporter.report(reason)
      else throw reason
      return
    }
    bridge.saved(version)
    clearPending()
  }
  const locked = lockMode
    ? lockedSnapshots(
        storage,
        key,
        saved,
        {
          saved: version => bridge.saved(version),
          error: reason => reporter?.report(reason),
          cleared: () => reporter?.saved(),
          unsaved: active => guard(active),
        },
        markerState,
      )
    : undefined
  const commit = (frame: LocalUpdate<M, S>) => {
    // A retained model omits the snapshot only when it matches the last
    // acknowledged version. Reverting an unsaved edit must cancel its retry.
    if ('snapshot' in frame) {
      const text = JSON.stringify(frame.snapshot)
      if (locked) locked.request(text, frame.snapshotVersion)
      else persist(text, frame.snapshotVersion)
    } else if (frame.snapshotVersion != null) {
      if (locked) locked.cancel(frame.snapshotVersion)
      else clearPending()
    }
    return frame
  }
  const dispatch = (event: UiEvent<M> | { restore: S }) => {
    if (disposed) return
    const result = bridge.update(event, scene.update)
    if (result instanceof Promise) return result.then(commit)
    return commit(result)
  }
  let scene!: ReturnType<typeof create<M>>
  try {
    scene = create<M>(root, dispatch, options)
    await dispatch(saved === null ? { action: initial } : { restore: JSON.parse(saved) })
    if (locked) {
      try {
        await abortable(locked.flush(), options.signal)
      } catch (error) {
        if (!options.onStorageError || options.signal?.aborted) throw error
      }
      options.signal?.throwIfAborted()
    }
  } catch (error) {
    disposed = true
    locked?.dispose()
    reporter?.released()
    guard(false)
    bridge.clear()
    scene?.dispose()
    throw error
  }
  const ready = scene
  return {
    dispatch,
    refresh: ready.refresh,
    swapSide: ready.swapSide,
    get canGoBack() {
      return !disposed && ready.canGoBack
    },
    handleBack: ready.handleBack,
    setInputEnabled: ready.setInputEnabled,
    get dirty() {
      return locked ? locked.dirty : !!pending
    },
    async flush() {
      if (locked) return locked.flush()
      if (pending) throw pending.reason
    },
    async retry() {
      if (locked) return locked.retry()
      if (disposed || !pending) return
      persist(pending.text, pending.version)
      if (pending) throw pending.reason
    },
    dispose: () => {
      if (disposed) return
      disposed = true
      locked?.dispose()
      reporter?.released()
      guard(false)
      bridge.clear()
      ready.dispose()
    },
  }
}

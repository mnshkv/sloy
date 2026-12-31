import { StorageConflictError } from './storage-failure.js'

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>
export type SnapshotVersion = string | null | undefined

export class StorageLockError extends Error {
  constructor(message = 'Для writeLock нужны Web Locks: navigator.locks.request недоступен.') {
    super(message)
    this.name = 'SloyLockError'
  }
}

function lockManager(): LockManager | undefined {
  try {
    const locks = typeof navigator === 'undefined' ? undefined : navigator.locks
    return locks && typeof locks.request === 'function' ? locks : undefined
  } catch {
    return undefined
  }
}

/** Fail before the first write instead of silently dropping the guarantee. */
export function requireWriteLock() {
  if (!lockManager()) throw new StorageLockError()
}

const markerUnavailable =
  'Для writeLock нужны Web Locks, IndexedDB и Web Crypto SHA-256: механизм ревизий недоступен.'

function requireMarkerStorage() {
  if (typeof indexedDB === 'undefined' || typeof indexedDB.open !== 'function')
    throw new StorageLockError(markerUnavailable)
}

function requireHash() {
  if (
    typeof TextEncoder === 'undefined' ||
    typeof globalThis.crypto === 'undefined' ||
    !globalThis.crypto.subtle ||
    typeof globalThis.crypto.subtle.digest !== 'function'
  )
    throw new StorageLockError(markerUnavailable)
}

function lockName(key: string) {
  return 'sloy:local-state:' + key
}

const MARKER_DB = 'sloy-local-state-revisions'
const MARKER_STORE = 'revisions'
const MARKER_VERSION = 1
const COMMITTED = 'committed:'
const PENDING = 'pending:'

function committedHash(marker: string | undefined) {
  return marker !== undefined && marker.startsWith(COMMITTED) ? marker.slice(COMMITTED.length) : undefined
}

function openMarkers(): Promise<IDBDatabase> {
  try {
    requireMarkerStorage()
  } catch (error) {
    return Promise.reject(error)
  }
  return new Promise<IDBDatabase>((resolve, reject) => {
    let request: IDBOpenDBRequest
    try {
      request = indexedDB.open(MARKER_DB, MARKER_VERSION)
    } catch (error) {
      reject(error)
      return
    }
    let blocked = false
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(MARKER_STORE)) db.createObjectStore(MARKER_STORE)
    }
    request.onblocked = () => {
      blocked = true
      reject(new Error('Sloy revision marker database is blocked'))
    }
    request.onerror = () => reject(request.error ?? new Error('Sloy revision marker database error'))
    request.onsuccess = () => {
      const db = request.result
      if (blocked) db.close()
      else resolve(db)
    }
  })
}

async function readMarker(key: string): Promise<string | undefined> {
  const db = await openMarkers()
  try {
    return await new Promise<string | undefined>((resolve, reject) => {
      let transaction: IDBTransaction
      try {
        transaction = db.transaction(MARKER_STORE, 'readonly')
      } catch (error) {
        reject(error)
        return
      }
      const request = transaction.objectStore(MARKER_STORE).get(key)
      request.onsuccess = () => resolve(typeof request.result === 'string' ? request.result : undefined)
      transaction.onerror = () =>
        reject(transaction.error ?? request.error ?? new Error('Sloy revision marker read failed'))
      transaction.onabort = () =>
        reject(transaction.error ?? new Error('Sloy revision marker read aborted'))
    })
  } finally {
    db.close()
  }
}

async function writeMarker(key: string, value: string | undefined): Promise<void> {
  const db = await openMarkers()
  try {
    await new Promise<void>((resolve, reject) => {
      let transaction: IDBTransaction
      try {
        transaction = db.transaction(MARKER_STORE, 'readwrite')
      } catch (error) {
        reject(error)
        return
      }
      const store = transaction.objectStore(MARKER_STORE)
      if (value === undefined) store.delete(key)
      else store.put(value, key)
      transaction.oncomplete = () => resolve()
      transaction.onerror = () =>
        reject(transaction.error ?? new Error('Sloy revision marker write failed'))
      transaction.onabort = () =>
        reject(transaction.error ?? new Error('Sloy revision marker write aborted'))
    })
  } finally {
    db.close()
  }
}

async function compareAndSetMarker(
  key: string,
  expected: string | undefined,
  next: string | undefined,
): Promise<boolean> {
  const db = await openMarkers()
  try {
    return await new Promise<boolean>((resolve, reject) => {
      let transaction: IDBTransaction
      try {
        transaction = db.transaction(MARKER_STORE, 'readwrite')
      } catch (error) {
        reject(error)
        return
      }
      const store = transaction.objectStore(MARKER_STORE)
      const request = store.get(key)
      let changed = false
      request.onsuccess = () => {
        const current = typeof request.result === 'string' ? request.result : undefined
        if (current !== expected) return
        if (next === undefined) store.delete(key)
        else store.put(next, key)
        changed = true
      }
      transaction.oncomplete = () => resolve(changed)
      transaction.onerror = () =>
        reject(transaction.error ?? request.error ?? new Error('Sloy revision marker update failed'))
      transaction.onabort = () =>
        reject(transaction.error ?? new Error('Sloy revision marker update aborted'))
    })
  } finally {
    db.close()
  }
}

/** SHA-256 of the serialized snapshot in UTF-8 hex. Only the digest is kept. */
async function snapshotHash(text: string): Promise<string> {
  requireHash()
  const bytes = new TextEncoder().encode(text)
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

/** Read the initial snapshot and its content hash while no other locked writer
 * can move them apart. A marker that disagrees with the read value stays
 * unconfirmed, and every later write or acknowledgement is refused. */
export async function readLockedSnapshot(
  storage: StorageLike,
  key: string,
  signal?: AbortSignal,
): Promise<{ saved: string | null; marker: string | undefined; verified: boolean }> {
  requireWriteLock()
  requireMarkerStorage()
  requireHash()
  const manager = lockManager()!
  const name = lockName(key)
  try {
    return await manager.request(name, { mode: 'exclusive', signal }, async () => {
      const marker = await readMarker(name)
      signal?.throwIfAborted()
      const saved = storage.getItem(key)
      let verified = marker === undefined
      const hash = committedHash(marker)
      if (hash !== undefined && saved !== null) {
        signal?.throwIfAborted()
        verified = (await snapshotHash(saved)) === hash
      }
      return { saved, marker, verified }
    })
  } catch (error) {
    if (signal?.aborted) throw signal.reason
    throw error
  }
}

type Entry = {
  text: string
  version?: SnapshotVersion
  error?: { reason: unknown }
  verify?: boolean
}

type Outcome =
  | { kind: 'saved'; entry: Entry; cleared: boolean }
  | { kind: 'failure'; entry: Entry; reason: unknown; ambiguous?: boolean }
  | { kind: 'ignored'; entry: Entry }
  | { kind: 'cancelled' }

type MarkerPlan =
  | { kind: 'write'; pending: string; committed: string }
  | { kind: 'ack'; marker: string | undefined }
  | { kind: 'ignored' }
  | { kind: 'conflict' }
  | { kind: 'failure'; reason: unknown }

type MarkerChange = { kind: 'changed' } | { kind: 'conflict' } | { kind: 'failure'; reason: unknown }

export type SnapshotHooks = {
  saved(version?: SnapshotVersion): void
  error(reason: unknown): void
  cleared(): void
  unsaved(active: boolean): void
}

export type MarkerState = { expected: string | undefined; unconfirmed?: boolean }

/** Serialize compare-and-set snapshots through Web Locks. The model sees a
 * version only after the matching value is in storage. Requests made while a
 * lock is busy coalesce on the latest snapshot and are never written after
 * cancellation or disposal. Real localStorage also verifies an opaque
 * IndexedDB SHA-256 marker, which rejects stale cross-process caches and
 * acknowledges an identical committed snapshot without rewriting it. */
export function lockedSnapshots(
  storage: StorageLike,
  key: string,
  initial: string | null,
  hooks: SnapshotHooks,
  marker?: MarkerState,
) {
  const name = lockName(key)
  const markerMode = marker !== undefined
  const stop = new AbortController()
  let expectedMarker = marker?.expected
  let unconfirmed = marker?.unconfirmed === true
  let confirmed = initial
  let wanted: Entry | undefined
  let finalizing: { entry: Entry; prior: string | null } | undefined
  let stopped = false
  let running = false
  let writing = false
  let hadError = false
  let waiting: AbortController | undefined
  let waiters: (() => void)[] = []

  function settle() {
    const pending = waiters
    waiters = []
    for (const resolve of pending) resolve()
  }
  function wait() {
    if (!running) return Promise.resolve()
    return new Promise<void>(resolve => waiters.push(resolve))
  }
  function unsaved() {
    hooks.unsaved(!stopped && ((!!wanted && !wanted.verify) || !!finalizing))
  }
  function abortWaiting() {
    if (waiting && !writing) waiting.abort()
  }
  function cleared() {
    if (!hadError) return
    hadError = false
    hooks.cleared()
  }
  function stopWrites() {
    if (stopped) return
    stopped = true
    wanted = undefined
    hadError = false
    abortWaiting()
    stop.abort()
    hooks.unsaved(false)
    settle()
  }

  async function rollbackMarker() {
    try {
      await writeMarker(name, expectedMarker)
    } catch {
      // No storage write follows. Keeping the diverged marker makes every
      // later attempt refuse instead of trusting a cache that may be stale.
      unconfirmed = true
    }
  }

  async function rollbackFinalized(prior: string | null, pending: string, restoreMarker: boolean) {
    unconfirmed = true
    try {
      if (prior === null) {
        const remove = (storage as Partial<Storage>).removeItem
        if (typeof remove !== 'function') throw new Error('removeItem unavailable')
        remove.call(storage, key)
      } else {
        storage.setItem(key, prior)
      }
    } catch {
      // Storage may still hold the new value. Leave the pending marker in place.
      return
    }
    if (!restoreMarker) return
    try {
      // Restore the previous marker only if this write still owns the pending one.
      if (await compareAndSetMarker(name, pending, expectedMarker)) {
        confirmed = prior
        unconfirmed = false
      }
    } catch {
      // The pending or unknown marker keeps every later attempt unconfirmed.
    }
  }

  async function planMarker(active: Entry): Promise<MarkerPlan> {
    if (unconfirmed) return active.verify ? { kind: 'ignored' } : { kind: 'conflict' }
    let currentMarker: string | undefined
    try {
      currentMarker = await readMarker(name)
      if (stopped || wanted !== active) return { kind: 'ignored' }
      const desiredHash = await snapshotHash(active.text)
      if (stopped || wanted !== active) return { kind: 'ignored' }
      if (committedHash(currentMarker) === desiredHash) {
        return { kind: 'ack', marker: currentMarker }
      }
      if (active.verify) {
        if (currentMarker !== undefined) return { kind: 'ignored' }
        if (storage.getItem(key) === active.text) return { kind: 'ack', marker: undefined }
        return { kind: 'ignored' }
      }
      if (currentMarker !== expectedMarker) return { kind: 'conflict' }
      const pending = PENDING + desiredHash
      const committed = COMMITTED + desiredHash
      if (currentMarker !== undefined) {
        if (confirmed === null) return { kind: 'conflict' }
        const confirmedHash = await snapshotHash(confirmed)
        if (stopped || wanted !== active) return { kind: 'ignored' }
        if (committedHash(currentMarker) !== confirmedHash) {
          unconfirmed = true
          return { kind: 'conflict' }
        }
        return { kind: 'write', pending, committed }
      }
      const current = storage.getItem(key)
      if (stopped || wanted !== active) return { kind: 'ignored' }
      if (current === active.text) return { kind: 'ack', marker: undefined }
      if (current !== confirmed) return { kind: 'conflict' }
      return { kind: 'write', pending, committed }
    } catch (reason) {
      return { kind: 'failure', reason }
    }
  }

  async function commitMarked(active: Entry): Promise<Outcome> {
    const plan = await planMarker(active)
    if (plan.kind === 'failure') return { kind: 'failure', entry: active, reason: plan.reason }
    if (stopped || wanted !== active) return { kind: 'cancelled' }
    if (plan.kind === 'conflict')
      return { kind: 'failure', entry: active, reason: new StorageConflictError() }
    if (plan.kind === 'ignored') return { kind: 'ignored', entry: active }
    if (plan.kind === 'ack') {
      confirmed = active.text
      if (plan.marker !== undefined) expectedMarker = plan.marker
      return commit(active)
    }
    const changed = await compareAndSetMarker(name, expectedMarker, plan.pending).then(
      (updated): MarkerChange => (updated ? { kind: 'changed' } : { kind: 'conflict' }),
      (reason: unknown): MarkerChange => ({ kind: 'failure', reason }),
    )
    if (stopped || wanted !== active) {
      if (changed.kind === 'changed') await rollbackMarker()
      return { kind: 'cancelled' }
    }
    if (changed.kind === 'failure') return { kind: 'failure', entry: active, reason: changed.reason }
    if (changed.kind === 'conflict')
      return { kind: 'failure', entry: active, reason: new StorageConflictError() }
    const prior = confirmed
    try {
      storage.setItem(key, active.text)
    } catch (reason) {
      await rollbackMarker()
      return { kind: 'failure', entry: active, reason, ambiguous: unconfirmed }
    }
    confirmed = active.text
    finalizing = { entry: active, prior }
    const stamped = await compareAndSetMarker(name, plan.pending, plan.committed).then(
      (updated): MarkerChange => (updated ? { kind: 'changed' } : { kind: 'conflict' }),
      (reason: unknown): MarkerChange => ({ kind: 'failure', reason }),
    )
    finalizing = undefined
    if (stamped.kind !== 'changed') {
      await rollbackFinalized(prior, plan.pending, stamped.kind === 'failure')
      unsaved()
      return { kind: 'failure', entry: active, reason: new StorageConflictError(), ambiguous: true }
    }
    expectedMarker = plan.committed
    if (stopped) {
      unsaved()
      return { kind: 'cancelled' }
    }
    if (wanted !== active) {
      unsaved()
      const outcome = commit(active)
      if (!wanted && hadError) {
        hadError = false
        return { kind: 'saved', entry: active, cleared: true }
      }
      return outcome
    }
    return commit(active)
  }

  async function acquire(entry: Entry): Promise<Outcome> {
    const manager = lockManager()
    if (!manager) return { kind: 'failure', entry, reason: new StorageLockError() }
    const controller = new AbortController()
    const abort = () => controller.abort()
    stop.signal.addEventListener('abort', abort, { once: true })
    if (stop.signal.aborted) controller.abort()
    waiting = controller
    try {
      return await manager.request(name, { mode: 'exclusive', signal: controller.signal }, () => {
        const active = wanted
        if (stopped || !active) return { kind: 'cancelled' }
        writing = true
        if (markerMode)
          return commitMarked(active).finally(() => {
            writing = false
          })
        try {
          let current: string | null
          try {
            current = storage.getItem(key)
          } catch (reason) {
            return { kind: 'failure', entry: active, reason }
          }
          // A synchronous storage double may cancel or replace the work.
          if (stopped || wanted !== active) return { kind: 'cancelled' }
          if (current === active.text) {
            confirmed = active.text
          } else if (active.verify) {
            return { kind: 'ignored', entry: active }
          } else {
            try {
              if (current === confirmed) {
                storage.setItem(key, active.text)
                confirmed = active.text
              } else {
                return { kind: 'failure', entry: active, reason: new StorageConflictError() }
              }
            } catch (reason) {
              return { kind: 'failure', entry: active, reason }
            }
          }
          if (stopped) return { kind: 'cancelled' }
          return commit(active)
        } finally {
          writing = false
        }
      })
    } catch (error) {
      if (controller.signal.aborted) return { kind: 'cancelled' }
      throw error
    } finally {
      stop.signal.removeEventListener('abort', abort)
      if (waiting === controller) waiting = undefined
    }
  }

  // Runs while the exclusive lock is still held. The bridge learns the new
  // version in the same synchronous section as the successful write, so a
  // later revert can never be paired with an unacknowledged storage value.
  function commit(entry: Entry): Outcome {
    hooks.saved(entry.version)
    if (wanted !== entry) return { kind: 'saved', entry, cleared: false }
    wanted = undefined
    const cleared = hadError
    hadError = false
    if (!entry.verify) hooks.unsaved(false)
    return { kind: 'saved', entry, cleared }
  }

  async function run() {
    let failure: { reason: unknown } | undefined
    let reportCleared = false
    try {
      while (!stopped && wanted) {
        const entry = wanted
        const outcome = await acquire(entry).catch((reason: unknown): Outcome => ({
          kind: 'failure',
          entry,
          reason,
        }))
        if (stopped) break
        if (outcome.kind === 'cancelled') {
          if (!wanted) break
          continue
        }
        if (outcome.kind === 'ignored') {
          if (wanted === outcome.entry) {
            wanted = undefined
            if (hadError) {
              hadError = false
              reportCleared = true
            }
          }
          if (!wanted) break
          continue
        }
        if (outcome.kind === 'failure') {
          if (outcome.ambiguous) {
            // A physical write or marker finalization is uncertain. Refuse the
            // current and any newer request with the same conflict.
            if (!wanted || wanted.verify)
              wanted = { text: outcome.entry.text, version: outcome.entry.version }
            wanted.error = { reason: outcome.reason }
            hadError = true
            failure = { reason: outcome.reason }
            unsaved()
            break
          }
          // A newer request superseded this attempt while its lock was busy.
          // Never attach that stale failure to the new record.
          if (wanted !== outcome.entry) {
            if (!wanted) break
            continue
          }
          wanted.error = { reason: outcome.reason }
          hadError = true
          failure = { reason: outcome.reason }
          break
        }
        if (outcome.cleared) reportCleared = true
      }
    } catch (reason) {
      if (!stopped && wanted) {
        wanted.error = { reason }
        hadError = true
        failure = { reason }
      }
    } finally {
      running = false
      settle()
    }
    if (stopped) return
    if (reportCleared) hooks.cleared()
    if (failure) hooks.error(failure.reason)
  }

  function kick() {
    if (running || stopped || !wanted) return
    running = true
    void run().catch((error: unknown) => {
      // A throwing report callback must not leave an unhandled rejection.
      queueMicrotask(() => {
        throw error
      })
    })
  }

  async function flush() {
    while (true) {
      if (stopped) return
      if (running) {
        await wait()
        continue
      }
      if (!wanted) return
      if (wanted.error) throw wanted.error.reason
      kick()
      if (!running) return
    }
  }

  return {
    get dirty() {
      return !stopped && ((!!wanted && !wanted.verify) || !!finalizing)
    },
    request(text: string, version?: SnapshotVersion) {
      if (stopped) return
      if (text === confirmed) {
        if (finalizing) {
          if (wanted === finalizing.entry) return
          wanted = undefined
          unsaved()
          return
        }
        // Returning to the last confirmed content cancels our own unsaved
        // edit without rewriting a foreign value.
        if (wanted && !wanted.verify) {
          wanted = undefined
          abortWaiting()
          unsaved()
          cleared()
          return
        }
        // An unchanged restored snapshot still needs a real locked check
        // before its new version is acknowledged.
        wanted = { text, version, verify: true }
        kick()
        return
      }
      wanted = { text, version }
      unsaved()
      kick()
    },
    cancel(version?: SnapshotVersion) {
      if (stopped) return
      if (finalizing && finalizing.prior !== null) {
        // A physical write is awaiting finalization. Reverting to the last
        // acknowledged snapshot must be written back once it completes.
        wanted = { text: finalizing.prior, version }
        unsaved()
        return
      }
      if (!wanted) return
      wanted = undefined
      abortWaiting()
      unsaved()
      cleared()
    },
    flush,
    async retry() {
      if (stopped || !wanted) return
      wanted.error = undefined
      kick()
      await flush()
    },
    dispose() {
      stopWrites()
    },
  }
}

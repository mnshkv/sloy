import { keyId } from './dom.js'

/** The index lives in collection ''. Files have their own object store and
 * never enter the JSON bridge. All keys are [collection, id] pairs. */
export type Records<R> = [key: string, value: R][]
export type RecordWrite<R> =
  | { put: [string, string, R] }
  | { remove: [string, string] }
  | { clear: string }
  | { keepFiles: [string, string[]] }
export type RecordQuery = { text: string; prefix: string; fields: string[] }
export type FileWrite = { collection: string; id: string; data: Blob }

const bounds = (name: string) => IDBKeyRange.bound([name], [name, []], false, true)
const names = ['meta', 'rows', 'files']
function open(key: string, signal?: AbortSignal) {
  return new Promise<IDBDatabase>((resolve, reject) => {
    if (!key) throw new Error('A database key is required')
    signal?.throwIfAborted()
    const req = indexedDB.open('sloy.records.' + key, 1)
    const abort = () => reject(signal?.reason)
    signal?.addEventListener('abort', abort, { once: true })
    req.onupgradeneeded = () => {
      if (signal?.aborted) {
        req.transaction?.abort()
        return
      }
      for (const name of names) req.result.createObjectStore(name)
    }
    req.onsuccess = () => {
      signal?.removeEventListener('abort', abort)
      const db = req.result
      if (signal?.aborted) {
        db.close()
        return
      }
      db.onversionchange = () => db.close()
      resolve(db)
    }
    req.onerror = () => {
      signal?.removeEventListener('abort', abort)
      reject(req.error)
    }
  })
}

type Version = { revision: number; writer?: string }
const versionOf = (value: number | Version | undefined): Version =>
  typeof value === 'object' ? value : { revision: value ?? 0 }

function read<R>(db: IDBDatabase, collection: string) {
  return new Promise<Version & { rows: Records<R> }>((resolve, reject) => {
    const tx = db.transaction(['meta', 'rows'], 'readonly')
    const store = tx.objectStore('rows')
    const range = bounds(collection)
    const revision = tx.objectStore('meta').get('revision')
    const keys = store.getAllKeys(range)
    const data = store.getAll(range)
    tx.oncomplete = () => {
      // In WebKit reading IDBRequest.result inside the loop can re-materialize
      // the whole getAll() array for EVERY row. Keep the work linear.
      const values = data.result
      resolve({
        ...versionOf(revision.result),
        rows: keys.result.map((key, i) => [(key as string[])[1], values[i]]),
      })
    }
    tx.onabort = () => reject(tx.error || new Error('Failed to read records'))
  })
}

// Read only durable rows. Blobs stay in their own object store. Transactions
// end between pages so an abandoned search never pins the writer.
async function scan(db: IDBDatabase, query: RecordQuery, signal?: AbortSignal) {
  const { prefix } = query
  const term = query.text.trim().toLowerCase()
  const fields = new Set(query.fields)
  if (!term || !fields.size) return []
  const matches = (value: unknown, include = false): boolean => {
    if (typeof value === 'string') return include && value.toLowerCase().includes(term)
    if (!value || typeof value !== 'object') return false
    if (Array.isArray(value)) return value.some(v => matches(v, include))
    for (const k of Object.keys(value))
      if (matches((value as Record<string, unknown>)[k], fields.has(k))) return true
    return false
  }
  const found: string[] = []
  let pageSize = 256
  let range = IDBKeyRange.lowerBound(prefix ? [prefix] : ['', []], !prefix)
  while (!signal?.aborted) {
    const [keyRequest, rowRequest] = await new Promise<[IDBRequest<IDBValidKey[]>, IDBRequest<unknown[]>]>(
      (ok, fail) => {
        const tx = db.transaction('rows', 'readonly')
        const store = tx.objectStore('rows')
        const keys = store.getAllKeys(range, pageSize)
        const rows = store.getAll(range, pageSize)
        tx.oncomplete = () => ok([keys, rows])
        tx.onabort = () => fail(tx.error || new Error('Failed to search records'))
      },
    )
    // A newer query may have arrived during the read. Don't materialize the
    // structured clones or walk their text once the caller has moved on.
    if (signal?.aborted) return []
    const start = performance.now()
    const keys = keyRequest.result as string[][]
    const rows = rowRequest.result
    for (let i = 0; i < keys.length; i++) {
      const name = keys[i][0]
      if (!name.startsWith(prefix)) return found
      if (name !== found[found.length - 1] && matches(rows[i])) found.push(name)
    }
    if (keys.length < pageSize) break
    const last = keys[keys.length - 1]
    // Collections are contiguous. Once we have a hit, skip the rest of
    // this collection, preserving names such as "body/10" after "body/1".
    const matched = last[0] === found[found.length - 1]
    range = IDBKeyRange.lowerBound(matched ? [last[0], []] : last, true)
    // Only time work on the main thread. A slow disk shouldn't shrink the
    // batch, while long paragraphs on a slower phone should.
    const elapsed = performance.now() - start
    if (elapsed > 2) pageSize = Math.max(32, pageSize / 2)
    else if (elapsed < 1) pageSize = Math.min(512, pageSize * 2)
  }
  return found
}

function conflict() {
  return new Error('Данные изменены в другом окне. Скопируйте свои изменения и откройте приложение заново.')
}

type StoredFile = Omit<FileWrite, 'data'> & { data: Blob | { bytes: ArrayBuffer; type: string } }
function commit<R>(
  db: IDBDatabase,
  expected: number,
  writes: RecordWrite<R>[],
  blobs: StoredFile[],
  writer?: string,
) {
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(names, 'readwrite')
    let failure: unknown
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(failure || tx.error || new Error('Failed to write records'))
    const meta = tx.objectStore('meta')
    const seq = meta.get('revision')
    seq.onsuccess = () => {
      try {
        // Compare and write in the same transaction. A stale PWA cannot
        // overwrite a more recent commit from another tab or process.
        if (versionOf(seq.result).revision !== expected) throw conflict()
        const rows = tx.objectStore('rows')
        const files = tx.objectStore('files')
        for (const { collection, id, data } of blobs) files.put(data, [collection, id])
        for (const op of writes) {
          if ('put' in op) {
            const [scope, key, value] = op.put
            rows.put(value, [scope, key])
          } else if ('remove' in op) rows.delete(op.remove)
          else if ('clear' in op) {
            rows.delete(bounds(op.clear))
            files.delete(bounds(op.clear))
          } else {
            const [scope, ids] = op.keepFiles
            const keep = new Set(ids)
            const scan = files.getAllKeys(bounds(scope))
            scan.onsuccess = () => {
              for (const pair of scan.result) if (!keep.has((pair as string[])[1])) files.delete(pair)
            }
          }
        }
        meta.put(writer ? { revision: expected + 1, writer } : expected + 1, 'revision')
      } catch (error) {
        failure = error
        tx.abort()
      }
    }
  })
}

// Reloading a page can cancel IndexedDB's asynchronous compare-and-write
// before its first success callback. Keep a tab-local handoff ONLY during
// pagehide, never on a keystroke. Binary batches can't safely be replayed
// without their files. Revision + writer distinguish a half-drained queue
// from an intervening edit in a different window.
type Handoff<R> = {
  revision: number
  writer: string
  current?: RecordWrite<R>[] | null
  queued: RecordWrite<R>[]
}
async function recover<R>(db: IDBDatabase, key: string, writer: string) {
  let raw
  try {
    raw = sessionStorage.getItem(key)
  } catch {
    return
  }
  if (!raw) return
  const saved: Handoff<R> = JSON.parse(raw)
  const req = db.transaction('meta').objectStore('meta').get('revision')
  const latest = await new Promise<Version>((ok, fail) => {
    req.onsuccess = () => ok(versionOf(req.result))
    req.onerror = () => fail(req.error)
  })
  let ops: RecordWrite<R>[] = []
  if (latest.revision === saved.revision && saved.current !== null) {
    ops = (saved.current ?? []).concat(saved.queued)
  } else if (
    saved.current !== undefined &&
    latest.revision === saved.revision + 1 &&
    latest.writer === saved.writer
  ) {
    ops = saved.queued
  }
  if (ops.length) await commit(db, latest.revision, ops, [], writer)
  try {
    sessionStorage.removeItem(key)
  } catch {
    /* version check prevents duplicate replay */
  }
}

/** A single owner serializes transactions. Writes received in the same turn
 * share a commit. An error is sticky until an explicit retry or close. */
export async function openRecordStore<R>(
  key: string,
  onError?: (error: unknown) => void,
  options: {
    /** Opt in only for JSON-compatible records. */ recoverOnReload?: boolean
    signal?: AbortSignal
  } = {},
) {
  const db = await open(key, options.signal)
  const reloadKey = 'sloy.reload.' + key
  const writer = options.recoverOnReload ? keyId() : undefined
  let initial: { revision: number; rows: Records<R> }
  try {
    if (writer) await recover<R>(db, reloadKey, writer)
    const { revision, rows } = await read<R>(db, '')
    options.signal?.throwIfAborted()
    initial = { revision, rows }
  } catch (error) {
    db.close()
    throw error
  }
  let revision = initial.revision
  let useBuffers = false
  let queue: RecordWrite<R>[] = []
  let blobs: FileWrite[] = []
  let error: unknown
  let closed = false
  let active: Promise<void> | undefined
  let current: RecordWrite<R>[] | null | undefined
  function handoff(event: PageTransitionEvent) {
    if (!writer || event.persisted || closed || error) return
    const queued = blobs.length ? [] : queue
    if (!current?.length && !queued.length) return
    const pending: Handoff<R> = { revision, writer, current, queued }
    try {
      sessionStorage.setItem(reloadKey, JSON.stringify(pending))
    } catch (reason) {
      onError?.(reason)
    }
  }
  if (writer) window.addEventListener('pagehide', handoff)
  async function drain() {
    while (queue.length || blobs.length) {
      const writes = queue,
        files = blobs
      queue = []
      blobs = []
      current = files.length ? null : writes
      try {
        if (files.length && !useBuffers) {
          try {
            await commit(db, revision, writes, files, writer)
            revision++
            continue
          } catch (e) {
            // Some ephemeral WebKit stores cannot stage a Blob. Conversion
            // must happen before the new transaction, never inside it.
            if (
              !(e instanceof DOMException) ||
              !['UnknownError', 'DataCloneError', 'NotSupportedError'].includes(e.name)
            )
              throw e
            useBuffers = true
          }
        }
        const buffers: StoredFile[] = []
        for (const { collection, id, data } of files)
          buffers.push({ collection, id, data: { bytes: await data.arrayBuffer(), type: data.type } })
        await commit(db, revision, writes, buffers, writer)
        revision++
      } catch (reason) {
        queue = writes.concat(queue)
        blobs = files.concat(blobs)
        error = reason
        onError?.(reason)
        return
      } finally {
        current = undefined
      }
    }
  }
  function pump() {
    if (active || error || (!queue.length && !blobs.length)) return
    active = Promise.resolve()
      .then(drain)
      .finally(() => {
        active = undefined
        pump()
      })
  }
  async function flush() {
    while (active) await active
    if (error) throw error
  }
  const assertOpen = () => {
    if (closed) throw new Error('Record store is closed')
  }
  return {
    initial,
    enqueue(writes: RecordWrite<R>[], files: FileWrite[] = []) {
      assertOpen()
      for (const op of writes) queue.push(op)
      for (const file of files) blobs.push(file)
      pump()
    },
    async load(collection: string) {
      assertOpen()
      await flush()
      const current = revision
      const page = await read<R>(db, collection)
      if (page.revision !== current) throw conflict()
      return page.rows
    },
    async search(query: RecordQuery, signal?: AbortSignal) {
      assertOpen()
      await flush()
      return scan(db, query, signal)
    },
    async file(collection: string, id: string): Promise<Blob | undefined> {
      assertOpen()
      await flush()
      const tx = db.transaction('files', 'readonly')
      const req = tx.objectStore('files').get([collection, id])
      return new Promise<Blob | undefined>((ok, fail) => {
        req.onsuccess = () => {
          const data = req.result
          ok(data && !(data instanceof Blob) ? new Blob([data.bytes], { type: data.type }) : data)
        }
        req.onerror = () => fail(req.error)
      })
    },
    flush,
    get dirty() {
      return !!(active || queue.length || blobs.length || error)
    },
    retry() {
      assertOpen()
      error = undefined
      pump()
      return flush()
    },
    async close() {
      closed = true
      if (writer) window.removeEventListener('pagehide', handoff)
      try {
        await flush()
      } finally {
        db.close()
      }
    },
  }
}
export type RecordStore<R> = Awaited<ReturnType<typeof openRecordStore<R>>>

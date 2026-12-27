/** The index lives in collection ''. Files have their own object store and
 * never enter the JSON bridge. All keys are [collection, id] pairs. */
export type Records<R> = [key: string, value: R][]
export type RecordWrite<R> =
  | { put: [string, string, R] }
  | { remove: [string, string] }
  | { clear: string }
  | { keepFiles: [string, string[]] }
export type FileWrite = { collection: string; id: string; data: Blob }

const bounds = (name: string) => IDBKeyRange.bound([name], [name, []], false, true)
const names = ['meta', 'rows', 'files']
function open(key: string) {
  return new Promise<IDBDatabase>((resolve, reject) => {
    if (!key) throw new Error('A database key is required')
    const req = indexedDB.open('sloy.records.' + key, 1)
    req.onupgradeneeded = () => {
      for (const name of names) req.result.createObjectStore(name)
    }
    req.onsuccess = () => {
      const db = req.result
      db.onversionchange = () => db.close()
      resolve(db)
    }
    req.onerror = () => reject(req.error)
  })
}

function read<R>(db: IDBDatabase, collection: string) {
  return new Promise<{ revision: number; rows: Records<R> }>((resolve, reject) => {
    const tx = db.transaction(['meta', 'rows'], 'readonly')
    const store = tx.objectStore('rows')
    const range = bounds(collection)
    const revision = tx.objectStore('meta').get('revision')
    const keys = store.getAllKeys(range)
    const data = store.getAll(range)
    tx.oncomplete = () =>
      resolve({
        revision: revision.result ?? 0,
        rows: keys.result.map((key, i) => [(key as string[])[1], data.result[i]]),
      })
    tx.onabort = () => reject(tx.error || new Error('Failed to read records'))
  })
}

function conflict() {
  return new Error('Данные изменены в другом окне. Скопируйте свои изменения и откройте приложение заново.')
}

type StoredFile = Omit<FileWrite, 'data'> & { data: Blob | { bytes: ArrayBuffer; type: string } }
function commit<R>(db: IDBDatabase, expected: number, writes: RecordWrite<R>[], blobs: StoredFile[]) {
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
        if ((seq.result ?? 0) !== expected) throw conflict()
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
        meta.put(expected + 1, 'revision')
      } catch (error) {
        failure = error
        tx.abort()
      }
    }
  })
}

/** A single owner serializes transactions. Writes received in the same turn
 * share a commit. An error is sticky until an explicit retry or close. */
export async function openRecordStore<R>(key: string, onError?: (error: unknown) => void) {
  const db = await open(key)
  let initial: Awaited<ReturnType<typeof read<R>>>
  try {
    initial = await read<R>(db, '')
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
  async function drain() {
    while (queue.length || blobs.length) {
      const writes = queue,
        files = blobs
      queue = []
      blobs = []
      try {
        if (files.length && !useBuffers) {
          try {
            await commit(db, revision, writes, files)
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
        await commit(db, revision, writes, buffers)
        revision++
      } catch (reason) {
        queue = writes.concat(queue)
        blobs = files.concat(blobs)
        error = reason
        onError?.(reason)
        return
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
    retry() {
      assertOpen()
      error = undefined
      pump()
      return flush()
    },
    async close() {
      closed = true
      try {
        await flush()
      } finally {
        db.close()
      }
    },
  }
}
export type RecordStore<R> = Awaited<ReturnType<typeof openRecordStore<R>>>

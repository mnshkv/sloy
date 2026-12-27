import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import { connect, Queue } from '@sloy/ui'
import {
  dates,
  metadata,
  noRule,
  rewriteTag,
  usedAssets,
  type Change,
  type Data,
  type Folder,
  type Frame,
  type Key,
  type Library,
  type Message,
  type Note,
  type Operation,
  type Patch,
  type Query,
  type Screen,
  type Stored,
} from './model'
import { examples } from './seed'
import { seal } from './vault'

type DiskDoc = Omit<Data, 'assets'> & { files: string[] }
type Asset = { bytes: ArrayBuffer; mime: string }
interface Schema extends DBSchema {
  notes: { key: string; value: Note }
  docs: { key: string; value: Stored | DiskDoc }
  assets: { key: [string, string]; value: Asset }
  folders: { key: string; value: Folder }
  prefs: { key: string; value: number }
}
const tables = ['notes', 'docs', 'folders', 'prefs', 'assets'] as const
const binary = async (file: Blob): Promise<Asset> => ({
  bytes: await file.arrayBuffer(),
  mime: file.type.split(';')[0],
})
const image = (a: Asset) => new Blob([a.bytes], { type: a.mime })
function unpack(raw: Stored | DiskDoc, files: Record<string, Blob>): Stored {
  if (!('files' in raw)) return raw
  return { doc: raw.doc, paper: raw.paper, assets: files }
}
async function database() {
  const db = await openDB<Schema>('sloy-notes', 2, {
    upgrade(db) {
      for (const key of tables) if (!db.objectStoreNames.contains(key)) db.createObjectStore(key)
    },
    blocking() {
      db.close()
    },
  })
  if (!(await db.get('prefs', 'initialized'))) {
    const seed = await examples()
    const bytes = new Map<string, Asset>()
    for (const d of seed.docs.values())
      for (const [id, b] of Object.entries(d.assets)) bytes.set(id, await binary(b))
    const tx = db.transaction(tables, 'readwrite')
    const writes: Promise<unknown>[] = []
    if (!(await tx.objectStore('prefs').get('initialized'))) {
      for (const n of seed.notes) {
        const data = seed.docs.get(n.id)!
        const files = Object.keys(data.assets)
        writes.push(tx.objectStore('notes').put(n, n.id))
        writes.push(tx.objectStore('docs').put({ doc: data.doc, files }, n.id))
        for (const key of files) writes.push(tx.objectStore('assets').put(bytes.get(key)!, [n.id, key]))
      }
      for (const f of seed.folders) writes.push(tx.objectStore('folders').put(f, f.id))
      writes.push(tx.objectStore('prefs').put(1, 'initialized'))
      writes.push(tx.objectStore('prefs').put(1, 'generation'))
    }
    await Promise.all([...writes, tx.done])
  }
  return db
}

export class Conflict extends Error {
  constructor() {
    super('Есть правки в другом окне. Сохраните свою версию отдельной копией.')
  }
}

type Dispatch = (msg: Message) => Frame
export class Notebook extends EventTarget {
  notes = new Map<string, Note>()
  folders: Folder[] = []
  private folderIndex = new Map<string, Folder>()
  private setFolders(folders: Folder[]) {
    this.folders = folders.sort((a, b) => a.order - b.order)
    this.folderIndex = new Map(this.folders.map(folder => [folder.id, folder]))
  }
  private queue = new Queue()
  private generation = 0
  private channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('sloy-notes')
  private constructor(
    private db: IDBPDatabase<Schema>,
    private send: Dispatch,
  ) {
    super()
  }
  static async open(wasm: WebAssembly.Module) {
    const [db, send] = await Promise.all([database(), connect<Message, Frame>(wasm)])
    const book = new Notebook(db, send)
    await book.refresh()
    if (book.channel)
      book.channel.onmessage = () => {
        void book.queue.run(async () => {
          const gen = await db.get('prefs', 'generation')
          if (gen === book.generation) return
          await book.refresh()
          book.dispatchEvent(new Event('remote'))
        })
      }
    return book
  }
  private async refresh() {
    const tx = this.db.transaction(['notes', 'folders', 'prefs'])
    const [notes, folders, gen] = await Promise.all([
      tx.objectStore('notes').getAll(),
      tx.objectStore('folders').getAll(),
      tx.objectStore('prefs').get('generation'),
    ])
    this.generation = gen || 0
    this.setFolders(folders)
    this.notes = new Map(notes.map(n => [n.id, n]))
    const patch = this.send({ type: 'load', notes, folders, now: Date.now() }) as Patch
    if (patch.removed.length) await this.persist(patch)
  }
  async refreshIfChanged() {
    return this.queue.run(async () => {
      if ((await this.db.get('prefs', 'generation')) !== this.generation) {
        await this.refresh()
        this.dispatchEvent(new Event('remote'))
      }
    })
  }
  navigate(to: Screen | null) {
    return this.send({ type: 'navigate', to }) as Screen
  }
  calculate(lines: string[]) {
    return this.send({ type: 'calculate', lines }) as (number | null)[]
  }
  list(query: Query) {
    return this.send({ type: 'query', query: { ...query, now: Date.now(), dates: dates() } }) as Library
  }
  folder(id: string) {
    return this.folderIndex.get(id)
  }
  name(id: string) {
    return id === 'all'
      ? 'Все заметки'
      : id === 'trash'
        ? 'Недавно удалённые'
        : this.folder(id)?.name || 'Заметки'
  }
  async read(id: string): Promise<Stored> {
    const tx = this.db.transaction(['docs', 'assets'])
    const data = await tx.objectStore('docs').get(id)
    if (!data) throw new Error('Заметка не найдена')
    if (!('files' in data)) return data
    const entries = await Promise.all(
      data.files.map(async key => {
        const asset = await tx.objectStore('assets').get([id, key])
        if (!asset) throw new Error('Вложение не найдено')
        return [key, image(asset)] as const
      }),
    )
    return unpack(data, Object.fromEntries(entries))
  }
  async thumbnail(id: string, key: string) {
    const file = await this.db.get('assets', [id, key])
    if (file) return image(file)
    const data = await this.db.get('docs', id)
    return data && 'assets' in data ? data.assets[key] : undefined
  }
  async snapshot(only?: string) {
    await this.queue.flush()
    const tx = this.db.transaction(['notes', 'docs', 'folders', 'assets'])
    const range = only ? IDBKeyRange.bound([only, ''], [only, '\uffff']) : undefined
    const [notes, raw, docKeys, folders, files, keys] = await Promise.all([
      tx.objectStore('notes').getAll(only),
      tx.objectStore('docs').getAll(only),
      tx.objectStore('docs').getAllKeys(only),
      tx.objectStore('folders').getAll(),
      tx.objectStore('assets').getAll(range),
      tx.objectStore('assets').getAllKeys(range),
    ])
    if (only && !notes.length) throw new Error('Заметка не найдена')
    // Never associate the next document's contents with a missing key.
    if (raw.length !== notes.length || notes.some((note, i) => note.id !== docKeys[i])) {
      throw new Error('Не удалось собрать полную копию. Проверьте документы в хранилище.')
    }
    const byNote = new Map<string, Record<string, Blob>>()
    keys.forEach(([note, key], i) => {
      if (!byNote.has(note)) byNote.set(note, {})
      byNote.get(note)![key] = image(files[i])
    })
    const docs = raw.map((record, i) => {
      const blobs = byNote.get(notes[i].id) || {}
      if ('files' in record && record.files.some(k => !(blobs[k] instanceof Blob)))
        throw new Error('Вложение не найдено. Копия не создана.')
      return unpack(record, blobs)
    })
    return { notes, docs, folders }
  }
  async save(base: Note, data: Data, secret?: Key, time = Date.now()) {
    if (base.locked !== !!secret) throw new Error('Сначала откройте заметку')
    const snapshot = usedAssets(data)
    return this.queue.run(async () => {
      const value = secret ? await seal(snapshot, secret) : snapshot
      const note = metadata(base, snapshot, time)
      const unchanged = () => base.revision === (this.notes.get(base.id)?.revision ?? 0)
      if (!unchanged()) throw new Conflict()
      const commit = () => this.change({ type: 'update', note }, new Map([[base.id, value]]))
      try {
        return (await commit()).notes[0]
      } catch (error) {
        // Generation is library-wide. change() has renewed the index, so we
        // can retry an unrelated concurrent edit without overwriting a conflict.
        if (!(error instanceof Conflict) || !unchanged()) throw error
        return (await commit()).notes[0]
      }
    })
  }
  batch(ids: string[], op: Operation) {
    return this.queue.run(() => this.change({ type: 'batch', op, ids, now: Date.now() }))
  }
  putFolder(folder: Folder) {
    return this.queue.run(() => this.change({ type: 'folder', folder }))
  }
  deleteFolder(id: string) {
    return this.queue.run(() => this.change({ type: 'deleteFolder', id, now: Date.now() }))
  }

  /** Update the documents and smart folders in one generation. The tag sits
   * in text, so keep immutable attachment references on disk throughout. */
  changeTag(tag: string, replacement: string | null) {
    return this.queue.run(async () => {
      if (tag === replacement) return
      const rule = { ...noRule(), tags: [tag] }
      const result = this.list({
        folder: 'all',
        rule,
        search: '',
        sort: 'updated',
        ascending: false,
        group: false,
        gallery: false,
        includeFiles: false,
      })
      const docs = new Map<string, Data | DiskDoc>()
      const notes: Note[] = []
      const now = Date.now()
      for (const id of result.sections.flatMap(group => group.items)) {
        const base = this.notes.get(id)!
        const raw = await this.db.get('docs', id)
        if (!raw) throw new Error('Не удалось прочитать одну из заметок')
        if ('cipher' in raw || !rewriteTag(raw.doc, tag, replacement)) continue
        docs.set(id, raw)
        notes.push(metadata(base, { doc: raw.doc, assets: {} }, now))
      }
      const folders = this.folders.flatMap(folder => {
        if (!folder.rule?.tags.includes(tag)) return []
        const tags = new Set(
          folder.rule.tags.flatMap(t => (t !== tag ? [t] : replacement ? [replacement] : [])),
        )
        return [{ ...folder, rule: { ...folder.rule, tags: [...tags] } }]
      })
      if (!notes.length && !folders.length) return
      const patch: Patch = { notes: [], folders: null, removed: [] }
      try {
        for (const note of notes) {
          const update = this.send({ type: 'update', note }) as Patch
          patch.notes.push(...update.notes)
        }
        for (const folder of folders)
          patch.folders = (this.send({ type: 'folder', folder }) as Patch).folders
        await this.persist(patch, docs)
      } catch (error) {
        await this.refresh()
        throw error
      }
    })
  }
  /** Validate the complete candidate in a separate store before one atomic import. */
  importAll(folders: Folder[], entries: { note: Note; value: Stored }[]) {
    return this.queue.run(async () => {
      const test = await connect<Message, Frame>('./notes.wasm')
      test({ type: 'load', folders: this.folders, notes: [], now: Date.now() })
      for (const folder of folders) test({ type: 'folder', folder })
      for (const e of entries) {
        if (this.notes.has(e.note.id)) throw new Error('Повторяющийся идентификатор')
        test({ type: 'update', note: e.note })
      }
      const patch = { notes: entries.map(e => e.note), removed: [], folders: [...this.folders, ...folders] }
      await this.persist(patch, new Map(entries.map(e => [e.note.id, e.value])))
      await this.refresh()
    })
  }
  private async change(message: Change, docs?: Map<string, Stored>) {
    const patch = this.send(message) as Patch
    try {
      await this.persist(patch, docs)
      return patch
    } catch (e) {
      // Roll the index back to the last committed transaction.
      await this.refresh()
      throw e
    }
  }

  private async persist(p: Patch, docs?: ReadonlyMap<string, Stored | DiskDoc>) {
    const changed = new Map<
      string,
      { record: Stored | DiskDoc; files: Map<string, Asset>; removed: string[] }
    >()
    // File IDs are immutable. Don't rewrite megabytes of data after editing a word.
    // Finish Blob conversion before opening the transaction (Safari can auto-commit).
    for (const [id, data] of docs || []) {
      if ('files' in data) {
        changed.set(id, { record: data, files: new Map(), removed: [] })
        continue
      }
      const prev = await this.db.get('docs', id)
      const old = prev && 'files' in prev ? prev.files : []
      const keys = 'assets' in data ? Object.keys(data.assets) : []
      const files = new Map<string, Asset>()
      if ('assets' in data)
        for (const key of keys) if (!old.includes(key)) files.set(key, await binary(data.assets[key]))
      changed.set(id, {
        record: 'cipher' in data ? data : { doc: data.doc, paper: data.paper, files: keys },
        files,
        removed: old.filter(k => !keys.includes(k)),
      })
    }
    const tx = this.db.transaction(tables, 'readwrite')
    const prefs = tx.objectStore('prefs')
    const gen = (await prefs.get('generation')) || 0
    if (gen !== this.generation) {
      await tx.done
      throw new Conflict()
    }
    const writes: Promise<unknown>[] = []
    for (const n of p.notes) writes.push(tx.objectStore('notes').put(n, n.id))
    for (const [id, delta] of changed) {
      writes.push(tx.objectStore('docs').put(delta.record, id))
      for (const [key, value] of delta.files) writes.push(tx.objectStore('assets').put(value, [id, key]))
      for (const key of delta.removed) writes.push(tx.objectStore('assets').delete([id, key]))
    }
    for (const id of p.removed) {
      writes.push(tx.objectStore('notes').delete(id), tx.objectStore('docs').delete(id))
      writes.push(tx.objectStore('assets').delete(IDBKeyRange.bound([id, ''], [id, '\uffff'])))
    }
    if (p.folders) {
      writes.push(tx.objectStore('folders').clear())
      for (const f of p.folders) writes.push(tx.objectStore('folders').put(f, f.id))
    }
    writes.push(prefs.put(gen + 1, 'generation'))
    await Promise.all([...writes, tx.done])
    this.generation = gen + 1
    for (const n of p.notes) this.notes.set(n.id, n)
    for (const id of p.removed) this.notes.delete(id)
    if (p.folders) this.setFolders(p.folders)
    this.channel?.postMessage(this.generation)
  }
}

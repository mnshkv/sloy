import type { JSONContent } from '@tiptap/core'
import { keyId, type Section } from '@sloy/ui'

export type Rule = {
  tags: string[]
  filters: string[]
  any: boolean
  folder: string
  days: number
  created: boolean
}
export const noRule = (): Rule => ({
  tags: [],
  filters: [],
  any: false,
  folder: '',
  days: 0,
  created: false,
})
export type Folder = { id: string; name: string; parent: string | null; rule: Rule | null; order: number }
export type Screen = 'list' | 'folders' | 'editor'
export type Note = {
  id: string
  folder: string
  title: string
  text: string
  keywords: string
  created: number
  updated: number
  pinned: boolean
  deleted: number | null
  locked: boolean
  kinds: string[]
  preview: string | null
  todos: number
  pending: number
  revision: number
}
export type Paper = 'blank' | 'lined' | 'grid' | 'dots'
export type Data = { doc: JSONContent; assets: Record<string, Blob>; paper?: Paper }
export type Cipher = {
  v: 1
  iv: Uint8Array<ArrayBuffer>
  salt: Uint8Array<ArrayBuffer>
  cipher: ArrayBuffer
}
export type Key = { key: CryptoKey; salt: Uint8Array<ArrayBuffer> }
export type Stored = Data | Cipher
export type Library = {
  sections: Section<string>[]
  counts: Record<string, number>
  tags: Record<string, number>
  total: number
}
export type Patch = { notes: Note[]; removed: string[]; folders: Folder[] | null }
export type Operation = 'delete' | 'restore' | 'purge' | { move: string } | { pin: boolean }
export type ListOptions = {
  sort: 'updated' | 'created' | 'title'
  ascending: boolean
  group: boolean
  gallery: boolean
}
export type Query = ListOptions & { folder: string; search: string; rule: Rule; includeFiles: boolean }
export type Change =
  | { type: 'folder'; folder: Folder }
  | { type: 'deleteFolder'; id: string; now: number }
  | { type: 'batch'; op: Operation; ids: string[]; now: number }
  | { type: 'update'; note: Note }
export type Message =
  | Change
  | { type: 'load'; now: number; notes: Note[]; folders: Folder[] }
  | { type: 'navigate'; to: Screen | null }
  | { type: 'query'; query: Query & { dates: [number, string][]; now: number } }
  | { type: 'calculate'; lines: string[] }
export type Frame = Patch | Library | Screen | (number | null)[]

/** Only translate links for the exact local installation. External links with a
 * matching parameter still belong to their own site. */
export function localNoteId(value: string): string | undefined {
  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    return
  }
  if (url.origin !== location.origin || url.pathname !== location.pathname) return
  const id = url.searchParams.get('note')
  if (id && /^[a-z0-9-]+$/i.test(id)) return id
}

export function blankNote(folder: string, time = Date.now()): Note {
  return {
    id: keyId(),
    folder,
    title: '',
    text: '',
    keywords: '',
    created: time,
    updated: time,
    pinned: false,
    deleted: null,
    locked: false,
    kinds: [],
    preview: null,
    todos: 0,
    pending: 0,
    revision: 0,
  }
}
export const emptyData = (): Data => ({
  doc: { type: 'doc', content: [{ type: 'heading', attrs: { level: 1 } }] },
  assets: {},
})
export const noteTitle = (n: Note) => n.title.trim() || 'Новая заметка'
export const textNode = (text: string, marks?: JSONContent['marks']): JSONContent => ({
  type: 'text',
  text,
  marks,
})
export const para = (text: string): JSONContent => ({
  type: 'paragraph',
  content: text ? [textNode(text)] : [],
})
export const heading = (text: string, level = 1): JSONContent => ({
  ...para(text),
  type: 'heading',
  attrs: { level },
})
export const tasks = (rows: [string, boolean][]): JSONContent => ({
  type: 'taskList',
  content: rows.map(([text, checked]) => ({
    type: 'taskItem',
    attrs: { checked },
    content: [para(text)],
  })),
})
export function mediaNode(
  id: string,
  name: string,
  kind: string,
  extra: Record<string, unknown> = {},
): JSONContent {
  return { type: 'media', attrs: { id, name, kind, ...extra } }
}
export function walk(node: JSONContent, visit: (node: JSONContent) => void) {
  visit(node)
  node.content?.forEach(child => walk(child, visit))
}
export function plain(node: JSONContent): string {
  if (node.type === 'text') return node.text || ''
  if (node.type === 'hardBreak') return '\n'
  if (node.type === 'media') return ''
  const separator = ['heading', 'paragraph', 'codeBlock'].includes(node.type || '')
    ? ''
    : node.type === 'tableRow'
      ? '\t'
      : '\n'
  return (node.content || []).map(plain).join(separator)
}
/** Match whole tags in the visible text, even across a change of formatting.
 * Only the tag itself takes the style of the first character. Surrounding runs
 * and their marks stay intact. A hard break always ends a tag. */
export function rewriteTag(doc: JSONContent, tag: string, replacement: string | null) {
  let changed = false
  walk(doc, block => {
    if (!block.content || !block.content.some(c => c.type === 'text')) return
    let run: JSONContent[] = []
    function rewrite() {
      const text = run.map(n => n.text).join('')
      const ranges: { from: number; to: number }[] = []
      for (const m of text.matchAll(/(^|[\s([{,;:])#([\p{L}\p{N}_-]+)/gu)) {
        if (m[2].toLowerCase() !== tag) continue
        ranges.push({ from: m.index + m[1].length, to: m.index + m[0].length })
      }
      if (!ranges.length) return
      changed = true
      let start = 0,
        index = 0
      for (const node of run) {
        const original = node.text || '',
          end = start + original.length
        let value = '',
          cursor = start
        while (index < ranges.length && ranges[index].from < end) {
          const { from, to } = ranges[index]
          if (from >= start) {
            value += original.slice(cursor - start, from - start)
            if (replacement) value += '#' + replacement
          }
          cursor = Math.min(end, to)
          if (to > end) break
          index++
        }
        node.text = value + original.slice(cursor - start)
        start = end
      }
    }
    for (const node of block.content) {
      if (node.type === 'text') run.push(node)
      else {
        rewrite()
        run = []
      }
    }
    rewrite()
    block.content = block.content.filter(c => c.type !== 'text' || c.text)
  })
  return changed
}

export function mediaIn(doc: JSONContent) {
  const items: JSONContent[] = []
  walk(doc, n => {
    if (n.type === 'media') items.push(n)
  })
  return items
}
export function usedAssets(data: Data): Data {
  const assets: Record<string, Blob> = {}
  for (const n of mediaIn(data.doc)) {
    const id = n.attrs?.id
    if (data.assets[id] instanceof Blob) assets[id] = data.assets[id]
  }
  return { ...data, assets }
}

export function metadata(base: Note, data: Data, now = Date.now()): Note {
  const lines = plain(data.doc).trim().split('\n')
  const name = (lines.shift() || '').trim()
  const title = Array.from(name).slice(0, 180).join('')
  const n: Note = {
    ...base,
    updated: now,
    title,
    text: '',
    keywords: '',
    preview: null,
    kinds: [],
    todos: 0,
    pending: 0,
  }
  if (base.locked) return n
  n.text = [name.slice(title.length), ...lines].join('\n').trim()
  const kinds = new Set<string>()
  walk(data.doc, node => {
    if (node.type === 'media' && node.attrs) {
      const { kind, id, name, description, transcript, indexText, mime } = node.attrs
      kinds.add(kind)
      if (kind === 'scan' && mime === 'application/pdf') kinds.add('pdf')
      if (!n.preview && ['image', 'drawing', 'scan'].includes(kind) && mime !== 'application/pdf')
        n.preview = id
      n.keywords += [name, description, transcript, indexText].filter(Boolean).join('\n') + '\n'
    }
    if (node.type === 'taskItem') {
      n.todos++
      if (!node.attrs?.checked) n.pending++
    }
    if (node.type === 'table') kinds.add('table')
    if (node.marks?.some(m => m.type === 'link')) kinds.add('link')
    if (node.text?.includes('=')) kinds.add('math')
  })
  n.kinds = [...kinds]
  return n
}
const monthFmt = new Intl.DateTimeFormat('ru', { month: 'long' })
const shortFmt = new Intl.DateTimeFormat('ru', { day: '2-digit', month: '2-digit', year: '2-digit' })
export function dates(): [number, string][] {
  const d = new Date()
  const boundary = (days: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - days).getTime()
  const items: [number, string][] = [
    [boundary(0), 'Сегодня'],
    [boundary(1), 'Вчера'],
    [boundary(7), 'Предыдущие 7 дней'],
    [boundary(30), 'Предыдущие 30 дней'],
  ]
  for (let m = d.getMonth(); m >= 0; m--) {
    const date = new Date(d.getFullYear(), m, 1)
    const s = monthFmt.format(date)
    items.push([date.getTime(), s[0].toUpperCase() + s.slice(1)])
  }
  for (let y = d.getFullYear() - 1; y >= d.getFullYear() - 6; y--)
    items.push([new Date(y, 0, 1).getTime(), String(y)])
  return items
}
const timeFmt = new Intl.DateTimeFormat('ru', { hour: '2-digit', minute: '2-digit' })
const dateFmt = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long', year: 'numeric' })
export function longDate(time: number) {
  return dateFmt.format(time) + ' в ' + timeFmt.format(time)
}
export function shortDate(time: number) {
  const d = new Date(time),
    now = new Date()
  return d.toDateString() === now.toDateString() ? timeFmt.format(d) : shortFmt.format(d)
}
export function countLabel(n: number) {
  const end = n % 100
  return (
    n +
    ' ' +
    (end > 10 && end < 15
      ? 'заметок'
      : n % 10 === 1
        ? 'заметка'
        : [2, 3, 4].includes(n % 10)
          ? 'заметки'
          : 'заметок')
  )
}
export const filtering: Record<string, string> = {
  pinned: 'Закреплённые',
  checklist: 'Список дел',
  pending: 'Невыполненные дела',
  completed: 'Все дела выполнены',
  attachments: 'Есть вложения',
  image: 'Фотографии',
  drawing: 'Рисунки',
  audio: 'Аудиозаписи',
  scan: 'Сканы',
  pdf: 'PDF',
  video: 'Видео',
  file: 'Документы',
  link: 'Ссылки',
  table: 'Таблицы',
  math: 'Вычисления',
  locked: 'С паролем',
  untagged: 'Без тегов',
}

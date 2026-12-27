import { keyId } from './dom.js'
import type { FileWrite } from './record-db.js'

export type BlockStyle =
  | 'title'
  | 'heading'
  | 'subheading'
  | 'paragraph'
  | 'bullet'
  | 'checklist'
  | 'number'
  | 'quote'
  | 'code'
  | 'table'
  | 'attachment'
export type Mark = 'bold' | 'italic' | 'underline' | 'strike' | 'highlight' | 'link'
export type Span = { mark: Mark; start: number; end: number; url?: string }
export type FileRef = { id: string; name: string; mime: string; size: number }
export type DocumentBlock = {
  id: string
  style: BlockStyle
  text: string
  spans?: Span[]
  checked?: boolean
  collapsed?: boolean
  file?: FileRef
  cells?: string[][]
}
export type DocumentView<M> = {
  kind: 'documentEditor'
  label: string
  collection: string
  blocks: DocumentBlock[]
  on: M
  autofocus?: boolean
  readOnly?: boolean
}
export type EditorCommand =
  | Mark
  | Exclude<BlockStyle, 'attachment'>
  | 'format'
  | 'attach'
  | 'draw'
  | 'share'
  | 'find'
  | 'undo'
  | 'redo'
  | 'done'
export type EditorOptions = {
  file?: (collection: string, id: string) => Promise<Blob | undefined>
  /** Keep native file bytes outside the Wasm input event. */
  submit?: (files: FileWrite[], send: () => void) => void
}
export type EditorHandle = {
  update: (view: DocumentView<unknown>) => void
  command: (command: EditorCommand, anchor: HTMLButtonElement) => void
  dispose: () => void
}
export type EditorFactory = (root: HTMLElement, send: (json: string) => void) => EditorHandle

export type Point = { index: number; offset: number }
export type EditRange = { start: Point; end: Point }
export const cursor = (index: number, offset = 0): EditRange => ({
  start: { index, offset },
  end: { index, offset },
})
export const empty = (r: EditRange) => r.start.index === r.end.index && r.start.offset === r.end.offset
export function block(style: BlockStyle = 'paragraph', text = ''): DocumentBlock {
  return { id: keyId(), style, text }
}
export function headingLevel(style: BlockStyle) {
  return style === 'title' ? 1 : style === 'heading' ? 2 : style === 'subheading' ? 3 : 4
}
export const isText = (b: DocumentBlock) => b.style !== 'attachment' && b.style !== 'table'

/** Spans are sorted, coalesced half-open UTF-16 intervals. No markup is
 * parsed from an app, a document, the clipboard or a dropped file. */
export function normalize(spans: Span[]): Span[] | undefined {
  if (!spans.length) return
  spans.sort((a, b) => (a.mark < b.mark ? -1 : a.mark > b.mark ? 1 : a.start - b.start))
  const out: Span[] = []
  for (const item of spans) {
    if (item.end <= item.start) continue
    const old = out.at(-1)
    if (old && item.mark === old.mark && old.url === item.url && item.start <= old.end) {
      old.end = Math.max(old.end, item.end)
    } else out.push({ ...item })
  }
  return out.length ? out : undefined
}
export function spansIn(b: DocumentBlock, from: number, to: number, offset = 0): Span[] {
  if (!b.spans || from === to) return []
  const next: Span[] = []
  for (const s of b.spans) {
    if (s.start >= to || s.end <= from) continue
    next.push({
      ...s,
      start: offset + Math.max(s.start, from) - from,
      end: offset + Math.min(s.end, to) - from,
    })
  }
  return next
}
export function replaceText(b: DocumentBlock, text: string, pending?: Map<Mark, boolean>): DocumentBlock {
  if (!b.spans?.length && !pending?.size) return { ...b, text }
  const before = b.text
  let start = 0,
    end = before.length,
    tail = text.length
  while (start < end && start < tail && before[start] === text[start]) start++
  while (end > start && tail > start && before[end - 1] === text[tail - 1]) {
    end--
    tail--
  }
  const spans = [...spansIn(b, 0, start), ...spansIn(b, end, before.length, tail)]
  if (start < tail) {
    const inherited = new Map<Mark, Span>()
    for (const s of b.spans ?? [])
      if (s.start <= start && s.end >= start && (s.mark !== 'link' || s.end > start))
        inherited.set(s.mark, s)
    for (const [mark, on] of pending ?? []) {
      if (on) inherited.set(mark, { mark, start, end: tail })
      else inherited.delete(mark)
    }
    for (const mark of inherited.values()) spans.push({ ...mark, start, end: tail })
  }
  return { ...b, text, spans: normalize(spans) }
}
export function toggleMark(
  b: DocumentBlock,
  from: number,
  to: number,
  mark: Mark,
  on: boolean,
  url?: string,
): DocumentBlock {
  const spans: Span[] = []
  for (const s of b.spans ?? []) {
    if (s.mark !== mark || s.end <= from || s.start >= to) {
      spans.push(s)
      continue
    }
    if (s.start < from) spans.push({ ...s, end: from })
    if (s.end > to) spans.push({ ...s, start: to })
  }
  if (on && from < to) spans.push({ mark, start: from, end: to, url })
  return { ...b, spans: normalize(spans) }
}
export function split(b: DocumentBlock, from: number, to: number) {
  const style = headingLevel(b.style) < 4 ? 'paragraph' : b.style
  const left = {
    ...b,
    text: b.text.slice(0, from),
    spans: normalize(spansIn(b, 0, from)),
    collapsed: false,
  }
  const right = { ...block(style, b.text.slice(to)), spans: normalize(spansIn(b, to, b.text.length)) }
  return [left, right]
}
export function join(a: DocumentBlock, b: DocumentBlock) {
  if (!a.text && a.style === 'paragraph') return { ...b, id: a.id }
  return {
    ...a,
    text: a.text + b.text,
    spans: normalize([...(a.spans ?? []), ...spansIn(b, 0, b.text.length, a.text.length)]),
  }
}
export function plain(b: DocumentBlock): string {
  if (b.style === 'table') return b.cells!.map(row => row.join('\t')).join('\n')
  if (b.file) return b.file.name
  const prefix =
    b.style === 'checklist'
      ? b.checked
        ? '[x] '
        : '[ ] '
      : b.style === 'bullet'
        ? '• '
        : b.style === 'quote'
          ? '> '
          : ''
  return prefix + b.text
}
export function linkURL(raw: string) {
  const value = raw.trim()
  if (!value) return
  try {
    const url = new URL(value)
    if (['http:', 'https:', 'mailto:', 'tel:'].includes(url.protocol)) return url.href
  } catch {
    /* incomplete address */
  }
}

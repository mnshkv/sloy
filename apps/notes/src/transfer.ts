import { generateJSON, getSchema, type JSONContent } from '@tiptap/core'
import { keyId, menu, toast, type Anchor } from '@sloy/ui'
import type { NotesApp } from './app'
import { baseExtensions, safeLink } from './extensions'
import {
  blankNote,
  heading,
  metadata,
  noRule,
  noteTitle,
  para,
  plain,
  usedAssets,
  walk,
  type Folder,
  type Note,
  type Stored,
} from './model'
import { chooseFile, copy, download, item } from './ui'
import { pack, unpack } from './vault'

export function markdown(node: JSONContent, depth = 0): string {
  const content = node.content || []
  const inner = (sep = '') => content.map(child => markdown(child, depth)).join(sep)
  switch (node.type) {
    case 'doc':
      return inner('\n\n')
    case 'heading':
      return '#'.repeat(node.attrs?.level || 1) + ' ' + inner()
    case 'text': {
      let text = node.text || ''
      for (const mark of node.marks || []) {
        if (mark.type === 'bold') text = '**' + text + '**'
        if (mark.type === 'italic') text = '*' + text + '*'
        if (mark.type === 'strike') text = '~~' + text + '~~'
        if (mark.type === 'code') text = '`' + text + '`'
        if (mark.type === 'link') text = '[' + text + '](' + mark.attrs?.href + ')'
        if (mark.type === 'highlight') text = '<mark>' + text + '</mark>'
        if (mark.type === 'underline') text = '<u>' + text + '</u>'
      }
      return text
    }
    case 'hardBreak':
      return '  \n'
    case 'codeBlock':
      return '```\n' + inner() + '\n```'
    case 'blockquote':
      return inner('\n')
        .split('\n')
        .map(line => '> ' + line)
        .join('\n')
    case 'horizontalRule':
      return '---'
    case 'media':
      return (
        '[' +
        (node.attrs?.name || 'Вложение') +
        ']' +
        (node.attrs?.transcript ? '\n\n' + node.attrs.transcript : '')
      )
    case 'bulletList':
    case 'taskList':
    case 'orderedList':
      return content
        .map((item, i) => {
          const prefix =
            node.type === 'orderedList'
              ? (node.attrs?.start || 1) + i + '. '
              : node.type === 'taskList'
                ? '- [' + (item.attrs?.checked ? 'x' : ' ') + '] '
                : '- '
          return (
            '  '.repeat(depth) + prefix + (item.content || []).map(n => markdown(n, depth + 1)).join('\n')
          )
        })
        .join('\n')
    case 'table': {
      const rows = content.map(
        row =>
          '| ' +
          (row.content || [])
            .map(c => markdown(c).replaceAll('|', '\\|').replaceAll('\n', '<br>'))
            .join(' | ') +
          ' |',
      )
      rows.splice(1, 0, '| ' + '--- | '.repeat(content[0]?.content?.length || 1))
      return rows.join('\n')
    }
    default:
      return inner()
  }
}

export async function shareMenu(app: NotesApp, n: Note, anchor: Anchor) {
  await app.writer.flush()
  const note = app.book.notes.get(n.id)
  if (!note || note.locked) return
  const value = await app.book.read(n.id)
  if (!('doc' in value)) return
  const doc = value.doc,
    title = noteTitle(note),
    text = plain(doc),
    md = markdown(doc)
  const page = new URL(location.pathname, location.origin)
  page.searchParams.set('note', note.id)
  const print = async () => {
    if (app.active !== note.id) await app.open(note.id)
    await Promise.all([...app.writer.pane.querySelectorAll('img')].map(img => img.decode().catch(() => {})))
    window.print()
  }
  menu(
    anchor,
    [
      typeof navigator.share === 'function' &&
        item('Отправить копию', 'Send', async () => {
          const files: File[] = []
          walk(doc, node => {
            if (node.type === 'media' && value.assets[node.attrs?.id]) {
              const blob = value.assets[node.attrs?.id]
              files.push(new File([blob], node.attrs?.name || 'Вложение', { type: blob.type }))
            }
          })
          const payload: ShareData = { title, text }
          if (files.length && navigator.canShare?.({ files })) payload.files = files
          await navigator.share(payload)
        }),
      item('Скопировать текст', 'Copy', () => copy(text)),
      item('Ссылка на заметку', 'Link', () => copy(page.toString())),
      'line',
      item('Экспортировать как Markdown', 'FileDown', () => {
        download(new Blob([md], { type: 'text/markdown;charset=utf-8' }), title + '.md')
        if (Object.keys(value.assets).length)
          toast('В Markdown указаны названия вложений. Сами файлы входят в копию заметки.', undefined, 5000)
      }),
      item('Сохранить как текст', 'FileText', () =>
        download(new Blob([text], { type: 'text/plain;charset=utf-8' }), title + '.txt'),
      ),
      item('Заметка с вложениями', 'FileJson', () => backup(app, note.id)),
      item('Печать или PDF', 'Printer', print),
    ],
    'Поделиться',
  )
}

export async function backup(app: NotesApp, only?: string) {
  await app.writer.flush()
  const { notes, docs, folders } = await app.book.snapshot(only)
  const entries = []
  for (const [i, n] of notes.entries()) {
    const { id, title, folder, created, updated, deleted, pinned } = n
    entries.push({ id, title, folder, created, updated, deleted, pinned, data: await pack(docs[i]) })
  }
  const blob = new Blob(
    [JSON.stringify({ format: 'sloy-notes/1', folders: only ? [] : folders, entries })],
    { type: 'application/json' },
  )
  download(
    blob,
    only
      ? noteTitle(app.book.notes.get(only)!) + '.sloy.json'
      : 'Заметки-' + new Date().toISOString().slice(0, 10) + '.sloy.json',
  )
}

type BackupRow = {
  id: string
  title: string
  folder: string
  pinned: boolean
  created: number
  updated: number
  deleted: number | null
  data: Awaited<ReturnType<typeof pack>>
}
type Bundle = { format: string; folders: Folder[]; entries: BackupRow[] }
const validKey = (s: unknown): s is string =>
  typeof s === 'string' && /^[a-z0-9-]{1,96}$/i.test(s) && !['constructor', 'prototype'].includes(s)
function validStroke(stroke: {
  width: number
  mode: string
  color: string
  points: Array<{ x: number; y: number; p: number }>
}) {
  return (
    !!stroke &&
    Number.isFinite(stroke.width) &&
    stroke.width > 0 &&
    stroke.width <= 100 &&
    ['pen', 'pencil', 'marker', 'eraser', 'ruler'].includes(stroke.mode) &&
    /^#[0-9a-f]{6}$/i.test(stroke.color) &&
    Array.isArray(stroke.points) &&
    stroke.points.every(pt => pt && [pt.x, pt.y, pt.p].every(Number.isFinite))
  )
}
export async function restore(app: NotesApp, blob: Blob) {
  const bundle: Bundle = JSON.parse(await blob.text())
  if (bundle?.format !== 'sloy-notes/1' || !Array.isArray(bundle.entries) || !Array.isArray(bundle.folders))
    throw new Error('Неизвестный формат резервной копии')
  const date = (v: number) => Number.isSafeInteger(v) && Math.abs(v) <= 8640000000000000
  const ids = new Map<string, string>()
  for (const e of bundle.entries) {
    if (
      !e ||
      !validKey(e.id) ||
      ids.has(e.id) ||
      typeof e.title !== 'string' ||
      !e.data ||
      !date(e.created) ||
      !date(e.updated) ||
      (e.deleted != null && !date(e.deleted))
    ) {
      throw new Error('Некорректный список заметок')
    }
    ids.set(e.id, app.book.notes.has(e.id) || e.id.startsWith('demo-') ? keyId() : e.id)
  }
  const newFolders: Folder[] = []
  const remap = new Map<string, string>()
  let todo = [...bundle.folders]
  let order = Math.max(0, ...app.book.folders.map(f => f.order)) + 1
  while (todo.length) {
    const next: Folder[] = []
    for (const f of todo) {
      if (
        !f ||
        !validKey(f.id) ||
        typeof f.name !== 'string' ||
        !f.name.trim() ||
        remap.has(f.id) ||
        ['all', 'trash'].includes(f.id)
      )
        throw new Error('Некорректная папка')
      if (f.parent && !remap.has(f.parent)) {
        next.push(f)
        continue
      }
      const parent = f.parent ? remap.get(f.parent)! : null
      const siblings = [...app.book.folders, ...newFolders]
      const same = siblings.find(
        other => other.parent === parent && other.name === f.name && !!other.rule === !!f.rule,
      )
      const id = same?.id || (siblings.some(s => s.id === f.id) ? keyId() : f.id)
      remap.set(f.id, id)
      if (!same)
        newFolders.push({
          id,
          name: f.name.trim(),
          order: order++,
          parent,
          rule: f.rule ? { ...noRule(), ...f.rule } : null,
        })
    }
    if (next.length === todo.length) throw new Error('Некорректная вложенность папок')
    todo = next
  }
  for (const f of newFolders) if (f.rule?.folder) f.rule.folder = remap.get(f.rule.folder) || ''
  const entries: { note: Note; value: Stored }[] = []
  const schema = getSchema(baseExtensions())
  for (const row of bundle.entries) {
    const folder = remap.get(row.folder) || app.destination
    const note = blankNote(folder, row.created)
    Object.assign(note, {
      id: ids.get(row.id),
      pinned: !!row.pinned,
      deleted: row.deleted || null,
      updated: row.updated,
      title: row.title,
      revision: 1,
    })
    let value = await unpack(row.data)
    if ('cipher' in value) {
      note.locked = true
      entries.push({ note, value })
      continue
    }
    const { assets } = value
    if (
      value.doc?.type !== 'doc' ||
      (value.paper != null && !['grid', 'lined', 'dots', 'blank'].includes(value.paper))
    )
      throw new Error('Некорректный документ')
    walk(value.doc, node => {
      if (node.type === 'media') {
        const a = node.attrs
        if (
          !a ||
          !validKey(a.id) ||
          typeof a.name !== 'string' ||
          !(assets[a.id] instanceof Blob) ||
          !['image', 'video', 'drawing', 'scan', 'audio', 'file', 'pdf'].includes(a.kind) ||
          [a.description, a.transcript, a.indexText].some(t => t != null && typeof t !== 'string')
        ) {
          throw new Error('Повреждённое вложение')
        }
        // The flattened PNG remains usable if an older sketch format cannot
        // be edited as strokes.
        if (a.strokes != null && (!Array.isArray(a.strokes) || !a.strokes.every(validStroke)))
          a.strokes = null
      }
      if (
        node.attrs?.textAlign != null &&
        !['left', 'center', 'right', 'justify'].includes(node.attrs.textAlign)
      ) {
        node.attrs.textAlign = null
      }
      for (const mark of node.marks || []) {
        if (mark.type === 'link') {
          const href = String(mark.attrs?.href || '')
          if (!safeLink(href)) throw new Error('Недопустимая ссылка')
          const mapped = href.startsWith('#note-') ? ids.get(href.slice(6)) : null
          mark.attrs = { href: mapped ? '#note-' + mapped : href }
        }
        if (mark.type === 'highlight' && !/^#[a-f0-9]{6}$/i.test(mark.attrs?.color || ''))
          mark.attrs = { color: '#ffe893' }
      }
    })
    const model = schema.nodeFromJSON(value.doc)
    model.check()
    value = usedAssets({ ...value, doc: model.toJSON() })
    entries.push({ note: metadata(note, value, row.updated), value })
  }
  await app.book.importAll(newFolders, entries)
  return entries.length
}

async function formatted(text: string, isMarkdown: boolean) {
  const { default: purify } = await import('dompurify')
  const html = isMarkdown ? (await import('marked')).marked.parse(text, { async: false }) : text
  const body = purify.sanitize(html, {
    RETURN_DOM: true,
    ALLOWED_TAGS: [
      'p',
      'em',
      'strong',
      'a',
      'u',
      's',
      'i',
      'b',
      'br',
      'hr',
      'ul',
      'li',
      'ol',
      'h1',
      'h2',
      'h3',
      'blockquote',
      'pre',
      'code',
      'table',
      'tbody',
      'tr',
      'td',
      'th',
      'thead',
      'input',
      'del',
      'mark',
      'div',
    ],
    ALLOWED_ATTR: ['href', 'type', 'checked', 'start'],
    ALLOW_DATA_ATTR: false,
  })
  if (!body) throw new Error('Пустой документ')
  for (const input of body.querySelectorAll('input')) {
    const li = input.closest('li'),
      list = li?.parentElement
    if (input.type === 'checkbox' && list && li) {
      li.dataset.type = 'taskItem'
      li.dataset.checked = String(input.checked)
      list.dataset.type = 'taskList'
    }
    input.remove()
  }
  for (const link of body.querySelectorAll('a')) {
    if (!safeLink(link.getAttribute('href') || '')) link.removeAttribute('href')
  }
  return generateJSON(body.innerHTML, baseExtensions())
}

export async function importFiles(app: NotesApp) {
  try {
    await importSelection(app)
  } catch (error) {
    app.render()
    const reason =
      error instanceof SyntaxError
        ? 'Некорректный файл JSON'
        : error instanceof Error
          ? error.message
          : 'Проверьте формат файла'
    toast('Не удалось импортировать. ' + reason, undefined, 6500)
  }
}
async function importSelection(app: NotesApp) {
  const files = await chooseFile('.md,.markdown,.txt,.html,.htm,.json,text/plain,text/markdown', true)
  if (!files.length) return
  await app.writer.flush()
  let count = 0,
    last = ''
  for (const file of files) {
    if (file.name.toLowerCase().endsWith('.json')) {
      count += await restore(app, file)
      continue
    }
    const text = await file.text()
    const doc: JSONContent = /\.(md|markdown|html?)$/i.test(file.name)
      ? await formatted(text, /\.m(?:d|arkdown)$/i.test(file.name))
      : {
          type: 'doc',
          content: text
            .split(/\r?\n/)
            .map((line, i) => (i === 0 ? heading(line || file.name) : para(line))),
        }
    if (!plain(doc).trim()) doc.content?.unshift(heading(file.name))
    const note = await app.book.save(blankNote(app.destination), { doc, assets: {} })
    last = note.id
    count++
  }
  await app.scope('all')
  if (last) await app.open(last)
  toast('Импортировано заметок: ' + count)
}

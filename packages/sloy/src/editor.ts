import { modelJson } from './model-json.js'
import { button, h, keyId } from './dom.js'
import { menu, sheet, toast, type MenuItem, type Surface } from './surfaces.js'
import { attachmentMenu, mediaView, shareText, sketch } from './editor-media.js'
import { EditorPages, pageThreshold } from './editor-pages.js'
import { readSelection, renderText, setSelection } from './editor-selection.js'
import {
  block,
  cursor,
  empty,
  headingLevel,
  isText,
  join,
  linkURL,
  plain,
  replaceText,
  split,
  toggleMark,
  type BlockStyle,
  type DocumentBlock as Block,
  type DocumentView,
  type EditRange,
  type EditorCommand,
  type EditorFactory,
  type EditorOptions,
  type Mark,
} from './editor-model.js'
import type { FileWrite } from './record-db.js'

const marks: Record<Mark, string> = {
  bold: 'Жирный',
  italic: 'Курсив',
  underline: 'Подчёркнутый',
  strike: 'Зачёркнутый',
  highlight: 'Выделить цветом',
  link: 'Ссылка',
}
const formats: Partial<Record<BlockStyle, string>> = {
  title: 'Название',
  heading: 'Заголовок',
  subheading: 'Подзаголовок',
  paragraph: 'Текст',
  bullet: 'Маркированный список',
  number: 'Нумерованный список',
  checklist: 'Чек-лист',
  quote: 'Цитата',
  code: 'Моноширинный',
}
type HistoryEntry = {
  at: number
  before: Block[]
  after: Block[]
  from: EditRange
  to: EditRange
  time: number
  typing: boolean
}

/** This optional renderer is tree-shaken out of apps that do not use
 * documents. One controller owns a page's editing, selection and media. */
export function documentEditor(options: EditorOptions = {}): EditorFactory {
  return (root, send) => new Editor(root, send, options)
}

class Editor {
  private blocks: Block[] = []
  private source?: Block[]
  private collection = ''
  private content = h('div', {
    class: 'sl-document',
    role: 'textbox',
    contenteditable: 'true',
    'aria-multiline': 'true',
    spellcheck: 'true',
    autocapitalize: 'sentences',
  })
  private pages?: EditorPages
  private positions = new Map<string, number>()
  private selection = cursor(0)
  private pending = new Map<Mark, boolean>()
  private history: HistoryEntry[] = []
  private future: HistoryEntry[] = []
  private readOnly = false
  private emitting = false
  private composing = false
  private disposed = false
  private overlays = new Set<Surface>()
  private media = new Map<string, ReturnType<typeof mediaView>>()
  private cleanup = new AbortController()
  private before?: EditRange
  private revealFrame = 0

  constructor(
    root: HTMLElement,
    private send: (json: string) => void,
    private options: EditorOptions,
  ) {
    const content = this.content
    root.replaceChildren(content)
    content.onbeforeinput = e => this.beforeInput(e)
    content.oninput = e => this.input(e)
    content.addEventListener('compositionstart', () => {
      this.composing = true
    })
    content.addEventListener('compositionend', () => {
      this.composing = false
      queueMicrotask(() => {
        if (!this.disposed) this.nativeText()
      })
    })
    content.onkeydown = e => this.key(e)
    content.onpaste = e => {
      if (this.tableInput(e)) return
      e.preventDefault()
      const data = e.clipboardData
      if (data?.files.length) this.attach([...data.files])
      else if (data) this.paste(data.getData('text/plain'))
    }
    content.ondragover = e => {
      if (!this.tableInput(e)) e.preventDefault()
    }
    content.ondrop = e => {
      e.preventDefault()
      const data = e.dataTransfer
      if (data?.files.length) this.attach([...data.files])
      else if (data) this.paste(data.getData('text/plain'))
    }
    content.oncopy = e => this.copy(e, false)
    content.oncut = e => this.copy(e, true)
    content.onmousedown = e => {
      if ((e.target as Element).closest('button')) e.preventDefault()
    }
    content.onclick = e => {
      const el = e.target as Element
      if (!this.readOnly && el.closest('a') && !e.metaKey && !e.ctrlKey) e.preventDefault()
      if (!this.readOnly && el === content && !window.getSelection()?.toString()) {
        const last = this.blocks.length - 1
        if (isText(this.blocks[last])) this.caret(cursor(last, this.blocks[last].text.length))
      }
    }
    document.addEventListener(
      'selectionchange',
      () => {
        if (document.activeElement !== this.content || this.composing) return
        const range = readSelection(this.content, this.positions, this.blocks)
        if (!range) return
        if (
          this.selection.start.index !== range.start.index ||
          this.selection.start.offset !== range.start.offset
        )
          this.pending.clear()
        this.selection = range
      },
      { signal: this.cleanup.signal },
    )
  }

  update(view: DocumentView<unknown>) {
    if (this.content.getAttribute('aria-label') !== view.label)
      this.content.setAttribute('aria-label', view.label)
    const modeChanged = this.readOnly !== !!view.readOnly
    if (this.source === view.blocks && this.collection === view.collection && !modeChanged) return
    const fresh = !this.source || this.collection !== view.collection || modeChanged
    if (modeChanged) {
      this.readOnly = !!view.readOnly
      this.content.contentEditable = String(!this.readOnly)
      this.content.setAttribute('aria-readonly', String(this.readOnly))
    }
    this.source = view.blocks
    if (this.emitting && !fresh) return
    if (
      !fresh &&
      this.blocks.length === view.blocks.length &&
      this.blocks.every(
        (b, i) => b === view.blocks[i] || JSON.stringify(b) === JSON.stringify(view.blocks[i]),
      )
    )
      return
    if (!view.blocks.length || new Set(view.blocks.map(b => b.id)).size !== view.blocks.length)
      throw new Error('Invalid document')
    const focused = document.activeElement === this.content
    this.releaseMedia()
    this.history = []
    this.future = []
    this.pending.clear()
    this.collection = view.collection
    this.blocks = view.blocks.slice()
    this.render()
    this.selection = fresh ? cursor(0, view.blocks[0].text.length) : this.clamp(this.selection)
    if (focused && !fresh) this.caret(this.selection)
    if (fresh && view.autofocus && !this.readOnly)
      queueMicrotask(() => {
        if (!this.disposed && this.content.isConnected && !this.content.closest('[inert]'))
          this.caret(this.selection)
      })
  }
  private own = (overlay: Surface) => {
    this.overlays.add(overlay)
    overlay.el.addEventListener('close', () => this.overlays.delete(overlay), { once: true })
  }
  private releaseMedia() {
    for (const media of this.media.values()) media.dispose()
    this.media.clear()
  }
  dispose() {
    this.disposed = true
    this.pages?.dispose()
    this.cleanup.abort()
    cancelAnimationFrame(this.revealFrame)
    for (const overlay of this.overlays) overlay.close()
    this.overlays.clear()
    this.releaseMedia()
    this.source = undefined
    this.blocks = []
    this.history = []
    this.future = []
  }

  private index(id: string) {
    return this.positions.get(id) ?? -1
  }
  private clamp(range: EditRange): EditRange {
    const point = ({ index, offset }: EditRange['start']) => {
      index = Math.min(this.blocks.length - 1, Math.max(0, index))
      return { index, offset: Math.max(0, Math.min(this.blocks[index].text.length, offset)) }
    }
    return { start: point(range.start), end: point(range.end) }
  }
  private current() {
    const range = readSelection(this.content, this.positions, this.blocks)
    if (range) this.selection = this.clamp(range)
    return this.selection
  }
  private caret(range: EditRange, show = false) {
    this.selection = this.clamp(range)
    setSelection(this.content, this.selection, this.rowAt)
    if (show) {
      cancelAnimationFrame(this.revealFrame)
      this.revealFrame = requestAnimationFrame(() => {
        const row = this.rowAt(this.selection.end.index)
        if (row?.isConnected && document.activeElement === this.content)
          row.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      })
    }
  }
  private rowAt = (index: number) => this.pages?.at(index) ?? (this.content.children[index] as HTMLElement)
  private render() {
    this.pages?.dispose()
    this.pages = undefined
    if (this.blocks.length > pageThreshold) {
      this.positions.clear()
      this.blocks.forEach((block, i) => this.positions.set(block.id, i))
      this.pages = new EditorPages(
        this.content,
        this.blocks,
        b => this.row(b),
        id => {
          this.media.get(id)?.dispose()
          this.media.delete(id)
        },
        this.readOnly,
      )
      return
    }
    const nodes = document.createDocumentFragment()
    for (const b of this.blocks) nodes.append(this.row(b))
    this.content.replaceChildren(nodes)
    this.reindex()
  }
  private reindex() {
    this.positions.clear()
    let level = 5
    this.blocks.forEach((b, i) => {
      this.positions.set(b.id, i)
      const row = this.content.children[i] as HTMLElement
      const d = headingLevel(b.style)
      if (d <= level && d < 4) level = 5
      const hidden = level < 5
      if (row.hidden !== hidden) row.hidden = hidden
      if (!this.readOnly && !hidden && b.collapsed && d < 4) level = d
    })
  }
  private row(b: Block) {
    const row = h('div', { 'data-block': b.id, 'data-style': b.style, class: 'sl-block' })
    const level = headingLevel(b.style)
    if (b.style === 'checklist') {
      const toggle = button(
        b.text || 'Пункт списка',
        '',
        () => {
          const i = this.index(b.id)
          if (i < 0) return
          this.commit(i, 1, [{ ...this.blocks[i], checked: !this.blocks[i].checked }], this.current(), {
            focus: document.activeElement === this.content,
          })
        },
        'sl-check',
      )
      toggle.disabled = this.readOnly
      toggle.contentEditable = 'false'
      toggle.setAttribute('role', 'checkbox')
      toggle.setAttribute('aria-checked', String(!!b.checked))
      row.append(toggle)
    } else if (!this.readOnly && level < 4) {
      const fold = button(
        b.collapsed ? 'Развернуть раздел' : 'Свернуть раздел',
        '',
        () => {
          const i = this.index(b.id)
          if (i < 0) return
          this.commit(
            i,
            1,
            [{ ...this.blocks[i], collapsed: !this.blocks[i].collapsed }],
            cursor(i, this.blocks[i].text.length),
            { focus: document.activeElement === this.content },
          )
        },
        'sl-fold',
      )
      fold.contentEditable = 'false'
      fold.setAttribute('aria-expanded', String(!b.collapsed))
      row.append(fold)
    }
    if (b.file) {
      row.contentEditable = 'false'
      const file = b.file
      const media = mediaView(
        file,
        () => this.options.file?.(this.collection, file.id) ?? Promise.resolve(undefined),
        this.cleanup.signal,
      )
      this.media.set(b.id, media)
      row.append(media.card)
      if (!this.readOnly) row.append(this.objectMenu(b))
    } else if (b.cells) {
      row.contentEditable = 'false'
      const table = h('table', { 'aria-label': 'Таблица' })
      b.cells.forEach((cells, y) => {
        const tr = h('tr')
        cells.forEach((value, x) => {
          const field = h('input', {
            'aria-label': 'Строка ' + (y + 1) + ', столбец ' + (x + 1),
            type: 'text',
          })
          field.readOnly = this.readOnly
          field.value = value
          field.oninput = () => {
            const i = this.index(b.id)
            if (i < 0) return
            const data = this.blocks[i].cells!.slice()
            data[y] = data[y].slice()
            data[y][x] = field.value
            this.commit(i, 1, [{ ...this.blocks[i], cells: data }], cursor(i), {
              native: true,
              focus: false,
            })
          }
          tr.append(h('td', '', field))
        })
        table.append(tr)
      })
      row.append(h('div', 'sl-table-window', table))
      if (!this.readOnly) row.append(this.objectMenu(b))
    } else {
      const text = h('div', { 'data-text': '', dir: 'auto' })
      renderText(text, b)
      row.append(text)
    }
    return row
  }
  private objectMenu(b: Block) {
    const more = button(
      b.cells ? 'Изменить таблицу' : 'Действия с файлом',
      '•••',
      () => {
        const index = this.index(b.id)
        if (index < 0) return
        const current = this.blocks[index]
        const cells = current.cells
        const change = (cells: string[][]) =>
          this.commit(index, 1, [{ ...current, cells }], cursor(index), { focus: false })
        this.own(
          menu(more, [
            !!cells && {
              text: 'Добавить строку',
              action: () => change([...cells, cells[0].map(() => '')]),
            },
            !!cells && { text: 'Добавить столбец', action: () => change(cells.map(row => [...row, ''])) },
            !!cells &&
              cells.length > 1 && {
                text: 'Удалить последнюю строку',
                action: () => change(cells.slice(0, -1)),
              },
            !!cells &&
              cells[0].length > 1 && {
                text: 'Удалить последний столбец',
                action: () => change(cells.map(r => r.slice(0, -1))),
              },
            {
              text: 'Удалить',
              danger: true,
              action: () =>
                this.commit(
                  index,
                  1,
                  this.blocks.length === 1 ? [block()] : [],
                  cursor(Math.max(0, index - 1)),
                  { focus: false },
                ),
            },
          ]),
        )
      },
      'sl-object-action',
    )
    return more
  }

  private commit(
    at: number,
    remove: number,
    insert: Block[],
    to: EditRange,
    options: {
      native?: boolean
      typing?: boolean
      focus?: boolean
      history?: boolean
      files?: FileWrite[]
      from?: EditRange
      show?: boolean
    } = {},
  ) {
    if (this.disposed || this.readOnly) return
    const before = this.blocks.slice(at, at + remove)
    const time = Date.now()
    const payload = modelJson({ at, remove: before.map(b => b.id), insert, time })
    this.emitting = true
    try {
      if (options.files?.length && this.options.submit)
        this.options.submit(options.files, () => this.send(payload))
      else this.send(payload)
    } catch (error) {
      // A rejected delta must never strand an unacknowledged native edit.
      if (options.native) {
        this.releaseMedia()
        this.render()
        this.caret(this.selection)
      }
      throw error
    } finally {
      this.emitting = false
    }
    if (this.disposed) return
    const from = options.from ?? this.selection
    if (options.history !== false) {
      const previous = this.history.at(-1)
      if (
        options.typing &&
        previous?.typing &&
        previous.at === at &&
        time - previous.time < 650 &&
        empty(from) &&
        previous.to.end.offset === from.start.offset
      ) {
        previous.after = insert
        previous.time = time
        previous.to = to
      } else {
        this.history.push({ at, before, after: insert, from, to, time, typing: !!options.typing })
        if (this.history.length > 100) this.history.shift()
      }
      this.future = []
    }
    if (remove === 1 && insert.length === 1) this.blocks[at] = insert[0]
    else this.blocks.splice(at, remove, ...insert)
    if (!options.native && (this.pages || this.blocks.length > pageThreshold)) {
      if (
        this.pages &&
        remove === 1 &&
        insert.length === 1 &&
        before[0].id === insert[0].id &&
        before[0].style === insert[0].style &&
        before[0].collapsed === insert[0].collapsed
      ) {
        this.media.get(before[0].id)?.dispose()
        this.media.delete(before[0].id)
        this.pages.replace(at)
      } else if (this.pages?.splice(at, before, insert)) {
        for (const b of before) this.positions.delete(b.id)
        const end = remove === insert.length ? at + remove : this.blocks.length
        for (let i = at; i < end; i++) this.positions.set(this.blocks[i].id, i)
      } else {
        this.releaseMedia()
        this.render()
      }
    } else if (!options.native) {
      for (const b of before) {
        this.media.get(b.id)?.dispose()
        this.media.delete(b.id)
      }
      const end = this.content.children[at + remove] ?? null
      for (let i = 0; i < remove; i++) this.content.children[at]?.remove()
      const fragment = document.createDocumentFragment()
      for (const b of insert) fragment.append(this.row(b))
      this.content.insertBefore(fragment, end)
      if (
        remove !== insert.length ||
        insert.some(
          (b, i) =>
            b.id !== before[i].id ||
            b.collapsed !== before[i].collapsed ||
            headingLevel(b.style) !== headingLevel(before[i].style),
        )
      )
        this.reindex()
    }
    this.selection = this.clamp(to)
    if (!options.native && options.focus !== false) this.caret(this.selection, options.show)
  }
  private undo(redo = false) {
    const source = redo ? this.future : this.history,
      target = redo ? this.history : this.future
    const entry = source.at(-1)
    if (!entry) return
    this.pending.clear()
    if (redo)
      this.commit(entry.at, entry.before.length, entry.after, entry.to, { history: false, show: true })
    else this.commit(entry.at, entry.after.length, entry.before, entry.from, { history: false, show: true })
    source.pop()
    target.push(entry)
  }
  private tableInput(e: Event) {
    return e.target instanceof HTMLInputElement
  }
  private beforeInput(e: InputEvent) {
    if (this.tableInput(e) || this.composing || e.isComposing) return
    const range = this.current()
    this.before = range
    const { start, end } = range
    const row = this.blocks[start.index]
    const type = e.inputType
    if (type === 'historyUndo' || type === 'historyRedo') {
      e.preventDefault()
      this.undo(type === 'historyRedo')
    } else if (type === 'insertParagraph' || type === 'insertLineBreak') {
      e.preventDefault()
      this.enter(range)
    } else if (type.startsWith('format')) {
      e.preventDefault()
      const mark = type.slice(6).toLowerCase()
      if (mark in marks) this.mark(mark as Mark)
      else if (mark === 'strikethrough') this.mark('strike')
    } else if (type.startsWith('delete') || type.startsWith('insert')) {
      if (start.index !== end.index || !isText(row)) {
        e.preventDefault()
        this.paste(type.startsWith('insert') ? (e.data ?? '') : '', range)
      } else if (empty(range) && type === 'deleteContentBackward' && start.offset === 0) {
        e.preventDefault()
        if (!['title', 'paragraph'].includes(row.style)) this.style('paragraph')
        else if (start.index > 0) this.merge(start.index - 1)
      } else if (empty(range) && type === 'deleteContentForward' && end.offset === row.text.length) {
        e.preventDefault()
        if (end.index + 1 < this.blocks.length) this.merge(end.index)
      }
    }
  }
  private input(e: Event) {
    if (this.tableInput(e) || this.composing || (e as InputEvent).isComposing) return
    this.nativeText()
  }
  private nativeText() {
    // Input methods can deliver multiple composition updates before a
    // committed string. Do not re-render the paragraph during that interval.
    const range = readSelection(this.content, this.positions, this.blocks)
    const old = this.before ?? this.selection
    this.before = undefined
    const index = range?.start.index ?? old.start.index
    const b = this.blocks[index]
    const row = b && this.rowAt(index)
    const el = row?.querySelector<HTMLElement>('[data-text]')
    if (
      !el ||
      !b ||
      row.getAttribute('data-block') !== b.id ||
      (!this.pages && this.content.children.length !== this.blocks.length) ||
      !row.isConnected
    ) {
      if (!this.content.querySelector('[data-block]')) {
        // Some native replacements (autofill, Select All then type) replace
        // the whole editing root rather than the text node of one block.
        const text = this.content.textContent ?? ''
        this.content.replaceChildren()
        const inserted = text
          .split(/\r?\n/)
          .map((t, i) =>
            block(i === 0 ? (this.blocks[0].style === 'title' ? 'title' : 'paragraph') : 'paragraph', t),
          )
        this.commit(
          0,
          this.blocks.length,
          inserted,
          cursor(inserted.length - 1, inserted.at(-1)!.text.length),
        )
      } else {
        this.releaseMedia()
        this.render()
        this.caret(old)
      }
      return
    }
    const text = el.textContent ?? ''
    if (text === b.text) return
    const next = replaceText(b, text, this.pending)
    const selection = range ?? cursor(index, text.length)
    this.commit(index, 1, [next], selection, { native: true, typing: true, from: old })
    if (this.pending.size || b.spans?.length || !text || (el.children.length && text)) {
      renderText(el, next)
      this.caret(selection)
    }
    const check = row.querySelector('.sl-check')
    if (check) check.setAttribute('aria-label', text || 'Пункт списка')
  }
  private key(e: KeyboardEvent) {
    if (this.tableInput(e) || this.composing || e.isComposing) return
    const cmd = e.metaKey || e.ctrlKey
    if (cmd && !e.altKey) {
      const op = (
        {
          KeyB: 'bold',
          KeyI: 'italic',
          KeyU: 'underline',
          KeyZ: e.shiftKey ? 'redo' : 'undo',
          KeyY: 'redo',
          KeyF: 'find',
          KeyK: 'link',
        } as Record<string, EditorCommand>
      )[e.code]
      if (op) {
        e.preventDefault()
        this.command(op)
      }
      return
    }
    const r = this.current()
    if (e.key === 'Enter') {
      e.preventDefault()
      this.enter(r)
    } else if (e.key === 'Backspace' || e.key === 'Delete') {
      if (r.start.index !== r.end.index) {
        e.preventDefault()
        this.paste('', r)
      } else if (empty(r) && e.key === 'Backspace' && r.start.offset === 0) {
        e.preventDefault()
        if (!['title', 'paragraph'].includes(this.blocks[r.start.index].style)) this.style('paragraph')
        else if (r.start.index > 0) this.merge(r.start.index - 1)
      } else if (empty(r) && e.key === 'Delete' && r.end.offset === this.blocks[r.end.index].text.length) {
        e.preventDefault()
        if (r.end.index + 1 < this.blocks.length) this.merge(r.end.index)
      }
    }
  }
  private merge(index: number) {
    const a = this.blocks[index],
      b = this.blocks[index + 1]
    const combined = isText(a) ? (isText(b) ? join(a, b) : a) : isText(b) ? b : block()
    this.commit(index, 2, [combined], cursor(index, a.text.length), { show: true })
  }
  private fragments(range: EditRange) {
    const { start, end } = range
    const a = this.blocks[start.index],
      b = this.blocks[end.index]
    const left = isText(a) ? split(a, start.offset, start.offset)[0] : block()
    const right = isText(b) ? split(b, end.offset, end.offset)[1] : block()
    return { left, right, count: end.index - start.index + 1 }
  }
  private enter(range: EditRange) {
    const { left, right, count } = this.fragments(range)
    const i = range.start.index
    if (
      !left.text &&
      !right.text &&
      empty(range) &&
      ['checklist', 'bullet', 'number', 'quote'].includes(left.style)
    ) {
      this.style('paragraph')
      return
    }
    this.pending.clear()
    this.commit(i, count, [left, right], cursor(i + 1), { show: true })
  }
  private paste(text: string, range = this.current()) {
    const { left, right, count } = this.fragments(range)
    const i = range.start.index
    const lines = text.replace(/\r\n?/g, '\n').split('\n')
    let head = left
    if (lines[0]) head = join(left, block(left.style, lines[0]))
    const items = [head, ...lines.slice(1).map(t => block(right.style, t))]
    const n = items.length - 1,
      offset = items[n].text.length
    if (right.text) items[n] = join(items[n], right)
    this.pending.clear()
    this.commit(i, count, items, cursor(i + n, offset), { show: true })
  }
  private copy(e: ClipboardEvent, cut: boolean) {
    if (this.tableInput(e) || !e.clipboardData) return
    const range = this.current()
    if (empty(range)) return
    e.preventDefault()
    const { start, end } = range
    const text = this.blocks
      .slice(start.index, end.index + 1)
      .map((b, i) => {
        if (!isText(b)) return plain(b)
        return b.text.slice(
          i === 0 ? start.offset : 0,
          i + start.index === end.index ? end.offset : undefined,
        )
      })
      .join('\n')
    e.clipboardData.setData('text/plain', text)
    if (cut) this.paste('', range)
  }

  private style(style: BlockStyle) {
    const range = this.current()
    const { start, end } = range
    const previous = this.blocks.slice(start.index, end.index + 1)
    const revert = previous.every(b => b.style === style)
    const insert = previous.map(b =>
      isText(b)
        ? { ...b, style: revert ? ('paragraph' as const) : style, checked: false, collapsed: false }
        : b,
    )
    this.commit(start.index, previous.length, insert, range)
  }
  private marked(mark: Mark, range = this.current()) {
    const { start, end } = range
    if (empty(range) && this.pending.has(mark)) return this.pending.get(mark)!
    return !!this.blocks[start.index].spans?.some(
      s =>
        s.mark === mark &&
        s.start <= start.offset &&
        s.end >= (start.index === end.index ? end.offset : this.blocks[start.index].text.length),
    )
  }
  private mark(mark: Mark, range = this.current(), url?: string) {
    const turnOn = !this.marked(mark, range) || !!url
    if (mark === 'link' && turnOn && !url) {
      const value = h('input', {
        class: 'sl-field',
        type: 'url',
        placeholder: 'https://',
        'aria-label': 'Адрес ссылки',
        autofocus: true,
      })
      this.own(
        sheet('Ссылка', [value], {
          owner: this.content,
          label: 'Вставить',
          submit: () => {
            const href = linkURL(value.value)
            if (!href) throw new Error('Введите адрес сайта, почты или телефона')
            if (empty(range)) {
              this.paste(href, range)
              const to = { ...range.start, offset: range.start.offset + href.length }
              this.mark('link', { start: range.start, end: to }, href)
            } else this.mark('link', range, href)
          },
        }),
      )
      return
    }
    if (empty(range)) {
      if (mark === 'link') {
        const s = this.blocks[range.start.index].spans?.find(
          s => s.mark === mark && s.start <= range.start.offset && s.end >= range.start.offset,
        )
        if (s)
          this.mark('link', {
            start: { ...range.start, offset: s.start },
            end: { ...range.end, offset: s.end },
          })
      } else {
        this.pending.set(mark, turnOn)
        this.caret(range)
      }
      return
    }
    const { start, end } = range
    const old = this.blocks.slice(start.index, end.index + 1)
    const insert = old.map((b, i) =>
      toggleMark(
        b,
        i ? 0 : start.offset,
        i + start.index === end.index ? end.offset : b.text.length,
        mark,
        turnOn,
        url,
      ),
    )
    this.commit(start.index, old.length, insert, range)
  }
  private format(anchor: HTMLButtonElement) {
    const range = this.current()
    const items: MenuItem[] = Object.entries(marks).map(([mark, text]) => ({
      text,
      selected: this.marked(mark as Mark, range),
      action: () => this.mark(mark as Mark, range),
    }))
    const styles: MenuItem[] = Object.entries(formats).map(([style, text]) => ({
      text,
      selected: this.blocks[range.start.index].style === style,
      action: () => this.style(style as BlockStyle),
    }))
    this.own(
      menu(
        anchor,
        [...items, 'line', ...styles, 'line', { text: 'Таблица', action: () => this.table() }],
        'Формат',
      ),
    )
  }
  private insert(items: Block[], files?: FileWrite[]) {
    if (this.disposed || !items.length) return
    const range = this.current()
    if (!isText(this.blocks[range.start.index]) || !isText(this.blocks[range.end.index])) {
      // WebKit leaves a collapsed selection on a table after cell editing.
      // Adding media at such a caret must never replace the selected object.
      const index = range.end.index + 1
      const hasNext = this.blocks[index] && isText(this.blocks[index])
      const next = hasNext ? items : [...items, block()]
      this.commit(index, 0, next, cursor(index + items.length), { show: true, files })
      return
    }
    const { left, right, count } = this.fragments(range)
    const keepLeft = !!left.text || left.style === 'title'
    const next = [...(keepLeft ? [left] : []), ...items, right]
    const index = range.start.index
    this.commit(index, count, next, cursor(index + next.length - 1), { show: true, files })
  }
  private table() {
    const table = {
      ...block('table'),
      cells: [
        ['', ''],
        ['', ''],
      ],
    }
    this.insert([table])
    const index = this.index(table.id)
    this.rowAt(index)?.querySelector('input')?.focus()
  }
  private attach = (files: File[]) => {
    if (this.disposed || !files.length) return
    if (!this.options.submit) {
      toast('Для вложений подключите хранилище', undefined, undefined, this.cleanup.signal)
      return
    }
    const data: FileWrite[] = []
    const items = files.map(file => {
      const id = keyId()
      data.push({ collection: this.collection, id, data: file })
      return {
        ...block('attachment'),
        file: { id, name: file.name || 'Вложение', mime: file.type, size: file.size },
      }
    })
    this.insert(items, data)
  }
  private find() {
    const input = h('input', {
      class: 'sl-field',
      type: 'search',
      autofocus: true,
      'aria-label': 'Искать в документе',
      placeholder: 'Текст',
    })
    const count = h('span', { role: 'status' })
    let matches: EditRange[] = []
    input.oninput = () => {
      const needle = input.value.toLocaleLowerCase()
      matches = []
      if (needle)
        this.blocks.forEach((b, index) => {
          const text = b.text.toLocaleLowerCase()
          for (
            let offset = text.indexOf(needle);
            offset >= 0;
            offset = text.indexOf(needle, offset + needle.length)
          ) {
            matches.push({ start: { index, offset }, end: { index, offset: offset + needle.length } })
          }
        })
      count.textContent = needle ? 'Совпадений · ' + matches.length : ''
      modal.ok.disabled = !matches.length
    }
    const modal = sheet('Найти', [input, count], {
      owner: this.content,
      label: 'Перейти',
      submit: () => {
        if (!matches.length) return false
        const { index, offset } = this.selection.end
        const found =
          matches.find(
            r => r.start.index > index || (r.start.index === index && r.start.offset >= offset),
          ) ?? matches[0]
        requestAnimationFrame(() => {
          if (!this.disposed) this.caret(found, true)
        })
        return true
      },
    })
    modal.ok.disabled = true
    this.own(modal)
  }
  command(command: EditorCommand, anchor?: HTMLButtonElement) {
    if (this.disposed || (this.readOnly && !['share', 'find', 'done'].includes(command))) return
    this.current()
    if (Object.hasOwn(marks, command)) return this.mark(command as Mark)
    if (Object.hasOwn(formats, command)) return this.style(command as BlockStyle)
    switch (command) {
      case 'format':
        if (anchor) this.format(anchor)
        break
      case 'undo':
        this.undo()
        break
      case 'redo':
        this.undo(true)
        break
      case 'table':
        this.table()
        break
      case 'attach':
        if (anchor) this.own(attachmentMenu(anchor, this.attach, this.own))
        break
      case 'draw':
        this.own(sketch(this.attach, this.content))
        break
      case 'find':
        this.find()
        break
      case 'share': {
        const dialog = shareText(
          this.blocks[0].text.trim() || 'Документ',
          this.blocks.map(plain).join('\n'),
          this.content,
          this.cleanup.signal,
        )
        if (dialog) this.own(dialog)
        break
      }
      case 'done':
        ;(document.activeElement as HTMLElement | null)?.blur()
        break
    }
  }
}

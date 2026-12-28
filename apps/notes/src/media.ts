import {
  button,
  confirmAction,
  confirmDiscard,
  contextActions,
  h,
  keyId,
  menu,
  sheet,
  toolSurface,
  toast,
  type Anchor,
} from '@sloy/ui'
import type { Node as PNode } from '@tiptap/pm/model'
import { closeHistory } from '@tiptap/pm/history'
import type { Command, JSONContent } from '@tiptap/core'
import { mediaNode, para } from './model'
import type { Writer } from './writer'
import { chooseFile, download, icon, item, tool } from './ui'
import { linkDialog } from './format'

export const safeImage = (s: string) => /^image\/(png|jpeg|webp|gif|avif|bmp|heic|heif)$/i.test(s)
const type = (file: File) =>
  safeImage(file.type)
    ? 'image'
    : file.type.startsWith('video/')
      ? 'video'
      : file.type.startsWith('audio/')
        ? 'audio'
        : file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')
          ? 'pdf'
          : 'file'
export function duration(seconds: number) {
  if (!Number.isFinite(seconds)) return ''
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')
}
export function blobSize(bytes: number) {
  return bytes < 1048576
    ? Math.max(1, Math.round(bytes / 1024)) + ' КБ'
    : (bytes / 1048576).toFixed(1) + ' МБ'
}
// An import is one undo step. Removing a file right afterwards must not
// undo the import or the text typed immediately before it.
const attachmentEdit: Command = ({ tr }) => {
  closeHistory(tr)
  return true
}

function place(writer: Writer, nodes: JSONContent[]) {
  if (!nodes.length || !writer.editable) return
  const ed = writer.editor!
  const { $from } = ed.state.selection
  const replace = $from.depth === 1 && !$from.parent.textContent && $from.parent.type.name === 'paragraph'
  const pos = replace
    ? { from: $from.before(), to: $from.after() }
    : $from.depth
      ? $from.after(1)
      : $from.pos
  return ed
    .chain()
    .focus()
    .command(attachmentEdit)
    .insertContentAt(pos, [...nodes, para('')])
    .run()
}

export async function attachFiles(writer: Writer, files: File[]) {
  const ed = writer.editor
  if (!ed || !writer.editable || !files.length) return
  const documents: { id: string; file: File }[] = []
  const nodes = files.map(file => {
    const id = keyId(),
      kind = type(file)
    const mime = kind === 'pdf' ? 'application/pdf' : file.type
    writer.data.assets[id] = mime === file.type ? file : file.slice(0, file.size, mime)
    if (kind === 'pdf' && file.size <= 24 * 1024 * 1024) documents.push({ id, file })
    return mediaNode(id, file.name || 'Вложение', kind, { mime, size: file.size })
  })
  if (!place(writer, nodes)) throw new Error('Не удалось вставить файлы в заметку')
  await writer.flush()
  // Persist the file first. Local text extraction is optional. A password-
  // protected, damaged or large PDF must still be available for download.
  for (const { file, id } of documents) {
    if (ed !== writer.editor || !writer.editable) break
    try {
      const { pdfText } = await import('./recognition')
      const indexText = (await pdfText(file)).trim()
      if (!indexText || ed !== writer.editor || !writer.editable) continue
      const tr = ed.state.tr.setMeta('addToHistory', false)
      ed.state.doc.descendants((node, pos) => {
        if (node.type.name === 'media' && node.attrs.id === id)
          tr.setNodeMarkup(pos, undefined, { ...node.attrs, indexText })
      })
      if (tr.docChanged) ed.view.dispatch(tr)
    } catch {
      toast('PDF сохранён. Текст документа не удалось прочитать.')
    }
  }
}
/** A capture sheet owns one insertion even through a quota error and retry.
 * A retry replaces the pending node, keeping the original undo boundary. */
export function mediaDraft(writer: Writer, initial?: { node: PNode; pos: number }) {
  const editor = writer.editor
  let pending: string | undefined
  return async (file: Blob, kind: string, name: string, extra: Record<string, unknown> = {}) => {
    if (!editor || writer.editor !== editor || !writer.editable) throw new Error('Эта заметка уже закрыта')
    const view = editor.view
    let pos = initial?.pos
    if (pending) {
      pos = undefined
      view.state.doc.descendants((node, position) => {
        if (node.type.name === 'media' && node.attrs.id === pending) pos = position
      })
      if (pos === undefined) throw new Error('Вложение уже удалено')
    } else if (initial && view.state.doc.nodeAt(initial.pos)?.attrs.id !== initial.node.attrs.id) {
      throw new Error('Вложение уже изменено. Откройте его заново.')
    }
    const id = keyId()
    const node = mediaNode(id, name, kind, { mime: file.type, size: file.size, ...extra })
    writer.data.assets[id] = file
    if (pos != null) {
      const tr = view.state.tr.setNodeMarkup(pos, undefined, node.attrs)
      if (pending) tr.setMeta('addToHistory', false)
      view.dispatch(tr)
    } else if (!place(writer, [node])) {
      delete writer.data.assets[id]
      throw new Error('Не удалось вставить вложение в заметку')
    }
    if (pending) delete writer.data.assets[pending]
    pending = id
    await writer.flush()
  }
}

export async function sketch(writer: Writer, start?: { file: Blob; node: PNode; pos: number }) {
  const ed = writer.editor
  const { draw } = await import('./sketch')
  if (writer.editor === ed) await draw(writer, start)
}

export function attachments(writer: Writer, anchor: Anchor) {
  const editor = writer.editor
  async function files(accept: string, capture = false) {
    const selection = await chooseFile(accept, !capture, capture ? 'environment' : undefined)
    if (selection.length && editor === writer.editor) await attachFiles(writer, selection)
  }
  menu(
    anchor,
    [
      item('Фото или видео', 'Image', () => files('image/*,video/*')),
      item('Снять фото', 'Camera', () => files('image/*', true)),
      item('Сканировать текст', 'ScanText', async () => {
        const [file] = await chooseFile('image/*', false, 'environment')
        if (!file || !editor || writer.editor !== editor) return
        const { recognize } = await import('./recognition')
        if (writer.editor !== editor) return
        const text = await recognize(file)
        if (!text || writer.editor !== editor || !writer.editable) return
        // Insert plain text, never interpret OCR output as HTML or commands.
        const lines = text.split(/\r?\n/).map(para)
        editor.chain().focus().insertContent(lines).run()
        await writer.flush()
      }),
      item('Сканировать документы', 'FileScan', async () => {
        const selection = await chooseFile('image/*', true, 'environment')
        if (!selection.length || editor !== writer.editor) return
        const { scan } = await import('./scan')
        if (writer.editable && editor === writer.editor) await scan(writer, selection)
      }),
      item('Выбрать файл', 'File', () => files('*/*')),
      item('Записать аудио', 'Mic', async () => {
        if (!window.isSecureContext) {
          toast(
            'Для записи с микрофона нужен HTTPS. Аудиофайл можно добавить через «Выбрать файл».',
            undefined,
            5100,
          )
          return
        }
        const { record } = await import('./record')
        if (editor === writer.editor) record(writer)
      }),
      item('Рисунок', 'PenTool', () => sketch(writer)),
      'line',
      item('Добавить ссылку', 'Link', () => linkDialog(writer)),
    ],
    'Вставить',
  )
}

function viewFile(file: Blob, name: string) {
  if (!safeImage(file.type) && file.type !== 'application/pdf') {
    download(file, name)
    return
  }
  const url = URL.createObjectURL(file)
  const modal = toolSurface(name, { cls: 'media-preview', onClose: () => URL.revokeObjectURL(url) })
  const viewer = safeImage(file.type)
    ? h('img', { src: url, alt: name })
    : h('iframe', { src: url, title: name })
  modal.show(
    [
      { button: tool('Закрыть', 'X', modal.close), placement: 'navigation' },
      { button: tool('Скачать', 'Download', () => download(file, name)), placement: 'bottom' },
    ],
    h('strong', 'ellipsis', name),
    viewer,
  )
}

export function makeMedia(writer: Writer, node: PNode, getPos: () => number | undefined) {
  const { id, kind, name, wide, transcript, description } = node.attrs
  const file = writer.data.assets[id]
  const dom = h('figure', {
    class: 'media' + (wide ? ' wide' : ''),
    'data-kind': kind,
    contenteditable: 'false',
  })
  if (!(file instanceof Blob)) {
    dom.append(h('span', 'tip', 'Вложение недоступно'))
    return { dom }
  }
  const url = URL.createObjectURL(file)
  let destroyed = false
  const editPicture = () => {
    const pos = getPos()
    if (pos != null && writer.editable) void sketch(writer, { file, node, pos })
  }
  const patch = (attrs: Record<string, unknown>) => {
    const view = writer.editor?.view,
      p = getPos()
    if (!destroyed && view && p != null && writer.editable && view.state.doc.nodeAt(p)?.attrs.id === id)
      view.dispatch(view.state.tr.setNodeMarkup(p, undefined, { ...node.attrs, ...attrs }))
  }
  const open = () => (kind === 'drawing' && !writer.readonly ? editPicture() : viewFile(file, name))
  if (safeImage(file.type)) {
    const img = h('img', { src: url, alt: name, draggable: false })
    img.onerror = () => {
      img.replaceWith(h('span', 'file-alt', icon('File'), name))
    }
    dom.append(button(name, img, open, 'photo'))
  } else if (kind === 'audio') {
    const audio = h('audio', { controls: true, preload: 'metadata', src: url, 'aria-label': name })
    dom.append(
      h(
        'div',
        'voice',
        h(
          'div',
          'voice-caption',
          icon('AudioLines', 23),
          h('strong', 'ellipsis', name),
          h('small', '', duration(node.attrs.duration || 0)),
        ),
        audio,
        transcript && h('p', 'transcript', transcript),
      ),
    )
  } else if (kind === 'video') {
    dom.append(
      h('video', { playsinline: true, controls: true, preload: 'metadata', src: url, 'aria-label': name }),
    )
  } else {
    dom.append(
      button(
        name,
        h(
          'span',
          'file-row',
          icon('FileText', 32),
          h('span', 'file-detail', h('span', 'ellipsis', name), h('small', '', blobSize(file.size))),
          icon(kind === 'pdf' ? 'Eye' : 'Download', 18),
        ),
        open,
        'file',
      ),
    )
  }
  if (description) dom.append(h('figcaption', 'media-caption', description))
  const actions = (anchor: Anchor) =>
    menu(
      anchor,
      [
        safeImage(file.type) && item('Посмотреть', 'Maximize2', () => viewFile(file, name)),
        !writer.readonly && safeImage(file.type) && item('Разметка', 'PenTool', editPicture),
        !writer.readonly &&
          safeImage(file.type) &&
          item(wide ? 'Исходные пропорции' : 'Панорама', wide ? 'Minimize2' : 'Maximize2', () =>
            patch({ wide: !wide }),
          ),
        !writer.readonly &&
          safeImage(file.type) &&
          item('Распознать текст', 'ScanText', async () => {
            const { recognize } = await import('./recognition')
            const text = await recognize(file)
            if (text) patch({ description: text })
          }),
        !writer.readonly &&
          kind === 'audio' &&
          item('Расшифровка', 'Captions', () => {
            const text = h(
              'textarea',
              { class: 'field', rows: '6', placeholder: 'Расшифровка аудиозаписи' },
              transcript || '',
            )
            sheet('Расшифровка', [text], {
              beforeDismiss: (_reason, signal) =>
                text.value === (transcript || '') || confirmDiscard('Вы изменили расшифровку.', signal),
              submit: () => patch({ transcript: text.value }),
            })
          }),
        !writer.readonly &&
          !!(transcript || description) &&
          item('Вставить текст', 'TextCursorInput', () => {
            const p = getPos()
            if (p != null)
              writer
                .editor!.chain()
                .focus()
                .insertContentAt(p + node.nodeSize, para(transcript || description))
                .run()
          }),
        item('Сохранить файл', 'Download', () => download(file, name)),
        !writer.readonly &&
          item(
            'Удалить вложение',
            'Trash2',
            async () => {
              if (!(await confirmAction('Удалить вложение?', String(name), 'Удалить'))) return
              const p = getPos()
              if (p != null)
                writer.editor
                  ?.chain()
                  .focus()
                  .command(attachmentEdit)
                  .deleteRange({ from: p, to: p + node.nodeSize })
                  .run()
            },
            { danger: true },
          ),
      ],
      'Действия с вложением',
    )
  dom.append(tool('Действия с вложением', 'Ellipsis', b => actions(b), 'media-options', 18))
  const dispose = contextActions(dom, actions)
  return {
    dom,
    destroy: () => {
      destroyed = true
      dispose()
      URL.revokeObjectURL(url)
    },
  }
}

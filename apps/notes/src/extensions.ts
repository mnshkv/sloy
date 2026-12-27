import { Extension, Node as TNode, type Editor } from '@tiptap/core'
import { StarterKit } from '@tiptap/starter-kit'
import { Highlight } from '@tiptap/extension-highlight'
import { TextAlign } from '@tiptap/extension-text-align'
import { TaskList } from '@tiptap/extension-task-list'
import { TaskItem } from '@tiptap/extension-task-item'
import { TableKit } from '@tiptap/extension-table'
import { Placeholder } from '@tiptap/extension-placeholder'
import { Plugin, PluginKey, TextSelection, type Transaction } from '@tiptap/pm/state'
import { closeHistory } from '@tiptap/pm/history'
import { ReplaceStep } from '@tiptap/pm/transform'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { type Node as PNode } from '@tiptap/pm/model'
import { button, h } from '@sloy/ui'
import { icon } from './ui'

export type MediaView = (
  node: PNode,
  position: () => number | undefined,
) => { dom: HTMLElement; destroy?: () => void }
type Options = {
  media?: MediaView
  tag?: (tag: string) => void
  equation?: (lines: string[]) => (number | null)[]
  moveChecked?: () => boolean
  link?: () => void
}
export const mediaAttributes = [
  'id',
  'name',
  'kind',
  'mime',
  'wide',
  'transcript',
  'description',
  'indexText',
  'size',
  'duration',
  'strokes',
  'paper',
]
export const tagsRx = /(?:^|[\s([{,;:])#([\p{L}\p{N}_-]+)/gu
const equationFormat = new Intl.NumberFormat('ru', { maximumSignificantDigits: 12 })

/** ProseMirror counts offsets in UTF-16 code units. A run of bold or italic
 * text needn't break a tag. Link and inline code marks keep their own action. */
function tagDecorations(block: PNode, start: number, result: Decoration[]) {
  if (block.type.name === 'codeBlock') return
  let text = ''
  block.forEach(child => {
    if (child.marks.some(mark => mark.type.name === 'code' || mark.type.name === 'link')) {
      text += '\uFFFC'.repeat(child.nodeSize)
    } else text += child.text ?? '\n'
  })
  if (!text.includes('#')) return
  for (const match of text.matchAll(tagsRx)) {
    const from = start + match.index + match[0].indexOf('#')
    result.push(
      Decoration.inline(
        from,
        from + match[1].length + 1,
        { class: 'note-tag', 'data-tag': match[1].toLowerCase() },
        { noteTag: true },
      ),
    )
  }
}
/** Normal typing changes one paragraph. Map existing decorations and only
 * rescan that paragraph. Structure, equations with dependencies and active
 * search results still go through the full document projection. */
function typedParagraph(tr: Transaction, old: DecorationSet) {
  const step = tr.steps[0]
  if (
    tr.steps.length !== 1 ||
    !(step instanceof ReplaceStep) ||
    step.slice.openStart ||
    step.slice.openEnd ||
    tr.doc.childCount !== tr.before.childCount
  )
    return
  const from = tr.before.resolve(step.from)
  if (
    from.depth !== 1 ||
    from.parent.type.name !== 'paragraph' ||
    !from.sameParent(tr.before.resolve(step.to))
  )
    return
  const block = tr.doc.child(from.index(0))
  if (
    !block.sameMarkup(from.parent) ||
    block.textContent.includes('=') ||
    from.parent.textContent.includes('=')
  )
    return
  const mapped = old.map(tr.mapping, tr.doc)
  const start = from.start()
  const remove = mapped.find(start, start + block.content.size, spec => !!spec.noteTag)
  const tags: Decoration[] = []
  tagDecorations(block, start, tags)
  return mapped.remove(remove).add(tr.doc, tags)
}
export function safeLink(href: string) {
  return /^(https?:\/\/|mailto:|tel:|#note-[a-z0-9-]+$)/i.test(href)
}
// Sort just the affected list, including a nested one. Keeping the attribute
// change and the reorder in one transaction makes the original order undoable.
// A bare replaceWith would move the caret to the first block after the list.
function moveCompleted(tr: Transaction, position: number) {
  const itemPos = tr.doc.resolve(position)
  const list = itemPos.parent
  if (list.type.name !== 'taskList') return
  const from = itemPos.start()
  const items: { node: PNode; start: number }[] = []
  list.forEach((node, offset) => items.push({ node, start: from + offset }))
  items.sort((a, b) => Number(a.node.attrs.checked) - Number(b.node.attrs.checked))
  if (items.every((item, i) => list.child(i) === item.node)) return

  const selection = tr.selection
  const map = (pos: number) => {
    let next = from
    for (const item of items) {
      if (pos > item.start && pos < item.start + item.node.nodeSize) return next + (pos - item.start)
      next += item.node.nodeSize
    }
    return pos
  }
  tr.replaceWith(
    from,
    itemPos.end(),
    items.map(item => item.node),
  )
  if (selection instanceof TextSelection) {
    tr.setSelection(TextSelection.create(tr.doc, map(selection.anchor), map(selection.head)))
  }
}

// A checkbox is a control in its own right. The stock TaskItem node view
// calls editor.focus() when it changes, which summons the iOS keyboard even
// while reading. Keep the native input (including Space and VoiceOver), but
// only change the attribute, without touching the selection or scrolling.
const checklistItem = (moveChecked: Options['moveChecked']) =>
  TaskItem.extend({
    addNodeView() {
      return ({ editor, node, getPos }) => {
        const box = h('input', { type: 'checkbox' })
        const label = h('label', { contenteditable: 'false' }, box)
        const contentDOM = h('div')
        const dom = h('li', { 'data-type': this.name }, label, contentDOM)
        const sync = (item: PNode) => {
          if (item.type !== node.type) return false
          box.checked = Boolean(item.attrs.checked)
          box.disabled = !editor.isEditable
          dom.dataset.checked = String(box.checked)
          box.setAttribute('aria-label', 'Выполнено: ' + (item.firstChild?.textContent || 'пункт'))
          return true
        }
        sync(node)
        // Prevent focus transfer on a tap, not keyboard navigation or scrolling.
        label.addEventListener('mousedown', e => e.preventDefault())
        box.addEventListener('change', () => {
          const pos = getPos()
          if (pos == null || editor.isDestroyed) return
          const { state } = editor.view
          const item = state.doc.nodeAt(pos)
          if (item?.type !== node.type) return
          if (!editor.isEditable) {
            sync(item)
            return
          }
          const tr = closeHistory(state.tr.setNodeAttribute(pos, 'checked', box.checked))
          if (moveChecked?.()) moveCompleted(tr, pos)
          editor.view.dispatch(tr)
        })
        return {
          dom,
          contentDOM,
          update: sync,
          stopEvent: event => event.target instanceof Node && label.contains(event.target),
          ignoreMutation: mutation =>
            label.contains(mutation.target) || (mutation.type === 'attributes' && mutation.target === dom),
        }
      }
    },
  })

export function baseExtensions(options: Options = {}) {
  const media = TNode.create({
    name: 'media',
    group: 'block',
    atom: true,
    draggable: true,
    selectable: true,
    addAttributes: () => Object.fromEntries(mediaAttributes.map(name => [name, { default: null }])),
    renderHTML: ({ node }) => ['figure', { 'data-media': node.attrs.id }, node.attrs.name || 'Вложение'],
    renderText: ({ node }) => node.attrs.name || '',
    addNodeView: options.media
      ? () =>
          ({ node, getPos }) => ({
            ...options.media!(node, getPos),
            stopEvent: event => !event.type.startsWith('drag') && event.type !== 'drop',
            ignoreMutation: () => true,
          })
      : undefined,
  })
  const blocks = Extension.create({
    name: 'sections',
    addGlobalAttributes: () => [
      {
        types: ['heading'],
        attributes: { collapsed: { default: false, keepOnSplit: false, renderHTML: () => ({}) } },
      },
    ],
  })
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      link: {
        openOnClick: false,
        autolink: true,
        defaultProtocol: 'https',
        isAllowedUri: url => safeLink(url),
        HTMLAttributes: { rel: 'noopener noreferrer', target: '_blank' },
      },
      trailingNode: false,
    }),
    TaskList,
    checklistItem(options.moveChecked).configure({ nested: true }),
    TableKit.configure({ table: { resizable: false, renderWrapper: true } }),
    Highlight.configure({ multicolor: true }),
    TextAlign.configure({ types: ['paragraph', 'heading'] }),
    blocks,
    media,
  ]
}

export type Match = { from: number; to: number }
export function matches(doc: PNode, term: string) {
  const ranges: Match[] = []
  if (!term) return ranges
  const s = term.toLowerCase()
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return
    const text = node.textBetween(0, node.content.size, '', '\uFFFC').toLowerCase()
    for (let i = text.indexOf(s); i >= 0; i = text.indexOf(s, i + s.length))
      ranges.push({ from: pos + 1 + i, to: pos + 1 + i + s.length })
    return false
  })
  return ranges
}

export function editorExtensions(options: Options) {
  let term = '',
    current = 0
  const layer = Extension.create({
    name: 'notesLayer',
    addKeyboardShortcuts: () => ({
      'Mod-k': () => {
        options.link?.()
        return true
      },
    }),
    addProseMirrorPlugins() {
      const editor = this.editor
      const key = new PluginKey<DecorationSet>('notesLayer')
      function decorate(doc: PNode) {
        const decorations: Decoration[] = []
        const sums: { line: string; pos: number }[] = []
        let hide = 0
        doc.forEach((node, pos, index) => {
          const title = node.type.name === 'heading'
          if (title && node.attrs.level <= hide) hide = 0
          if (hide) {
            decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: 'folded' }))
            return
          }
          if (title && index + 1 < doc.childCount) {
            const collapsed = node.attrs.collapsed
            if (collapsed) hide = node.attrs.level
            decorations.push(
              Decoration.widget(
                pos + 1,
                (_, getPos) => {
                  const toggle = () => {
                    const anchor = getPos()
                    if (anchor == null || anchor < 1) return
                    const source = editor.state.doc.nodeAt(anchor - 1)
                    if (!source || source.type.name !== 'heading') return
                    const tr = editor.state.tr.setNodeMarkup(anchor - 1, undefined, {
                      ...source.attrs,
                      collapsed: !source.attrs.collapsed,
                    })
                    tr.setSelection(TextSelection.create(tr.doc, anchor))
                    editor.view.dispatch(tr)
                  }
                  const t = button(
                    collapsed ? 'Развернуть раздел' : 'Свернуть раздел',
                    icon(collapsed ? 'ChevronRight' : 'ChevronDown', 17),
                    toggle,
                    'fold-toggle' + (collapsed ? ' closed' : ''),
                  )
                  t.contentEditable = 'false'
                  t.tabIndex = -1
                  t.onmousedown = e => e.preventDefault()
                  return t
                },
                {
                  side: -1,
                  key: 'fold-' + pos + '-' + collapsed,
                  stopEvent: () => true,
                  ignoreSelection: true,
                },
              ),
            )
          }
          if (node.type.name === 'paragraph' && node.content.size <= 512) {
            const line = node.textContent
            if (line.includes('=')) sums.push({ line, pos: pos + 1 + node.content.size })
          }
        })
        if (sums.length)
          options.equation?.(sums.map(s => s.line)).forEach((v, i) => {
            if (v == null || !Number.isFinite(v)) return
            const result = equationFormat.format(v)
            decorations.push(
              Decoration.widget(
                sums[i].pos,
                () => {
                  const r = h('span', 'equation-result', result)
                  r.contentEditable = 'false'
                  return r
                },
                { key: 'sum-' + result, side: 1, ignoreSelection: true },
              ),
            )
          })
        doc.descendants((node, pos) => {
          if (!node.isTextblock) return
          tagDecorations(node, pos + 1, decorations)
          return false
        })
        matches(doc, term).forEach(({ from, to }, i) =>
          decorations.push(
            Decoration.inline(from, to, { class: i === current ? 'find-current' : 'find-match' }),
          ),
        )
        return DecorationSet.create(doc, decorations)
      }
      return [
        new Plugin({
          key,
          state: {
            init: (_, state) => decorate(state.doc),
            apply(tr, old) {
              const info = tr.getMeta('find')
              if (info) {
                term = info.term
                current = info.index
              }
              if (!tr.docChanged && !info && !tr.getMeta('refresh')) return old
              if (tr.docChanged && !term && !info && !tr.getMeta('refresh')) {
                const changed = typedParagraph(tr, old)
                if (changed) return changed
              }
              return decorate(tr.doc)
            },
          },
          props: {
            decorations: state => key.getState(state),
            handleClick(_, __, event) {
              const tag = (event.target as HTMLElement).closest<HTMLElement>('[data-tag]')
              if (tag && options.tag) {
                options.tag(tag.dataset.tag!)
                return true
              }
              return false
            },
          },
        }),
      ]
    },
  })
  return [
    ...baseExtensions(options),
    Placeholder.configure({
      placeholder: ({ node, pos }) =>
        pos === 0 ? (node.type.name === 'heading' ? 'Название' : 'Новая заметка') : '',
      showOnlyCurrent: false,
      includeChildren: false,
    }),
    layer,
  ]
}
export function revealMatches(editor: Editor, term: string, index: number) {
  const tr = editor.state.tr
  if (term)
    tr.doc.forEach((node, p) => {
      if (node.attrs.collapsed) tr.setNodeMarkup(p, undefined, { ...node.attrs, collapsed: false })
    })
  editor.view.dispatch(tr.setMeta('find', { term, index }))
}

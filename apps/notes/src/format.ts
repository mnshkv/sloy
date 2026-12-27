import { button, h, menu, popup, sheet, type Anchor } from '@sloy/ui'
import { field, group, icon, item, tool, type Glyph } from './ui'
import { localNoteId, noteTitle, para, textNode } from './model'
import { safeLink } from './extensions'
import type { Writer } from './writer'
import type { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { closeHistory } from '@tiptap/pm/history'

export function tableMenu(ed: Editor, anchor: Anchor) {
  const chain = () => ed.chain().focus()
  if (!ed.isActive('table')) {
    chain().insertTable({ rows: 2, cols: 2, withHeaderRow: false }).run()
    return
  }
  menu(
    anchor,
    [
      item('Строка выше', 'ArrowUp', () => chain().addRowBefore().run()),
      item('Строка ниже', 'ArrowDown', () => chain().addRowAfter().run()),
      item('Столбец слева', 'ArrowLeft', () => chain().addColumnBefore().run()),
      item('Столбец справа', 'ArrowRight', () => chain().addColumnAfter().run()),
      'line',
      item('Строка заголовков', 'PanelTop', () => chain().toggleHeaderRow().run()),
      item('Преобразовать в текст', 'Pilcrow', () => {
        const { $from } = ed.state.selection
        for (let d = $from.depth; d > 0; d--) {
          const table = $from.node(d)
          if (table.type.name !== 'table') continue
          const content: ReturnType<typeof para>[] = []
          table.forEach(row => {
            const cells: string[] = []
            row.forEach(cell => cells.push(cell.textContent))
            content.push(para(cells.join('\t')))
          })
          chain()
            .insertContentAt({ from: $from.before(d), to: $from.after(d) }, content)
            .run()
          return
        }
      }),
      'line',
      item('Удалить строку', 'Minus', () => chain().deleteRow().run(), { danger: true }),
      item('Удалить столбец', 'Minus', () => chain().deleteColumn().run(), { danger: true }),
      item('Удалить таблицу', 'Trash2', () => chain().deleteTable().run(), { danger: true }),
    ],
    'Таблица',
  )
}

export function formatMenu(writer: Writer, anchor: Anchor) {
  const ed = writer.editor!
  const panel = h('div', 'format-panel')
  const box = popup(anchor, panel, 'Формат', 'format-popover')
  const chain = () => ed.chain().focus()
  const act = (op: () => unknown) => {
    box.close()
    op()
  }
  function option(label: string, name: Glyph, run: () => unknown, active = false) {
    const key = tool(label, name, () => act(run), 'format-button' + (active ? ' active' : ''), 20)
    key.setAttribute('aria-pressed', String(active))
    return key
  }
  const style = (label: string, level: 0 | 1 | 2 | 3) => {
    const active = level ? ed.isActive('heading', { level }) : ed.isActive('paragraph')
    return button(
      label,
      label,
      () => act(() => (level ? chain().setHeading({ level }).run() : chain().setParagraph().run())),
      'type-button heading-' + level + (active ? ' active' : ''),
    )
  }
  const body = h(
    'div',
    'format-body',
    h(
      'div',
      'format-styles',
      style('Название', 1),
      style('Заголовок', 2),
      style('Подзаголовок', 3),
      style('Текст', 0),
    ),
    h(
      'div',
      'format-strip',
      option('Жирный', 'Bold', () => chain().toggleBold().run(), ed.isActive('bold')),
      option('Курсив', 'Italic', () => chain().toggleItalic().run(), ed.isActive('italic')),
      option('Подчёркнутый', 'Underline', () => chain().toggleUnderline().run(), ed.isActive('underline')),
      option('Зачёркнутый', 'Strikethrough', () => chain().toggleStrike().run(), ed.isActive('strike')),
      option('Моноширинный', 'Code', () => chain().toggleCode().run(), ed.isActive('code')),
      option('Без форматирования', 'RemoveFormatting', () => chain().unsetAllMarks().clearNodes().run()),
    ),
    h(
      'div',
      'format-strip swatches',
      icon('Highlighter', 19),
      ...['#ffe893', '#b3ebbc', '#a8dcff', '#dfc0fa', '#ffbed1'].map((color, i) => {
        const label = ['Жёлтый', 'Зелёный', 'Голубой', 'Фиолетовый', 'Розовый'][i] + ' маркер'
        const swatch = button(
          label,
          '',
          () => act(() => chain().toggleHighlight({ color }).run()),
          'swatch' + (ed.isActive('highlight', { color }) ? ' active' : ''),
        )
        swatch.style.background = color
        return swatch
      }),
      tool('Убрать маркер', 'X', () => act(() => chain().unsetHighlight().run()), '', 17),
    ),
    h(
      'div',
      'format-strip',
      option(
        'Маркированный список',
        'List',
        () => chain().toggleBulletList().run(),
        ed.isActive('bulletList'),
      ),
      option(
        'Нумерованный список',
        'ListOrdered',
        () => chain().toggleOrderedList().run(),
        ed.isActive('orderedList'),
      ),
      option(
        'Контрольный список',
        'ListChecks',
        () => chain().toggleTaskList().run(),
        ed.isActive('taskList'),
      ),
      option('Цитата', 'Quote', () => chain().toggleBlockquote().run(), ed.isActive('blockquote')),
      option('Уменьшить отступ', 'ListIndentDecrease', () =>
        chain()
          .liftListItem(ed.isActive('taskItem') ? 'taskItem' : 'listItem')
          .run(),
      ),
      option('Увеличить отступ', 'ListIndentIncrease', () =>
        chain()
          .sinkListItem(ed.isActive('taskItem') ? 'taskItem' : 'listItem')
          .run(),
      ),
    ),
    h(
      'div',
      'format-strip',
      option(
        'Слева',
        'TextAlignStart',
        () => chain().setTextAlign('left').run(),
        ed.isActive({ textAlign: 'left' }),
      ),
      option(
        'По центру',
        'TextAlignCenter',
        () => chain().setTextAlign('center').run(),
        ed.isActive({ textAlign: 'center' }),
      ),
      option(
        'Справа',
        'TextAlignEnd',
        () => chain().setTextAlign('right').run(),
        ed.isActive({ textAlign: 'right' }),
      ),
      option('Разделитель', 'Minus', () => chain().setHorizontalRule().run()),
      option('Ссылка', 'Link', () => linkDialog(writer), ed.isActive('link')),
      option('Блок кода', 'FileText', () => chain().toggleCodeBlock().run(), ed.isActive('codeBlock')),
    ),
  )
  panel.append(
    h('div', 'format-title', h('strong', '', 'Формат'), tool('Закрыть', 'X', box.close, '', 18)),
    body,
  )
}

export function linkDialog(writer: Writer, shortcut = false) {
  const ed = writer.editor!
  const href = ed.getAttributes('link').href || ''
  if (href && !shortcut) ed.commands.extendMarkRange('link')
  const { from, to } = ed.state.selection
  const before = shortcut ? Math.max(1, from - 2) : from
  const selected = ed.state.doc.textBetween(from, to)
  const input = field('Ссылка или название заметки', href.startsWith('#note-') ? '' : href)
  const label = field('Текст ссылки', selected)
  const list = h('div', 'link-options')
  function insert(url: string, caption: string) {
    if (!safeLink(url)) throw new Error('Допустимы ссылки HTTPS, HTTP, mailto и tel')
    box.close()
    // End the typing mark at the caret. unsetLink() would also remove the
    // adjacent link that we just inserted, because it expands empty ranges.
    ed.chain()
      .focus()
      .insertContentAt(
        { from: before, to },
        textNode(label.value || caption, [{ type: 'link', attrs: { href: url } }]),
      )
      .unsetMark('link')
      .setMeta('preventAutolink', true)
      .run()
  }
  const draw = () => {
    const word = input.value.trim().toLowerCase()
    const choices = [...writer.app.book.notes.values()].filter(
      n => !n.deleted && n.id !== writer.note?.id && noteTitle(n).toLowerCase().includes(word),
    )
    list.replaceChildren(
      ...choices.map(n =>
        button(
          noteTitle(n),
          h('span', 'option-content', icon('NotebookText', 18), h('span', 'ellipsis', noteTitle(n))),
          () => insert('#note-' + n.id, noteTitle(n)),
          'option',
        ),
      ),
    )
  }
  const box = sheet(
    'Добавить ссылку',
    [
      group(input, label),
      href &&
        button(
          'Удалить ссылку',
          'Удалить ссылку',
          () => {
            box.close()
            ed.chain().focus().unsetLink().run()
          },
          'sl-danger',
        ),
      h('p', 'form-caption', 'Ссылка на заметку'),
      group(list),
    ],
    {
      submit: () => {
        const value = input.value.trim()
        if (!value) throw new Error('Укажите адрес или выберите заметку')
        const local = localNoteId(value)
        if (local) {
          const other = writer.app.book.notes.get(local)
          if (!other) throw new Error('На этом устройстве нет такой заметки')
          return insert('#note-' + local, noteTitle(other))
        }
        if (!value.includes('.') && !safeLink(value))
          throw new Error('Выберите заметку из списка или введите адрес')
        insert(/^[a-z][\w+-]*:/i.test(value) ? value : 'https://' + value, value)
      },
    },
  )
  input.oninput = draw
  draw()
  input.focus()
}

export function checklistMenu(ed: Editor, anchor: Anchor) {
  const set = (checked: boolean) => {
    const tr = ed.state.tr
    ed.state.doc.descendants((n, pos) => {
      if (n.type.name === 'taskItem' && n.attrs.checked !== checked)
        tr.setNodeAttribute(pos, 'checked', checked)
    })
    if (tr.docChanged) ed.view.dispatch(closeHistory(tr))
  }
  menu(anchor, [
    item('Отметить все', 'CheckCheck', () => set(true)),
    item('Снять все отметки', 'Circle', () => set(false)),
    item(
      'Удалить выполненные',
      'Trash2',
      () => {
        const ranges: { from: number; to: number }[] = []
        ed.state.doc.descendants((n, pos) => {
          if (n.type.name === 'taskItem' && n.attrs.checked) {
            ranges.push({ from: pos, to: pos + n.nodeSize })
            return false
          }
        })
        const tr = ed.state.tr
        for (const r of ranges.reverse()) tr.delete(r.from, r.to)
        if (tr.docChanged) ed.view.dispatch(closeHistory(tr))
      },
      { danger: true },
    ),
  ])
}

export function goToEnd(editor: Editor) {
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.atEnd(editor.state.doc)).scrollIntoView())
  editor.view.focus()
}

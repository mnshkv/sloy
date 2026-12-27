import { Editor } from '@tiptap/core'
import { undoDepth, redoDepth, undoNoScroll, redoNoScroll } from '@tiptap/pm/history'
import {
  button,
  confirmAction,
  contextActions,
  h,
  menu,
  navigationContent,
  revealRect,
  sheet,
  toast,
  Toolbar,
  type ToolbarItem,
  type Anchor,
} from '@sloy/ui'
import type { NotesApp } from './app'
import {
  blankNote,
  emptyData,
  localNoteId,
  longDate,
  noteTitle,
  textNode,
  type Data,
  type Key,
  type Note,
  type Stored,
} from './model'
import { field, group, icon, item, saveSetting, tool, type Glyph } from './ui'
import { editorExtensions, matches, revealMatches, safeLink } from './extensions'
import { checklistMenu, formatMenu, goToEnd, linkDialog, tableMenu } from './format'
import { Conflict } from './store'
import { deriveKey, unlock } from './vault'
import { moveDialog, settings } from './dialogs'
import { shareMenu } from './transfer'
import { attachments, attachFiles, makeMedia, sketch } from './media'

export class Writer {
  pane = h('main', { class: 'writer pane', 'aria-label': 'Заметка' })
  private tools = h('header', 'writer-tools')
  private mobile = h('div', 'writer-mobile')
  private scroll = h('div', 'writer-scroll scroll')
  private sheet = h('div', 'paper')
  private mount = h('div', 'editor-mount')
  private stamp = h('button', { class: 'stamp', type: 'button', onclick: () => this.dateToggle() })
  private feedback = h('div', { class: 'save-problem', role: 'alert' })
  private findBar = h('div', 'find-bar')
  private findTerm = ''
  private findIndex = 0
  private showCreated = false
  private secret?: Key
  private hidden?: Stored
  private tick?: ReturnType<typeof setTimeout>
  private saving?: Promise<void>
  private caretFrame = 0
  private handlers = new AbortController()
  private readonly marker = h('span', { role: 'status', class: 'sr-only' })
  private bar = new Toolbar({
    label: 'Действия редактора',
    overflowLabel: 'Ещё',
    menu: anchor => this.commands(anchor),
  })
  private railUndo?: HTMLButtonElement
  private railRedo?: HTMLButtonElement
  private toolbarState: Record<string, HTMLButtonElement> = {}
  dirty = false
  finding = false
  data: Data = emptyData()
  editor?: Editor
  note?: Note
  get unlocked() {
    return !!this.secret
  }
  get busy() {
    return this.dirty || !!this.saving
  }
  get readonly() {
    return !!this.note?.deleted
  }
  get draft() {
    return !!this.note && this.note.revision === 0
  }
  get editable() {
    return !!this.editor && !this.readonly
  }
  constructor(readonly app: NotesApp) {
    this.pane.append(
      navigationContent(this.tools, this.findBar, this.feedback, this.marker, this.scroll, this.mobile),
      this.bar.el,
    )
    this.bar.el.onmousedown = e => e.preventDefault()
    this.scroll.addEventListener('click', e => {
      if ((e.target === this.scroll || e.target === this.sheet) && this.editable) goToEnd(this.editor!)
    })
    this.pane.onpaste = e => {
      if (e.clipboardData?.files.length && this.editable) {
        e.preventDefault()
        void attachFiles(this, [...e.clipboardData.files])
      }
    }
    this.scroll.ondragover = e => {
      if (this.editable && e.dataTransfer?.types.includes('Files')) e.preventDefault()
    }
    this.scroll.ondrop = e => {
      if (this.editable && e.dataTransfer?.files.length) {
        e.preventDefault()
        void attachFiles(this, [...e.dataTransfer.files])
      }
    }
    this.empty()
  }

  get scrollPosition() {
    return this.scroll.scrollTop
  }
  restorePosition(value: number) {
    const ed = this.editor
    if (!ed || !value) return
    this.scroll.scrollTop = value
    const before = this.scroll.scrollTop
    if (before >= value - 1) return
    // An unloaded photo above an internal link can temporarily shorten a note.
    const images = Array.from(this.sheet.querySelectorAll('img'))
    void Promise.allSettled(images.map(img => img.decode())).then(() => {
      if (ed === this.editor && this.scroll.scrollTop === before) this.scroll.scrollTop = value
    })
  }
  revealCaret() {
    cancelAnimationFrame(this.caretFrame)
    this.caretFrame = requestAnimationFrame(() => {
      const ed = this.editor
      if (!ed?.isFocused || ed.isDestroyed || this.pane.inert || !ed.state.selection.empty) return
      revealRect(this.scroll, ed.view.coordsAtPos(ed.state.selection.head), 18)
    })
  }
  private destroy() {
    cancelAnimationFrame(this.caretFrame)
    this.handlers.abort()
    this.handlers = new AbortController()
    clearTimeout(this.tick)
    this.dirty = false
    this.editor?.destroy()
    this.editor = undefined
    this.secret = undefined
    this.hidden = undefined
    this.mount.replaceChildren()
    this.feedback.replaceChildren()
    this.finding = false
    this.findBar.replaceChildren()
    this.findTerm = ''
    this.data = emptyData()
    this.showCreated = false
    this.pane.classList.remove('writing', 'is-locked', 'is-trash')
  }
  empty() {
    this.destroy()
    this.note = undefined
    this.toolbar()
    this.scroll.replaceChildren(
      h(
        'div',
        'empty-state',
        icon('NotebookText', 49),
        h('h3', '', 'Заметка не выбрана'),
        button('Новая заметка', 'Новая заметка', () => this.app.create(), 'text-action'),
      ),
    )
  }
  load(note: Note, value: Stored, focus = false, key?: Key) {
    this.destroy()
    this.note = note
    this.secret = key
    this.scroll.scrollTop = 0
    this.pane.classList.toggle('is-trash', this.readonly)
    if ('cipher' in value) {
      this.hidden = value
      this.pane.classList.add('is-locked')
      this.scroll.replaceChildren(
        h(
          'div',
          'empty-state private-state',
          icon('LockKeyhole', 52),
          h('h3', '', 'Заметка защищена паролем'),
          button('Открыть заметку', 'Открыть заметку', () => this.requestUnlock(), 'text-action'),
        ),
      )
      this.toolbar()
      return
    }
    this.data = value
    this.stamp.textContent = longDate(note.updated)
    this.sheet.dataset.paper = this.data.paper || this.app.preferences.lines
    this.sheet.replaceChildren(this.stamp, this.mount)
    this.scroll.replaceChildren(this.sheet)
    this.editor = new Editor({
      element: this.mount,
      injectCSS: false,
      editable: !this.readonly,
      extensions: editorExtensions({
        media: (node, pos) => makeMedia(this, node, pos),
        equation: lines => (this.app.preferences.math ? this.app.book.calculate(lines) : []),
        tag: t => {
          void this.app.scope('all', [t])
        },
        moveChecked: () => this.app.preferences.moveChecked,
        link: () => linkDialog(this),
      }),
      content: value.doc,
      editorProps: {
        attributes: {
          class: 'note-content',
          'aria-label': 'Текст заметки',
          role: 'textbox',
          'aria-multiline': 'true',
          spellcheck: 'true',
          autocapitalize: 'sentences',
        },
        handleClick: (_, __, event) => {
          const a = (event.target as HTMLElement).closest('a')
          if (!a) return false
          event.preventDefault()
          const href = a.getAttribute('href') || ''
          if (href.startsWith('#note-')) void this.app.openLink(href.slice(6))
          else if (safeLink(href)) window.open(href, '_blank', 'noopener,noreferrer')
          return true
        },
        handleDrop: (_, event) => !!event.dataTransfer?.files.length,
        handlePaste: (_, event) => {
          if (event.clipboardData?.files.length) return true
          const id = localNoteId(event.clipboardData?.getData('text/plain') || '')
          const linked = id && this.app.book.notes.get(id)
          if (!linked || !this.editable) return false
          event.preventDefault()
          this.editor!.chain()
            .insertContent(
              textNode(noteTitle(linked), [{ type: 'link', attrs: { href: '#note-' + linked.id } }]),
            )
            .unsetMark('link')
            .setMeta('preventAutolink', true)
            .run()
          return true
        },
      },
      onFocus: () => {
        this.pane.classList.add('writing')
        this.drawBar()
        this.revealCaret()
      },
      onBlur: () => {
        this.pane.classList.remove('writing')
        this.drawBar()
      },
      // A typing transaction changes both document and selection. Inspect
      // the final state once, including changes appended by plugins.
      onTransaction: ({ transaction, appendedTransactions }) => {
        if (
          transaction.docChanged ||
          transaction.selectionSet ||
          appendedTransactions.some(tr => tr.docChanged || tr.selectionSet)
        )
          this.updateTools()
      },
      onUpdate: ({ editor, transaction }) => {
        if (!editor.isEditable) return
        this.changed()
        const { $from, empty } = editor.state.selection
        if (
          empty &&
          transaction.docChanged &&
          $from.parentOffset >= 2 &&
          $from.parent.textBetween($from.parentOffset - 2, $from.parentOffset) === '>>' &&
          !editor.view.composing
        ) {
          queueMicrotask(() => {
            if (editor === this.editor && !document.querySelector('dialog[open]')) linkDialog(this, true)
          })
        }
      },
    })
    this.toolbar()
    if (focus) {
      this.editor.commands.focus('start', { scrollIntoView: false })
      this.editor.view.focus()
      const ed = this.editor
      requestAnimationFrame(() => {
        if (this.editor === ed && !ed.isFocused && document.activeElement === document.body) ed.view.focus()
      })
    }
  }
  changed() {
    if (!this.editable) return
    if (this.draft && !this.saving) {
      const doc = this.editor!.state.doc
      let empty = true
      for (let i = 0; i < doc.childCount; i++) {
        const n = doc.child(i)
        if (!['heading', 'paragraph'].includes(n.type.name) || n.textContent.trim()) {
          empty = false
          break
        }
      }
      if (empty) {
        this.dirty = false
        clearTimeout(this.tick)
        if (this.marker.textContent) this.marker.textContent = ''
        return
      }
    }
    this.dirty = true
    if (this.marker.textContent !== 'Сохранение') this.marker.textContent = 'Сохранение'
    clearTimeout(this.tick)
    this.tick = setTimeout(() => {
      void this.flush().catch(() => {})
    }, 155)
  }
  async flush(): Promise<void> {
    clearTimeout(this.tick)
    if (this.saving) {
      await this.saving
      if (this.dirty) return this.flush()
      return
    }
    if (!this.note || !this.editor || !this.dirty) return
    const save = async () => {
      while (this.dirty && this.editor && this.note) {
        const editor = this.editor
        this.dirty = false
        this.data.doc = editor.getJSON()
        try {
          const n = await this.app.book.save(this.note, this.data, this.secret)
          if (this.editor !== editor) return
          const initial = this.draft
          this.note = n
          if (initial) {
            saveSetting('lastNote', n.id)
            this.toolbar()
          }
          this.markSaved()
          if (initial) this.app.browser.reveal(n.id)
        } catch (e) {
          this.dirty = true
          this.feedback.replaceChildren(
            h(
              'span',
              '',
              e instanceof Conflict
                ? 'Эту заметку изменили в другом окне.'
                : 'Не удалось сохранить изменения.',
            ),
            button('Сохранить копию', 'Сохранить копию', () => this.rescue(), 'text-action'),
            button('Повторить', 'Повторить', () => this.flush(), 'text-action'),
          )
          throw e
        }
      }
    }
    this.saving = save()
    try {
      await this.saving
    } finally {
      this.saving = undefined
    }
  }
  private markSaved() {
    this.feedback.replaceChildren()
    this.marker.textContent = 'Сохранено'
    this.stamp.textContent = longDate(this.showCreated ? this.note!.created : this.note!.updated)
    this.app.syncStatus()
  }
  private async rescue() {
    if (!this.editor) return
    const n = blankNote('inbox')
    n.locked = !!this.secret
    const saved = await this.app.book.save(n, { ...this.data, doc: this.editor.getJSON() }, this.secret)
    this.dirty = false
    this.app.render()
    await this.app.open(saved.id)
  }
  private dateToggle() {
    if (!this.note) return
    this.showCreated = !this.showCreated
    this.stamp.textContent =
      (this.showCreated ? 'Создано ' : 'Изменено ') +
      longDate(this.showCreated ? this.note.created : this.note.updated)
  }

  async onHidden() {
    await this.flush()
    if (this.secret) this.clearSecret()
  }
  clearSecret() {
    if (!this.secret || !this.note || this.dirty) return
    const n = this.note
    this.destroy()
    this.scroll.replaceChildren()
    void this.app.book.read(n.id).then(data => {
      if (this.note === n && !this.editor) this.load(n, data)
    })
  }
  requestUnlock() {
    if (!this.note || !this.hidden || !('cipher' in this.hidden)) return
    const value = this.hidden,
      n = this.note
    const password = field('Пароль', '', 'password')
    password.required = true
    password.autocomplete = 'current-password'
    sheet('Открыть заметку', [group(password)], {
      label: 'Открыть',
      submit: async () => {
        const { data, secret } = await unlock(value, password.value)
        if (this.note === n) this.load(n, data, false, secret)
      },
    })
    password.focus()
  }
  lockDialog() {
    if (!this.note || !this.editor || this.readonly) return
    if (!crypto.subtle) return toast('Для защиты паролем откройте приложение по HTTPS.', undefined, 4700)
    const noteId = this.note.id
    const password = field('Пароль', '', 'password'),
      again = field('Повторите пароль', '', 'password')
    password.autocomplete = again.autocomplete = 'new-password'
    password.required = again.required = true
    sheet(
      'Пароль заметки',
      [
        group(password, again),
        h(
          'p',
          'tip',
          'Заголовок будет виден в списке. Текст и вложения будут зашифрованы. Восстановить забытый пароль нельзя.',
        ),
      ],
      {
        label: 'Закрыть',
        submit: async () => {
          if (password.value.length < 6) throw new Error('Используйте не меньше 6 символов')
          if (password.value !== again.value) throw new Error('Пароли не совпадают')
          await this.flush()
          const secret = await deriveKey(password.value)
          if (this.note?.id !== noteId) return
          const note = await this.app.book.save(
            { ...this.note, locked: true },
            { ...this.data, doc: this.editor!.getJSON() },
            secret,
          )
          this.load(note, await this.app.book.read(note.id))
          this.app.syncStatus()
        },
      },
    )
    password.focus()
  }
  private async removePassword() {
    if (
      !this.note ||
      !this.secret ||
      !(await confirmAction(
        'Снять защиту?',
        'Содержимое и вложения будут доступны без ввода пароля.',
        'Снять',
        false,
      ))
    )
      return
    await this.flush()
    const n = await this.app.book.save(
      { ...this.note, locked: false },
      { ...this.data, doc: this.editor!.getJSON() },
    )
    this.secret = undefined
    this.note = n
    this.toolbar()
    this.markSaved()
  }

  private historyButton(redo = false) {
    const control = tool(
      redo ? 'Повторить ввод' : 'Отменить ввод',
      redo ? 'Redo2' : 'Undo2',
      () => {
        const ed = this.editor
        if (!ed || !ed.isEditable) return
        if (ed.isFocused) return redo ? ed.commands.redo() : ed.commands.undo()
        // A reader may be far from the editor's last selection.
        const command = redo ? redoNoScroll : undoNoScroll
        return command(ed.state, ed.view.dispatch)
      },
      redo ? 'redo' : 'undo',
    )
    control.addEventListener('mousedown', event => event.preventDefault())
    return control
  }

  private updateTools() {
    const ed = this.editor
    if (!ed || !this.toolbarState.undo) return
    const undo = !undoDepth(ed.state),
      redo = !redoDepth(ed.state)
    if (this.toolbarState.undo.disabled !== undo) this.toolbarState.undo.disabled = undo
    if (this.toolbarState.redo.disabled !== redo) this.toolbarState.redo.disabled = redo
    if (
      this.app.scene.vertical &&
      this.railUndo &&
      !this.railUndo.parentElement &&
      (!this.toolbarState.undo.disabled || !this.toolbarState.redo.disabled)
    ) {
      // The first change can come from a checkbox without a focus event.
      this.drawBar()
      return
    }
    if (this.railUndo && this.railUndo.disabled !== undo) this.railUndo.disabled = undo
    if (this.railRedo && this.railRedo.disabled !== redo) this.railRedo.disabled = redo
    this.pane.classList.toggle('in-table', ed.isActive('table'))
    this.pane.classList.toggle('in-tasks', ed.isFocused && ed.isActive('taskList'))
  }
  private formatting() {
    const ed = this.editor!
    const aa = button(
      'Формат',
      h('span', 'aa-text', 'Aa'),
      e => formatMenu(this, e.currentTarget as HTMLButtonElement),
      'tool format-tool',
    )
    const list = tool(
      'Контрольный список',
      'ListChecks',
      () => ed.chain().focus().toggleTaskList().run(),
      'task-tool',
      23,
    )
    contextActions(list, anchor => checklistMenu(ed, anchor))
    return h(
      'div',
      'tools-set formatting',
      aa,
      list,
      tool('Таблица', 'Table2', b => tableMenu(ed, b), 'table-tool', 21),
      tool('Прикрепить', 'Paperclip', b => attachments(this, b), 'attach-tool', 21),
      tool('Рисунок', 'PenTool', () => sketch(this), 'pen-tool', 21),
    )
  }
  private expandButton() {
    return tool(
      this.app.scene.detailOnly ? 'Показать список' : 'Развернуть заметку',
      this.app.scene.detailOnly ? 'PanelLeftOpen' : 'PanelLeftClose',
      () => this.app.toggleDetail(),
      'expand-note',
    )
  }
  private drawBar() {
    const a = this.app,
      n = this.note,
      ed = this.editor
    if (!a.scene || !a.scene.vertical || !n) {
      this.bar.set([])
      return
    }
    const writing = this.pane.classList.contains('writing')
    const sideBar = a.scene.traits.sideBar !== 'none'
    const reading = sideBar && !writing
    const result: ToolbarItem[] = [
      {
        placement: 'navigation',
        button: a.scene.stacked
          ? tool('Назад к заметкам', 'ChevronLeft', () => a.back(), '', 25)
          : this.expandButton(),
      },
    ]
    if (this.readonly) {
      result.push(
        {
          placement: 'primary',
          button: tool('Восстановить', 'RotateCcw', () => a.batch([n.id], 'restore')),
        },
        {
          placement: 'bottom',
          button: tool('Удалить навсегда', 'Trash2', () => a.batch([n.id], 'purge'), 'sl-danger'),
        },
      )
    } else {
      if (writing)
        result.push({
          placement: 'confirmation',
          button: tool('Готово', 'Check', () => {
            ed?.commands.blur()
            return this.flush()
          }),
        })
      if (!n.locked)
        result.push({
          placement: 'primary',
          group: 'actions',
          priority: 50,
          button: tool('Поделиться', 'Share', b => shareMenu(a, n, b), 'share-note'),
          overflow: b => void shareMenu(a, n, b),
        })
      else
        result.push({
          placement: 'primary',
          group: 'actions',
          button: tool(
            this.secret ? 'Закрыть заметку' : 'Открыть заметку',
            this.secret ? 'LockKeyholeOpen' : 'LockKeyhole',
            async () => {
              if (this.secret) {
                await this.flush()
                this.clearSecret()
              } else this.requestUnlock()
            },
          ),
        })
      if (ed) {
        this.railUndo = this.historyButton()
        this.railRedo = this.historyButton(true)
        if (writing || undoDepth(ed.state) || redoDepth(ed.state))
          result.push(
            { placement: 'secondary', group: 'history', button: this.railUndo, priority: 47 },
            { placement: 'secondary', group: 'history', button: this.railRedo, priority: 12 },
          )
        const aa = button(
          'Формат',
          h('span', 'aa-text', 'Aa'),
          e => formatMenu(this, e.currentTarget as HTMLButtonElement),
          'tool format-tool',
        )
        const list = tool(
          'Контрольный список',
          sideBar ? 'Checklist' : 'ListChecks',
          () => ed.chain().focus().toggleTaskList().run(),
          'task-tool',
          23,
        )
        contextActions(list, anchor => checklistMenu(ed, anchor))
        result.push(
          {
            placement: 'bottom',
            button: aa,
            menuOnly: reading,
            priority: 86,
            overflow: b => formatMenu(this, b),
          },
          { placement: 'bottom', button: list, priority: 69 },
          {
            placement: 'bottom',
            button: tool('Таблица', 'Table2', b => tableMenu(ed, b), 'table-tool'),
            menuOnly: reading,
            priority: 19,
            overflow: b => tableMenu(ed, b),
          },
          {
            placement: 'bottom',
            button: tool('Прикрепить', 'Paperclip', b => attachments(this, b), 'attach-tool'),
            priority: 67,
            overflow: b => attachments(this, b),
          },
          {
            placement: 'bottom',
            button: tool('Рисунок', sideBar ? 'Markup' : 'PenTool', () => sketch(this), 'pen-tool'),
            priority: 28,
          },
        )
        if ((a.scene.stacked || a.scene.detailOnly) && !writing)
          result.push({
            placement: 'compose',
            button: tool('Новая заметка', 'SquarePen', () => a.create()),
          })
      }
    }
    this.bar.set(result)
    this.updateTools()
  }
  toolbar() {
    const a = this.app,
      n = this.note
    this.toolbarState = {}
    this.tools.replaceChildren()
    this.mobile.replaceChildren()
    const back = button(
      'Назад к заметкам',
      h('span', 'back-label', icon('ChevronLeft', 24), h('span', 'ellipsis', a.title)),
      () => a.back(),
      'writer-back',
    )
    this.tools.append(back)
    this.drawBar()
    if (!n) return
    if (!a.scene.stacked) this.tools.append(this.expandButton())
    const action = (title: string, glyph: Glyph, fn: (anchor: HTMLButtonElement) => unknown, extra = '') =>
      tool(title, glyph, fn, extra, 21)
    const share = () => action('Поделиться', 'Share', b => shareMenu(a, n, b), 'share-note')
    const more = () => action('Ещё', 'CircleEllipsis', b => this.more(b), 'more-note')
    if (this.readonly) {
      this.tools.append(
        h('span', 'spacer'),
        button('Восстановить', 'Восстановить', () => a.batch([n.id], 'restore'), 'text-action'),
        action('Удалить навсегда', 'Trash2', () => a.batch([n.id], 'purge'), 'sl-danger'),
      )
      return
    }
    if (this.editable) {
      const undo = this.historyButton()
      const redo = this.historyButton(true)
      this.toolbarState = { undo, redo }
      this.tools.append(
        h('div', 'tools-set history-tools', undo, redo),
        h('i', 'tool-divider'),
        this.formatting(),
      )
      this.mobile.append(
        this.formatting(),
        h('span', 'spacer'),
        action('Новая заметка', 'SquarePen', () => a.create(), 'mobile-compose'),
      )
      this.updateTools()
    }
    this.tools.append(h('span', 'spacer'))
    const end = h(
      'div',
      'tools-set end-tools',
      action(
        n.pinned ? 'Открепить' : 'Закрепить',
        'Pin',
        () => a.batch([n.id], { pin: !n.pinned }),
        'pin-btn' + (n.pinned ? ' pinned' : ''),
      ),
      n.locked
        ? action(
            this.secret ? 'Закрыть заметку' : 'Открыть заметку',
            this.secret ? 'LockKeyholeOpen' : 'LockKeyhole',
            async () => {
              if (this.secret) {
                await this.flush()
                this.clearSecret()
              } else this.requestUnlock()
            },
          )
        : share(),
      more(),
    )
    this.tools.append(
      end,
      button(
        'Готово',
        'Готово',
        async () => {
          this.editor?.commands.blur()
          await this.flush()
        },
        'editor-done done',
      ),
    )
    for (const bar of [this.tools, this.mobile]) {
      bar.onmousedown = e => {
        if ((e.target as Element).closest('button') && !(e.target as Element).closest('.editor-done'))
          e.preventDefault()
      }
    }
  }
  more(anchor: Anchor) {
    menu(anchor, this.commands(anchor), 'Действия с заметкой')
  }
  private commands(anchor: Anchor) {
    const n = this.note!,
      a = this.app,
      editable = this.editable
    if (!n) return []
    if (this.readonly) return [item('Информация', 'Info', () => this.info())]
    return [
      item(n.pinned ? 'Открепить' : 'Закрепить', n.pinned ? 'PinOff' : 'Pin', () =>
        a.batch([n.id], { pin: !n.pinned }),
      ),
      n.locked
        ? this.secret
          ? item('Снять защиту', 'LockKeyholeOpen', () => this.removePassword())
          : item('Открыть заметку', 'LockKeyholeOpen', () => this.requestUnlock())
        : item('Установить пароль', 'LockKeyhole', () => this.lockDialog()),
      editable && item('Найти в заметке', 'Search', () => this.find(), { hint: '⌘F' }),
      editable && item('Добавить ссылку', 'Link', () => linkDialog(this), { hint: '⌘K' }),
      editable && item('Настроить список', 'ListChecks', () => checklistMenu(this.editor!, anchor)),
      editable && item('Линии и сетки', 'Grid2X2', () => this.paperMenu(anchor)),
      'line',
      item('Переместить', 'FolderInput', () => moveDialog(a, [n.id])),
      !n.locked && item('Дублировать', 'Copy', () => a.duplicate(n.id)),
      item('Информация', 'Info', () => this.info()),
      a.panelAction(),
      item('Настройки', 'Settings', () => settings(a)),
      'line',
      item('Удалить', 'Trash2', () => a.batch([n.id], 'delete'), { danger: true }),
    ] satisfies Parameters<typeof menu>[1]
  }
  paperMenu(anchor: Anchor) {
    menu(
      anchor,
      (['blank', 'lined', 'grid', 'dots'] as const).map((paper, i) =>
        item(
          ['Без линий', 'В линейку', 'В клетку', 'В точку'][i],
          (['File', 'TextAlignStart', 'Grid2X2', 'Ellipsis'] as const)[i],
          () => {
            this.data.paper = paper
            this.sheet.dataset.paper = paper
            this.changed()
          },
          { selected: (this.data.paper || this.app.preferences.lines) === paper },
        ),
      ),
    )
  }
  info() {
    const n = this.note!
    const text = this.editor?.getText() || ''
    sheet(
      'О заметке',
      [
        group(
          ...[
            'Папка: ' + this.app.book.name(n.folder),
            'Создано: ' + longDate(n.created),
            'Изменено: ' + longDate(n.updated),
            ...(this.editor
              ? [
                  'Слов: ' + (text.match(/[\p{L}\p{N}]+/gu) || []).length,
                  'Символов: ' + Array.from(text).length,
                  'Вложений: ' + Object.keys(this.data.assets).length,
                ]
              : []),
          ].map(s => h('p', 'form-row', s)),
        ),
      ],
      { done: 'Готово' },
    )
  }
  endFind() {
    this.finding = false
    this.findBar.replaceChildren()
    if (this.editor) revealMatches(this.editor, '', 0)
  }
  find() {
    if (!this.editor) return
    this.finding = true
    const ed = this.editor
    const input = field('Найти', this.findTerm)
    const count = h('span', 'find-count')
    const replacement = field('Заменить на')
    const search = (inc = 0) => {
      this.findTerm = input.value
      const ranges = matches(ed.state.doc, this.findTerm)
      this.findIndex = ranges.length ? (this.findIndex + inc + ranges.length) % ranges.length : 0
      count.textContent = ranges.length ? `${this.findIndex + 1} из ${ranges.length}` : '0'
      revealMatches(ed, this.findTerm, this.findIndex)
      this.mount.querySelector('.find-current')?.scrollIntoView({ block: 'center' })
    }
    input.oninput = () => {
      this.findIndex = 0
      search()
    }
    input.onkeydown = e => {
      if (e.key === 'Enter') {
        e.preventDefault()
        search(e.shiftKey ? -1 : 1)
      }
    }
    const replace = (all: boolean) => {
      const tr = ed.state.tr,
        ranges = matches(tr.doc, this.findTerm)
      if (!ranges.length) return
      for (const range of all ? ranges.reverse() : [ranges[this.findIndex]])
        tr.insertText(replacement.value, range.from, range.to)
      ed.view.dispatch(tr)
      search()
    }
    const replaceBar = h(
      'div',
      'find-row',
      replacement,
      button('Заменить', 'Заменить', () => replace(false), 'text-action'),
      button('Заменить все', 'Все', () => replace(true), 'text-action'),
    )
    replaceBar.hidden = true
    this.findBar.replaceChildren(
      h(
        'div',
        'find-row',
        tool(
          'Поиск и замена',
          'Settings2',
          () => {
            replaceBar.hidden = !replaceBar.hidden
          },
          '',
          18,
        ),
        input,
        count,
        tool('Назад', 'ArrowUp', () => search(-1), '', 18),
        tool('Вперёд', 'ArrowDown', () => search(1), '', 18),
        tool('Закрыть поиск', 'X', () => this.endFind(), '', 18),
      ),
      replaceBar,
    )
    input.focus()
    input.select()
    search()
  }
}

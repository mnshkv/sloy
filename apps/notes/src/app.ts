import {
  NavigationSplitView,
  closeSwipe,
  confirmAction,
  menu,
  toast,
  type Anchor,
  type BarPreference,
  type watchReleases,
} from '@sloy/ui'
import {
  blankNote,
  emptyData,
  noRule,
  noteTitle,
  para,
  type Folder,
  type Library,
  type ListOptions,
  type Note,
  type Operation,
  type Query,
  type Screen,
} from './model'
import type { Notebook } from './store'
import { BrowserPane } from './collection'
import { Writer } from './writer'
import { item, problem, saveSetting, setting } from './ui'
import { editFolder, filterDialog, moveDialog, settings, tagDialog } from './dialogs'
import { importFiles, shareMenu } from './transfer'

export type Preferences = {
  axis: BarPreference
  theme: 'auto' | 'light' | 'dark'
  size: number
  moveChecked: boolean
  math: boolean
  lines: 'blank' | 'grid' | 'lined' | 'dots'
  previews: boolean
  newStyle: 1 | 2 | 3 | 0
}
const defaults: Preferences = {
  axis: 'automatic',
  theme: 'auto',
  size: 17,
  moveChecked: false,
  math: true,
  lines: 'blank',
  previews: true,
  newStyle: 1,
}
const listDefaults: ListOptions = { sort: 'updated', ascending: false, group: true, gallery: false }
export class NotesApp {
  preferences = { ...defaults, ...setting('prefs', defaults) }
  remembered = setting<Record<string, ListOptions>>('sort', {})
  query: Query = { ...listDefaults, folder: 'all', search: '', rule: noRule(), includeFiles: true }
  library!: Library
  selected = new Set<string>()
  selecting = false
  screen: Screen = 'list'
  sidebar = setting('sidebar', true)
  private mediaTheme = matchMedia('(prefers-color-scheme: dark)')
  readonly browser: BrowserPane
  readonly writer: Writer
  checkRelease?: Awaited<ReturnType<typeof watchReleases>>['check']
  applyRelease?: () => Promise<void>
  onReleaseReady?: () => void
  private turn = 0
  private trail: { id: string; offset: number }[] = []
  readonly scene: NavigationSplitView
  private beforeSidebar: Screen = 'list'
  private closing = false
  get active() {
    return this.writer.note?.id
  }
  get trash() {
    return this.query.folder === 'trash'
  }
  get filtered() {
    const r = this.query.rule
    return !!(r.days || r.filters.length || r.folder || r.tags.length)
  }
  get ids() {
    return this.library.sections.flatMap(s => s.items)
  }
  get title() {
    const r = this.query.rule
    return this.query.folder === 'all' && r.tags.length === 1 && !r.filters.length
      ? '#' + r.tags[0]
      : this.book.name(this.query.folder)
  }
  get destination() {
    const f = this.book.folder(this.query.folder)
    return f && !f.rule ? f.id : 'inbox'
  }

  constructor(
    readonly root: HTMLElement,
    readonly book: Notebook,
  ) {
    this.browser = new BrowserPane(this)
    this.writer = new Writer(this)
    this.scene = new NavigationSplitView({
      root,
      panes: { sidebar: this.browser.folders, content: this.browser.list, detail: this.writer.pane },
      current: 'content',
      sidebar: this.sidebar,
      dismissLabel: 'Закрыть папки',
      axis: () => this.preferences.axis,
      onBack: () => this.back(),
      onDismissSidebar: () => this.toggleFolders(),
      onChange: (next, previous) => {
        if (next.keyboard || next.width !== previous.width) this.writer.revealCaret()
        if (
          next.layout !== previous.layout ||
          next.axis !== previous.axis ||
          next.sideBar !== previous.sideBar
        ) {
          this.chrome()
          this.render()
          this.writer.toolbar()
          if (
            !this.scene.stacked &&
            this.screen !== 'folders' &&
            (!this.active || (!this.ids.includes(this.active) && !this.writer.draft))
          )
            void this.first()
        }
      },
    })
    this.mediaTheme.onchange = () => this.theme()
    this.theme()
    this.layout()
    this.writer.pane.addEventListener(
      'pointerdown',
      () => {
        if (!this.scene.stacked && this.active && this.screen === 'list') this.navigate('editor')
      },
      { capture: true },
    )
    this.browser.list.addEventListener('focusin', () => {
      if (!this.scene.stacked && this.screen === 'editor') this.navigate('list')
    })
    book.addEventListener('remote', () => this.remote())
    window.addEventListener('keydown', e => this.key(e))
    window.addEventListener('pagehide', () => {
      void this.writer.flush().catch(problem)
    })
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        void this.writer.onHidden().catch(problem)
      } else {
        void this.book.refreshIfChanged().catch(problem)
        this.render()
      }
    })
  }
  async start() {
    const params = new URLSearchParams(location.search)
    const active = setting('lastNote', '')
    const folder = setting('lastFolder', 'all')
    if (this.book.folder(folder) || ['all', 'trash'].includes(folder)) this.query.folder = folder
    Object.assign(this.query, this.remembered[this.query.folder] || listDefaults)
    this.render()
    const shared = params.get('note') || ''
    if (params.has('new') || params.has('quick'))
      await this.create(params.has('quick') ? 'quick' : undefined)
    else if (shared && this.book.notes.has(shared)) await this.open(shared)
    else if (params.has('search')) this.browser.focusSearch()
    else if (!this.scene.stacked) await this.open(this.ids.includes(active) ? active : this.ids[0], false)
    if (params.size) history.replaceState(null, '', location.pathname)
    this.root.classList.add('ready')
  }

  theme() {
    const prefs = this.preferences
    const dark = prefs.theme === 'dark' || (prefs.theme === 'auto' && this.mediaTheme.matches)
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    document.documentElement.style.setProperty('--font-size', prefs.size + 'px')
    this.chrome()
    saveSetting('prefs', prefs)
  }
  private chrome() {
    const dark = document.documentElement.dataset.theme === 'dark'
    const grouped = this.scene.stacked && this.screen !== 'editor'
    const color = grouped ? (dark ? '#222224' : '#f5f5f7') : dark ? '#19191b' : '#ffffff'
    document.documentElement.style.backgroundColor = color
    const meta = document.querySelector('meta[name="theme-color"]')
    if (meta?.getAttribute('content') !== color) meta?.setAttribute('content', color)
  }
  layout() {
    this.root.dataset.screen = this.screen
    this.chrome()
    this.scene.select(
      ({ folders: 'sidebar', list: 'content', editor: 'detail' } as const)[this.screen],
      this.sidebar,
    )
  }
  navigate(to: Screen | null) {
    if (to === 'folders' && this.screen !== 'folders') this.beforeSidebar = this.screen
    this.screen = this.book.navigate(to)
    this.layout()
  }
  toggleDetail() {
    const opening = !this.scene.detailOnly
    if (opening) this.navigate('editor')
    this.scene.setDetailOnly(opening)
    this.writer.toolbar()
  }
  toggleFolders() {
    if (this.scene.traits.layout === 'columns') {
      this.sidebar = !this.sidebar
      saveSetting('sidebar', this.sidebar)
      this.layout()
      this.render()
    } else {
      this.navigate(this.screen === 'folders' ? this.beforeSidebar : 'folders')
      if (!this.scene.stacked && !this.active && this.screen !== 'folders') void this.first()
    }
  }
  render() {
    if (!this.book.folder(this.query.folder) && !['all', 'trash'].includes(this.query.folder))
      this.query.folder = 'all'
    this.library = this.book.list(this.query)
    this.browser.draw()
  }
  syncStatus() {
    this.render()
    const n = this.writer.note
    document.title = n ? noteTitle(n) + ' — Заметки' : 'Заметки'
  }
  async back() {
    if (this.closing) return
    this.closing = true
    try {
      if (this.scene.overlay) {
        this.toggleFolders()
        return
      }
      if (this.scene.detailOnly) {
        this.toggleDetail()
        return
      }
      if (this.writer.busy) await this.writer.flush()
      if (this.screen === 'editor' && this.trail.length) {
        const prev = this.trail.pop()!
        if (this.book.notes.has(prev.id)) {
          await this.open(prev.id, true, true)
          if (this.active === prev.id) this.writer.restorePosition(prev.offset)
          return
        }
      }
      ++this.turn
      if (this.screen === 'editor') {
        this.writer.editor?.commands.blur()
        if (this.writer.draft) this.writer.empty()
        else this.writer.clearSecret()
      }
      this.navigate(null)
    } catch (err) {
      problem(err)
    } finally {
      this.closing = false
    }
  }
  async remote() {
    const before = this.writer.note
    this.render()
    if (!before || this.writer.busy || this.writer.draft) return
    const current = this.book.notes.get(before.id)
    if (!current || current.revision !== before.revision) {
      await this.open(current?.id || this.ids[0], this.screen === 'editor' && !!current)
    }
  }
  async open(id?: string, show = true, fromLink = false, focus = false): Promise<void> {
    const turn = ++this.turn
    await this.writer.flush()
    if (turn !== this.turn) return
    const note = id ? this.book.notes.get(id) : undefined
    if (note && note === this.writer.note && !focus && !fromLink) {
      if (show) this.navigate('editor')
      this.trail = []
      this.writer.toolbar()
      return
    }
    const value = note ? await this.book.read(note.id) : null
    if (turn !== this.turn) return
    // The previous editor is still interactive during a slow attachment read.
    if (this.writer.busy) await this.writer.flush()
    if (turn !== this.turn) return
    if (note && this.book.notes.get(note.id) !== note) return this.open(id, show, fromLink, focus)
    if (!fromLink) this.trail = []
    if (!note || !value) {
      this.writer.empty()
      if (this.screen === 'editor') this.navigate('list')
    } else {
      if (show) this.navigate('editor')
      this.writer.load(note, value, focus)
      saveSetting('lastNote', note.id)
      if (this.screen === 'folders' && !this.scene.stacked) this.navigate('list')
    }
    this.syncStatus()
  }
  async openLink(id: string) {
    if (!this.book.notes.has(id)) return toast('Связанная заметка не найдена')
    if (id === this.active) return
    if (this.active) this.trail.push({ id: this.active, offset: this.writer.scrollPosition })
    await this.open(id, true, true)
  }
  async first() {
    await this.open(this.ids[0], false)
  }
  async scope(folder: string, tags: string[] = [], keepSearch = false) {
    await this.writer.flush()
    this.query = {
      ...(this.remembered[folder] || listDefaults),
      folder,
      search: keepSearch ? this.query.search : '',
      includeFiles: true,
      rule: { ...noRule(), tags },
    }
    this.selecting = false
    this.selected.clear()
    this.browser.collapsed.clear()
    this.browser.scroller.scrollTop = 0
    saveSetting('lastFolder', folder)
    this.navigate('list')
    this.render()
    if (!this.scene.stacked) await this.first()
    else if (this.active && !this.ids.includes(this.active)) this.writer.empty()
  }
  async changeSearch(value: string) {
    this.query.search = value
    this.browser.scroller.scrollTop = 0
    this.render()
    if (!this.scene.stacked && !this.ids.includes(this.active || '')) await this.first()
  }
  async create(folder = this.destination, data = emptyData()) {
    if (this.writer.busy) await this.writer.flush()
    const tags = this.query.rule.tags
    if (
      this.trash ||
      this.query.search ||
      this.filtered ||
      this.book.folder(this.query.folder)?.rule ||
      (this.query.folder !== 'all' && this.query.folder !== folder)
    ) {
      this.query = {
        ...(this.remembered[folder] || listDefaults),
        folder,
        search: '',
        includeFiles: true,
        rule: noRule(),
      }
      saveSetting('lastFolder', folder)
      if (tags.length && data.doc.content?.length === 1)
        data.doc.content.push(para(tags.map(t => '#' + t).join(' ')))
    }
    this.selecting = false
    this.selected.clear()
    const style = this.preferences.newStyle
    if (data.doc.content?.[0]?.type === 'heading' && !data.doc.content[0].content?.length) {
      data.doc.content[0] = style ? { type: 'heading', attrs: { level: style } } : para('')
    }
    // Keep focus inside the user gesture. Waiting for IndexedDB before focus()
    // can leave a new editor without its on-screen keyboard on iPhone.
    ++this.turn
    this.trail = []
    this.navigate('editor')
    const n = blankNote(folder)
    this.writer.load(n, data, true)
    this.syncStatus()
    this.writer.changed()
    if (this.writer.busy) await this.writer.flush()
    if (!this.writer.draft) this.browser.reveal(n.id)
  }
  async duplicate(id: string) {
    await this.writer.flush()
    const n = this.book.notes.get(id)
    if (!n) return toast('Сначала добавьте текст или вложение')
    const value = await this.book.read(id)
    if ('cipher' in value) return toast('Сначала снимите защиту с заметки')
    const copy = await this.book.save(blankNote(n.folder), value)
    await this.open(copy.id)
    this.browser.reveal(copy.id)
  }
  selection(enabled: boolean) {
    this.selected.clear()
    this.selecting = enabled
    this.render()
  }
  async batch(ids: string[], op: Operation) {
    if (!ids.length) return
    if (
      op === 'purge' &&
      !(await confirmAction(
        'Удалить навсегда?',
        'Эти заметки и все их вложения нельзя будет восстановить.',
        'Удалить',
      ))
    )
      return
    await this.writer.flush()
    if (ids.includes(this.active || '') && this.writer.draft) {
      if (op === 'delete') {
        this.writer.empty()
        this.navigate('list')
        if (!this.scene.stacked) await this.first()
      } else toast('Сначала добавьте текст или вложение')
      return
    }
    const wasActive = this.active && ids.includes(this.active)
    const before = this.ids.indexOf(this.active || '')
    await this.book.batch(ids, op)
    this.selection(false)
    if (wasActive) {
      if (
        op === 'delete' ||
        op === 'restore' ||
        op === 'purge' ||
        (typeof op === 'object' && 'move' in op && !this.ids.includes(this.active!))
      ) {
        if (this.scene.stacked) {
          this.navigate('list')
          this.writer.empty()
          this.render()
        } else await this.open(this.ids[Math.min(Math.max(0, before), this.ids.length - 1)], false)
      } else {
        this.writer.note = this.book.notes.get(this.active!)!
        this.writer.toolbar()
      }
    }
    if (op === 'delete')
      toast(
        ids.length === 1 ? 'Заметка удалена' : 'Заметки удалены',
        { label: 'Отменить', run: () => this.batch(ids, 'restore') },
        5300,
      )
    if (op === 'restore') toast('Восстановлено')
    if (typeof op === 'object' && 'move' in op) toast('Перемещено в «' + this.book.name(op.move) + '»')
  }
  listOptions(update: Partial<ListOptions>) {
    const { sort, ascending, group, gallery } = Object.assign(this.query, update)
    this.remembered[this.query.folder] = { sort, ascending, group, gallery }
    saveSetting('sort', this.remembered)
    this.render()
  }
  panelAction() {
    const { windowSide, axis } = this.scene.traits
    if (windowSide === 'full' || axis !== 'vertical') return false
    return item('Сменить сторону панели', 'ArrowLeftRight', () => this.scene.swapSide())
  }
  listMenu(anchor: Anchor) {
    const q = this.query
    menu(
      anchor,
      [
        item(q.gallery ? 'Показать список' : 'Показать галерею', q.gallery ? 'List' : 'Grid2X2', () =>
          this.listOptions({ gallery: !q.gallery }),
        ),
        item('Выбрать заметки', 'SquareCheckBig', () => this.selection(true)),
        item('Сортировка', 'ArrowUpDown', () =>
          menu(
            anchor,
            [
              ...(['updated', 'created', 'title'] as const).map((key, i) =>
                item(
                  ['По дате изменения', 'По дате создания', 'По названию'][i],
                  i === 2 ? 'ArrowDownAZ' : 'CalendarDays',
                  () => this.listOptions({ sort: key, ascending: i === 2 }),
                  { selected: q.sort === key },
                ),
              ),
              'line',
              item('По возрастанию', 'ArrowUp', () => this.listOptions({ ascending: true }), {
                selected: q.ascending,
              }),
              item('По убыванию', 'ArrowDown', () => this.listOptions({ ascending: false }), {
                selected: !q.ascending,
              }),
            ],
            'Сортировка',
          ),
        ),
        q.sort !== 'title' &&
          item('Группировать по дате', 'CalendarDays', () => this.listOptions({ group: !q.group }), {
            selected: q.group,
          }),
        item('Фильтры', 'ListFilter', () => filterDialog(this)),
        item('Все вложения', 'Paperclip', () => this.browser.attachments()),
        'line',
        !this.trash && item('Импортировать', 'FileUp', () => importFiles(this)),
        !this.trash && item('Быстрая заметка', 'SquarePen', () => this.create('quick')),
        this.trash &&
          item('Очистить корзину', 'Trash2', () => this.batch(this.ids, 'purge'), {
            danger: true,
            disabled: !this.ids.length,
          }),
        this.panelAction(),
        item('Настройки', 'Settings', () => settings(this)),
      ],
      'Действия с папкой',
    )
  }
  rowMenu(n: Note, anchor: Anchor) {
    const ids = [n.id]
    if (n.deleted)
      return menu(anchor, [
        item('Восстановить', 'RotateCcw', () => this.batch(ids, 'restore')),
        item('Удалить навсегда', 'Trash2', () => this.batch(ids, 'purge'), { danger: true }),
      ])
    menu(anchor, [
      item(n.pinned ? 'Открепить' : 'Закрепить', n.pinned ? 'PinOff' : 'Pin', () =>
        this.batch(ids, { pin: !n.pinned }),
      ),
      item('Переместить', 'FolderInput', () => moveDialog(this, ids)),
      !n.locked && item('Дублировать', 'Copy', () => this.duplicate(n.id)),
      !n.locked && item('Поделиться', 'Share', () => shareMenu(this, n, anchor)),
      item(
        n.locked ? 'Открыть заметку' : 'Установить пароль',
        n.locked ? 'LockKeyholeOpen' : 'LockKeyhole',
        async () => {
          await this.open(n.id)
          if (n.locked) this.writer.requestUnlock()
          else this.writer.lockDialog()
        },
      ),
      'line',
      item('Удалить', 'Trash2', () => this.batch(ids, 'delete'), { danger: true }),
    ])
  }
  folderMenu(f: Folder, anchor: Anchor) {
    const fixed = ['inbox', 'quick'].includes(f.id)
    menu(anchor, [
      !fixed &&
        item(f.rule ? 'Изменить смарт-папку' : 'Изменить папку', 'FolderPen', () => editFolder(this, f)),
      !f.rule && item('Новая вложенная папка', 'FolderPlus', () => editFolder(this, undefined, f.id)),
      !f.rule && item('Новая заметка', 'SquarePen', () => this.create(f.id)),
      !fixed &&
        item(
          'Удалить папку',
          'Trash2',
          async () => {
            if (
              !(await confirmAction(
                'Удалить «' + f.name + '»?',
                f.rule
                  ? 'Заметки останутся в своих папках.'
                  : 'Вложенные папки тоже исчезнут. Заметки переместятся в «Недавно удалённые».',
                'Удалить',
              ))
            )
              return
            await this.writer.flush()
            await this.book.deleteFolder(f.id)
            await this.scope('all')
          },
          { danger: true },
        ),
    ])
  }
  tagMenu(tag: string, anchor: Anchor) {
    menu(anchor, [
      item('Создать смарт-папку', 'FolderCog', () =>
        editFolder(this, undefined, undefined, { ...noRule(), tags: [tag] }),
      ),
      item('Переименовать тег', 'Pencil', () => tagDialog(this, tag, false)),
      item('Удалить тег', 'Trash2', () => tagDialog(this, tag, true), { danger: true }),
    ])
  }
  private key(e: KeyboardEvent) {
    if (document.querySelector('dialog[open]')) return
    if (e.key === 'Escape') {
      closeSwipe()
      e.preventDefault()
      if (this.scene.overlay) this.toggleFolders()
      else if (this.scene.detailOnly) this.toggleDetail()
      else if (this.selecting) this.selection(false)
      else if (this.writer.finding) this.writer.endFind()
      else if (this.query.search) void this.changeSearch('')
      else if (this.scene.stacked && this.screen !== 'folders') void this.back()
    }
    if ((e.metaKey || e.ctrlKey) && !e.altKey) {
      const key = e.code
      if (key === 'KeyF' || (key === 'KeyK' && document.activeElement !== this.writer.editor?.view.dom)) {
        e.preventDefault()
        if (
          !e.shiftKey &&
          key === 'KeyF' &&
          this.writer.editor &&
          (!this.scene.stacked || this.screen === 'editor')
        )
          this.writer.find()
        else this.browser.focusSearch()
      } else if (key === 'KeyN' || (key === 'KeyO' && e.shiftKey)) {
        e.preventDefault()
        void this.create()
      } else if (key === 'KeyS') {
        e.preventDefault()
        void this.writer.flush().then(() => toast('Сохранено на устройстве'))
      }
    }
  }
}

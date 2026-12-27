import {
  bindSearch,
  button,
  closeSwipe,
  contextActions,
  h,
  navigationContent,
  SectionList,
  sheet,
  swipeActions,
  Toolbar,
  type Child,
} from '@sloy/ui'
import {
  mediaIn,
  noteTitle,
  countLabel,
  shortDate,
  filtering,
  noRule,
  type Note,
  type Folder,
} from './model'
import type { NotesApp } from './app'
import { icon, saveSetting, setting, tool, type Glyph } from './ui'
import { editFolder, filterDialog, moveDialog, settings } from './dialogs'

function heading(title: string, open: boolean, on: () => unknown, extra?: Child) {
  return h(
    'button',
    { type: 'button', class: 'group-title', 'aria-expanded': String(open), onclick: on },
    extra,
    h('span', '', title),
    icon(open ? 'ChevronDown' : 'ChevronRight', 15),
  )
}
const pick = (set: Set<string>, s: string) => {
  if (!set.delete(s)) set.add(s)
}

export class BrowserPane {
  folders = h('nav', { class: 'folders pane', 'aria-label': 'Папки' })
  list = h('section', { class: 'list pane', 'aria-label': 'Список заметок' })
  scroller = h('div', 'list-scroll scroll')
  private rows = new SectionList<string>(this.scroller)
  collapsed = new Set<string>()
  private hiddenFolders = new Set<string>(setting('closed', []))
  private tree = h('div', 'folder-scroll scroll')
  private search = h('input', {
    type: 'search',
    placeholder: 'Поиск',
    'aria-label': 'Поиск заметок',
    autocomplete: 'off',
    spellcheck: false,
  })
  private title = h('h1', '')
  private listHeader = h('header', 'list-head')
  private filters = h('div', 'active-filters')
  private bottom = h('footer', 'list-foot')
  private sidebarBottom = h('footer', 'folder-foot')
  private mobileTop = h('div', 'mobile-top')
  private folderTools = h('div', 'folder-tools')
  private pics = new Map<string, { id: string; url: string; img: HTMLImageElement }>()
  private cleanups = new WeakMap<HTMLElement, () => void>()
  private queryInput: ReturnType<typeof bindSearch>
  private editing = false
  private folderState?: { folders: Folder[]; key: string }
  private controlsKey?: string
  private listBar = new Toolbar({ label: 'Действия списка', overflowLabel: 'Ещё действия списка' })
  private folderBar = new Toolbar({ label: 'Действия с папками', overflowLabel: 'Ещё действия с папками' })

  constructor(private app: NotesApp) {
    const brand = h(
      'div',
      'brand',
      h('img', { src: './icon.svg', alt: '', width: 32, height: 32 }),
      h('h1', '', 'Заметки'),
    )
    this.folders.append(
      navigationContent(
        h(
          'header',
          'folder-head',
          brand,
          tool('Скрыть папки', 'PanelLeft', () => app.toggleFolders(), 'folder-toggle', 21),
          button(
            'Изменить папки',
            'Править',
            () => {
              this.editing = !this.editing
              this.draw()
            },
            'edit-folders',
          ),
        ),
        this.tree,
        this.sidebarBottom,
      ),
      this.folderBar.el,
    )
    this.listHeader.append(this.title, this.folderTools)
    this.queryInput = bindSearch(this.search, {
      change: value => void app.changeSearch(value),
      submit: () => {
        if (app.ids[0]) void app.open(app.ids[0])
      },
    })
    this.search.onfocus = () => {
      this.list.classList.add('searching')
    }
    this.search.onblur = () => {
      this.list.classList.remove('searching')
    }
    const bar = h(
      'div',
      'search-bar',
      icon('Search', 18),
      this.search,
      tool('Очистить поиск', 'CircleX', this.queryInput.clear, 'search-x', 16),
      tool('Фильтры', 'ListFilter', () => filterDialog(app), 'search-filter', 18),
    )
    this.list.append(
      navigationContent(
        this.mobileTop,
        this.listHeader,
        h('div', 'search-wrap', bar),
        this.filters,
        this.scroller,
        this.bottom,
      ),
      this.listBar.el,
    )
    this.scroller.addEventListener(
      'scroll',
      () => {
        this.list.classList.toggle('scrolled', this.scroller.scrollTop > 2)
      },
      { passive: true },
    )
    this.list.addEventListener('pointerdown', e => {
      if (!(e.target as Element).closest('.swipe')) closeSwipe()
    })
    this.scroller.addEventListener('keydown', e => {
      const row = (e.target as Element).closest<HTMLButtonElement>('.note-row')
      if (!row) return
      if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
        e.preventDefault()
        const keys = app.library.sections.flatMap(s => (this.collapsed.has(s.title) ? [] : s.items))
        const index = keys.indexOf(row.dataset.note!)
        const next =
          e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? keys.length - 1
              : index + (e.key === 'ArrowDown' ? 1 : -1)
        if (keys[next]) this.reveal(keys[next])?.focus({ preventScroll: true })
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        void app.batch([row.dataset.note!], app.trash ? 'purge' : 'delete')
      }
    })
  }
  focusSearch() {
    this.app.navigate('list')
    this.search.focus()
    this.search.select()
  }
  reveal(id: string) {
    const node = this.rows.reveal(id)
    return node?.matches('.note-row') ? node : node?.querySelector<HTMLElement>('.note-row')
  }
  private toggle(id: string) {
    pick(this.hiddenFolders, id)
    saveSetting('closed', [...this.hiddenFolders])
    this.drawFolders()
  }
  private drawFolders() {
    const a = this.app,
      { book, query: q, library } = a
    const key = JSON.stringify([
      q.folder,
      q.rule.tags,
      this.editing,
      [...this.hiddenFolders],
      library.counts,
      Object.keys(library.tags),
    ])
    if (this.folderState?.folders === book.folders && this.folderState.key === key) return
    this.folderState = { folders: book.folders, key }
    const savedTop = this.tree.scrollTop
    const byParent = new Map<string | null, Folder[]>()
    for (const folder of book.folders) {
      const siblings = byParent.get(folder.parent)
      if (siblings) siblings.push(folder)
      else byParent.set(folder.parent, [folder])
    }
    const special = (id: string): Glyph =>
      id === 'all' ? 'SquareStack' : id === 'trash' ? 'Trash2' : id === 'quick' ? 'SquarePen' : 'Folder'
    const folderRow = (id: string, depth = 0, f?: Folder): HTMLElement => {
      const chosen = id === q.folder && !q.rule.tags.length
      const row = h('div', { class: 'folder-line' + (chosen ? ' chosen' : ''), 'data-folder': id })
      row.style.setProperty('--depth', String(depth))
      const children = byParent.get(id) ?? []
      const closed = this.hiddenFolders.has(id)
      const open = h(
        'button',
        {
          type: 'button',
          class: 'folder-name',
          'aria-current': chosen ? 'page' : undefined,
          onclick: () => {
            if (this.editing && f && !['quick', 'inbox'].includes(id)) editFolder(a, f)
            else void a.scope(id)
          },
        },
        icon(f?.rule ? 'FolderCog' : special(id), 20),
        h('span', 'ellipsis', book.name(id)),
        h('span', 'folder-count', String(library.counts[id] || 0)),
      )
      if (f) {
        contextActions(open, anchor => a.folderMenu(f, anchor))
        if (!f.rule) {
          open.ondragover = e => {
            if (e.dataTransfer?.types.includes('application/x-note')) {
              e.preventDefault()
              row.classList.add('target')
            }
          }
          open.ondragleave = () => row.classList.remove('target')
          open.ondrop = e => {
            row.classList.remove('target')
            e.preventDefault()
            const note = e.dataTransfer?.getData('application/x-note')
            if (note && book.notes.has(note))
              void a.batch(a.selected.has(note) ? [...a.selected] : [note], { move: id })
          }
        }
      }
      row.append(open)
      if (f && (!['quick', 'inbox'].includes(id) || children.length))
        row.append(
          tool(
            'Действия с папкой «' + f.name + '»',
            'Ellipsis',
            b => a.folderMenu(f, b),
            'folder-actions',
            17,
          ),
        )
      if (children.length)
        row.append(
          tool(
            closed ? 'Развернуть' : 'Свернуть',
            closed ? 'ChevronRight' : 'ChevronDown',
            () => this.toggle(id),
            'tree-fold',
            15,
          ),
        )
      return h('div', 'branch', row, ...(closed ? [] : children.map(c => folderRow(c.id, depth + 1, c))))
    }
    const entries = byParent.get(null) ?? []
    const system = entries.filter(f => ['quick', 'inbox'].includes(f.id))
    const custom = entries.filter(f => !['quick', 'inbox'].includes(f.id))
    const tags = Object.keys(library.tags).sort((x, y) => x.localeCompare(y, 'ru'))
    const block = (key: string, name: string, content: Child[]) => {
      const open = !this.hiddenFolders.has(key)
      return h(
        'section',
        'folder-group',
        heading(name, open, () => this.toggle(key)),
        open && h('div', 'folder-content', ...content),
      )
    }
    this.tree.replaceChildren(
      block('device', 'На устройстве', [
        folderRow('all'),
        ...system.map(f => folderRow(f.id, 0, f)),
        folderRow('trash'),
      ]),
      block('custom', 'Папки', [
        ...custom.map(f => folderRow(f.id, 0, f)),
        !custom.length && button('Создать папку', 'Создать папку', () => editFolder(a), 'inline-create'),
      ]),
      ...(tags.length
        ? [
            block('tags', 'Теги', [
              h(
                'div',
                'tag-cloud',
                ...tags.map(tag => {
                  const active = q.rule.tags.includes(tag)
                  const pill = button(
                    '#' + tag,
                    '#' + tag,
                    () => {
                      const tags = new Set(a.query.rule.tags)
                      pick(tags, tag)
                      void a.scope('all', [...tags])
                    },
                    'tag-pill' + (active ? ' active' : ''),
                  )
                  pill.setAttribute('aria-pressed', String(active))
                  contextActions(pill, anchor => a.tagMenu(tag, anchor))
                  return pill
                }),
              ),
            ]),
          ]
        : []),
    )
    this.tree.scrollTop = savedTop
    this.folderBar.set([
      {
        placement: this.editing ? 'confirmation' : 'primary',
        button: tool(this.editing ? 'Готово' : 'Изменить папки', this.editing ? 'Check' : 'Pencil', () => {
          this.editing = !this.editing
          this.drawFolders()
        }),
      },
      { placement: 'secondary', button: tool('Настройки', 'Settings', () => settings(a)) },
      { placement: 'compose', button: tool('Новая папка', 'FolderPlus', () => editFolder(a)) },
    ])
    this.folders.querySelector('.edit-folders')!.textContent = this.editing ? 'Готово' : 'Править'
    this.folders.classList.toggle('editing', this.editing)
    this.sidebarBottom.replaceChildren(
      button('Новая папка', h('span', 'add-folder', icon('FolderPlus', 21), 'Новая папка'), () =>
        editFolder(a),
      ),
      tool('Настройки', 'Settings', () => settings(a), 'settings', 20),
    )
  }

  private async thumbnail(img: HTMLImageElement, n: Note) {
    const cached = this.pics.get(n.id)
    if (cached?.id === n.preview) {
      cached.img = img
      img.src = cached.url
      return
    }
    try {
      const key = n.preview
      if (!key) return
      const file = await this.app.book.thumbnail(n.id, key)
      if (!file || !img.isConnected || this.app.book.notes.get(n.id)?.preview !== key) return
      const url = URL.createObjectURL(file)
      const old = this.pics.get(n.id)
      if (old) URL.revokeObjectURL(old.url)
      this.pics.set(n.id, { id: key, url, img })
      img.src = url
    } catch {
      img.remove()
    }
  }
  private row = (id: string) => {
    const a = this.app,
      n = a.book.notes.get(id)!,
      q = a.query
    const active = a.active === id && !a.selecting
    const pr = n.text
      .slice(0, 400)
      .split('\n')
      .map(x => x.trim())
      .filter(Boolean)
    const thumb =
      n.preview && a.preferences.previews ? h('img', { class: 'thumb', alt: '', loading: 'lazy' }) : null
    if (thumb) void this.thumbnail(thumb, n)
    const chosen = a.selected.has(id)
    const select = () => {
      if (a.selecting) {
        pick(a.selected, id)
        this.draw()
        this.reveal(id)
      } else void a.open(id)
    }
    const time = n.deleted ?? (q.sort === 'created' ? n.created : n.updated)
    const preview = n.locked
      ? 'Защищено паролем'
      : pr.length
        ? n.todos
          ? pr.join(', ')
          : pr.join(' ')
        : n.keywords.trim() || 'Нет дополнительного текста'
    const summary = String(preview).slice(0, 300)
    const title = h('div', 'row-title ellipsis', n.locked && icon('LockKeyhole', 14), noteTitle(n))
    const label = h('span', 'row-info', icon('Folder', 13), h('span', 'ellipsis', a.book.name(n.folder)))
    const row = h(
      'button',
      {
        class: 'note-row' + (active ? ' current' : '') + (a.selecting && chosen ? ' chosen-row' : ''),
        'data-note': id,
        'aria-current': active ? 'true' : undefined,
        draggable: !a.scene.stacked && !a.trash ? 'true' : 'false',
        'aria-label':
          noteTitle(n) +
          (n.locked ? ', защищено паролем' : '') +
          (a.selecting && chosen ? ', выбрано' : ''),
        onclick: select,
        ondragstart: (e: DragEvent) => {
          e.dataTransfer?.setData('application/x-note', id)
        },
      },
      a.selecting && icon(chosen ? 'CircleCheck' : 'Circle', 22, 'row-select' + (chosen ? ' checked' : '')),
      h(
        'div',
        'row-txt',
        title,
        h(
          'div',
          'row-summary',
          h('time', '', shortDate(time)),
          n.todos > 0 && icon('ListChecks', 15),
          !n.todos && n.kinds.includes('audio') && icon('AudioLines', 15),
          h('span', 'ellipsis', summary),
        ),
        (q.folder === 'all' || a.trash || !!a.book.folder(q.folder)?.rule) && label,
      ),
      thumb,
    )
    const context = !a.selecting ? contextActions(row, anchor => a.rowMenu(n, anchor)) : undefined
    let swipe: (() => void) | undefined
    const release = () => {
      context?.()
      swipe?.()
      const pic = thumb && this.pics.get(id)
      // A replacement row may already have adopted this URL.
      if (pic && pic.img === thumb) {
        URL.revokeObjectURL(pic.url)
        this.pics.delete(id)
      }
    }
    if (a.selecting || q.gallery) {
      this.cleanups.set(row, release)
      return row
    }
    const wrap = h('div', active ? 'swipe selected' : 'swipe')
    wrap.append(row)
    this.cleanups.set(wrap, release)
    swipe = swipeActions(wrap, row, 65, a.trash ? 65 : 130, () => {
      const behind = h(
        'div',
        'slide-actions',
        a.trash
          ? tool('Восстановить', 'RotateCcw', () => a.batch([id], 'restore'), 'restore-action')
          : tool(
              n.pinned ? 'Открепить' : 'Закрепить',
              n.pinned ? 'PinOff' : 'Pin',
              () => a.batch([id], { pin: !n.pinned }),
              'pin-action',
            ),
        h('span', 'spacer'),
        !a.trash && tool('Переместить', 'FolderInput', () => moveDialog(a, [id]), 'move-action'),
        tool(
          a.trash ? 'Удалить навсегда' : 'Удалить',
          'Trash2',
          () => a.batch([id], a.trash ? 'purge' : 'delete'),
          'delete-action',
        ),
      )
      behind.setAttribute('aria-hidden', 'true')
      behind.querySelectorAll('button').forEach(b => (b.tabIndex = -1))
      return behind
    })
    return wrap
  }

  private drawControls() {
    const a = this.app,
      { library, query: q } = a
    // Selection actions capture their exact set of ids. Outside selection
    // mode the same buttons stay live while editing or narrowing a search.
    const key = a.selecting
      ? undefined
      : JSON.stringify([a.trash, a.sidebar, a.scene.traits.layout, q.rule])
    if (key !== undefined && this.controlsKey === key) {
      const count = this.bottom.querySelector('.total')!
      const label = countLabel(library.total)
      if (count.textContent !== label) count.textContent = label
      return
    }
    this.controlsKey = key
    const compose = () => tool('Новая заметка', 'SquarePen', () => a.create(), 'compose', 21)
    const menu = () => tool('Действия с папкой', 'CircleEllipsis', b => a.listMenu(b), 'more-folders', 22)
    const done = () => button('Готово', 'Готово', () => a.selection(false), 'done')
    const selectAll = () =>
      button(
        'Выбрать все',
        a.selected.size === a.ids.length ? 'Снять все' : 'Выбрать все',
        () => {
          a.selected = new Set(a.selected.size === a.ids.length ? [] : a.ids)
          this.draw()
        },
        'select-all',
      )
    this.mobileTop.replaceChildren(
      a.selecting
        ? selectAll()
        : button(
            'Папки',
            h('span', 'back-label', icon('ChevronLeft', 23), 'Папки'),
            () => a.navigate('folders'),
            'back-folders',
          ),
      a.selecting ? done() : menu(),
    )
    const remove = tool(
      'Удалить',
      'Trash2',
      () => a.batch([...a.selected], a.trash ? 'purge' : 'delete'),
      'sl-danger',
    )
    const move = tool(a.trash ? 'Вернуть' : 'Переместить', a.trash ? 'RotateCcw' : 'FolderInput', () =>
      a.trash ? a.batch([...a.selected], 'restore') : moveDialog(a, [...a.selected]),
    )
    remove.disabled = move.disabled = !a.selected.size
    const selectedAll = a.selecting && a.selected.size === library.total
    this.listBar.set(
      a.selecting
        ? [
            { placement: 'confirmation', button: tool('Готово', 'Check', () => a.selection(false)) },
            {
              placement: 'primary',
              button: tool(
                selectedAll ? 'Снять все' : 'Выбрать все',
                selectedAll ? 'Circle' : 'CircleCheck',
                () => {
                  a.selected = new Set(selectedAll ? [] : a.ids)
                  this.draw()
                },
              ),
            },
            { placement: 'bottom', button: move },
            { placement: 'bottom', button: remove },
          ]
        : [
            {
              placement: 'navigation',
              button: tool('Папки', 'ChevronLeft', () => a.navigate('folders'), '', 25),
            },
            { placement: 'primary', button: menu() },
            !a.trash && { placement: 'compose', button: compose() },
          ],
    )
    this.folderTools.replaceChildren(
      ...(a.selecting ? [done()] : [menu(), ...(a.trash ? [] : [compose()])]),
    )
    const existing = this.listHeader.querySelector('.show-folders')
    if ((!a.sidebar || a.scene.traits.layout !== 'columns') && !existing)
      this.listHeader.prepend(
        tool('Показать папки', 'PanelLeft', () => a.toggleFolders(), 'show-folders', 20),
      )
    if (a.sidebar && a.scene.traits.layout === 'columns') existing?.remove()
    this.filters.replaceChildren()
    if (a.filtered) {
      const tags = q.rule.tags.map(t => '#' + t),
        terms = q.rule.filters.map(f => filtering[f])
      this.filters.append(
        button(
          'Изменить фильтры',
          h('span', 'ellipsis', [...tags, ...terms].join(', ') || 'Фильтры'),
          () => filterDialog(a),
          'filter-caption',
        ),
        tool(
          'Сбросить фильтры',
          'X',
          () => {
            a.query.rule = noRule()
            void a.changeSearch(a.query.search)
          },
          '',
          16,
        ),
      )
    }
    if (a.trash)
      this.filters.append(h('p', 'trash-info', 'Заметки хранятся здесь 30 дней, затем удаляются навсегда.'))
    if (a.selecting) {
      const ids = [...a.selected]
      const operation = (text: string, fn: () => unknown, cls = '') => {
        const b = button(text, text, fn, cls)
        b.disabled = !ids.length
        return b
      }
      this.bottom.replaceChildren(
        selectAll(),
        a.trash
          ? operation('Вернуть', () => a.batch(ids, 'restore'))
          : operation('Переместить', () => moveDialog(a, ids)),
        operation('Удалить', () => a.batch(ids, a.trash ? 'purge' : 'delete'), 'sl-danger'),
      )
    } else
      this.bottom.replaceChildren(
        h('span', 'total', countLabel(library.total)),
        ...(a.trash ? [] : [compose()]),
      )
  }

  draw() {
    const a = this.app,
      { library, query: q } = a
    const focused = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-note]')
      ?.dataset.note
    this.drawFolders()
    this.list.classList.toggle('gallery', q.gallery)
    this.list.classList.toggle('selecting', a.selecting)
    this.list.classList.toggle('has-query', !!q.search)
    this.list.classList.toggle('filtered', a.filtered)
    this.queryInput.update(q.search)
    const title = a.selecting ? 'Выбрано: ' + a.selected.size : a.title
    if (this.title.textContent !== title) this.title.textContent = title
    this.drawControls()
    const header = (title: string) =>
      heading(
        title,
        !this.collapsed.has(title),
        () => {
          pick(this.collapsed, title)
          this.draw()
        },
        title === 'Закреплённые' && icon('Pin', 15, 'pin-glyph'),
      )
    const empty =
      q.search || a.filtered ? 'Ничего не найдено' : a.trash ? 'Здесь пока пусто' : 'Нет заметок'
    const today = new Date().toDateString()
    const showFolder = q.folder === 'all' || a.trash || !!a.book.folder(q.folder)?.rule
    // The gallery has multi-line titles. In list mode the title, preview and
    // optional folder are single lines, with space for the largest thumbnail.
    const compact = a.scene.stacked && a.scene.vertical
    this.rows.update(library.sections, {
      window: q.gallery ? undefined : { rowHeight: showFolder ? (compact ? 90 : 94) : compact ? 76 : 84 },
      key: id => id,
      version: id => {
        const n = a.book.notes.get(id)!
        return [
          n,
          a.active === id,
          a.selecting,
          a.selected.has(id),
          q.gallery,
          q.folder,
          q.sort,
          a.trash,
          a.preferences.previews,
          a.scene.stacked,
          a.book.name(n.folder),
          showFolder,
          today,
        ]
      },
      header,
      headerVersion: title => [this.collapsed.has(title)],
      footerVersion: () => [library.total],
      cell: this.row,
      release: node => this.cleanups.get(node)?.(),
      collapsed: this.collapsed,
      footer:
        a.scene.vertical && a.scene.stacked
          ? () => h('p', 'inline-count', countLabel(library.total))
          : undefined,
      empty: () =>
        h(
          'div',
          'empty-state',
          icon(q.search ? 'Search' : a.trash ? 'Trash2' : 'NotebookText', 40),
          h('h3', '', empty),
          q.search || a.filtered
            ? button(
                'Сбросить поиск',
                'Сбросить поиск',
                () => {
                  q.rule = noRule()
                  void a.changeSearch('')
                },
                'text-action',
              )
            : !a.trash && button('Создать заметку', 'Создать заметку', () => a.create(), 'text-action'),
        ),
    })
    if (focused && !this.list.inert)
      this.scroller
        .querySelector<HTMLElement>('[data-note="' + CSS.escape(focused) + '"]')
        ?.focus({ preventScroll: true })
  }

  async attachments() {
    const a = this.app
    const body = h('div', 'attachment-grid')
    const view = sheet('Вложения', [body], {
      done: 'Готово',
      onClose: () => urls.forEach(url => URL.revokeObjectURL(url)),
    })
    const urls: string[] = []
    for (const id of a.ids) {
      const n = a.book.notes.get(id)!
      if (n.locked || !n.kinds.length) continue
      const data = await a.book.read(id)
      if (!view.el.isConnected) return
      if (!('doc' in data)) continue
      for (const node of mediaIn(data.doc)) {
        const file = data.assets[node.attrs!.id]
        if (!file) continue
        const picture = file.type.startsWith('image/')
        const url = picture ? URL.createObjectURL(file) : ''
        if (url) urls.push(url)
        body.append(
          button(
            node.attrs!.name,
            h(
              'div',
              'attachment-entry',
              picture
                ? h('img', { src: url, alt: '' })
                : icon(file.type.startsWith('audio/') ? 'AudioLines' : 'FileText', 36),
              h('span', 'ellipsis', node.attrs!.name),
              h('small', 'ellipsis', noteTitle(n)),
            ),
            () => {
              view.close()
              void a.open(id)
            },
          ),
        )
      }
    }
    if (!body.children.length) body.append(h('p', 'tip', 'В этих заметках нет вложений.'))
  }
}

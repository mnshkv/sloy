import { button, confirmAction, confirmDiscard, h, keyId, sheet, buildId } from '@sloy/ui'
import { check, field, group, line, option, select } from './ui'
import { filtering, noRule, type Folder, type Rule } from './model'
import type { NotesApp, Preferences } from './app'
import { backup, importFiles } from './transfer'

function folders(app: NotesApp, skip?: string) {
  const choices: Record<string, string> = {}
  const add = (parent: string | null, depth: number) => {
    for (const f of app.book.folders) {
      if (f.parent !== parent || f.id === skip || f.rule || Object.hasOwn(choices, f.id)) continue
      choices[f.id] = '— '.repeat(depth) + f.name
      add(f.id, depth + 1)
    }
  }
  add(null, 0)
  return choices
}

export function moveDialog(app: NotesApp, ids: string[]) {
  const choices = folders(app)
  const box = sheet('Переместить в', [
    group(
      ...Object.entries(choices).map(([id, title]) =>
        option(title, 'Folder', async () => {
          box.close()
          await app.batch(ids, { move: id })
        }),
      ),
    ),
    group(
      option('Новая папка', 'FolderPlus', () => {
        box.close()
        editFolder(app, undefined, undefined, undefined, ids)
      }),
    ),
  ])
}

function ruleForm(app: NotesApp, initial: Rule) {
  const rule = structuredClone(initial)
  const mode = select('Совпадение', { all: 'Все условия', any: 'Любое условие' }, rule.any ? 'any' : 'all')
  const period = select(
    'Период',
    { 0: 'Любое время', 1: 'За сутки', 7: 'За 7 дней', 30: 'За 30 дней', 365: 'За год' },
    String(rule.days),
  )
  const date = select(
    'По дате',
    { updated: 'Изменения', created: 'Создания' },
    rule.created ? 'created' : 'updated',
  )
  const scope = select('Исходная папка', { '': 'Любая', ...folders(app) }, rule.folder)
  const toggles = (values: string[], options: Record<string, string>) =>
    h(
      'div',
      'form-tags',
      ...Object.entries(options).map(([id, label]) => {
        const b = button(
          label,
          label,
          () => {
            if (values.includes(id)) values.splice(values.indexOf(id), 1)
            else values.push(id)
            b.classList.toggle('active', values.includes(id))
            b.setAttribute('aria-pressed', String(values.includes(id)))
          },
          'tag-pill' + (values.includes(id) ? ' active' : ''),
        )
        b.setAttribute('aria-pressed', String(values.includes(id)))
        return b
      }),
    )
  const tagOptions = Object.fromEntries(
    [...new Set([...Object.keys(app.library.tags), ...rule.tags])].map(tag => [tag, '#' + tag]),
  )
  const form = h(
    'div',
    'conditions',
    group(line('Совпадение', mode), line('Папка', scope)),
    Object.keys(tagOptions).length > 0 && h('p', 'form-caption', 'Теги'),
    toggles(rule.tags, tagOptions),
    h('p', 'form-caption', 'Содержимое'),
    toggles(rule.filters, filtering),
    group(line('По дате', date), line('Период', period)),
  )
  const get = (): Rule => ({
    ...rule,
    folder: scope.value,
    any: mode.value === 'any',
    days: Number(period.value),
    created: date.value === 'created',
  })
  return { form, get }
}

export function filterDialog(app: NotesApp) {
  const rules = ruleForm(app, app.query.rule)
  const files = check('Искать во вложениях', app.query.includeFiles)
  const dialog = sheet(
    'Фильтры',
    [
      rules.form,
      group(line('Искать во вложениях', files)),
      group(
        option('Сохранить как смарт-папку', 'FolderCog', () => {
          dialog.close()
          editFolder(app, undefined, undefined, rules.get())
        }),
        option('Сбросить фильтры', 'RotateCcw', () => {
          dialog.close()
          app.query.rule = noRule()
          app.query.includeFiles = true
          void app.changeSearch(app.query.search)
        }),
      ),
    ],
    {
      label: 'Готово',
      submit: async () => {
        app.query.rule = rules.get()
        app.query.includeFiles = files.checked
        await app.changeSearch(app.query.search)
      },
    },
  )
}

export function editFolder(
  app: NotesApp,
  existing?: Folder,
  parent?: string,
  initial?: Rule,
  move?: string[],
) {
  const title = field('Название папки', existing?.name)
  title.maxLength = 96
  title.required = true
  const choices = folders(app, existing?.id)
  const section = select(
    'Размещение',
    { '': 'На устройстве', ...choices },
    parent || existing?.parent || '',
  )
  const smart = check('Смарт-папка', !!(existing?.rule || initial))
  const rules = ruleForm(app, existing?.rule || initial || noRule())
  smart.onchange = () => {
    rules.form.hidden = !smart.checked
  }
  rules.form.hidden = !smart.checked
  const snapshot = () =>
    JSON.stringify([title.value.trim(), section.value, smart.checked ? rules.get() : null])
  const original = snapshot()
  const id = existing?.id || keyId()
  sheet(
    existing ? 'Изменить папку' : 'Новая папка',
    [
      group(title, line('Размещение', section), !existing && !move && line('Смарт-папка', smart)),
      rules.form,
      !existing &&
        !move &&
        h(
          'p',
          'tip',
          'Смарт-папка показывает заметки по заданным условиям, сохраняя их в исходных папках.',
        ),
    ],
    {
      label: existing ? 'Готово' : 'Создать',
      beforeDismiss: (_reason, signal) =>
        snapshot() === original || confirmDiscard('Вы изменили название или параметры папки.', signal),
      submit: async () => {
        await app.writer.flush()
        const rule = smart.checked ? rules.get() : null
        if (rule && !rule.days && !rule.tags.length && !rule.filters.length && !rule.folder)
          throw new Error('Выберите хотя бы одно условие')
        const f = {
          id,
          name: title.value.trim(),
          parent: section.value || null,
          rule,
          order: existing?.order ?? Math.max(0, ...app.book.folders.map(f => f.order)) + 1,
        }
        await app.book.putFolder(f)
        if (move) await app.batch(move, { move: id })
        if (!existing) await app.scope(id)
        else app.render()
      },
    },
  )
  title.focus()
  title.select()
}

export function tagDialog(app: NotesApp, tag: string, remove: boolean) {
  const name = field('Название тега', tag)
  const total = app.library.tags[tag]
  const info = remove
    ? 'Тег #' + tag + ' будет удалён из незаблокированных заметок вне корзины.'
    : 'Изменение коснётся незаблокированных заметок вне корзины и условий смарт-папок.'
  sheet(
    remove ? 'Удалить тег?' : 'Изменить тег',
    [!remove && name, h('p', 'tip', info + ' Заметок: ' + total + '.')],
    {
      danger: remove,
      label: remove ? 'Удалить' : 'Готово',
      submit: async () => {
        const next = name.value.trim().replace(/^#/, '').toLowerCase()
        if (!remove && (!/^[\p{L}\p{N}_-]+$/u.test(next) || !/[\p{L}\p{N}]/u.test(next)))
          throw new Error('Введите одно слово без пробелов')
        await app.writer.flush()
        await app.book.changeTag(tag, remove ? null : next)
        await app.scope('all', remove ? [] : [next])
      },
    },
  )
  if (!remove) {
    name.focus()
    name.select()
  }
}

export function settings(app: NotesApp) {
  const prefs = app.preferences
  const theme = select(
    'Оформление',
    { auto: 'Как в системе', light: 'Светлое', dark: 'Тёмное' },
    prefs.theme,
  )
  const size = select(
    'Размер текста',
    { 15: 'Маленький', 17: 'Обычный', 19: 'Крупный', 22: 'Очень крупный' },
    String(prefs.size),
  )
  const newStyle = select(
    'Новая заметка',
    { 1: 'Название', 2: 'Заголовок', 3: 'Подзаголовок', 0: 'Текст' },
    String(prefs.newStyle),
  )
  const axis = select(
    'Панель инструментов',
    { automatic: 'Автоматически', vertical: 'Сбоку', horizontal: 'Сверху и снизу' },
    prefs.axis,
  )
  const paper = select(
    'Фон бумаги',
    { blank: 'Без линий', lined: 'В линейку', grid: 'В клетку', dots: 'В точку' },
    prefs.lines,
  )
  const checked = check('Выполненные вниз', prefs.moveChecked),
    math = check('Вычисления', prefs.math),
    previews = check('Миниатюры', prefs.previews)
  const demo = [...app.book.notes.values()].filter(
    n => n.id.startsWith('demo-') && !n.deleted && n.revision === 1,
  )
  const geometry = h('p', 'tip side-bar-status')
  const showWidth = () => {
    const { sideBar, width, axis, windowSide } = app.scene.traits
    geometry.hidden = sideBar === 'none' || axis === 'horizontal'
    if (geometry.hidden) return
    const available = Math.round(width)
    geometry.textContent =
      windowSide !== 'full'
        ? `Два окна · ${available} пт. Панель ${windowSide === 'left' ? 'слева' : 'справа'}.`
        : sideBar === 'shared'
          ? `Ширина окна · ${available} пт. Кнопки под часами.`
          : `Ширина окна · ${available} пт. iOS оставила полосу под часами за пределами окна.`
  }
  const sizeObserver = new ResizeObserver(showWidth)
  const layoutObserver = new MutationObserver(showWidth)
  const release = buildId()
  const status = h(
    'p',
    { class: 'tip release-status', role: 'status' },
    !isSecureContext
      ? 'Для запуска нужен доступ к серверу. Работа без сети, пароль и запись с микрофона доступны по HTTPS.'
      : navigator.serviceWorker?.controller
        ? 'Приложение доступно без сети.'
        : 'Подготовка к работе без сети зависит от браузера.',
  )
  const update = option('Обновить', 'Download', async () => {
    if (!app.applyRelease || update.disabled) return
    update.disabled = true
    status.textContent = 'Сохраняем изменения…'
    try {
      await app.applyRelease()
    } catch (error) {
      update.disabled = false
      status.textContent = error instanceof Error ? error.message : 'Не удалось применить обновление.'
    }
  })
  update.hidden = true
  const ready = () => {
    const focused = document.activeElement === refresh
    refresh.hidden = true
    update.hidden = false
    status.textContent = 'Доступна новая версия. Перед обновлением заметка сохранится.'
    if (focused) update.focus({ preventScroll: true })
  }
  const refresh = option('Проверить обновления', 'RefreshCw', async () => {
    if (!app.checkRelease) {
      status.textContent = 'Проверка пока недоступна.'
      return
    }
    if (refresh.hasAttribute('aria-busy')) return
    refresh.setAttribute('aria-busy', 'true')
    status.textContent = 'Ищем обновления…'
    try {
      const result = await app.checkRelease()
      if (result === 'available' || app.applyRelease) ready()
      else
        status.textContent = {
          installing: 'Загружаем новую версию…',
          current: 'У вас последняя версия.',
          unsupported: 'Проверка недоступна.',
        }[result]
    } catch {
      status.textContent = 'Сервер недоступен. Проверьте подключение и повторите попытку.'
    } finally {
      refresh.removeAttribute('aria-busy')
    }
  })
  const box = sheet(
    'Настройки',
    [
      group(
        line('Оформление', theme),
        line('Панель инструментов', axis),
        line('Размер текста', size),
        line('Миниатюры', previews),
      ),
      geometry,
      group(
        line('Начинать с', newStyle),
        line('Фон бумаги', paper),
        line('Выполненные вниз', checked),
        line('Вычисления', math),
      ),
      h('p', 'form-caption', 'Заметки на этом устройстве'),
      group(
        option('Сохранить резервную копию', 'Download', () => {
          box.close()
          void backup(app)
        }),
        option('Импортировать заметки', 'FileUp', () => {
          box.close()
          void importFiles(app)
        }),
        demo.length > 0 &&
          option(
            'Убрать примеры',
            'Trash2',
            async () => {
              if (
                await confirmAction(
                  'Убрать примеры?',
                  'Нетронутые примеры будут перемещены в «Недавно удалённые». Ваши правки сохранятся.',
                  'Убрать',
                )
              ) {
                await app.writer.flush()
                await app.batch(
                  demo.filter(n => app.book.notes.get(n.id)?.revision === 1).map(n => n.id),
                  'delete',
                )
                box.close()
              }
            },
            true,
          ),
      ),
      h(
        'p',
        'tip',
        'Заметки хранятся на этом устройстве. Если удалить приложение или очистить данные сайта, записи можно потерять. Сохраняйте резервные копии.',
      ),
      release && h('p', 'form-caption', 'Sloy · ' + release.slice(0, 8)),
      release &&
        group(
          refresh,
          update,
          option('Лицензии и авторы', 'Info', async () => {
            const res = await fetch('./third-party-notices.txt')
            if (!res.ok) throw new Error('Не удалось загрузить сведения о библиотеках')
            const notices = await res.text()
            if (box.el.open) sheet('Лицензии и авторы', [h('pre', 'notices', notices)], { done: 'Готово' })
          }),
        ),
      release && status,
    ],
    {
      cls: 'notes-settings',
      done: 'Готово',
      onClose: () => {
        sizeObserver.disconnect()
        layoutObserver.disconnect()
        if (app.onReleaseReady === ready) app.onReleaseReady = undefined
      },
    },
  )
  showWidth()
  sizeObserver.observe(app.root)
  layoutObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-sl-side-bar', 'data-sl-window-side'],
  })
  app.onReleaseReady = ready
  if (app.applyRelease) ready()
  box.el.onchange = () => {
    app.preferences = {
      axis: axis.value as Preferences['axis'],
      theme: theme.value as Preferences['theme'],
      size: Number(size.value),
      lines: paper.value as Preferences['lines'],
      newStyle: Number(newStyle.value) as Preferences['newStyle'],
      moveChecked: checked.checked,
      math: math.checked,
      previews: previews.checked,
    }
    app.theme()
    app.scene.refresh()
    app.render()
    const ed = app.writer.editor
    if (ed) {
      ed.view.dispatch(ed.state.tr.setMeta('refresh', true))
      const sheet = app.writer.pane.querySelector<HTMLElement>('.paper')
      if (sheet) sheet.dataset.paper = app.writer.data.paper || app.preferences.lines
    }
  }
}

// These options are shared by the statically rendered form and its client.
export const templates = [
  {
    id: 'app',
    title: 'С чистого листа',
    label: 'Приложение',
    icon: 'layers',
    desc: 'Пустой проект с маршрутами. Добавляйте экраны и компоненты из терминала.',
  },
  {
    id: 'page',
    title: 'Один экран',
    label: 'Page',
    icon: 'page',
    template: 'minimal',
    compact: true,
    desc: 'Лёгкая сборка для формы, счётчика или длинного списка без переходов.',
  },
  {
    id: 'stack',
    title: 'Список с деталями',
    label: 'Stack',
    icon: 'stack',
    template: 'stack',
    compact: true,
    desc: 'Список с редактором, жестом возврата и боковой панелью на Duo.',
  },
  {
    id: 'tabs',
    title: 'Вкладки',
    label: 'Tabs',
    icon: 'tabs',
    desc: 'Программа конференции, поиск, закладки и личный план.',
  },
  {
    id: 'split',
    title: 'Две колонки',
    label: 'Split',
    icon: 'split',
    desc: 'Меню слева и содержимое справа. На телефоне разделы открываются по очереди.',
  },
  {
    id: 'notes',
    title: 'Заметки',
    label: 'Notes',
    icon: 'note',
    desc: 'Редактор заметок с поиском, списками и хранением документов на устройстве.',
  },
  {
    id: 'minimal',
    title: 'Счётчик',
    label: 'Minimal',
    icon: 'counter',
    desc: 'Простой пример управления состоянием со всеми возможностями веб-слоя.',
  },
  {
    id: 'starter',
    title: 'Список дел',
    label: 'Starter',
    template: 'stack',
    icon: 'list',
    desc: 'Два экрана, редактирование и сохранение данных. Доступны все компоненты.',
  },
]
export const targets = ['pwa', 'web', 'embedded']
export const themes = ['hig', 'material3']
export const namePattern = '^[A-Za-z][A-Za-z0-9_-]{0,47}$'
export const validName = name => typeof name === 'string' && new RegExp(namePattern).test(name)
export function optionsFor(id, theme, name, target = 'pwa') {
  const item = templates.find(option => option.id === id)
  if (!item || !targets.includes(target) || !themes.includes(theme) || !validName(name))
    throw new Error('Проверьте параметры проекта')
  return {
    name,
    theme,
    ...(target === 'pwa' ? {} : { target }),
    template: item.template ?? item.id,
    compact: !!item.compact,
  }
}
export function createCommand(options, registry) {
  const { name, compact, template, theme } = options
  const flags = compact
    ? template === 'stack'
      ? '--stack --compact'
      : '--compact'
    : '--template ' + template
  return (
    `npm create sloy ${name} --registry=${registry} -- --yes ${flags} --theme ${theme}` +
    (options.target && options.target !== 'pwa' ? ' --target ' + options.target : '')
  )
}

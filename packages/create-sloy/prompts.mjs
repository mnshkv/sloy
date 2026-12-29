import { existsSync } from 'node:fs'
import { createInterface } from 'node:readline/promises'

// Each choice expands to flags that the existing SDK understands.
const projects = [
  ['app', 'Новый проект с экранами и компонентами', ['--app']],
  ['page', 'Page · один экран, облегчённая сборка', ['--minimal', '--compact']],
  ['stack', 'Stack · навигация, облегчённая сборка', ['--stack', '--compact']],
  ['tabs', 'Вкладки и загрузка данных', ['--tabs']],
  ['split', 'Список и детали в двух колонках', ['--split']],
  ['notes', 'Документы и локальное хранение', ['--notes']],
  ['minimal', 'Счётчик, полный набор компонентов', ['--minimal']],
  ['stack-full', 'Навигация, полный набор компонентов', ['--stack']],
  ['conversation', 'Диалоги, длинная история и черновики', ['--conversation']],
]
const themes = [
  ['hig', 'HIG'],
  ['material3', 'Material 3'],
]

const targets = [
  ['pwa', 'Установка на устройство и работа офлайн'],
  ['web', 'Открытие по ссылке в браузере или простом WebView'],
  ['embedded', 'Миниапп в WebView с нативным каналом Sloy'],
]

export async function wizard(directory, input, output) {
  const reader = createInterface({ input, output })
  const cancel = new AbortController()
  reader.on('SIGINT', () => cancel.abort())
  reader.on('close', () => cancel.abort())
  const ask = async (label, fallback) =>
    (await reader.question(label, { signal: cancel.signal })).trim() || fallback
  async function select(title, options) {
    output.write('\n' + title + '\n')
    for (const [index, [key, label]] of options.entries()) {
      output.write('  ' + (index + 1) + '  ' + label + '  (' + key + ')\n')
    }
    for (;;) {
      const answer = (await ask('Номер или имя [1] › ', '1')).toLowerCase()
      const chosen = options.find(([key], index) => key === answer || String(index + 1) === answer)
      if (chosen) return chosen
      output.write('Выберите вариант из списка.\n')
    }
  }
  try {
    const dir = directory ?? (await ask('Папка проекта [my-app] › ', 'my-app'))
    if (dir.startsWith('-')) throw new Error('Укажите путь к новой папке.')
    if (existsSync(dir)) throw new Error('Путь уже существует. Выберите новую папку.')
    const [, , flags] = await select('Проект', projects)
    const [theme] = await select('Тема', themes)
    const [target] = await select('Режим запуска', targets)
    output.write('\n')
    return [dir, ...flags, '--theme', theme, ...(target === 'pwa' ? [] : ['--target', target])]
  } finally {
    reader.close()
  }
}

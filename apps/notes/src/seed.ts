import { type JSONContent } from '@tiptap/core'
import {
  blankNote,
  heading,
  mediaNode,
  metadata,
  para,
  tasks,
  textNode,
  type Data,
  type Folder,
  type Note,
} from './model'

export async function examples() {
  const folders: Folder[] = ['Заметки', 'Быстрые заметки', 'Личное', 'Работа', 'Путешествия', 'Идеи'].map(
    (name, order) => ({
      name,
      order,
      id: ['inbox', 'quick', 'personal', 'work', 'travel', 'ideas'][order],
      rule: null,
      parent: null,
    }),
  )
  const notes: Note[] = [],
    docs = new Map<string, Data>()
  const files = new Map<string, Blob>()
  await Promise.all(
    ['braies', 'home', 'coffee', 'japan'].map(async id => {
      try {
        const response = await fetch(`./photos/${id}.webp`)
        if (response.ok) files.set(id, await response.blob())
      } catch {
        /* The rest of each note works offline without sample photos. */
      }
    }),
  )
  const photo = (id: string, name: string, wide = false) => mediaNode(id, name, 'image', { wide })
  const day = 86400000
  const recent = (minutes: number) => Date.now() - minutes * 60000
  function add(
    id: string,
    title: string,
    folder: string,
    time: number,
    body: JSONContent[],
    pinned = false,
  ) {
    const assets: Record<string, Blob> = {}
    const content = [
      heading(title),
      ...body.filter(node => {
        if (node.type !== 'media') return true
        const blob = files.get(node.attrs?.id)
        if (!blob) return false
        assets[node.attrs?.id] = blob
        return true
      }),
    ]
    const data: Data = { doc: { type: 'doc', content }, assets }
    const note = { ...blankNote(folder, time - day), id: 'demo-' + id, pinned, revision: 1 }
    notes.push(metadata(note, data, time))
    docs.set(note.id, data)
  }
  const bullet = (...items: string[]): JSONContent => ({
    type: 'bulletList',
    content: items.map(s => ({ type: 'listItem', content: [para(s)] })),
  })
  add(
    'dolomites',
    'Доломитовые Альпы',
    'travel',
    recent(12),
    [
      {
        type: 'paragraph',
        content: [textNode('12–18 июня'), textNode('  ·  '), textNode('Северная Италия')],
      },
      photo('braies', 'Рассвет на озере Брайес', true),
      heading('Перед поездкой', 2),
      tasks([
        ['Купить билеты до Венеции', true],
        ['Забронировать домик в горах', true],
        ['Арендовать машину', false],
        ['Скачать офлайн-карты троп', false],
      ]),
      heading('Маршрут', 2),
      {
        type: 'paragraph',
        content: [
          textNode('День 1. ', [{ type: 'bold' }]),
          textNode(
            'Из Венеции в горы. По пути остановиться у озера Мизурина, вечером пройтись по Кортина-д’Ампеццо.',
          ),
        ],
      },
      {
        type: 'paragraph',
        content: [
          textNode('День 2. ', [{ type: 'bold' }]),
          textNode(
            'На рассвете — озеро Брайес. Взять лодку у деревянного причала, потом обойти озеро пешком.',
          ),
        ],
      },
      {
        type: 'paragraph',
        content: [
          textNode('День 3. ', [{ type: 'bold' }]),
          textNode(
            'Кольцевой маршрут вокруг Тре-Чиме-ди-Лаваредо. Оставить время на обед в горном приюте.',
          ),
        ],
      },
      para('#путешествия #лето'),
    ],
    true,
  )
  add(
    'shopping',
    'Список покупок',
    'personal',
    recent(67),
    [
      tasks([
        ['Авокадо', false],
        ['Чиабатта', false],
        ['Оливковое масло', true],
        ['Сыр пекорино', false],
        ['Лимоны', false],
        ['Руккола', true],
      ]),
      para('#дом'),
    ],
    true,
  )
  add('studio', 'Встреча с командой', 'work', recent(85), [
    para('Обсудить макеты и план на неделю.'),
    heading('К пятнице', 2),
    bullet(
      'Собрать обратную связь по навигации',
      'Сравнить два варианта нового поиска',
      'Договориться о следующем созвоне',
    ),
    para('#работа #дизайн'),
  ])
  add('home', 'Идеи для гостиной', 'ideas', recent(158), [
    para('Светлый дуб, лён и немного зелени.'),
    photo('home', 'Тёплые оттенки дерева и белые стены'),
    heading('Посмотреть в выходные', 2),
    tasks([
      ['Торшер у окна', false],
      ['Круглый столик', false],
      ['Ковёр без рисунка', true],
    ]),
    para('#дом #дизайн'),
  ])
  add('reading', 'Прочитать летом', 'personal', recent(240), [
    para('Собрать стопку книг для дачи.'),
    bullet(
      'Итало Кальвино — Невидимые города',
      'Дино Буццати — Татарская пустыня',
      'Туве Янссон — Летняя книга',
    ),
    para('#книги #лето'),
  ])
  add('coffee', 'Кофейни Петербурга', 'travel', Date.now() - day, [
    para('Начать утро на Петроградской.'),
    photo('coffee', 'Две чашки кофе'),
    para('Пройти до набережной, взять фильтр с собой. На обратном пути заглянуть в книжный.'),
    para('#путешествия'),
  ])
  add('gym', 'План тренировок', 'personal', Date.now() - day - 7200000, [
    para('Понедельник — плавание, 40 минут.'),
    para('Среда — силовая тренировка.'),
    para('Суббота — прогулка в парке.'),
  ])
  add('garden', 'Балкон', 'ideas', Date.now() - 2 * day, [
    para('Базилик и мяту посадить в отдельные горшки. Для розмарина выбрать солнечную сторону.'),
    para('#дом'),
  ])
  add('japan', 'Киото осенью', 'travel', Date.now() - 3 * day, [
    para('По старым улицам до пагоды Ясака.'),
    photo('japan', 'Киото в сумерках'),
    para('Встать пораньше, чтобы успеть к открытию сада.'),
    para('#путешествия'),
  ])
  add('launch', 'Запуск сайта', 'work', Date.now() - 5 * day, [
    tasks([
      ['Домен', true],
      ['Тексты для главной', true],
      ['Проверить на телефоне', false],
    ]),
    para('#работа'),
  ])
  add('numbers', 'Бюджет на выходные', 'inbox', Date.now() - 11 * day, [
    para('Билеты = 2400'),
    para('Отель = 6500'),
    para('Билеты × 2 + Отель ='),
  ])
  add('address', 'Мастерская', 'quick', Date.now() - 16 * day, [
    para('Забрать плёнку в четверг после 15:00. Вход со двора, второй этаж.'),
  ])
  return { notes, docs, folders }
}

import { labels } from './config.mjs'

const plural = new Intl.PluralRules('ru')
export const count = (n, one, few, many) =>
  n.toLocaleString('ru-RU') + ' ' + ({ one, few, many }[plural.select(n)] ?? many)

export const browserName = id =>
  ({ webkit: 'WebKit', chromium: 'Chromium', 'chromium-gpu': 'Chromium с аппаратным ускорением' })[id]
export const appName = r =>
  r.id === 'flutter-wasm' && r.backend.startsWith('JS') ? 'Flutter --wasm¹' : labels[r.id]
export const comparesSloy = s => s.plan.apps.some(id => id.startsWith('sloy-'))
export function appVersion(s, id) {
  // The merged versions describe the current SDK, not a separately built baseline.
  if (id.startsWith('sloy')) return s.builds?.[id]?.sloy ?? s.versions[id]
  if (id === 'react-base') return s.builds[id].react
  return s.versions[id.startsWith('flutter') ? 'flutter' : id]
}
const fmt = (v, places = 1) =>
  v.toLocaleString('ru-RU', {
    useGrouping: false,
    minimumFractionDigits: places,
    maximumFractionDigits: places,
  })
function table(rows, metrics) {
  const line = cells => '| ' + cells.join(' | ') + ' |'
  return [
    line(['Показатель', ...rows.map(appName)]),
    line(['---', ...rows.map(() => '---:')]),
    ...metrics.map(([label, value]) => line([label, ...rows.map(value)])),
  ].join('\n')
}

export function markdown(s) {
  const { plan: p, versions: v, host: h } = s
  const sloy = p.apps.filter(id => id.startsWith('sloy'))
  const react = p.apps.some(id => id.startsWith('react'))
  const expo = p.apps.includes('expo')
  const flutter = p.apps.some(id => id.startsWith('flutter'))
  const names = [sloy.length && 'Sloy', react && 'React', expo && 'Expo', flutter && 'Flutter'].filter(
    Boolean,
  )
  const inlineCss =
    sloy.length > 0 && s.rows.filter(row => row.id.startsWith('sloy')).every(row => row.bytes.css === 0)
  const version = (...parts) => parts.filter(Boolean).join(' ')
  const versions = [
    ...sloy.map(id => version(labels[id], appVersion(s, id))),
    react && version('React', v.react, v.typescript && 'с TypeScript ' + v.typescript),
    p.apps.includes('react-base') && version(labels['react-base'], appVersion(s, 'react-base')),
    expo && version('Expo', v.expo, v['react-native-web'] && 'с React Native Web ' + v['react-native-web']),
    flutter && version('Flutter', v.flutter, v.dart && 'и Dart ' + v.dart),
  ].filter(Boolean)
  const all = Object.values(s.builds ?? {})
  const measured = s.sources?.filter(x => x?.revision && x.clean).map(x => x.revision) ?? []
  const revisionLink = sha =>
    `[${sha.slice(0, 10)}](https://github.com/mnshkv/sloy/tree/${sha}/benchmarks/web)`
  const origin =
    all.length > 0 && v.revision && all.every(x => x?.clean && x.revision === v.revision)
      ? revisionLink(v.revision)
      : comparesSloy(s) && p.apps.every(id => s.builds?.[id]?.clean && s.builds[id].revision)
        ? p.apps.map(id => labels[id] + ' ' + revisionLink(s.builds[id].revision)).join(', ')
        : 'локальная сборка'
  const out = [
    '# Один экран на ' + new Intl.ListFormat('ru').format(names),
    `Измерения от ${s.startedAt.slice(0, 10)} на ${h.cpu}, ${h.os}. Playwright ${v.playwright}, ${p.isolated ? 'COOP и COEP включены' : 'без межсайтовой изоляции'}. Версия приложений — ${origin}.`,
    versions.join(', ') + '.',
    'Один и тот же интерфейс с локальными данными и общим шрифтом. Браузеры работают на компьютере с эмуляцией сенсорного ввода. Сравнение относится к этим сборкам и окружению.',
    `Половина результатов укладывается в p50, 95% — в p95. В таблицах используются ближайшие ранги без отсечения выбросов. Для каждой пары сборки и движка за ${count(p.rounds, 'раунд', 'раунда', 'раундов')} измерили ${count(p.cold * p.rounds, 'открытие', 'открытия', 'открытий')} каждого списка, ${count(p.samples * p.rounds, 'событие', 'события', 'событий')} каждого вида и ${count(p.steps * p.rounds, 'интервал', 'интервала', 'интервалов')} на профиль прокрутки.`,
    '[Методика и запуск](../../README.md) · [Исходные наблюдения в JSON, gzip](raw.json.gz) · [Интерактивный отчёт для скачивания](report.html) · [Сводная таблица CSV](summary.csv)',
  ]
  if (p.apps.includes('sloy-stack'))
    out.push(
      'Вариант Stack подключает навигацию и панель команд, но здесь, как и в других сборках, открыт один экран. Карточка проверяет появление дополнительного блока. Переход между двумя маршрутами этот сценарий не измеряет.',
    )
  if (s.inputSeries) {
    const input = s.inputSeries.plan
    out.push(
      `[Отдельная серия до изменения DOM](inputs.json.gz) использует те же файлы приложений и версии браузеров. За ${count(input.rounds, 'раунд', 'раунда', 'раундов')} получено ${count(input.rounds * input.samples, 'событие', 'события', 'событий')} каждого вида на сборку и движок. Эти наблюдения не включены в основной замер отклика.`,
    )
  }
  if (measured.some(sha => sha !== v.revision))
    out.push(
      'Версии измерителя — ' +
        [...new Set(measured)]
          .map(
            sha => `[${sha.slice(0, 10)}](https://github.com/mnshkv/sloy/tree/${sha}/benchmarks/web/tools)`,
          )
          .join(' и ') +
        '. Статические файлы приложений в двух режимах Chromium сверены по SHA-256.',
    )
  for (const engine of p.engines) {
    const rows = s.rows.filter(row => row.engine === engine)
    const fallback = rows.some(r => r.id === 'flutter-wasm' && r.backend.startsWith('JS'))
    out.push('## ' + browserName(engine) + ' ' + rows[0].version)
    out.push(`[Карточка с результатами в PNG](${engine}.png)`)
    if (rows.some(r => r.graphics.some(g => g.includes('SwiftShader'))))
      out.push(
        'Дополнительный слой WebGL использовал программный рендерер SwiftShader. Сравнивайте этот профиль отдельно от аппаратного ускорения.',
      )
    if (fallback)
      out.push(
        '¹ В этой серии сборка Flutter с флагом --wasm запустила JavaScript и CanvasKit. В столбце показан результат резервного пути.',
      )
    out.push(
      '### Загрузка и первый экран',
      'Размеры указаны в десятичных КБ после gzip, с учётом фактически скачанных файлов. Момент готовности фиксируется по сигналу приложения, шрифтам и контрольной задаче после rAF.' +
        (flutter ? ' Для Flutter учитывается также первая отрисовка движка.' : '') +
        (inlineCss
          ? ' Начальный CSS сборок Sloy встроен в index.html и учтён в строке «Прочее, КБ»; отложенные стили загружаются отдельными файлами.'
          : '') +
        ' Используется локальный сервер, для каждого открытия создаётся новый контекст.',
      table(rows, [
        [
          'Код приложения',
          r =>
            r.id.startsWith('flutter') ? r.backend : r.id.startsWith('sloy') ? 'Wasm + DOM' : 'JS + DOM',
        ],
        ['Загрузка, КБ', r => fmt(r.bytes.gzip / 1000)],
        ['Из них JS, КБ', r => fmt(r.bytes.js / 1000)],
        ['Wasm, КБ', r => fmt(r.bytes.wasm / 1000)],
        ['CSS, КБ', r => fmt(r.bytes.css / 1000)],
        ['Шрифты, КБ', r => fmt(r.bytes.fonts / 1000)],
        ['Прочее, КБ', r => fmt(r.bytes.other / 1000)],
        ['Окно строк p50, мс', r => fmt(r.startup.lazy.p50)],
        ['Окно строк p95, мс', r => fmt(r.startup.lazy.p95)],
        ['Все 1 000 p50, мс', r => fmt(r.startup.eager.p50)],
        ['Все 1 000 p95, мс', r => fmt(r.startup.eager.p95)],
      ]),
    )
    out.push(
      '### Отклик на действия, p95 в мс',
      'От доставки события до контрольной задачи после rAF с обновлённым состоянием. Точный момент появления пикселей на дисплее не измеряется. Открытие карточки сохраняет список под ней. Ввод меняет один текстовый блок, поиск фильтрует названия локально.',
      table(rows, [
        ...['lazy', 'eager'].flatMap(mode => {
          const list = mode === 'lazy' ? 'окно' : 'все строки'
          return [
            ['Выбор, ' + list, r => fmt(r.input[mode].toggle.p95, 2)],
            ['Карточка, ' + list, r => fmt(r.input[mode].preview.p95, 2)],
            ['Панель Duo, ' + list, r => fmt(r.input[mode].rail.p95, 2)],
          ]
        }),
        ['Ввод, 1 000 блоков', r => fmt(r.input.editor.editor.p95, 2)],
        ['Поиск, 10 000 записей', r => fmt(r.input.search.search.p95, 2)],
      ]),
    )
    if (s.inputSeries) {
      const metrics = [
        ['Выбор строки', 'toggle'],
        ['Карточка', 'preview'],
        ['Панель Duo', 'rail'],
      ]
      const times = (label, mode, action, segment) => [
        label,
        r => {
          const stats = r.dom[mode][action]
          const { p50, p95 } = segment ? stats[segment] : stats
          return fmt(p50, 3) + ' / ' + fmt(p95, 3)
        },
      ]
      const domTimes = segment =>
        table(rows, [
          ...['lazy', 'eager'].flatMap(mode =>
            metrics.map(([label, action]) =>
              times(label + (mode === 'lazy' ? ', окно' : ', все строки'), mode, action, segment),
            ),
          ),
          times('Ввод, 1 000 блоков', 'editor', 'editor', segment),
          times('Поиск, 10 000 записей', 'search', 'search', segment),
        ])
      out.push(
        '### От события до изменения DOM, p50 / p95 в мс',
        'В списках отсчёт начинается с `click`, в полях с `input`. Одинаковый MutationObserver фиксирует изменение строки состояния. Ожидание события и показ кадра сюда не входят. Небольшие различия порядка разрешения таймера могут меняться между повторами.',
        domTimes(),
      )
      if (s.inputSeries.plan.fromDown)
        out.push(
          '### От нажатия до изменения DOM, p50 / p95 в мс',
          'Для тех же событий отсчёт начинается раньше, с `pointerdown` или `keydown`. Время включает доставку `click` или `input` и заканчивается на том же сигнале MutationObserver. Показ кадра не измеряется.',
          domTimes('down'),
        )
      if (s.inputSeries.plan.layout)
        out.push(
          '### От события до проверки расположения списка, p50 / p95 в мс',
          'От `click` или `input` до возврата `getBoundingClientRect()` у контейнера списка. Сразу после отметки DOM синхронное чтение заставляет браузер обновить стили и геометрию при необходимости. Координаты и размеры проверяются для каждого действия. Это те же события. Основная серия до кадра проходит без этой проверки.',
          domTimes('layout'),
        )
    }
    if (sloy.length > 1) {
      out.push(
        '### Обновление состояния в Sloy',
        'В этих сборках один и тот же MutationObserver сообщает об обновлении строки состояния. Показано время от доставки события до этого сигнала, без ожидания контрольной задачи после rAF. Процент относится к событиям, для которых к первой проверке уже было готово нужное состояние.',
        table(
          rows.filter(r => sloy.includes(r.id)),
          [
            ['Панель Duo, окно строк, p95 в мс', r => fmt(r.input.lazy.rail.signal.p95, 2)],
            ['Панель Duo, к первой проверке', r => fmt(r.input.lazy.rail.firstCheckPct) + ' %'],
            ['Ввод, p95 в мс', r => fmt(r.input.editor.editor.signal.p95, 2)],
            ['Поиск, p95 в мс', r => fmt(r.input.search.search.signal.p95, 2)],
          ],
        ),
      )
    }
    const graphics = [...new Set(rows.flatMap(r => r.graphics))]
    out.push(
      '### Программная прокрутка',
      'Показаны интервалы между вызовами requestAnimationFrame. Каждый шаг сдвигает список на 56 CSS-пикселей. Измеряется ритм вызовов браузера, итоговая позиция проверяется касанием строки.' +
        (p.effects
          ? ' Во втором окне на все реализации наложен одинаковый эффект Sloy. Размер 390 × 844 задан в CSS-пикселях при DPR 3.'
          : ''),
      table(rows, [
        ['Окно p95, мс', r => fmt(r.scroll.lazy.p95, 2)],
        ['Окно, доля свыше 25 мс', r => fmt(r.scroll.lazy.over25Pct) + ' %'],
        ['Все строки p95, мс', r => fmt(r.scroll.eager.p95, 2)],
        ...(p.effects
          ? [
              ['Статичный слой p95, мс', r => fmt(r.effects.static.p95, 2)],
              ['48 тыс. / 24 Гц p95, мс', r => fmt(r.effects.low.p95, 2)],
              ['96 тыс. / 30 Гц p95, мс', r => fmt(r.effects.default.p95, 2)],
              ['390 × 844 / 60 Гц p95, мс', r => fmt(r.effects.full.p95, 2)],
              ['96 тыс. / 30 Гц, вызовов отрисовки в секунду', r => fmt(r.effects.default.drawsPerSecond)],
            ]
          : []),
      ]),
    )
    if (graphics.length)
      out.push(
        p.effects
          ? 'Рендерер дополнительного слоя WebGL2 по данным браузера — ' + graphics.join(', ') + '.'
          : 'Серия без фонового эффекта. После замеров браузер сообщил рендерер WebGL2 ' +
              graphics.join(', ') +
              '.',
      )
  }
  return out.join('\n\n') + '\n'
}

export function csv(s) {
  const includeVersions = comparesSloy(s)
  const header = [
    'engine',
    'version',
    'app',
    'backend',
    'mode',
    'metric',
    'unit',
    'n',
    'p50',
    'p95',
    'max',
    'value',
    ...(includeVersions ? ['app_version'] : []),
  ]
  const rows = [header]
  for (const r of s.rows) {
    const line = (mode, metric, unit, value, stats) => {
      const columns = stats ? [stats.n, stats.p50, stats.p95, stats.max, ''] : ['', '', '', '', value]
      if (includeVersions) columns.push(appVersion(s, r.id) ?? '')
      rows.push([r.engine, r.version, r.id, r.backend, mode, metric, unit, ...columns])
    }
    line('startup', 'transfer', 'gzip B', r.bytes.gzip)
    for (const key of ['js', 'wasm', 'css', 'fonts', 'other']) line('startup', key, 'gzip B', r.bytes[key])
    for (const [mode, timing] of Object.entries(r.startup)) line(mode, 'ready', 'ms', null, timing)
    for (const [mode, actions] of Object.entries(r.input))
      for (const [name, timing] of Object.entries(actions)) {
        line(mode, name, 'ms', null, timing)
        if (r.dom) line(mode, name + '_dom', 'ms', null, r.dom[mode][name])
        for (const key of ['down', 'layout'])
          if (r.dom?.[mode][name][key]) line(mode, name + '_' + key, 'ms', null, r.dom[mode][name][key])
        if (includeVersions && r.id.startsWith('sloy')) {
          line(mode, name + '_signal', 'ms', null, timing.signal)
          line(mode, name + '_first_check', '%', timing.firstCheckPct)
        }
      }
    for (const [profile, timing] of Object.entries({ ...r.scroll, ...r.effects })) {
      line(profile, 'raf_interval', 'ms', null, timing)
      line(profile, 'over_25ms', '%', timing.over25Pct)
      if (timing.pixels) {
        line(profile, 'drawing_buffer', 'pixels', timing.pixels)
        line(profile, 'webgl_submissions', 'Hz', timing.drawsPerSecond)
      }
    }
  }
  return (
    rows.map(row => row.map(v => '"' + String(v).replaceAll('"', '""') + '"').join(',')).join('\n') + '\n'
  )
}

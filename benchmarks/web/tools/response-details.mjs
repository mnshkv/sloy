// node tools/response-details.mjs raw.json[.gz] inputs-stack.json.gz [--json]
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual, parseArgs } from 'node:util'
import { gunzipSync } from 'node:zlib'
import { includeInputs } from './input-timing.mjs'
import { actions, describe, summarize } from './statistics.mjs'

const labels = {
  react: 'React',
  'sloy-page': 'Page',
  'sloy-page-base': 'Page до изменений',
  'sloy-stack': 'Stack',
  sloy: 'Sloy полный',
  'react-base': 'A/A',
}
const lists = { lazy: 'окно', eager: '1 000 строк' }
const names = { toggle: 'Выбор', preview: 'Карточка', rail: 'Панель', editor: 'Ввод', search: 'Поиск' }
const scenarios = Object.entries(actions).flatMap(([mode, tasks]) =>
  tasks.map(task => [mode, task, names[task] + (lists[mode] ? ', ' + lists[mode] : '')]),
)

// summarize + includeInputs have already checked identical manifests across
// rounds, engines and both recordings for each build. Paths alone aren't proof.
export function control(runs) {
  const manifest = id =>
    runs
      .find(r => r.id === id)
      ?.assets.slice()
      .sort((a, b) => a.path.localeCompare(b.path))
  const a = manifest('react-base')
  const b = manifest('react')
  if (!a?.length) return { enabled: false, reason: 'нет сборки react-base' }
  if (![...a, ...b].every(f => /^[a-f0-9]{64}$/.test(f.sha256)))
    return { enabled: false, reason: 'нет полных SHA-256' }
  if (!isDeepStrictEqual(a, b)) return { enabled: false, reason: 'файлы сборок React различаются' }
  return { enabled: true }
}

export function paired(sample, reference) {
  assert.equal(sample.n, reference.n)
  assert.equal(sample.byRound.length, reference.byRound.length)
  // Suppress floating point residue from subtractions of performance.now().
  // Keep even a single recorded microsecond as a difference.
  const difference = (a, b) => (Math.abs(a - b) <= 1e-6 ? 0 : a - b)
  const delta = sample.byRound.map(([value], i) => difference(value, reference.byRound[i][0]))
  const wins = delta.filter(d => d < 0).length
  const losses = delta.filter(d => d > 0).length
  return {
    wins,
    ties: delta.length - wins - losses,
    losses,
    deltaP50: difference(sample.p50, reference.p50),
    deltaP95: difference(sample.p95, reference.p95),
    medianAbsoluteRoundDelta: describe([delta.map(Math.abs)], delta.length).p50,
  }
}

export function checkpoints(events) {
  return {
    n: events.length,
    firstCheck: events.filter(e => e[3] === 1).length,
    beforeRaf: events.filter(e => e[1] < e[2]).length,
    sameTimestamp: events.filter(e => e[1] === e[2]).length,
  }
}

// segments() in includeInputs validates the exact sequence, event targets,
// key names, timestamps and final scrollport before we drop any warmups.
export function geometry(events, warmup) {
  const groups = {}
  for (const [mode, tasks] of Object.entries(actions)) {
    const measured = events[mode].slice(warmup * tasks.length)
    for (const [i, event] of measured.entries()) {
      // The list cycle has two taps per action (on/off, open/close, left/right).
      const task = tasks[Math.floor(i / 2) % tasks.length]
      const elapsed = event.layout - (event.keydown ?? event.pointerdown)
      ;(groups[mode + '.' + task] ??= []).push(elapsed)
      if (event.key) {
        const suffix = event.key === 'Backspace' ? 'delete' : 'type'
        ;(groups[mode + '.' + suffix] ??= []).push(elapsed)
      }
    }
  }
  return groups
}

export function details(raw, diagnostic) {
  const summary = summarize(raw)
  includeInputs(summary, raw, diagnostic)
  const aa = control(raw.runs)
  const ids = Object.keys(labels).filter(
    id => raw.plan.apps.includes(id) && (id !== 'react-base' || aa.enabled),
  )
  const { rounds, layout, warmup, samples } = diagnostic.plan
  const engines = raw.plan.engines.map(engine => {
    const cells = fn => Object.fromEntries(ids.map(id => [id, fn(id)]))
    const select = (data, id) => data.runs.filter(r => r.engine === engine && r.id === id)
    const stats = cells(id => summary.rows.find(r => r.engine === engine && r.id === id))
    const inputs = cells(id => select(raw, id))
    const times = (key, label, get) => {
      const react = get('react')
      const values = cells(id => {
        const sample = id === 'react' ? react : get(id)
        const { p50, p95 } = sample
        return id === 'react' ? { p50, p95 } : { p50, p95, vsReact: paired(sample, react) }
      })
      return { key, label, n: react.n, values }
    }
    const response = [],
      checks = [],
      scroll = [],
      toGeometry = []
    for (const [mode, list] of Object.entries(lists)) {
      response.push(times('startup.' + mode, 'Старт, ' + list, id => stats[id].startup[mode]))
      scroll.push({
        ...times('scroll.' + mode, 'Прокрутка, ' + list, id => stats[id].scroll[mode]),
        tails: cells(id => {
          const { max, over25 } = stats[id].scroll[mode]
          return { max, over25 }
        }),
      })
    }
    for (const [mode, task, label] of scenarios) {
      const key = mode + '.' + task
      response.push(times(key, label, id => stats[id].input[mode][task]))
      checks.push({
        key,
        label,
        values: cells(id => checkpoints(inputs[id].flatMap(r => r.input[mode][task]))),
      })
    }
    if (layout) {
      const groups = cells(id => select(diagnostic, id).map(run => geometry(run.events, warmup)))
      const add = (key, label, expected) =>
        toGeometry.push(
          times(key, label, id =>
            describe(
              groups[id].map(g => g[key]),
              expected,
            ),
          ),
        )
      for (const [mode, task, label] of scenarios) add(mode + '.' + task, label, samples)
      for (const mode of ['editor', 'search']) {
        for (const [key, name] of [
          ['type', 'набор'],
          ['delete', 'удаление'],
        ]) {
          const group = mode + '.' + key
          const count = groups.react[0][group]?.length
          if (count) add(group, names[mode] + ', ' + name, count)
        }
      }
    }
    return { engine, version: stats.react.version, response, checks, scroll, toGeometry }
  })
  return { rounds: raw.plan.rounds, geometryRounds: rounds, aa, ids, engines }
}

const ms = value => value.toFixed(3).replace('.', ',')
export function markdown({ rounds, geometryRounds, aa, ids, engines }) {
  const lines = [
    '# Atlas · сравнение с React',
    'Время в мс. p50 / p95 рассчитаны методом ближайшего ранга по всем наблюдениям. n дано для каждой сборки. После разделителя «·» в таблицах времени указаны победы–ничьи–поражения по медиане против React в парных раундах. Меньше — быстрее. Действия внутри раунда зависимы.',
    aa.enabled
      ? 'Контроль A/A сравнивает react-base с React. Состав загрузки, размеры и SHA-256 каждого файла совпадают.'
      : 'Контроль A/A пропущен, ' + aa.reason + '.',
  ]
  function table(rows, render, showN = true) {
    const line = cells => '| ' + cells.join(' | ') + ' |'
    const columns = ['Сценарий', ...(showN ? ['n'] : []), ...ids.map(id => labels[id])]
    lines.push(
      [
        line(columns),
        line(columns.map(() => '---')),
        ...rows.map(row => line([row.label, ...(showN ? [row.n] : []), ...ids.map(id => render(row, id))])),
      ].join('\n'),
    )
  }
  function timing(row, id) {
    const { p50, p95, vsReact: p } = row.values[id]
    return ms(p50) + ' / ' + ms(p95) + (p ? ' · ' + [p.wins, p.ties, p.losses].join('–') : '')
  }
  for (const entry of engines) {
    lines.push(
      '## ' + entry.engine + ' ' + entry.version,
      '### Старт, отклик и прокрутка · раундов ' + rounds,
      'Старт измерен до готовности, отклик — от pointerdown или keydown до проверки статуса в задаче после rAF. Прокрутка показывает интервалы между rAF. Момент вывода пикселей и время CPU не измерялись.',
    )
    table([...entry.response, ...entry.scroll], timing)
    lines.push(
      '### Первая проверка после rAF',
      'Успешные первые проверки / все действия · сигнал раньше первого rAF · одинаковые отметки времени. Сигнал может прийти и между rAF и проверкой. React сообщает о состоянии из useLayoutEffect, Sloy — из MutationObserver.',
    )
    table(
      entry.checks,
      (row, id) => {
        const { firstCheck, n, beforeRaf, sameTimestamp } = row.values[id]
        return firstCheck + '/' + n + ' · ' + beforeRaf + ' · ' + sameTimestamp
      },
      false,
    )
    lines.push('### Прокрутка · максимум в мс и интервалы дольше 25 мс / все интервалы')
    table(
      entry.scroll,
      (row, id) => {
        const { max, over25 } = row.tails[id]
        return ms(max) + ' · ' + over25 + '/' + row.n
      },
      false,
    )
    if (entry.toGeometry.length) {
      lines.push(
        '### От нажатия до чтения геометрии · раундов ' + geometryRounds,
        'В отдельной серии для каждого события вычитаем время pointerdown или keydown из времени возврата getBoundingClientRect после изменения статуса. Последние строки делят ввод и поиск по клавише Backspace.',
      )
      table(entry.toGeometry, timing)
    } else lines.push('В отдельной серии нет отметок чтения геометрии.')
  }
  return lines.join('\n\n') + '\n'
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { json: { type: 'boolean' } },
  })
  assert.equal(positionals.length, 2, 'Expected raw.json[.gz] inputs-stack.json[.gz] [--json]')
  const read = path => {
    const bytes = readFileSync(path)
    return JSON.parse(path.endsWith('.gz') ? gunzipSync(bytes) : bytes)
  }
  const result = details(...positionals.map(read))
  process.stdout.write(values.json ? JSON.stringify(result, null, 2) + '\n' : markdown(result))
}

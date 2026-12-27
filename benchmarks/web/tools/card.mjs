import { Resvg } from '@resvg/resvg-js'
import { join } from 'node:path'
import { web } from './config.mjs'
import { appName, appVersion, browserName, comparesSloy, count } from './tables.mjs'

// Draw text, numbers and linear bars from the same summary as the HTML and
// GitHub tables. Only the PNG leaves the build, never the font binaries.
export function card(s, engine) {
  const rows = s.rows.filter(row => row.engine === engine)
  const compare = comparesSloy(s)
  const hasFallback = rows.some(row => row.id === 'flutter-wasm' && row.backend.startsWith('JS'))
  const { cpu } = s.host
  const ink = '#f6faf9',
    muted = '#a6bcb6',
    hot = '#9aefc4',
    line = '#2c3e3d',
    pale = '#92b6c9'
  const fontDir = join(web, 'node_modules/@expo-google-fonts/roboto')
  const escape = t => String(t).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  const number = (v, n = 1) =>
    v
      .toLocaleString('ru-RU', { minimumFractionDigits: n, maximumFractionDigits: n })
      .replaceAll('\xa0', ' ')
  const height = 614 + rows.length * 114
  const draw = []
  const box = (x, y, w, h, r, fill) =>
    draw.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`)
  const text = (x, y, t, size, weight = 400, color = ink, anchor = 'start') =>
    draw.push(
      `<text x="${x}" y="${y}" fill="${color}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}">${escape(t)}</text>`,
    )
  box(0, 0, 1600, height, 0, '#101b1b')
  for (let i = 0; i < 3; i++) box(74 + i * 6, 59 + i * 13, 37, 7, 3, hot)
  text(142, 93, 'Sloy', 43, 700)
  text(270, 90, 'WEB BENCHMARK', 23, 600, muted)
  const version = rows[0].version.split('.').slice(0, 2).join('.')
  const renderer = rows.flatMap(r => r.graphics).join(' ')
  const graphics = /SwiftShader/i.test(renderer)
    ? 'SwiftShader'
    : /Metal Renderer/i.test(renderer)
      ? 'Metal'
      : /Apple/i.test(renderer)
        ? 'Apple GPU'
        : ''
  text(
    1526,
    90,
    [
      browserName(engine === 'chromium-gpu' && graphics ? 'chromium' : engine) + ' ' + version,
      graphics,
      cpu,
    ]
      .filter(Boolean)
      .join('   /   '),
    27,
    500,
    muted,
    'end',
  )
  text(72, 197, compare ? 'Один экран в разных сборках' : 'Один экран на разных фреймворках', 68, 700)
  text(
    74,
    256,
    '1 000 записей, виртуальный список, общий шрифт. Во всех столбцах меньше — лучше.',
    30,
    400,
    muted,
  )
  const cols = [
    { x: 470, label: 'Загрузка', note: 'КБ после gzip', value: r => r.bytes.gzip / 1000, digits: 1 },
    { x: 846, label: 'Первый экран', note: 'мс, медиана', value: r => r.startup.lazy.p50, digits: 1 },
    {
      x: 1222,
      label: 'Поиск',
      note: 'задержка, p95 в мс',
      value: r => r.input.search.search.p95,
      digits: 2,
    },
  ]
  text(76, 358, 'Сборка', 28, 600)
  text(76, 392, 'Веб-версия', 23, 400, muted)
  for (const c of cols) {
    text(c.x, 358, c.label, 28, 600)
    text(c.x, 392, c.note, 23, 400, muted)
  }
  const y = 424
  rows.forEach((r, i) => {
    const top = y + i * 114
    const accent = r.id.startsWith('sloy')
    if (accent) box(48, top, 1504, 110, 20, '#18362d')
    else if (i > 1) box(76, top, 1448, 1, 0, line)
    text(76, top + (compare ? 49 : 67), appName(r), 34, 600, accent ? hot : ink)
    if (compare) {
      const details = [appVersion(s, r.id), accent && 'Wasm + DOM'].filter(Boolean)
      text(76, top + 82, details.join(' · '), 22, 400, muted)
    }
    for (const c of cols) {
      const max = Math.max(...rows.map(c.value))
      const v = c.value(r)
      text(c.x, top + 51, number(v, c.digits), 36, 600, accent ? hot : ink)
      box(c.x, top + 70, 296, 10, 5, accent ? '#294d42' : line)
      if (v > 0) box(c.x, top + 70, (296 * v) / max, 10, 5, accent ? hot : pale)
    }
  })
  const foot = y + rows.length * 114
  box(76, foot, 1448, 1, 0, line)
  const opens = rows[0].startup.lazy.n
  const samples = rows[0].input.search.search.n
  text(
    76,
    foot + 47,
    `${count(opens, 'холодное открытие', 'холодных открытия', 'холодных открытий')} на сборку с локального сервера. Поиск по 10 000 записям, ${count(samples, 'событие', 'события', 'событий')} ввода.`,
    24,
    400,
    muted,
  )
  text(
    76,
    foot + 84,
    'Отклик измерен до контрольной точки после rAF.' +
      (hasFallback ? '  ¹ Flutter --wasm запустил JavaScript и CanvasKit.' : ''),
    24,
    400,
    muted,
  )
  text(76, foot + 146, 'github.com/mnshkv/sloy/tree/next/benchmarks/web', 24, 500, hot)
  text(1524, foot + 146, s.startedAt.slice(0, 10), 24, 400, muted, 'end')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="${height}" font-family="Roboto">${draw.join('')}</svg>`
  const fontFiles = ['400Regular', '500Medium', '600SemiBold', '700Bold'].map(key =>
    join(fontDir, key, 'Roboto_' + key + '.ttf'),
  )
  return new Resvg(svg, { font: { fontFiles, loadSystemFonts: false, defaultFontFamily: 'Roboto' } })
    .render()
    .asPng()
}

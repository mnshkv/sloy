import { createReadStream, lstatSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { parseArgs } from 'node:util'
import { createGzip } from 'node:zlib'

const labels = { js: 'JavaScript', css: 'CSS', wasm: 'Wasm', other: 'Остальное' }
const gzipLevel = 6

// Count each published file once, including deferred chunks and install assets.
// Walk directories explicitly so neither file nor directory links are followed.
function* paths(root, prefix = '') {
  for (const item of readdirSync(root + '/' + prefix, { withFileTypes: true })) {
    const path = prefix + item.name
    if (item.isDirectory()) yield* paths(root, path + '/')
    else if (item.isFile() && !/\.map$/i.test(path)) yield path
  }
}

async function measure(root, path) {
  const ext = /\.(m?js|cjs|css|wasm)$/i.exec(path)?.[1].toLowerCase()
  const group = ext?.endsWith('js') ? 'js' : (ext ?? 'other')
  const input = createReadStream(root + '/' + path)
  let gzip = 0
  await pipeline(input, createGzip({ level: gzipLevel }), async chunks => {
    for await (const chunk of chunks) gzip += chunk.length
  })
  return { path, group, raw: input.bytesRead, gzip }
}

export async function publicationSize(root = 'dist') {
  if (!lstatSync(root, { throwIfNoEntry: false })?.isDirectory())
    throw new Error('Нет каталога dist. Сначала выполните npm run build.')
  const groups = Object.fromEntries(Object.keys(labels).map(key => [key, { raw: 0, gzip: 0 }]))
  const total = { raw: 0, gzip: 0 }
  const files = []
  for (const path of [...paths(root)].sort()) {
    const file = await measure(root, path)
    files.push(file)
    for (const sum of [groups[file.group], total]) {
      sum.raw += file.raw
      sum.gzip += file.gzip
    }
  }
  if (!files.length) throw new Error('В dist нет файлов публикации. Выполните npm run build.')
  return { metric: 'publication-files', unit: 'bytes', gzipLevel, total, groups, files }
}

async function run() {
  const { values } = parseArgs({
    options: { json: { type: 'boolean' }, 'max-gzip': { type: 'string', multiple: true } },
  })
  const limits = values['max-gzip']
  const maxGzip = limits && Number(limits[0])
  if (
    limits &&
    (limits.length !== 1 || !/^\d+$/.test(limits[0]) || !Number.isSafeInteger(maxGzip) || maxGzip < 1)
  )
    throw new Error('Укажите один положительный целочисленный лимит в байтах после --max-gzip')

  const result = await publicationSize()
  const { groups, total } = result
  if (values.json) {
    console.log(JSON.stringify({ ...result, maxGzip }))
  } else {
    const line = (name, { raw, gzip }) =>
      console.log(String(raw).padStart(12), String(gzip).padStart(12), ' ', name)
    console.log('Размер файлов публикации в dist, байты. Исключены .map и символьные ссылки.')
    line('Файл', { raw: 'Исходный', gzip: 'gzip 6' })
    for (const file of files) line(file.path, file)
    console.log()
    for (const [key, name] of Object.entries(labels)) line(name, groups[key])
    line('Итого', total)
  }
  if (maxGzip && total.gzip > maxGzip) {
    console.error(`Sloy · Размер gzip ${total.gzip} байт превышает лимит ${maxGzip} байт.`)
    process.exitCode = 1
  }
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename)
  run().catch(error => {
    console.error('Sloy · ' + error.message)
    process.exitCode = 1
  })

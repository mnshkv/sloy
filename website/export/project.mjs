import { inflateSync, Zip, ZipPassThrough } from 'fflate'
import { targets, themes, validName } from '../shared.mjs'

const encoder = new TextEncoder()
const templates = ['app', 'tabs', 'minimal', 'stack', 'split', 'notes']
const invalid = 'Не удалось прочитать шаблон проекта. Обновите страницу и попробуйте ещё раз.'

async function crateSuffix(name) {
  if (!globalThis.crypto?.subtle)
    throw new Error('Для создания проекта откройте сайт по HTTPS или на localhost.')
  const hash = await crypto.subtle.digest('SHA-256', encoder.encode(name))
  return Array.from(new Uint8Array(hash, 0, 6), byte => byte.toString(16).padStart(2, '0')).join('')
}

async function loadTemplates(base) {
  // Every choice uses the same resource. Neither the title nor source code
  // leaves the browser, even in the referrer.
  const response = await fetch(new URL('projects.bin', base), {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  })
  if (!response.ok) throw new Error('Не удалось загрузить шаблоны проекта.')
  const bytes = new Uint8Array(await response.arrayBuffer())
  const end = bytes.indexOf(10, 32)
  if (end < 33) throw new Error(invalid)
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes.subarray(32)))
  if (digest.some((byte, i) => byte !== bytes[i])) throw new Error(invalid)
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(32, end)))
  return { ...header, data: bytes.subarray(end + 1) }
}

export async function projectZip({
  baseURL,
  template,
  compact = false,
  theme = 'hig',
  target = 'pwa',
  name,
  rust,
}) {
  if (!validName(name))
    throw new Error(
      'Начните имя с латинской буквы. Разрешены латинские буквы, цифры, дефисы и подчёркивания, до 48 символов.',
    )
  if (!targets.includes(target)) throw new Error('Проверьте режим запуска.')
  if (!templates.includes(template) || typeof compact !== 'boolean' || !themes.includes(theme))
    throw new Error('Проверьте шаблон, профиль и тему.')
  if (compact && template !== 'minimal' && template !== 'stack')
    throw new Error('Для этого шаблона нужен полный профиль.')
  if (
    rust !== undefined &&
    (template !== 'minimal' || !compact || typeof rust !== 'string' || !rust.trim())
  )
    throw new Error('Исходный код Playground можно добавить только в проект Page.')

  const base = new URL(baseURL)
  if (
    !['http:', 'https:'].includes(base.protocol) ||
    !base.pathname.endsWith('/') ||
    base.username ||
    base.password
  )
    throw new Error('Неверный адрес шаблонов.')
  const suffix = await crateSuffix(name)
  const { files, shared, variants, delta, length, data } = await loadTemplates(base)
  const key = [template, compact ? 'compact' : 'full', theme].join('/')
  const selected = variants?.[key]
  if (length !== data.length || !selected || !Array.isArray(files)) throw new Error(invalid)
  let changes = {}
  if (target !== 'pwa') {
    if (!Number.isSafeInteger(delta) || delta < 0 || delta >= length) throw new Error(invalid)
    try {
      const extra = JSON.parse(new TextDecoder().decode(inflateSync(data.subarray(delta))))
      changes = extra.overrides?.[target]?.[key]
      if (!changes || !Array.isArray(extra.files)) throw new Error(invalid)
      files.push(...extra.files)
    } catch {
      throw new Error(invalid)
    }
  }
  const result = []
  const zip = new Zip((error, part) => {
    if (error) throw error
    result.push(part)
  })
  for (const [path, id] of Object.entries({ ...shared, ...selected, ...changes })) {
    if (path.split('/').some(key => !/^[\w.-]+$/.test(key) || key === '.' || key === '..'))
      throw new Error(invalid)
    if (id === null && Object.hasOwn(changes, path)) continue
    if (!Number.isSafeInteger(id) || id < 0 || id >= files.length) throw new Error(invalid)
    const filename = name + '/' + path
    const file = files[id]
    const custom = rust !== undefined && path === 'src/lib.rs'
    if (custom || typeof file === 'string') {
      const text = custom ? rust : file.replaceAll('\x00', name).replaceAll('\x01', suffix)
      const entry = new ZipPassThrough(filename)
      zip.add(entry)
      entry.push(encoder.encode(text), true)
    } else {
      if (!Array.isArray(file) || file.length !== 4 || !file.every(Number.isSafeInteger))
        throw new Error(invalid)
      const [offset, count, size, crc] = file
      if (offset < 0 || count < 1 || offset + count > (delta ?? length)) throw new Error(invalid)
      // fflate's ZipInputFile consumes a precompressed stream (method 8).
      const entry = { filename, compression: 8, size, crc }
      zip.add(entry)
      entry.ondata(null, data.subarray(offset, offset + count), true)
    }
  }
  zip.end()
  return new Uint8Array(await new Blob(result).arrayBuffer())
}

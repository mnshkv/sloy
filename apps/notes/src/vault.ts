import type { Cipher, Data, Key, Stored } from './model'

export function dataURL(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Не удалось прочитать файл'))
    reader.onload = () => resolve(String(reader.result))
    reader.readAsDataURL(blob)
  })
}

function fromDataURL(value: string): Blob {
  const match = /^data:([\w./+_-]*);base64,([a-z0-9+/=]*)$/i.exec(value)
  if (!match) throw new Error('Некорректное вложение')
  const data = atob(match[2])
  const bytes = new Uint8Array(data.length)
  for (let i = 0; i < bytes.length; i++) bytes[i] = data.charCodeAt(i)
  return new Blob([bytes], { type: match[1] })
}

export async function encodeDoc(data: Data) {
  const assets: Record<string, string> = {}
  for (const [key, blob] of Object.entries(data.assets)) assets[key] = await dataURL(blob)
  return { ...data, assets }
}

export function decodeDoc(data: Awaited<ReturnType<typeof encodeDoc>>): Data {
  const assets = Object.fromEntries(
    Object.entries(data.assets).map(([key, url]) => [key, fromDataURL(url)]),
  )
  return { ...data, assets }
}

export async function pack(record: Stored) {
  if ('cipher' in record) {
    return {
      v: 1 as const,
      salt: Array.from(record.salt),
      iv: Array.from(record.iv),
      cipher: await dataURL(new Blob([record.cipher])),
    }
  }
  return encodeDoc(record)
}
export async function unpack(record: Awaited<ReturnType<typeof pack>>): Promise<Stored> {
  if ('cipher' in record) {
    const bytes = (items: unknown, len: number) =>
      Array.isArray(items) &&
      items.length === len &&
      items.every(n => Number.isInteger(n) && n >= 0 && n < 256)
    if (
      record.v !== 1 ||
      !bytes(record.salt, 16) ||
      !bytes(record.iv, 12) ||
      typeof record.cipher !== 'string'
    )
      throw new Error('Неизвестный формат защиты')
    const cipher = await fromDataURL(record.cipher).arrayBuffer()
    if (cipher.byteLength < 16) throw new Error('Повреждённая защищённая заметка')
    return { v: 1, salt: new Uint8Array(record.salt), iv: new Uint8Array(record.iv), cipher }
  }
  if (!('doc' in record)) throw new Error('Неверный формат заметки')
  return decodeDoc(record)
}

export async function deriveKey(
  pass: string,
  salt = crypto.getRandomValues(new Uint8Array(16)),
): Promise<Key> {
  if (!crypto.subtle) throw new Error('Для защиты заметок нужен HTTPS или localhost')
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, [
    'deriveKey',
  ])
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
  return { key, salt }
}
export async function seal(data: Data, { key, salt }: Key): Promise<Cipher> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const bytes = new TextEncoder().encode(JSON.stringify(await encodeDoc(data)))
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes)
  return { v: 1, iv, salt, cipher }
}
export async function unlock(data: Cipher, pass: string) {
  const secret = await deriveKey(pass, data.salt)
  try {
    const bytes = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.iv }, secret.key, data.cipher)
    return { secret, data: decodeDoc(JSON.parse(new TextDecoder().decode(bytes))) }
  } catch {
    throw new Error('Неверный пароль или повреждённая заметка')
  }
}

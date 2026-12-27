import { readFileSync } from 'node:fs'
import { test, expect, phone, openRuntime } from './ui-fixtures'
import type { PhotoSource, PhotoResult } from '../packages/sloy/src/photos'
type Photos = typeof import('../packages/sloy/src/photos')
test.use({ ...phone, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)

test('system photo chooser validates previews, keeps old URLs on failure and releases them on replacement', async ({
  page,
}) => {
  const api = await page.evaluateHandle(async entry => {
    const { PhotoPicker }: Photos = await import(entry)
    const store = new PhotoPicker()
    const live = new Set<string>()
    const create = URL.createObjectURL.bind(URL),
      revoke = URL.revokeObjectURL.bind(URL)
    URL.createObjectURL = blob => {
      const url = create(blob)
      live.add(url)
      return url
    }
    URL.revokeObjectURL = url => {
      if (!live.delete(url)) throw Error('released twice')
      revoke(url)
    }
    const button = document.createElement('button')
    button.textContent = 'Выбрать фото'
    document.body.append(button)
    let result: Promise<PhotoResult>,
      key = 'cover',
      source: PhotoSource = 'library'
    button.onclick = () => {
      result = store.pick(key, source, new AbortController().signal)
    }
    return {
      set: (next: { key: string; source: PhotoSource }) => {
        source = next.source
        key = next.key
      },
      live: () => [...live],
      result: () => result,
      release: (key: string) => store.release(key),
      dispose: () => store.dispose(),
    }
  }, './photos.js')
  const png = readFileSync('templates/app/public/icon-192.png')
  const choose = async (source: PhotoSource, buffer = png, mimeType = 'image/png', key = 'cover') => {
    await api.evaluate((a, next) => a.set(next), { key, source })
    const opening = page.waitForEvent('filechooser', { timeout: 4000 })
    await page.getByRole('button', { name: 'Выбрать фото' }).tap()
    const chooser = await opening
    expect(chooser.isMultiple()).toBe(false)
    expect(await chooser.element().getAttribute('accept')).toBe('image/*')
    expect(await chooser.element().getAttribute('capture')).toBe(
      { library: null, rearCamera: 'environment', frontCamera: 'user' }[source],
    )
    await chooser.setFiles({ name: 'Берег.png', mimeType, buffer })
    const result = await api.evaluate(a => a.result())
    await expect(page.locator('input[type=file]')).toHaveCount(0)
    return result
  }
  const first = await choose('library')
  if (!('Ok' in first)) throw Error(first.Err)
  expect(first.Ok).toEqual({
    name: 'Берег.png',
    mime: 'image/png',
    url: expect.stringMatching(/^blob:/),
    size: png.length,
    width: 192,
    height: 192,
  })
  expect(JSON.stringify(first).length).toBeLessThan(256)
  expect(await choose('rearCamera', Buffer.from('not an image'))).toEqual({ Err: 'invalidData' })
  expect(await choose('library', png, 'text/html')).toEqual({ Err: 'invalidData' })
  expect(await choose('library', Buffer.alloc(0))).toEqual({ Err: 'invalidData' })
  expect(await api.evaluate(a => a.live())).toEqual([first.Ok.url])
  const next = await choose('rearCamera')
  if (!('Ok' in next)) throw Error(next.Err)
  expect(next.Ok.url).not.toBe(first.Ok.url)
  expect(await api.evaluate(a => a.live())).toEqual([next.Ok.url])
  const portrait = await choose('frontCamera', png, 'image/png', 'profile')
  if (!('Ok' in portrait)) throw Error(portrait.Err)
  await api.evaluate(a => a.release('profile'))
  expect(await api.evaluate(a => a.live())).toEqual([next.Ok.url])
  expect(
    await api.evaluate(a => {
      a.dispose()
      return a.live()
    }),
  ).toEqual([])
  await api.dispose()
})
test('photo cancellation handles modal dismissal, denial, competing requests and disposal during decode', async ({
  page,
}) => {
  const data = readFileSync('templates/app/public/icon-192.png').toString('base64')
  const r = await page.evaluate(
    async ({ entry, data }) => {
      const { PhotoPicker }: Photos = await import(entry)
      const store = new PhotoPicker()
      const open = new AbortController()
      Object.defineProperty(navigator, 'userActivation', { value: { isActive: true } })
      const revoked: string[] = []
      const revoke = URL.revokeObjectURL.bind(URL)
      URL.revokeObjectURL = url => {
        revoked.push(url)
        revoke(url)
      }
      const show = (f: () => void) =>
        Object.defineProperty(HTMLInputElement.prototype, 'click', { configurable: true, value: f })
      show(() => {})
      const closing = store.pick('first', 'library', open.signal)
      const concurrent = await store.pick('other', 'library', open.signal)
      const input = document.querySelector('input')!
      input.dispatchEvent(new Event('cancel'))
      const cancelled = await closing
      show(() => {
        throw new DOMException('choose', 'NotAllowedError')
      })
      const denied = await store.pick('portrait', 'library', open.signal)
      show(() => {})
      const dismissed = store.pick('portrait', 'frontCamera', open.signal)
      open.abort()
      const aborted = await dismissed
      const interrupted = store.pick('portrait', 'frontCamera', new AbortController().signal)
      const el = document.querySelector('input')!
      const content = Uint8Array.from(atob(data), c => c.charCodeAt(0))
      Object.defineProperty(el, 'files', {
        value: [new File([content], 'photo.png', { type: 'image/png' })],
      })
      el.dispatchEvent(new Event('change'))
      el.dispatchEvent(new Event('change'))
      store.dispose()
      const disposed = await interrupted
      el.dispatchEvent(new Event('change'))
      await new Promise(r => requestAnimationFrame(r))
      return {
        concurrent,
        cancelled,
        denied,
        aborted,
        disposed,
        revoked: revoked.length,
        inputs: document.querySelectorAll('input').length,
      }
    },
    { entry: './photos.js', data },
  )
  expect(r).toEqual({
    concurrent: { Err: 'busy' },
    cancelled: { Err: 'cancelled' },
    denied: { Err: 'denied' },
    aborted: { Err: 'cancelled' },
    disposed: { Err: 'cancelled' },
    revoked: 1,
    inputs: 0,
  })
})

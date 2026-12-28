import { strict as assert } from 'node:assert'
import { installProbe } from './probe.mjs'

export const viewport = { width: 469, height: 669 }
export const phone = { width: 390, height: 844 }
const readyTimeout = 15000

export async function visit(
  browser,
  server,
  { mode = 'lazy', count = 1000, size = viewport, dpr = 1 } = {},
  work,
) {
  const context = await browser.newContext({
    viewport: size,
    screen: size === viewport ? { width: 951, height: 669 } : size,
    isMobile: true,
    hasTouch: true,
    locale: 'en-US',
    deviceScaleFactor: dpr,
    serviceWorkers: 'block',
    reducedMotion: 'no-preference',
    colorScheme: 'light',
  })
  try {
    const errors = []
    const page = await context.newPage()
    page.on('pageerror', e => errors.push(e.message))
    page.on('console', m => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 400))
    })
    const first = server.requests.length
    context.on('request', request => {
      const url = new URL(request.url())
      if (url.protocol.startsWith('http') && url.origin !== server.origin)
        errors.push('External: ' + url.href)
    })
    await page.addInitScript(installProbe)
    await page.goto(`${server.origin}/?mode=${mode}&count=${count}`, { waitUntil: 'domcontentloaded' })
    let startup
    try {
      startup = await page.evaluate(
        timeout =>
          Promise.race([
            window.probe.ready,
            new Promise((_, reject) => setTimeout(() => reject(Error('App startup timed out')), timeout)),
          ]),
        readyTimeout,
      )
      assert.equal(await page.evaluate(() => window.crossOriginIsolated), server.isolated)
      assert.equal(
        startup.status,
        mode === 'editor' ? `${count} blocks /  / R` : `${count} entries / 0 / R`,
      )
      await frames(page, 3)
      const requests = server.requests.slice(first)
      assert(
        requests.every(r => !r.error),
        'Missing local assets',
      )
      assert(
        requests.some(r => r.path.endsWith('Bench.ttf')),
        'Missing common font',
      )
      assert.deepEqual(errors, [])
      const result = await work(page, startup, requests)
      assert.deepEqual(errors, [])
      return result
    } catch (error) {
      const files = server.requests
        .slice(first)
        .map(r => r.path + (r.error ? '!' : ''))
        .join(', ')
      throw Error(`${error.message} [${mode} ${count}] ${errors.join(' ')} assets: ${files}`, {
        cause: error,
      })
    }
  } finally {
    await context.close()
  }
}

export const frames = (page, n = 2) => page.evaluate(count => window.probe.frames(count), n)
export const scroll = (page, offset) => page.evaluate(y => window.atlasScroll(y), offset)
export async function tap(page, x, y, expected) {
  await page.evaluate(arg => window.probe.arm(arg), { expected, kind: 'pointerdown' })
  await page.touchscreen.tap(x, y)
  return page.evaluate(() => window.probe.read())
}
export async function key(page, key, expected) {
  await page.evaluate(arg => window.probe.arm(arg), { expected, kind: 'keydown' })
  await page.keyboard.press(key)
  return page.evaluate(() => window.probe.read())
}

export function runtime(id, requests) {
  if (id.startsWith('sloy'))
    assert.equal(requests.filter(r => r.path === '/atlas.wasm').length, 1, id + ' Wasm request count')
  if (!id.startsWith('flutter')) return id
  const has = regex => requests.some(r => regex.test(r.path))
  const code = has(/\/main\.dart(?:\.[\w-]+)?\.wasm$/)
    ? 'Wasm'
    : has(/\/main\.dart(?:\.[\w-]+)?\.js$/)
      ? 'JS'
      : null
  const renderer = has(/\/skwasm[^/]*\.wasm$/)
    ? 'skwasm'
    : has(/\/canvaskit[^/]*\.wasm$/)
      ? 'CanvasKit'
      : null
  assert(code && renderer, 'Undetected Flutter backend')
  return code + ' / ' + renderer
}

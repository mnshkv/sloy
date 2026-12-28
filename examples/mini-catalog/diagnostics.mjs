// B02, untimed. Observe the public module boundary, actual IDB writes
// and string transport. No hooks or global test API in the application.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { command, installBridge } from '../../scripts/miniapp-driver.mjs'
import { coldRequests, composition, first, lastRow, paint, phone, rowCount, selector } from './measure.mjs'

function instrument() {
  const log = { frames: [], writes: [], listeners: 0, reactions: 0 }
  window.audit = log
  const wrap = instance => {
    const wasm = instance.exports
    const exports = { ...wasm }
    let input = 0
    exports.reserve = size => {
      input = size
      return wasm.reserve(size)
    }
    for (const name of ['send', 'send_retained']) {
      if (!wasm[name]) continue
      exports[name] = () => {
        const address = wasm[name]()
        const output = wasm.output_len() >>> 0
        const memory = wasm.memory.buffer
        const frame = JSON.parse(new TextDecoder().decode(new Uint8Array(memory, address >>> 0, output))).ok
        log.frames.push({
          input,
          output,
          memory: memory.byteLength,
          writes: frame?.changes?.writes || [],
          commands: frame?.commands?.length || 0,
        })
        return address
      }
    }
    return { exports }
  }
  for (const method of ['instantiateStreaming', 'instantiate']) {
    const original = WebAssembly[method]
    if (original)
      WebAssembly[method] = async function (...args) {
        const result = await original.apply(WebAssembly, args)
        return result.instance ? { module: result.module, instance: wrap(result.instance) } : wrap(result)
      }
  }
  for (const method of ['put', 'delete', 'clear', 'add']) {
    const original = IDBObjectStore.prototype[method]
    IDBObjectStore.prototype[method] = function (...args) {
      if (this.name === 'rows') log.writes.push([method, method === 'delete' ? args[0] : args[1]])
      return original.apply(this, args)
    }
  }
  const media = window.matchMedia.bind(window)
  window.matchMedia = query => {
    const target = media(query)
    if (!query.includes('prefers-color-scheme')) return target
    const handlers = new Map()
    const add = target.addEventListener.bind(target)
    const remove = target.removeEventListener.bind(target)
    target.addEventListener = (type, fn, options) => {
      if (type !== 'change') return add(type, fn, options)
      if (!handlers.has(fn)) {
        log.listeners++
        handlers.set(fn, function (e) {
          log.reactions++
          return typeof fn === 'function' ? fn.call(target, e) : fn.handleEvent(e)
        })
      }
      return add(type, handlers.get(fn), options)
    }
    target.removeEventListener = (type, fn, options) => {
      if (type !== 'change' || !handlers.has(fn)) return remove(type, fn, options)
      const result = remove(type, handlers.get(fn), options)
      handlers.delete(fn)
      log.listeners--
      return result
    }
    return target
  }
}

async function toggle(page, server, pressed) {
  const requests = server.requests.length
  const change = await page.evaluate(selector => {
    const button = document.querySelector(selector)
    const { frames, writes } = window.audit
    const a = frames.length,
      b = writes.length,
      w = window.testBridge.wire.length
    button.click()
    const after = document.querySelector(selector)
    after.getBoundingClientRect()
    return { pressed: after.getAttribute('aria-pressed'), frames: frames.slice(a), b, w }
  }, selector)
  assert.equal(change.pressed, String(pressed))
  assert.equal(change.frames.length, 1)
  const [frame] = change.frames
  assert(frame.output > 0 && frame.output <= 16 * 1024, 'Wasm frame bytes: ' + frame.output)
  assert.equal(frame.commands, 0)
  const key = ['favorites/0', '1']
  assert.deepEqual(frame.writes, [pressed ? { put: [...key, { favorite: 1 }] } : { remove: key }])
  await paint(page)
  const traffic = await page.evaluate(w => window.testBridge.wire.length - w, change.w)
  assert.equal(traffic, 0, 'Unexpected host message on a row change')
  // The explicit flush and its ACK are outside the measured native traffic.
  await command(page, 'flush')
  const writes = await page.evaluate(b => window.audit.writes.slice(b), change.b)
  assert.deepEqual(writes, [[pressed ? 'put' : 'delete', key]])
  const api = server.requests.slice(requests).filter(x => x.path.startsWith('/api/')).length
  assert.equal(api, 0, 'Unexpected fetch on a row change')
  return { pressed, ...frame, transactions: writes, nativeMessages: traffic, apiRequests: api }
}

async function cycles(page, count) {
  const url = await page.locator('script[type=module]').evaluate(el => el.src)
  const listeners = () => page.evaluate(() => window.audit.listeners)
  let max = 0
  assert.equal(await listeners(), 0)
  for (let i = 0; i < count; i++) {
    // Importing the same production entry with a fresh URL exercises
    // distinct SDK copies sharing the actual document and native port.
    await page.evaluate(url => import(url).then(() => null), url + '?session=' + i)
    await first(page)
    const n = await listeners()
    assert(n > 0, 'Expected an active theme listener')
    max = Math.max(max, n)
    await command(page, 'suspend')
    await command(page, 'resume')
    await command(page, 'close', {}, 'closed')
    assert.equal(await listeners(), 0, 'Leaked theme listener in cycle ' + i)
  }
  const before = await page.evaluate(() => window.audit.reactions)
  await page.emulateMedia({ colorScheme: 'dark' })
  await paint(page)
  const extra = (await page.evaluate(() => window.audit.reactions)) - before
  assert.equal(extra, 0)
  return { count, maxActive: max, remaining: await listeners(), reactionsAfterClose: extra }
}

export async function diagnoseWeb(browser, server) {
  const ctx = await browser.newContext(phone)
  try {
    const page = await ctx.newPage()
    const start = server.requests.length
    await page.goto(server.url)
    await first(page)
    const entries = server.requests.slice(start)
    coldRequests(entries)
    const screen = composition(entries)
    const detailStart = server.requests.length
    await page.locator('[data-sl-style=product-title]').first().click()
    await page.locator('[data-sl-style=description]').waitFor()
    await page.evaluate(() => Promise.all([...document.images].map(el => el.decode())))
    await paint(page)
    return { firstScreen: screen, detail: composition(server.requests.slice(detailStart)) }
  } finally {
    await ctx.close()
  }
}

export async function diagnoseEmbedded(
  browser,
  server,
  directory,
  count,
  { cycles: repeats = 20, photos = false, snapshot = () => null } = {},
) {
  const ctx = await browser.newContext(phone)
  const errors = []
  try {
    const open = async (scope, offline = false) => {
      const page = await ctx.newPage()
      page.on('pageerror', e => errors.push(e.message))
      await page.addInitScript(installBridge, { appId: 'catalog', allow: true, scope })
      await page.addInitScript(instrument)
      const attempted = []
      if (offline) {
        const local = new Map(
          server.requests
            .filter(x => x.status === 200 && !x.path.startsWith('/api/'))
            .map(x => [x.path, x.type]),
        )
        await page.route('**/*', route => {
          const url = new URL(route.request().url())
          if (url.origin === new URL(server.url).origin && local.has(url.pathname)) {
            const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1)
            return route.fulfill({ path: join(directory, file), contentType: local.get(url.pathname) })
          }
          attempted.push(url.pathname)
          return route.abort('internetdisconnected')
        })
        await ctx.setOffline(true)
      }
      await page.goto(server.url)
      await first(page)
      assert.equal(
        await page.evaluate(() => window.testBridge.wire.filter(m => m.type === 'ready').length),
        1,
      )
      if (offline) {
        assert.equal(await page.evaluate(() => navigator.onLine), false)
        assert.match(await page.locator('[data-sl-style=status]').first().innerText(), /Без сети/)
        assert.deepEqual(attempted, [])
      }
      return page
    }
    const start = server.requests.length
    const page = await open('A')
    await command(page, 'flush')
    coldRequests(server.requests.slice(start))
    const rows = await rowCount(page)
    const browserMemory = snapshot()
    const changes = []
    for (const pressed of [true, false, true]) changes.push(await toggle(page, server, pressed))
    const end = await lastRow(page, count)
    assert.equal(await page.locator(selector).getAttribute('aria-pressed'), 'true')
    await page.locator('[data-sl-style=product-title]').first().click()
    await page.locator('[data-sl-style=description]').waitFor()
    if (photos) await page.locator('[data-sl-style=photo] img').evaluate(img => img.decode())
    await command(page, 'back', {}, 'handled')
    await first(page)
    const memory = await page.evaluate(() => Math.max(...window.audit.frames.map(x => x.memory)))
    await command(page, 'close', {}, 'closed')
    const lifetime = repeats ? await cycles(page, repeats) : undefined
    await page.close()
    const account = await open('B')
    assert.equal(await account.locator(selector).getAttribute('aria-pressed'), 'false')
    await command(account, 'close', {}, 'closed')
    await account.close()
    const restored = await open('A', true)
    assert.equal(await restored.locator(selector).getAttribute('aria-pressed'), 'true')
    await command(restored, 'close', {}, 'closed')
    await restored.close()
    assert.deepEqual(errors, [])
    return {
      rows,
      end,
      changes,
      linearMemoryHighWater: memory,
      browserMemory,
      lifetime,
      isolated: true,
      restoredOffline: true,
    }
  } finally {
    await ctx.close()
  }
}

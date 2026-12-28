// B01. The production web app and its Rust state machine run unchanged.
// Fixtures only control server responses, the transport and local assets.
import assert from 'node:assert/strict'
import { basename, join, resolve } from 'node:path'
import { expect, chromium, webkit } from '@playwright/test'
import { product, serve } from './api.mjs'
import { command, installBridge } from '../../scripts/miniapp-driver.mjs'

const listPath = '/api/items'
const phone = {
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  locale: 'ru-RU',
  reducedMotion: 'reduce',
}
const first = { path: listPath, query: '', offset: 0 }
const batch = (server, offset = 0) =>
  server.requests.filter(r => r.path === listPath && !r.query && r.offset === offset)
const button = (where, name) => where.getByRole('button', { name, exact: true })
const list = page => page.locator('[data-route="catalog"]')
const row = (page, id) => button(list(page), product(id).title)
const card = (page, id) => page.locator('[data-route="product-' + id + '"]')
const favorite = (where, id) => button(where, 'В избранное · ' + String(id).padStart(5, '0'))
const status = (where, text) => expect(where.locator('[data-sl-style=status]')).toContainText(text)
const scroll = page => list(page).locator('.sl-page-scroll')
const position = page => scroll(page).evaluate(el => el.scrollTop)
const paint = page =>
  page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
const scrollTo = (page, index) =>
  scroll(page).evaluate((el, index) => {
    document.activeElement?.blur()
    el.scrollTop = index === -1 ? el.scrollHeight : index * 72
  }, index)
const back = async (page, id) => {
  await button(card(page, id), 'Назад').click()
  await expect(card(page, id)).toHaveCount(0)
}

async function started(plan) {
  let timeout
  try {
    return await Promise.race([
      plan.started,
      new Promise((_, fail) => {
        timeout = setTimeout(() => fail(new Error('Expected API request was not sent')), 7000)
      }),
    ])
  } finally {
    clearTimeout(timeout)
  }
}

// Keep the real delayed HTTP request alive despite client cancellation.
// This tests the case where the server eventually delivers a stale reply,
// including verification that the application tried to abort it first.
async function lateReply(page, server, match) {
  const plan = server.next(match, { hold: true })
  await page.evaluate(({ path, query }) => {
    const fetch = window.fetch
    window.lateReply = null
    window.fetch = async (input, init) => {
      const request = new Request(input, init)
      const url = new URL(request.url)
      if (url.pathname !== path || (query !== undefined && query !== url.searchParams.get('q')))
        return fetch(input, init)
      window.fetch = fetch
      const response = await fetch(request, { signal: new AbortController().signal })
      await response.clone().arrayBuffer()
      window.lateReply = { aborted: request.signal.aborted, status: response.status }
      return response
    }
  }, match)
  return {
    wait: () => started(plan),
    async release() {
      plan.release()
      await page.waitForFunction(() => window.lateReply)
      await paint(page)
      assert.deepEqual(await page.evaluate(() => window.lateReply), { aborted: true, status: 200 })
    },
  }
}

async function startup(page, server) {
  const initial = server.next(first, { hold: true })
  await page.goto(server.url)
  await started(initial)
  await status(list(page), 'Загружаем каталог')
  assert.equal(await page.evaluate(() => performance.getEntriesByName('ready').length), 1)
  initial.release()
  await expect(row(page, 1)).toBeVisible()
  await expect(favorite(list(page), 1)).toHaveAttribute('aria-pressed', 'false')
  await page.waitForFunction(() => performance.getEntriesByName('contentReady').length === 1)
  assert.deepEqual(
    server.requests.filter(r => r.path === '/app.wasm').map(r => [r.status, r.type]),
    [[200, 'application/wasm']],
  )
  assert.equal(batch(server).length, 1)
  assert.equal(batch(server)[0].limit, 50)
}

async function searches(page, server) {
  const search = page.getByRole('searchbox', { name: 'Поиск по каталогу' })
  const held = await lateReply(page, server, { path: listPath, query: 'Термос' })
  await search.fill('Термос')
  await held.wait()
  await status(list(page), 'Поиск')
  // Several changes within a single task should trigger one debounced search.
  const mark = server.requests.length
  await search.evaluate(el => {
    for (const text of ['Кр', 'Круж', 'КРУЖКА 00004']) {
      el.value = text
      el.dispatchEvent(new InputEvent('input', { bubbles: true }))
    }
  })
  await expect(row(page, 4)).toBeVisible()
  await held.release()
  assert.deepEqual(
    server.requests
      .slice(mark)
      .filter(r => r.path === listPath)
      .map(r => r.query),
    ['КРУЖКА 00004'],
  )
  await expect(row(page, 2)).toHaveCount(0)
  await expect(row(page, 4)).toBeVisible()
  await expect(search).toBeFocused()

  // A background refresh must not replace the focused field, submit an
  // incomplete composition, or restore the committed text over it.
  const refresh = server.next({ path: listPath, query: 'КРУЖКА 00004' }, { hold: true })
  await button(page, 'Обновить').evaluate(b => b.click())
  await started(refresh)
  await search.evaluate(el => {
    el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    el.value = 'Пала'
    el.dispatchEvent(new InputEvent('input', { isComposing: true, bubbles: true }))
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }))
  })
  await page.setViewportSize({ width: 390, height: 486 })
  refresh.release()
  await expect(list(page).locator('[data-sl-style=status]')).toHaveCount(0)
  await expect(search).toBeFocused()
  await expect(search).toHaveValue('Пала')
  await search.evaluate(el => {
    el.value = 'палатка 00003'
    el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: el.value }))
  })
  await expect(row(page, 3)).toBeVisible()
  await page.setViewportSize(phone.viewport)
  await expect(search).toBeFocused()
  assert(!server.requests.some(r => r.query === 'Пала'))
  const missing = 'чай + кофе & 100%?'
  await search.fill(missing)
  await search.press('Enter')
  await expect(list(page).getByText('Ничего не найдено')).toBeVisible()
  assert.equal(server.requests.filter(r => r.query === missing).length, 1)
  await button(page, 'Сбросить поиск').click()
  await expect(search).toHaveValue('')
  await expect(row(page, 1)).toBeVisible()

  // The OS still reports online while the API connection itself fails.
  await page.route(
    url => url.pathname === listPath && url.searchParams.get('q') === '00010',
    route => route.abort('internetdisconnected'),
    { times: 1 },
  )
  await search.fill('00010')
  await search.press('Enter')
  await status(list(page), 'Нет связи с сервером')
  await button(page, 'Повторить').click()
  await expect(row(page, 10)).toBeVisible()

  for (const [id, options, error] of [
    [5, { status: 503 }, 'Ошибка сервера · 503'],
    [6, { body: '{' }, 'Неверный ответ сервера'],
    [
      7,
      { body: { total: 1, offset: 0, revision: 1, items: [{ ...product(7), price: 0 }] } },
      'Неверный ответ сервера',
    ],
    [8, { bytes: 4_194_304, gzip: true }, null],
    [9, { bytes: 4_194_305, gzip: true }, 'Ответ сервера слишком большой'],
  ]) {
    const query = String(id).padStart(5, '0')
    const reply = server.next({ path: listPath, query }, options)
    await search.fill(query)
    await search.press('Enter')
    const response = await started(reply)
    if (options.bytes) {
      assert.equal(response.bytes, options.bytes)
      assert.equal(response.encoding, 'gzip')
      assert.ok(response.wireBytes < response.bytes / 10)
    }
    if (error) {
      await status(list(page), error)
      await expect(row(page, id)).toHaveCount(0)
      await button(page, 'Повторить').click()
    }
    await expect(row(page, id)).toBeVisible()
    assert.equal(server.requests.filter(r => r.query === query).length, error ? 2 : 1)
  }
  await search.press('Escape')
  await expect(row(page, 1)).toBeVisible()
  await expect(search).toHaveValue('')
  await expect(search).toBeFocused()
}

// Read the actual bounded index and per-ID records. Do not rely on a second
// in-memory JS model to infer what an application restart would restore.
async function records(page) {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open('sloy.records.mini-catalog.v1')
        request.onerror = () => reject(request.error)
        request.onsuccess = () => {
          const db = request.result
          const tx = db.transaction('rows', 'readonly')
          const store = tx.objectStore('rows')
          const keys = store.getAllKeys(),
            data = store.getAll()
          tx.oncomplete = () => {
            const values = data.result
            resolve(
              Object.fromEntries(keys.result.map(([group, key], i) => [group + '/' + key, values[i]])),
            )
          }
          tx.onabort = () => reject(tx.error)
          db.close()
        }
      }),
  )
}

async function photo(page, id, state = 'loaded') {
  const panel = card(page, id).getByRole('img', { name: product(id).title, exact: true })
  await expect(panel).toHaveCSS('height', '228px')
  const bitmap = panel.locator('img')
  if (state === 'loaded') {
    await expect(panel).toHaveAttribute('data-loaded', '')
    await expect(bitmap).toHaveJSProperty('naturalWidth', 480)
    await expect(bitmap).toHaveJSProperty('naturalHeight', 320)
    await expect(bitmap).toHaveCSS('opacity', '1')
    await expect(bitmap).toHaveAttribute('src', new URL('/api/images/' + id + '.svg', page.url()).href)
  } else {
    if (state === 'offline') await expect(bitmap).toHaveCount(0)
    await expect(panel.locator('span')).toBeVisible()
    await expect(panel.locator('span')).toHaveText(product(id).title)
  }
}

async function details(page, server, { photos }) {
  const stale = await lateReply(page, server, { path: '/api/items/1' })
  await row(page, 1).click()
  await stale.wait()
  await status(card(page, 1), 'Загружаем карточку')
  await back(page, 1)
  await row(page, 2).press('Enter')
  const current = card(page, 2)
  const description = current.locator('[data-sl-style=description]')
  await expect(description).toContainText('Стальная колба')
  await stale.release()
  await expect(card(page, 1)).toHaveCount(0)
  await expect(description).toContainText('Стальная колба')
  await expect(current.locator('[data-sl-style=price]')).toHaveText('1690 ₽')
  if (photos) await photo(page, 2)
  else await expect(current.locator('[data-sl-style=photo]')).toHaveCount(0)
  const toggle = favorite(current, 2)
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await back(page, 2)
  await expect(row(page, 2)).toBeFocused()
  await expect(favorite(list(page), 2)).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(async () => (await records(page))['favorites/0/2']).toEqual({ favorite: 2 })

  // A wrong product must not displace a good details cache.
  server.next(
    { path: '/api/items/2' },
    { body: { ...product(1), image: '/api/images/1.svg', description: 'Wrong product', revision: 1 } },
  )
  await row(page, 2).click()
  await status(current, 'Неверный ответ сервера')
  await expect(description).toContainText('Стальная колба')
  await button(current, 'Повторить').click()
  await expect(current.locator('[data-sl-style=status]')).toHaveCount(0)
  await back(page, 2)
}

async function pages(page, server, { photos }) {
  const delayed = server.next({ ...first, offset: 300 }, { hold: true })
  const middle = row(page, 310)
  await scrollTo(page, 305)
  await started(delayed)
  await expect(list(page).locator('[data-sl-style=placeholder]').first()).toBeVisible()
  await scrollTo(page, 306)
  await paint(page)
  assert.equal(batch(server, 300).length, 1, 'duplicate page request')
  delayed.release()
  await expect(middle).toBeInViewport()
  const before = await position(page)
  const detail = server.next({ path: '/api/items/310' }, { hold: true })
  const oldPhoto = photos && server.next({ path: '/api/images/310.svg' }, { hold: true })
  await middle.click()
  await started(detail)
  await favorite(card(page, 310), 310).click()
  await expect(favorite(card(page, 310), 310)).toHaveAttribute('aria-pressed', 'true')
  detail.release()
  await expect(card(page, 310).locator('[data-sl-style=description]')).toBeVisible()
  await expect(favorite(card(page, 310), 310)).toHaveAttribute('aria-pressed', 'true')
  if (oldPhoto) {
    await started(oldPhoto)
    await photo(page, 310, 'pending')
  }
  await back(page, 310)
  await expect(favorite(list(page), 310)).toHaveAttribute('aria-pressed', 'true')
  await paint(page)
  assert.ok(Math.abs((await position(page)) - before) <= 1, 'lost the previous list position')
  await scrollTo(page, -1)
  await expect(row(page, 10_000)).toBeInViewport()
  await expect(middle).toHaveCount(0)
  assert.equal(batch(server, 9950).length, 1)
  const end = await position(page)
  await row(page, 10_000).click()
  await expect(card(page, 10_000).locator('[data-sl-style=description]')).toBeVisible()
  if (oldPhoto) {
    await photo(page, 10_000)
    oldPhoto.release()
    await oldPhoto.done
    await paint(page)
    await photo(page, 10_000)
  }
  await back(page, 10_000)
  await paint(page)
  assert.ok(Math.abs((await position(page)) - end) <= 1, 'lost the last row')
  await scrollTo(page, 306)
  await expect(middle).toBeInViewport()
  assert.equal(batch(server, 300).length, 2, 'a distant page should be evicted and reloaded')
  await expect(favorite(list(page), 310)).toHaveAttribute('aria-pressed', 'true')
  await scrollTo(page, 0)
  await expect(row(page, 1)).toBeInViewport()
}

async function restore(page, server) {
  // A warm launch must render even if the first API response never arrives.
  const refresh = server.next(first, { hold: true, body: { total: 3, revision: 2, offset: 0, items: [] } })
  await page.reload()
  await started(refresh)
  await expect(row(page, 1)).toBeVisible()
  await status(list(page), 'Обновляем каталог')
  await expect(favorite(list(page), 2)).toHaveAttribute('aria-pressed', 'true')
  refresh.release()
  await status(list(page), 'Неверный ответ сервера')
  await status(list(page), 'Сохранённая копия')
  await expect(row(page, 1)).toBeVisible()
  const saved = await records(page)
  assert.deepEqual(
    Object.keys(saved)
      .filter(k => k.startsWith('/'))
      .sort(),
    ['/first', '/recent'],
  )
  assert.deepEqual(
    saved['/first'].first.items,
    Array.from({ length: 50 }, (_, i) => product(i + 1)),
  )
  assert.equal(saved['/first'].first.total, 10_000)
  assert.equal(saved['/first'].first.revision, 1)
  assert.deepEqual(saved['favorites/3/310'], { favorite: 310 })
  assert.equal(saved['details/2/2'].detail.id, 2)
  assert.equal(saved['details/1/1'], undefined)
  await button(page, 'Повторить').click()
  await expect(list(page).locator('[data-sl-style=status]')).toHaveCount(0)
}

// The web target has no service worker. Supply only the previously loaded
// production HTML, JS, CSS and Wasm locally. The browser is offline and
// application data can come only from IndexedDB.
async function offline(page, server, { directory, photos }) {
  const local = new Map(
    server.requests.filter(r => r.status === 200 && !r.path.startsWith('/api/')).map(r => [r.path, r.type]),
  )
  const attempted = []
  const assets = async route => {
    const url = new URL(route.request().url())
    if (url.origin === new URL(server.url).origin && local.has(url.pathname)) {
      const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1)
      await route.fulfill({ path: join(directory, file), contentType: local.get(url.pathname) })
    } else {
      attempted.push(url.pathname)
      await route.abort('internetdisconnected')
    }
  }
  const empty = await page
    .context()
    .browser()
    .newPage({ ...phone, offline: true })
  try {
    await empty.route('**/*', assets)
    await empty.goto(server.url)
    await status(list(empty), 'Без сети · Нет сохранённой страницы')
    await expect(list(empty).locator('[data-sl-style=product]')).toHaveCount(0)
  } finally {
    await empty.close()
  }
  await page.route('**/*', assets)
  await page.context().setOffline(true)
  await page.reload()
  assert.equal(await page.evaluate(() => navigator.onLine), false)
  await status(list(page), 'Без сети · Сохранённая копия')
  await expect(favorite(list(page), 2)).toHaveAttribute('aria-pressed', 'true')
  assert.deepEqual(
    attempted.filter(path => path.startsWith('/api/')),
    [],
    'API requested on offline startup',
  )
  await row(page, 2).click()
  await status(card(page, 2), 'Без сети · Сохранённая копия')
  if (photos) await photo(page, 2, 'offline')
  await expect(card(page, 2).locator('[data-sl-style=description]')).toContainText('Стальная колба')
  await expect(favorite(card(page, 2), 2)).toHaveAttribute('aria-pressed', 'true')
  await favorite(card(page, 2), 2).click()
  await back(page, 2)
  await expect(favorite(list(page), 2)).toHaveAttribute('aria-pressed', 'false')
  await expect.poll(async () => (await records(page))['favorites/0/2']).toBeUndefined()
  await row(page, 3).click()
  await status(card(page, 3), 'Карточка не сохранена')
  await back(page, 3)
  await scrollTo(page, -1)
  await expect(list(page).locator('[data-sl-style=placeholder]').last()).toHaveText(
    'Нет сохранённой страницы',
  )
  assert.deepEqual(
    attempted.filter(path => path.startsWith('/api/') && !(photos && path === '/api/images/2.svg')),
    [],
    'API requested while offline',
  )
  await page.unroute('**/*', assets)
  await page.context().setOffline(false)
  await expect(row(page, 10_000)).toBeInViewport()
  await scrollTo(page, 0)
  await expect(row(page, 2)).toBeInViewport()
}

async function remove(page, server) {
  server.remove(2)
  const removed = server.next({ path: '/api/items/2' }, { hold: true })
  await row(page, 2).click()
  await started(removed)
  await status(card(page, 2), 'Сохранённая копия')
  removed.release()
  await status(card(page, 2), 'Товар больше недоступен')
  await expect(card(page, 2).locator('[data-sl-style=description]')).toHaveCount(0)
  await expect(favorite(card(page, 2), 2)).toHaveCount(0)
  const retry = server.next({ path: '/api/items/2' })
  await button(card(page, 2), 'Повторить').click()
  assert.equal((await started(retry)).status, 404)
  await status(card(page, 2), 'Товар больше недоступен')
  await back(page, 2)
  await expect(row(page, 2)).toHaveCount(0)
  await expect(row(page, 3)).toBeVisible()
  await expect.poll(async () => (await records(page))['/first'].first.revision).toBe(2)
  const saved = await records(page)
  assert.equal(saved['details/2/2'], undefined)
  assert.equal(saved['/first'].first.total, 9_999)
  assert.equal(saved['/first'].first.items[1].id, 3)
}

async function verifyEngine(engine, directory) {
  const server = await serve({ directory })
  const profile = basename(directory)
  const photos = profile.endsWith('-photos')
  let browser, page
  const errors = []
  let step
  try {
    browser = await engine.launch()
    page = await browser.newPage(phone)
    page.setDefaultTimeout(7000)
    page.on('pageerror', error => errors.push(error.message))
    for (const run of [startup, searches, details, pages, restore, offline, remove]) {
      step = run.name
      await run(page, server, { directory, photos })
      assert.deepEqual(errors, [])
    }
    assert.equal(
      server.requests.some(record => record.path.startsWith('/api/images/')),
      photos,
    )
    console.log(
      engine.name() +
        ' · ' +
        profile +
        ' · B01 · 10,000 products, search, HTTP boundaries, details, favorites, offline and removal passed',
    )
  } catch (error) {
    console.error(
      engine.name(),
      step,
      errors,
      await page
        ?.locator('body')
        .innerText({ timeout: 1000 })
        .catch(() => ''),
      server.requests.slice(-4),
    )
    throw error
  } finally {
    try {
      await browser?.close()
    } finally {
      await server.close()
    }
  }
}

export async function verify(directory = join(import.meta.dirname, 'dist', 'full')) {
  for (const engine of [chromium, webkit]) await verifyEngine(engine, directory)
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) await verify(process.argv[2])

// The same production bundle and browser storage are reused for A → B → A.
// No bridge instrumentation, memory snapshots, timings or byte budgets.
export async function verifyEmbedded(directory) {
  const server = await serve({ directory })
  try {
    for (const engine of [chromium, webkit]) {
      const browser = await engine.launch()
      try {
        const context = await browser.newContext(phone)
        const errors = []
        for (const [scope, restored, edit] of [
          ['A', false, true],
          ['B', false, false],
          ['A', true, false],
        ]) {
          const page = await context.newPage()
          page.setDefaultTimeout(7000)
          page.on('pageerror', e => errors.push(e.message))
          await page.addInitScript(installBridge, { allow: true, scope, appId: 'catalog' })
          await page.goto(server.url)
          await expect(row(page, 2)).toBeVisible()
          assert.equal(
            await page.evaluate(() => window.testBridge.wire.filter(m => m.type === 'ready').length),
            1,
          )
          await expect(favorite(list(page), 2)).toHaveAttribute('aria-pressed', String(restored))
          await row(page, 2).click()
          const current = card(page, 2)
          await expect(current.locator('[data-sl-style=description]')).toContainText('Стальная колба')
          if (basename(directory).includes('-photos-')) await photo(page, 2)
          await expect(favorite(current, 2)).toHaveAttribute('aria-pressed', String(restored))
          if (edit) {
            await favorite(current, 2).click()
            await command(page, 'suspend')
            await command(page, 'back', {}, 'blocked')
            await command(page, 'resume')
            await expect(favorite(current, 2)).toHaveAttribute('aria-pressed', 'true')
          }
          await command(page, 'back', {}, 'handled')
          await expect(current).toHaveCount(0)
          await expect(favorite(list(page), 2)).toHaveAttribute('aria-pressed', String(restored || edit))
          await command(page, 'back', {}, 'unhandled')
          await command(page, 'close', {}, 'closed')
          await expect(page.locator('#app .sl-page')).toHaveCount(0)
          await page.close()
        }
        assert.deepEqual(errors, [])
        console.log(
          engine.name(),
          basename(directory),
          '· B01 · Back, suspend, resume, close and favorites across A → B → A passed',
        )
      } finally {
        await browser.close()
      }
    }
  } finally {
    await server.close()
  }
}

// Time and byte series use different pages. Do not inspect Wasm or serialize
// events inside a timed run. This one observer only timestamps IDB commit.
import assert from 'node:assert/strict'
import { product } from './api.mjs'

export const phone = {
  viewport: { width: 390, height: 844 },
  screen: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  locale: 'ru-RU',
  reducedMotion: 'reduce',
}
export const paint = page =>
  page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
export const selector = '[data-sl-style="product"][data-key="1"] [data-sl-style="favorite"]'
const list = '[data-route="catalog"]'
export async function first(page) {
  await page.locator(selector).waitFor()
  const item = await page.locator('[data-sl-style=product-title]').first().textContent()
  assert.equal(item, product(1).title)
  await paint(page)
}
export function coldRequests(entries) {
  const modules = entries.filter(item => item.path.endsWith('.wasm'))
  const pages = entries.filter(item => item.path === '/api/items')
  assert.deepEqual(
    modules.map(m => [m.path, m.status]),
    [['/app.wasm', 200]],
  )
  assert.deepEqual(
    pages.map(p => [p.query, p.offset, p.limit, p.status]),
    [['', 0, 50, 200]],
  )
}
export function composition(entries) {
  const files = entries
    .filter(r => r.wireBytes !== undefined)
    .map(({ path, bytes, wireBytes, encoding, status, offset, limit }) => ({
      path,
      bytes,
      wireBytes,
      encoding,
      status,
      offset,
      limit,
    }))
    .sort((a, b) => a.path.localeCompare(b.path))
  return {
    files,
    raw: files.reduce((n, x) => n + x.bytes, 0),
    wire: files.reduce((n, x) => n + x.wireBytes, 0),
  }
}

function observeCommit() {
  const transactions = IDBDatabase.prototype.transaction
  const commits = []
  window.firstCommits = commits
  IDBDatabase.prototype.transaction = function (...args) {
    const tx = transactions.apply(this, args)
    if (tx.mode === 'readwrite' && tx.objectStoreNames.contains('rows')) {
      tx.addEventListener('complete', () => commits.push(performance.now()), { once: true })
    }
    return tx
  }
}

// Resolve only when the committed row is visible in a new transaction.
// Run outside both the synchronous and rAF windows.
export async function saved(page) {
  return page.evaluate(async () => {
    const request = indexedDB.open('sloy.records.mini-catalog.v1')
    const db = await new Promise((done, fail) => {
      request.onsuccess = () => done(request.result)
      request.onerror = () => fail(request.error)
    })
    try {
      const read = db.transaction('rows').objectStore('rows').get(['favorites/0', '1'])
      const row = await new Promise((done, fail) => {
        read.onsuccess = () => done(read.result)
        read.onerror = () => fail(read.error)
      })
      return row?.favorite === 1
    } finally {
      db.close()
    }
  })
}

async function interactions({ selector, actions, warmup }) {
  const button = () => document.querySelector(selector)
  const get = key => performance.getEntriesByName(key, 'mark')[0].startTime
  const mark = {
    navigation: performance.getEntriesByType('navigation')[0].startTime,
    ready: get('ready'),
    contentReady: get('contentReady'),
    initialCommit: window.firstCommits[0],
  }
  const toggles = []
  let selected = false
  for (let i = 0; i < actions + warmup; i++) {
    const el = button()
    const n = window.firstCommits.length
    const start = performance.now()
    el.click()
    const next = button()
    const box = next.getBoundingClientRect()
    const sync = performance.now() - start
    const frame = await new Promise(done => requestAnimationFrame(() => done(performance.now() - start)))
    selected = !selected
    if (!box.width || next.getAttribute('aria-pressed') !== String(selected))
      throw Error('Wrong DOM state after action')
    while (window.firstCommits.length === n) {
      if (performance.now() - start > 5000) throw Error('Missing IndexedDB transaction completion')
      await new Promise(done => setTimeout(done, 1))
    }
    if (window.firstCommits.length !== n + 1) throw Error('Extra transaction on favorite')
    if (i >= warmup) toggles.push({ sync, frame, commit: window.firstCommits[n] - start })
  }
  return {
    mark,
    toggles,
    selected,
    top: document.querySelector('[data-route=catalog] .sl-page-scroll').scrollTop,
  }
}

export async function runCold(browser, server, actions = 0, warmup = 0) {
  const before = server.requests.length
  const ctx = await browser.newContext(phone)
  const errors = []
  try {
    await ctx.addInitScript(observeCommit)
    const page = await ctx.newPage()
    page.on('pageerror', e => errors.push(e.message))
    await page.goto(server.url)
    await first(page)
    await page.waitForFunction(() => window.firstCommits.length > 0)
    assert.equal(await page.locator(selector).getAttribute('aria-pressed'), 'false')
    const result = await page.evaluate(interactions, { selector, actions, warmup })
    assert.equal(result.top, 0)
    assert.equal(result.selected, false, 'every series ends on the unmarked first row')
    assert.equal(await saved(page), false)
    assert(!errors.length, errors.join('\n'))
    coldRequests(server.requests.slice(before))
    for (const time of Object.values(result.mark)) assert(Number.isFinite(time) && time >= 0)
    return result
  } finally {
    await ctx.close()
  }
}

export async function lastRow(page, count) {
  const scroll = page.locator(list + ' .sl-page-scroll')
  await scroll.evaluate(el => {
    el.scrollTop = el.scrollHeight
  })
  const last = page.locator('[data-sl-style="product"][data-key="' + count + '"]')
  await last.locator('[data-sl-style="favorite"]').waitFor()
  await paint(page)
  assert.equal(await last.locator('[data-sl-style=product-title]').textContent(), product(count).title)
  const box = await last.boundingBox()
  assert(box && box.y < phone.viewport.height && box.y > 0)
  const visible = await rowCount(page)
  await scroll.evaluate(el => {
    el.scrollTop = 0
  })
  await first(page)
  return { last: count, rows: visible }
}

export async function rowCount(page) {
  const rows = await page
    .locator('[data-sl-style=product],[data-sl-style=placeholder]')
    .evaluateAll(nodes => nodes.map(el => el.getBoundingClientRect().height))
  assert(rows.length > 0 && rows.length <= 40, 'DOM rows: ' + rows.length)
  assert(
    rows.every(h => h === 72),
    'Variable stride: ' + [...new Set(rows)],
  )
  return rows.length
}

import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { product, serve } from './api.mjs'

async function fixture(t, count) {
  const dir = await mkdtemp(join(tmpdir(), 'sloy-api-'))
  const directory = join(dir, 'dist')
  await mkdir(directory)
  const server = await serve({ directory, count })
  t.after(async () => {
    await server.close()
    await rm(dir, { force: true, recursive: true })
  })
  const get = (path, options) => fetch(new URL(path, server.url), options)
  const json = async path => {
    const response = await get(path)
    assert.equal(response.status, 200, path)
    assert.equal(response.headers.get('content-type'), 'application/json')
    assert.equal(response.headers.get('cache-control'), 'no-store')
    return response.json()
  }
  return { directory, server, get, json }
}

test('the loopback origin streams real static assets without redirects or HTML fallback', async t => {
  const { server, directory, get } = await fixture(t, 0)
  assert.match(server.url, /^http:\/\/127\.0\.0\.1:\d+\/$/)
  await writeFile(join(directory, 'index.html'), '<main>Catalog</main>')
  await writeFile(join(directory, 'app.wasm'), Buffer.from([0, 97, 115, 109, 1, 0, 0, 0]))
  await writeFile(join(directory, 'ui.js'), 'export const a=1')
  await writeFile(join(directory, 'ui.css'), 'p{color:red}')
  assert.equal(await (await get('/')).text(), '<main>Catalog</main>')
  const wasm = await get('/app.wasm?v=1', { redirect: 'error' })
  assert.equal(wasm.headers.get('content-type'), 'application/wasm')
  await WebAssembly.instantiateStreaming(wasm)
  for (const [path, type] of [
    ['ui.js', 'text/javascript'],
    ['ui.css', 'text/css'],
  ]) {
    const head = await get(path, { method: 'HEAD' })
    assert.ok(head.headers.get('content-type').startsWith(type))
    assert.ok(Number(head.headers.get('content-length')) > 0)
    assert.equal(await head.text(), '')
  }
  assert.equal((await get('/absent.wasm')).status, 404)
  assert.equal((await get('/api/items', { method: 'POST' })).status, 405)
})

test('the static handler rejects private files, escaped separators and symlinks outside the build', async t => {
  const { directory, get } = await fixture(t, 0)
  await writeFile(join(directory, '.private.txt'), 'hidden')
  await writeFile(join(directory, '..', 'outside.txt'), 'outside')
  await symlink(join(directory, '..', 'outside.txt'), join(directory, 'link.txt'))
  for (const path of [
    '/.private.txt',
    '/%2e%2e%2foutside.txt',
    '/..%5Coutside.txt',
    '/link.txt',
    '/%00x',
  ]) {
    assert.equal((await get(path)).status, 403, path)
  }
  assert.equal((await get('/%ZZ')).status, 400)
})

test('the default feed has 10,000 stable IDs, bounded pages and Unicode substring search', async t => {
  const { json, get } = await fixture(t)
  const first = await json('/api/items')
  assert.deepEqual(first, {
    total: 10000,
    offset: 0,
    revision: 1,
    items: Array.from({ length: 50 }, (_, i) => product(i + 1)),
  })
  assert.deepEqual(first.items[0], { id: 1, title: 'Рюкзак 00001', price: 1490 })
  const end = await json('/api/items?offset=9999&limit=50')
  assert.deepEqual(end.items, [{ id: 10000, title: 'Спальник 10000', price: 6290 }])
  assert.deepEqual((await json('/api/items?offset=10000')).items, [])
  const q = new URLSearchParams({ q: ' ЮКЗаК 0 ', offset: '1', limit: '2' })
  const found = await json('/api/items?' + q)
  assert.deepEqual(found.items, [product(9), product(17)])
  assert.equal(found.total, 1250)
  assert.equal((await json('/api/items?q=' + encodeURIComponent('нет + 80% & / ?'))).total, 0)
  for (const invalid of ['limit=0', 'limit=51', 'limit=2.1', 'offset=-1', 'offset=4294967296', 'q=x&q=y']) {
    assert.equal((await get('/api/items?' + invalid)).status, 400, invalid)
  }
  const uncompressed = await get('/api/items', { headers: { 'Accept-Encoding': 'gzip;q=0' } })
  assert.equal(uncompressed.headers.get('content-encoding'), null)
  assert.deepEqual(await uncompressed.json(), first)
})

test('dataset sizes share stable summaries and always produce a local image', async t => {
  const { json, get } = await fixture(t, 1000)
  assert.equal((await json('/api/items')).total, 1000)
  assert.deepEqual((await json('/api/items?offset=999')).items, [product(1000)])
  for (let id = 1; id <= 8; id++) {
    const { image, description, revision, ...row } = await json('/api/items/' + id)
    assert.deepEqual(row, product(id))
    assert.equal(revision, 1)
    assert.ok(description.length > 20)
    assert.equal(image, '/api/images/' + id + '.svg')
    const svg = await get(image)
    assert.equal(svg.headers.get('content-type'), 'image/svg+xml')
    const text = await svg.text()
    assert.ok(text.includes('<title>' + row.title + '</title>'))
    assert.doesNotMatch(text, /<script|href=/)
  }
  for (const missing of [
    '/api/items/0',
    '/api/items/1001',
    '/api/items/1/description',
    '/api/images/1001.svg',
  ]) {
    assert.equal((await get(missing)).status, 404)
  }
  const empty = await fixture(t, 0)
  assert.deepEqual(await empty.json('/api/items'), { total: 0, offset: 0, revision: 1, items: [] })
  for (const count of [-1, 100_000, 1.5, NaN]) await assert.rejects(serve({ count }), RangeError)
})

test(
  'held replies keep their original revision after edits, removal and retry',
  { timeout: 10000 },
  async t => {
    const { json, get, server } = await fixture(t, 5)
    const delayed = server.next({ path: '/api/items', offset: 0, query: '' }, { hold: true })
    const earlier = json('/api/items')
    await delayed.started
    server.change(2, { price: 777 })
    assert.equal(server.remove(1), true)
    assert.equal(server.remove(1), false)
    const update = await json('/api/items')
    assert.equal(server.revision, 3)
    assert.equal(update.revision, 3)
    assert.equal(update.total, 4)
    assert.deepEqual(update.items[0], { ...product(2), price: 777 })
    assert.equal((await get('/api/items/1')).status, 404)
    assert.equal((await get('/api/images/1.svg')).status, 404)
    delayed.release()
    const old = await earlier
    assert.equal(old.revision, 1)
    assert.equal(old.items[0].id, 1)
    assert.equal(old.items[1].price, 1690)
    assert.equal((await delayed.done).aborted, false)
    server.next({ path: '/api/items/2' }, { status: 503 })
    assert.equal((await get('/api/items/2')).status, 503)
    server.next({ id: 2 }, { body: '{' })
    await assert.rejects(json('/api/items/2'), SyntaxError)
    assert.equal((await json('/api/items/2')).price, 777)
  },
)

test('gzip fixtures remain valid JSON on both sides of the 4 MiB decoding boundary', async t => {
  const { server, get } = await fixture(t, 2)
  for (const bytes of [4_194_304, 4_194_305]) {
    const reply = server.next({ path: '/api/items/1' }, { bytes, gzip: true })
    const response = await get('/api/items/1')
    const decoded = Buffer.from(await response.arrayBuffer())
    const request = await reply.done
    assert.equal(decoded.length, bytes)
    assert.equal(JSON.parse(decoded).title, 'Рюкзак 00001')
    assert.equal(response.headers.get('content-encoding'), 'gzip')
    assert.equal(Number(response.headers.get('content-length')), request.wireBytes)
    assert.ok(request.wireBytes < bytes / 10)
    assert.equal(request.bytes, bytes)
  }
})

test('a canceled request and a shutdown both release held responses', { timeout: 10000 }, async t => {
  const { server, get } = await fixture(t, 2)
  const abort = new AbortController()
  const wait = server.next({ id: 1 }, { hold: true })
  const first = assert.rejects(get('/api/items/1', { signal: abort.signal }), { name: 'AbortError' })
  await wait.started
  abort.abort()
  await first
  assert.equal((await wait.done).aborted, true)
  const last = server.next({ id: 2 }, { hold: true })
  const second = assert.rejects(get('/api/items/2'))
  await last.started
  assert.equal(server.close(), server.close())
  await Promise.all([second, server.close()])
  assert.equal((await last.done).aborted, true)
})

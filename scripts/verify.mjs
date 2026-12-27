import { readFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'

const read = path => readFileSync('dist/' + path)
const marker = JSON.parse(read('release.json'))
const first = read('sw.js').toString().split('\n')[0]
const manifest = JSON.parse(first.slice('const build='.length))
assert.equal(marker.hash, manifest.hash)
const urls = process.argv.slice(2)
if (!urls.length) urls.push('http://127.0.0.1:14173/')
for (const base of urls) {
  const prefix = new URL(base)
  const get = (path, options = {}) =>
    fetch(new URL(path, prefix), {
      signal: AbortSignal.timeout(15000),
      redirect: 'error',
      ...options,
    })
  let count = 0,
    size = 0,
    wire = 0
  for (const file of [...manifest.files, 'sw.js', 'release.json']) {
    const response = await get(file)
    assert.equal(response.status, 200, file)
    if (file.endsWith('.wasm')) assert.equal(response.headers.get('content-type'), 'application/wasm')
    const bytes = Buffer.from(await response.arrayBuffer())
    assert(bytes.equals(read(file)), 'Different bytes for ' + file)
    count++
    size += bytes.length
    wire += Number(response.headers.get('content-length')) || bytes.length
  }
  const home = await get('')
  assert(Buffer.from(await home.arrayBuffer()).equals(read('index.html')), 'Different root entry point')
  const tag = home.headers.get('etag')
  if (tag) assert.equal((await get('', { headers: { 'If-None-Match': tag } })).status, 304)
  console.log(
    prefix.origin,
    manifest.hash,
    count + ' files verified',
    size + ' bytes on disk, ' + wire + ' bytes transferred',
  )
}

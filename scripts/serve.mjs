// A loopback-only, read-only static server for the built PWA. Only the static
// app shell passes through this process. Notes live in the browser.
import { createServer } from 'node:http'
import { readFile, realpath, stat } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { resolve, sep, extname, relative } from 'node:path'
import { promisify } from 'node:util'
import { gzip } from 'node:zlib'

const root = (await realpath(process.argv[2] || fileURLToPath(new URL('../dist/', import.meta.url)))) + sep
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.txt': 'text/plain; charset=utf-8',
  '.gz': 'application/gzip',
}
const compress = promisify(gzip)
const compressed = new Map()
function acceptsGzip(header = '') {
  return header.split(',').some(entry => {
    const [name, quality = '1'] = entry
      .trim()
      .toLowerCase()
      .split(/\s*;\s*q\s*=\s*/)
    return name === 'gzip' && Number(quality) > 0
  })
}
async function payload(file, tag, zip) {
  if (!zip) return readFile(file)
  const existing = compressed.get(file)
  if (existing?.tag === tag) return existing.data
  // Cache only requested compressible assets, invalidated by atomic replacement.
  if (compressed.size >= 32) compressed.delete(compressed.keys().next().value)
  const data = readFile(file).then(bytes => compress(bytes, { level: 5 }))
  compressed.set(file, { tag, data })
  try {
    return await data
  } catch (error) {
    if (compressed.get(file)?.data === data) compressed.delete(file)
    throw error
  }
}
const server = createServer(async (req, res) => {
  const fail = code => {
    res.writeHead(code)
    res.end()
  }
  try {
    if (!['GET', 'HEAD'].includes(req.method)) return fail(405)
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
    const candidate = resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname))
    if (!candidate.startsWith(root)) return fail(403)
    const file = await realpath(candidate)
    if (
      !file.startsWith(root) ||
      relative(root, file)
        .split(sep)
        .some(part => part.startsWith('.'))
    )
      return fail(403)
    const info = await stat(file, { bigint: true })
    if (!info.isFile()) return fail(404)
    const ext = extname(file)
    const tag = `W/"${info.ino.toString(36)}-${info.mtimeNs.toString(36)}-${info.size.toString(36)}"`
    const immutable = /^\/assets\/[^/]+-[a-z\d_-]{8}\.(?:m?js|css|wasm)$/i.test(pathname)
    const headers = {
      'content-type': types[ext] || 'application/octet-stream',
      'cache-control': immutable ? 'private, max-age=31536000, immutable' : 'no-cache',
      etag: tag,
      vary: 'Accept-Encoding',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'x-frame-options': 'SAMEORIGIN',
    }
    if (req.headers['if-none-match']?.split(/\s*,\s*/).includes(tag)) {
      res.writeHead(304, headers)
      res.end()
      return
    }
    const zip =
      info.size > 768n &&
      /^\.(?:m?js|html|css|wasm|svg|txt|webmanifest|json)$/.test(ext) &&
      acceptsGzip(req.headers['accept-encoding'])
    const body = await payload(file, tag, zip)
    if (zip) headers['content-encoding'] = 'gzip'
    res.writeHead(200, { ...headers, 'content-length': body.length })
    res.end(req.method === 'HEAD' ? undefined : body)
  } catch {
    return fail(404)
  }
})
const port = Number(process.env.PORT || 4173)
server.listen(port, '127.0.0.1', () => console.log('Sloy  http://127.0.0.1:' + server.address().port + '/'))

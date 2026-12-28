import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
import { join, extname } from 'node:path'
import { readFileSync, readdirSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { dist } from './config.mjs'

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.wasm': 'application/wasm',
  '.css': 'text/css',
  '.json': 'application/json',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
}

// Prepare every response once, outside all timing windows. Serve exactly one
// application at the origin root, including Expo's absolute /_expo/... URLs.
export function prepare(id) {
  const root = join(dist, id)
  const files = new Map()
  for (const file of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!file.isFile() || file.name.endsWith('.map')) continue
    const path = join(file.parentPath, file.name)
    const name = path.slice(root.length).replaceAll('\\', '/')
    const raw = readFileSync(path)
    const body = gzipSync(raw, { level: 6 })
    files.set(name, { body, raw: raw.length, sha256: createHash('sha256').update(raw).digest('hex') })
  }
  return files
}

export async function serve(files, isolated = false, delay = 0) {
  const requests = []
  function reply(req, res) {
    let path = new URL(req.url, 'http://localhost').pathname
    if (path === '/') path = '/index.html'
    const file = files.get(path)
    if (!file || req.method !== 'GET' || !req.headers['accept-encoding']?.includes('gzip')) {
      requests.push({ path, error: true })
      res.writeHead(404)
      res.end()
      return
    }
    const { body, raw, sha256 } = file
    requests.push({ path, bytes: body.length, raw, sha256 })
    res.writeHead(200, {
      'Content-Type': types[extname(path)] ?? 'application/octet-stream',
      'Cache-Control': 'public, max-age=3600',
      'Content-Encoding': 'gzip',
      'Content-Length': body.length,
      ...(isolated
        ? { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' }
        : {}),
      'Content-Security-Policy':
        "default-src 'self' data: blob:; script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:; style-src 'self' 'unsafe-inline'",
    })
    res.end(body)
  }
  const server = createServer(delay ? (req, res) => setTimeout(reply, delay, req, res) : reply)
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
  return {
    isolated,
    origin: 'http://127.0.0.1:' + server.address().port,
    requests,
    close: () =>
      new Promise(resolve => {
        server.close(resolve)
        server.closeAllConnections()
      }),
  }
}

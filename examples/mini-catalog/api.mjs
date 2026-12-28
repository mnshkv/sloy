// Read-only loopback origin. Only the test process can change records and
// pause replies. No control endpoints are exposed to the application.
import { createServer } from 'node:http'
import { readFile, realpath, stat } from 'node:fs/promises'
import { extname, relative, resolve, sep } from 'node:path'
import { promisify } from 'node:util'
import { gzip } from 'node:zlib'
const compress = promisify(gzip)
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
}

// Geometry is shared between variants. Render only the requested picture.
const products = [
  [
    'Рюкзак',
    'Мягкая спинка, боковые карманы и чехол от дождя.',
    '<path d="M-18-54v-9q18-19 36 0v9" fill="none"/><rect x="-50" y="-58" width="100" height="122" rx="32"/><path d="M-50-24q50 18 100 0" fill="none"/><rect x="-37" y="4" width="74" height="45" rx="13" fill="url(#light)"/><path d="M-25 18h50M17 18v7"/>',
  ],
  [
    'Термос',
    'Стальная колба с двойными стенками. Крышку можно использовать как чашку.',
    '<rect x="-26" y="-72" width="52" height="26" rx="6" fill="url(#light)"/><path d="M-24-46q-9 7-9 18v82q0 12 12 12h42q12 0 12-12v-82q0-11-9-18Z"/><path d="M-33-22h66v53h-66Z" fill="url(#light)"/><path d="M-10 8 0-6 10 8Z"/>',
  ],
  [
    'Палатка',
    'Двухместная палатка с тентом и сетчатым внутренним пологом.',
    '<path d="M-102 52-24-61l73 15 56 92-130 12Z"/><path d="M-102 52-24-61 40 53Z" fill="url(#light)"/><path d="M-78 52-24-26 15 52ZM-24-26v78M-108 56h216"/>',
  ],
  [
    'Кружка',
    'Лёгкая походная кружка с эмалевым покрытием и широким краем.',
    '<path d="M40-26h22q40 37-17 61" fill="none" stroke-width="11"/><path d="M-60-42H48v73q0 22-22 22h-64q-22 0-22-22Z"/><ellipse cx="-6" cy="-42" rx="56" ry="11" fill="url(#light)"/><path d="M-44 21-19-7 5 21M-4 11 6 1 25 21" fill="none"/>',
  ],
  [
    'Фонарь',
    'Регулируемая яркость и ручка для подвешивания под тентом.',
    '<path d="M-32-36q0-72 64 0" fill="none"/><rect x="-39" y="-31" width="78" height="83" rx="12" fill="url(#light)"/><path d="M-44-31q44-59 88 0ZM-44 54l8-16h72l8 16v7h-88ZM-23-31v69M23-31v69"/>',
  ],
  [
    'Коврик',
    'Упругая пена защищает от холода. Два ремня для переноски в комплекте.',
    '<g transform="rotate(-18)"><path d="M-65-39H63a21 39 0 0 1 0 78H-65Z"/><ellipse cx="-65" cy="0" rx="21" ry="39" fill="url(#light)"/><ellipse cx="-65" cy="0" rx="9" ry="21"/><path d="M-32-39q28 39 0 78M35-39q28 39 0 78" fill="none" stroke-width="10"/></g>',
  ],
  [
    'Компас',
    'Прозрачная шкала с отметками сторон света и петлёй для шнурка.',
    '<circle cy="-64" r="10" fill="none"/><circle r="57"/><circle r="46" fill="url(#light)"/><path d="M0-42v5M0 37v5M-42 0h5M37 0h5"/><path d="M-19 33-12-7 19-33 12 7Z"/><path d="M-19 33-12-7 12 7Z" fill="white"/>',
  ],
  [
    'Спальник',
    'Анатомический капюшон и двусторонняя молния с утеплённой планкой.',
    '<g transform="rotate(16)"><rect x="-37" y="-72" width="74" height="146" rx="34"/><ellipse cy="-40" rx="23" ry="18" fill="url(#light)"/><path d="M-37-6h74M-37 17h74M-37 40h74M18-26v84"/></g>',
  ],
]
const colors = [
  ['#eff3ed', '#689682'],
  ['#f7eee1', '#dc8b54'],
  ['#e6eff9', '#6b90c5'],
  ['#f4eaf2', '#b984ad'],
]
const model = id => products[(id - 1) % products.length]
export function product(id) {
  if (!Number.isInteger(id) || id < 1 || id > 99_999) throw new RangeError('Invalid product ID')
  return {
    id,
    title: model(id)[0] + ' ' + String(id).padStart(5, '0'),
    price: 1490 + ((id - 1) % 25) * 200,
  }
}

function illustration(id) {
  const [bg, ink] = colors[(id - 1 + Math.floor((id - 1) / products.length)) % colors.length]
  return `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="320" viewBox="0 0 320 214" role="img">
<title>${product(id).title}</title>
<defs><linearGradient id="light" x2="0" y2="1"><stop stop-color="white"/><stop offset="1" stop-color="${bg}"/></linearGradient></defs>
<rect width="320" height="214" fill="${bg}"/><circle cx="212" cy="64" r="40" fill="white" opacity=".72"/>
<path d="M0 159 65 91l23 17 69-76 88 96 33-25 42 33v78H0Z" fill="${ink}" opacity=".15"/>
<ellipse cx="160" cy="181" rx="91" ry="8" fill="${ink}" opacity=".25"/>
<g transform="translate(160 110)" fill="${ink}" stroke="#273c45" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round">${model(id)[2]}</g>
</svg>`
}

const error = status => ({ status, body: { error: status } })
const integer = value => /^(?:0|[1-9]\d{0,9})$/.test(value) && Number(value) <= 0xffffffff
const fold = text => text.normalize('NFC').trim().toLocaleLowerCase('ru-RU')
function catalog(count) {
  const rows = new Map(Array.from({ length: count }, (_, i) => [i + 1, product(i + 1)]))
  let revision = 1
  let last
  function get(record, params) {
    const { path } = record
    if (path === '/api/items') {
      const q = params.get('q') ?? ''
      const offset = params.get('offset') ?? '0'
      const limit = params.get('limit') ?? '50'
      if (
        !integer(offset) ||
        !integer(limit) ||
        Number(limit) < 1 ||
        Number(limit) > 50 ||
        [...params.keys()].some(key => params.getAll(key).length !== 1)
      )
        return error(400)
      Object.assign(record, { query: q, offset: Number(offset), limit: Number(limit) })
      const search = fold(q)
      if (!last || last.revision !== revision || last.search !== search) {
        const all = [...rows.values()]
        last = {
          revision,
          search,
          matches: search ? all.filter(row => fold(row.title).includes(search)) : all,
        }
      }
      return {
        body: {
          total: last.matches.length,
          offset: record.offset,
          revision,
          items: last.matches.slice(record.offset, record.offset + record.limit),
        },
      }
    }
    const image = path.match(/^\/api\/images\/([1-9]\d{0,4})\.svg$/)
    const match = image ?? path.match(/^\/api\/items\/([1-9]\d{0,4})$/)
    if (!match) return error(404)
    const id = Number(match[1])
    record.id = id
    const row = rows.get(id)
    if (!row) return error(404)
    if (image) return { body: illustration(id), type: mime['.svg'] }
    return { body: { ...row, description: model(id)[1], image: '/api/images/' + id + '.svg', revision } }
  }
  return {
    get,
    get revision() {
      return revision
    },
    remove(id) {
      if (!rows.delete(id)) return false
      revision++
      return true
    },
    change(id, fields) {
      if (!rows.has(id)) throw new Error('Unknown product')
      rows.set(id, { ...rows.get(id), ...fields, id })
      revision++
    },
  }
}

async function asset(root, path) {
  if (
    !path.startsWith('/') ||
    path.startsWith('//') ||
    path.includes('\\') ||
    path.includes('\0') ||
    path.split('/').some(part => part.startsWith('.'))
  )
    return error(403)
  const target = resolve(root, '.' + (path.endsWith('/') ? path + 'index.html' : path))
  const file = await realpath(target)
  if (
    !file.startsWith(root + sep) ||
    relative(root, file)
      .split(sep)
      .some(p => p.startsWith('.'))
  )
    return error(403)
  const type = mime[extname(file)]
  if (!type || !(await stat(file)).isFile()) return error(404)
  return { body: await readFile(file), type }
}

function acceptsGzip(header = '') {
  return header.split(',').some(part => {
    const [name, q = '1'] = part
      .trim()
      .toLowerCase()
      .split(/\s*;\s*q\s*=\s*/)
    return name === 'gzip' && Number(q) > 0
  })
}

// Materialize a held response at request time, before a test edits the
// catalog, so releasing it later reproduces an actual stale HTTP response.
export async function serve({
  directory = new URL('./dist/full/', import.meta.url),
  count = 10_000,
  port = 0,
} = {}) {
  if (!Number.isInteger(count) || count < 0 || count > 99_999) throw new RangeError('Invalid catalog size')
  const root = await realpath(directory)
  if (!(await stat(root)).isDirectory()) throw new TypeError('Expected a static directory')
  const data = catalog(count)
  const requests = []
  const plans = []
  const server = createServer(async (req, res) => {
    const record = { method: req.method, revision: data.revision, aborted: false }
    requests.push(record)
    let plan
    res.once('close', () => {
      record.aborted = !res.writableFinished
      plan?.gate.resolve()
      plan?.done.resolve(record)
    })
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        record.status = 405
        res.writeHead(405, { Allow: 'GET, HEAD' }).end()
        return
      }
      const url = new URL(req.url, 'http://127.0.0.1')
      const path = decodeURIComponent(req.url.split('?')[0])
      record.path = path
      const api = path.startsWith('/api/')
      let result = api ? data.get(record, url.searchParams) : await asset(root, path)
      if (api) {
        const index = plans.findIndex(({ match }) =>
          Object.entries(match).every(([k, v]) => record[k] === v),
        )
        if (index >= 0) [plan] = plans.splice(index, 1)
      }
      const options = plan?.options ?? {}
      if (options.status) result = error(options.status)
      const body = options.body ?? result.body
      let bytes = Buffer.isBuffer(body)
        ? body
        : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))
      // Padding leaves valid UTF-8 JSON, even on the exact decoder boundary.
      if (options.bytes) bytes = Buffer.concat([bytes, Buffer.alloc(options.bytes - bytes.length, 32)])
      const zip = options.gzip ?? (bytes.length >= 1024 && acceptsGzip(req.headers['accept-encoding']))
      const payload = zip ? await compress(bytes, { level: 4 }) : bytes
      const type = result.type ?? mime['.json']
      Object.assign(record, {
        status: result.status ?? 200,
        type,
        bytes: bytes.length,
        wireBytes: payload.length,
        encoding: zip ? 'gzip' : 'identity',
      })
      if (plan) {
        plan.started.resolve(record)
        if (options.hold) await plan.gate.promise
      }
      if (res.destroyed) return
      res.writeHead(record.status, {
        'Content-Type': type,
        'Content-Length': payload.length,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        Vary: 'Accept-Encoding',
        ...(zip && { 'Content-Encoding': 'gzip' }),
      })
      res.end(req.method === 'HEAD' ? undefined : payload)
    } catch (reason) {
      record.status =
        reason instanceof URIError || reason.code === 'ERR_INVALID_URL'
          ? 400
          : ['ENOENT', 'ENOTDIR', 'EACCES', 'ELOOP'].includes(reason.code)
            ? 404
            : 500
      plan?.started.resolve(record)
      if (!res.destroyed) res.writeHead(record.status).end()
    }
  })
  await new Promise((resolve, reject) => server.once('error', reject).listen(port, '127.0.0.1', resolve))
  let closed
  return {
    url: 'http://127.0.0.1:' + server.address().port + '/',
    count,
    requests,
    get revision() {
      return data.revision
    },
    remove: data.remove,
    change: data.change,
    /** Apply one override to the next matching API request only. */
    next(match, options = {}) {
      const plan = {
        match,
        options,
        started: Promise.withResolvers(),
        gate: Promise.withResolvers(),
        done: Promise.withResolvers(),
      }
      plans.push(plan)
      return { started: plan.started.promise, done: plan.done.promise, release: plan.gate.resolve }
    },
    close() {
      return (closed ??= new Promise(resolve => {
        server.close(resolve)
        server.closeAllConnections()
      }))
    },
  }
}

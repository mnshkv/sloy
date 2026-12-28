import { existsSync, readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { relative, resolve, join } from 'node:path'
import { createHash } from 'node:crypto'

const digest = bytes => 'sha256-' + createHash('sha256').update(bytes).digest('base64')

function offlinePlan(directory) {
  const root = resolve(directory)
  const files = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter(f => f.isFile() && !f.name.endsWith('.map'))
    .map(f => relative(root, join(f.parentPath, f.name)).replaceAll('\\', '/'))
    .filter(
      path => !['sw.js', 'release.json'].includes(path) && !path.split('/').some(p => p.startsWith('.')),
    )
    .sort()
  const htmlPath = join(root, 'index.html')
  if (!files.includes('index.html')) throw new Error('Expected a regular index.html file')
  const html = readFileSync(htmlPath, 'utf8').replace(/<meta name="sloy-build" content="[a-f0-9]+">/g, '')
  if (!html.includes('</head>')) throw new Error('Expected an HTML document with </head>')
  const fingerprint = createHash('sha256')
  const integrity = files.map(name => {
    const data = name === 'index.html' ? Buffer.from(html) : readFileSync(join(root, name))
    fingerprint.update(JSON.stringify([name, data.length])).update(data)
    return name === 'index.html' ? null : digest(data)
  })
  // Include the same self-contained retry module in the worker so even an
  // evicted entry document can update. Its bytes are part of the build ID.
  const module = new URL('pwa-retry.js', import.meta.url)
  const retry = readFileSync(
    existsSync(module) ? module : new URL('src/pwa-retry.js', import.meta.url),
    'utf8',
  )
  const template =
    'const retryModule=' +
    JSON.stringify(retry) +
    '\n' +
    readFileSync(new URL('worker.js', import.meta.url), 'utf8')
  const hash = fingerprint.update(template).digest('hex').slice(0, 16)
  // Hash the final HTML for installation, including the build marker. The
  // marker itself uses the unmarked HTML to keep repeat builds identical.
  const entry = html.replace('</head>', `<meta name="sloy-build" content="${hash}"></head>`)
  integrity[files.indexOf('index.html')] = digest(entry)
  const worker = 'const build=' + JSON.stringify({ hash, files, integrity }) + '\n' + template
  const output = [
    [htmlPath, entry],
    [join(root, 'sw.js'), worker],
    [join(root, 'release.json'), JSON.stringify({ hash }) + '\n'],
  ]
  return { output, build: { hash, files } }
}

/** Run after bundling, in a directory containing only public static files.
 * The release marker is intentionally network-only on HTTP without a SW. */
export function buildOffline(directory = 'dist') {
  const { output, build } = offlinePlan(directory)
  for (const [file, contents] of output) writeFileSync(file, contents)
  return build
}

/** Recreate the build from local files without running or writing sw.js.
 * The input asset list comes from disk, never from an untrusted manifest. */
export function verifyOffline(directory = 'dist') {
  const { output, build } = offlinePlan(directory)
  for (const [file, contents] of output)
    if (!readFileSync(file).equals(Buffer.from(contents))) throw new Error('Sloy offline build mismatch')
  return build
}

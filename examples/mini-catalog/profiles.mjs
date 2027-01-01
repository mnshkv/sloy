import assert from 'node:assert/strict'
import { build } from 'vite'
import { readFileSync } from 'node:fs'
import { resolve, join, relative } from 'node:path'
import { gzipSync } from 'node:zlib'
import { webTargets } from '../../templates/app/web-targets.mjs'

const root = resolve(import.meta.dirname, '../..')
const forbidden =
  /\/(?:effects|record-db|record-host|picture|photos|platform|runtime|shaders|stack-images|tabs|editor(?:-[a-z]+)?)\.ts$/

// Compile the ordinary PWA startup, not a synthetic empty import. Inspect the
// rendered module map after tree shaking, and minified CSS separately.
export async function plainProfile(name, dir = root) {
  assert(['page', 'stack'].includes(name))
  const folder = join(dir, 'templates/app')
  const source = readFileSync(join(folder, 'main.ts'), 'utf8')
    .replace('@sloy/ui/base.css', '@sloy/ui/' + name + '.css')
    .replace('@sloy/ui/themes.css', '@sloy/ui/' + name + '-themes.css')
    .replace("from '@sloy/ui'", "from '@sloy/ui/" + name + "'")
  const entry = join(folder, 'main.ts')
  const built = await build({
    root: folder,
    base: './',
    configFile: false,
    logLevel: 'warn',
    publicDir: false,
    define: { 'import.meta.env.SLOY_SHADERS': 'false' },
    build: { ...webTargets, write: false, rollupOptions: { input: entry } },
    plugins: [
      {
        name: 'sloy:compact-entry',
        enforce: 'pre',
        load(id) {
          if (id.replaceAll('\\', '/') === entry.replaceAll('\\', '/')) return source
        },
      },
    ],
  })
  const js = built.output.filter(x => x.type === 'chunk')
  const css = built.output.filter(x => x.fileName.endsWith('.css'))
  assert.equal(js.length, 1)
  assert.equal(css.length, 1)
  const dependencies = Object.entries(js[0].modules)
    .filter(([, m]) => m.renderedLength > 0)
    .map(([file]) => relative(dir, file).replaceAll('\\', '/'))
    .filter(file => file.startsWith('packages/sloy/'))
    .sort()
  assert(dependencies.includes('packages/sloy/src/' + name + '.ts'), name + ' missing compact entry')
  for (const dep of dependencies) assert.doesNotMatch(dep, forbidden)
  assert.doesNotMatch(css[0].source, /\.sl-(?:image|avatar|tabs|mesh|document-host)\b/)
  return {
    id: name,
    dependencies,
    jsGzip: gzipSync(js[0].code).length,
    cssGzip: gzipSync(css[0].source).length,
  }
}
export function checkProfiles(publication) {
  for (const variant of publication) {
    if (!variant.id.startsWith('stack')) continue
    const images = variant.id.includes('-photos')
    const has = name => variant.dependencies.includes('packages/sloy/src/' + name + '.ts')
    for (const name of ['effects', 'record-db', 'record-host']) assert(has(name), 'missing ' + name)
    assert.equal(has('picture'), images)
    for (const dep of variant.dependencies)
      assert.doesNotMatch(dep, /\/(?:photos|platform|runtime|shaders|tabs|editor(?:-[a-z]+)?)\.ts$/)
    const full = publication.find(other => other.id === variant.id.replace('stack', 'full'))
    assert(full)
    assert(variant.codeGzip <= 0.95 * full.codeGzip, 'Expected at least 5% savings for ' + variant.id)
  }
}

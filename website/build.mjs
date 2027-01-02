import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { copyFileSync, cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import { webTargets } from '../templates/app/web-targets.mjs'
import { packument } from '../packages/create-sloy/packument.mjs'
import { version } from '../scripts/new.mjs'
import { buildTemplates } from './export/build.mjs'
import { renderDocs } from './docs/render.mjs'
import { guide, page, titles, license } from './layout.mjs'
import { home, start, playground } from './pages.mjs'
import { logo } from './icons.mjs'

const site = dirname(fileURLToPath(import.meta.url))
const root = resolve(site, '..')
const out = join(site, 'dist')
const ref = 'v' + version
const release = join(out, ref)
const assets = join(release, 'assets')
const read = path => readFileSync(path, 'utf8')
const write = (path, text) => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
}
const base = new URL(process.env.SLOY_SITE_URL || 'http://127.0.0.1:4173/')
assert(
  base.pathname.endsWith('/') &&
    !base.username &&
    !base.password &&
    !base.search &&
    !base.hash &&
    /^[a-zA-Z0-9./_-]*$/.test(base.pathname),
)
const name = 'create-sloy-' + version + '.tgz'
const tarball = resolve(root, 'artifacts/create-sloy', name)
const metadata = packument(tarball, new URL(ref + '/' + name, base).href)
assert.equal(metadata['dist-tags'].latest, version)
const docs = await renderDocs({ root, version, ref })
const licenses = ['@fontsource-variable/onest', 'fflate', 'highlight.js', 'marked', 'github-slugger']
const legal = read(join(root, 'LICENSE'))
const sha = data => createHash('sha256').update(data).digest('hex')
rmSync(out, { recursive: true, force: true })
mkdirSync(assets, { recursive: true })
write(join(out, '.nojekyll'), '')
write(join(release, 'LICENSE.txt'), legal)
write(
  join(release, 'THIRD-PARTY.txt'),
  licenses.map(id => id + '\n\n' + read(join(site, 'node_modules', id, 'LICENSE'))).join('\n\n'),
)
copyFileSync(tarball, join(release, name))
const downloads = ['sloy-sdk.zip', 'sloy-catalog.zip', 'sloy-source.zip']
const sums = read(join(root, 'artifacts/next/SHA256SUMS')).split('\n')
for (const file of downloads) {
  const source = join(root, 'artifacts/next', file)
  assert(sums.includes(sha(readFileSync(source)) + '  ' + file), 'Invalid bundle checksum: ' + file)
  copyFileSync(source, join(release, file))
}
write(
  join(release, 'SHA256SUMS'),
  [...downloads, name].map(file => sha(readFileSync(join(release, file))) + '  ' + file + '\n').join(''),
)
write(join(release, name + '.sha256'), sha(readFileSync(tarball)) + '  ' + name + '\n')
for (const dir of [out, release]) write(join(dir, 'create-sloy'), JSON.stringify(metadata))
write(join(out, 'versions.json'), JSON.stringify({ current: ref, versions: [ref] }) + '\n')
cpSync(join(root, 'examples/catalog/dist'), join(release, 'catalog'), { recursive: true })
copyFileSync(join(site, 'playground/dist/playground.wasm'), join(release, 'playground.wasm'))
write(join(assets, 'mark.svg'), logo.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" '))
for (const name of ['latin', 'cyrillic']) {
  const face = 'onest-' + name
  copyFileSync(
    join(site, 'node_modules/@fontsource-variable/onest/files/' + face + '-wght-normal.woff2'),
    join(assets, face + '.woff2'),
  )
}
await buildTemplates(join(release, 'templates'))
const names = ['site', 'home', 'start', 'playground', 'frame']
await build({
  configFile: false,
  root: site,
  publicDir: false,
  base: './',
  logLevel: 'warn',
  build: {
    ...webTargets,
    emptyOutDir: false,
    outDir: assets,
    cssCodeSplit: false,
    rollupOptions: {
      input: Object.fromEntries(names.map(name => [name, join(site, 'client', name + '.mjs')])),
      output: {
        entryFileNames: '[name].js',
        chunkFileNames: '[name]-[hash].js',
        assetFileNames: '[name][extname]',
      },
    },
  },
})
// Only the isolated frame imports the SDK's base CSS. The lazy UI styles
// referenced by deferred chunks are emitted as separate files but are not
// part of the website frame; keep the single merged entry stylesheet.
const mergedCss = 'style.css'
const emittedCss = readdirSync(assets).filter(f => f.endsWith('.css'))
assert(emittedCss.includes(mergedCss), 'Missing merged website stylesheet')
for (const file of emittedCss) if (file !== mergedCss) rmSync(join(assets, file))
const css = [mergedCss]
const styles = files => files.map(f => read(join(site, 'css', f + '.css'))).join('\n')
write(join(assets, 'site.css'), styles(['base', 'home', 'guides', 'tools']))
write(join(assets, 'frame.css'), styles(['frame']))
write(
  join(release, 'frame.html'),
  `<!doctype html><html lang="ru" data-sl-theme="hig"><head>
 <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
 <title>Пример Sloy</title><link rel="stylesheet" href="assets/${css[0]}">
 <link rel="stylesheet" href="assets/frame.css"><script type="module" src="assets/frame.js"></script>
 </head><body><main class="sl-sheet-content"><div id="app"></div></main></body></html>`,
)
const search = docs.flatMap(d =>
  d.sections.map(section => ({
    ...section,
    guide: titles[d.slug],
    path: 'docs/' + d.slug + '.html#' + section.id,
  })),
)
write(join(release, 'search.json'), JSON.stringify(search))
// Versioned relative links keep local copies and installations under a subpath portable.
for (const [folder, prefix] of [
  [out, ref + '/'],
  [release, ''],
]) {
  const lines = [
    '# Sloy ' + ref,
    '',
    '> UI на Rust и WebAssembly для веб-приложений, PWA и WebView. Руководства и архивы одной версии.',
    '',
    '## Начало работы',
    '',
    '- [Sloy AI First](' + prefix + 'docs/sdk.md#sloy-ai-first) — команды для агента и диагностика.',
    '- [SDK](' + prefix + 'sloy-sdk.zip) — шаблоны, локальная библиотека и CLI.',
    '- [Контрольные суммы](' + prefix + 'SHA256SUMS)',
    '- [Лицензия](' + prefix + 'LICENSE.txt)',
    '',
    'Прочитайте AGENTS.md в корне SDK. Внутри приложения начните с `node agent.mjs context --json` и `node agent.mjs api View::button --json`.',
    '',
    '## Руководства',
    '',
    ...docs.map(
      doc => '- [' + titles[doc.slug] + '](' + prefix + 'docs/' + doc.slug + '.md) — ' + doc.summary,
    ),
  ]
  write(join(folder, 'llms.txt'), lines.join('\n') + '\n')
}
function publish(path, kind, title, description, content, prefix = '', canonical = path) {
  const registry = path === 'index.html' ? base.href : new URL(ref + '/', base).href
  write(
    join(out, path),
    page(
      { kind, title, description, registry, prefix, ref, canonical: new URL(canonical, base).href },
      content,
    ),
  )
}
for (const prefix of [ref + '/', '']) {
  const p = prefix ? '' : ref + '/'
  publish(
    prefix + 'index.html',
    'home',
    'Интерфейсы на Rust для веба',
    'Компоненты, навигация и инструменты для разработки веб-приложений на Rust и WebAssembly.',
    home(p, ref),
    p,
    prefix,
  )
}
publish(
  ref + '/start.html',
  'start',
  'Создать проект',
  'Настройте шаблон и тему Sloy и скачайте исходный проект для запуска на своём компьютере.',
  start(ref),
)
publish(
  ref + '/playground.html',
  'playground',
  'Playground',
  'Измените экран Sloy, проверьте его в WebAssembly и скачайте проект на Rust.',
  playground(),
)
publish(
  ref + '/license.html',
  'license',
  'Лицензия',
  'Условия использования и распространения Sloy.',
  license(legal),
)
for (const source of new Set(docs.flatMap(doc => doc.sources))) {
  write(join(release, 'source', source + '.txt'), read(join(root, source)))
}
for (const doc of docs) {
  write(join(release, 'docs', doc.slug + '.md'), doc.markdown)
  publish(
    ref + '/docs/' + doc.slug + '.html',
    'docs',
    titles[doc.slug],
    doc.summary,
    guide(doc, docs, ref),
    '../',
  )
}
write(
  join(out, '404.html'),
  `<!DOCTYPE html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Страница не найдена · Sloy</title><link rel="stylesheet" href="${base.pathname}${ref}/assets/site.css"><main class="container page-title"><h1>Страница не найдена</h1><a class="link" href="${base.pathname}">На главную Sloy →</a></main></html>`,
)
console.log(
  'Sloy ' + ref + ' · ' + docs.length + ' guides · ' + search.length + ' searchable sections · ' + out,
)

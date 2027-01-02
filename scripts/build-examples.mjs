import { resolve, join } from 'node:path'
import { createApp } from './new.mjs'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { build } from 'vite'
import { webTargets } from '../templates/app/web-targets.mjs'
import { buildOffline } from '../packages/sloy/offline.mjs'
const selected = new Set(process.argv.slice(2))
const include = name => !selected.size || selected.has(name)
const apps = ['counter', 'packing', 'catalog']
const templates = [
  ['notebook', 'notes', 'Заметки'],
  ['tabs', 'tabs', 'День дизайна'],
  ['conversation', 'conversation', 'Мастерская'],
]
for (const name of selected)
  if (!apps.includes(name) && !templates.some(([example]) => name === example))
    throw new Error('Unknown example: ' + name)
for (const app of apps) {
  if (!include(app)) continue
  const root = 'examples/' + app
  await build({ configFile: false, root, base: './', build: { ...webTargets, emptyOutDir: true } })
  if (app === 'packing') buildOffline(root + '/dist')
}

// Build the same scaffold the CLI ships. Only the compiler output is
// reused from the workspace so tests don't need another npm or Cargo install.
for (const [example, template, name] of templates) {
  if (!include(example)) continue
  const scratch = mkdtempSync(resolve('examples/' + example + '/build-'))
  try {
    const app = createApp(join(scratch, example), { template, name })
    const outDir = resolve('examples/' + example + '/dist')
    copyFileSync('examples/' + example + '/public/' + example + '.wasm', join(app, 'public/app.wasm'))
    await build({
      configFile: false,
      root: app,
      base: './',
      build: { ...webTargets, outDir, emptyOutDir: true },
    })
    buildOffline(outDir)
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

if (include('catalog')) {
  // A portable copy of the real catalog, including its Rust model. Bundle the
  // module script as ESM so top-level await runs after the <main> is parsed.
  // Vite library mode also inlines CSS assets like the application icon.
  const catalog = 'examples/catalog'
  copyFileSync('LICENSE', catalog + '/dist/LICENSE')
  const license = readFileSync('LICENSE', 'utf8')
  if (/--!?>/.test(license)) throw new Error('Cannot embed LICENSE in a portable HTML comment')
  const notice = '\n<!--\n' + license + '-->\n'
  const dataUrl = (file, type) => 'data:' + type + ';base64,' + readFileSync(file).toString('base64')
  const inlineScript = code => code.replaceAll(/<\/script/gi, '<\\/script')
  const moduleUrl = dataUrl(catalog + '/dist/catalog.wasm', 'application/wasm')
  const portable = await build({
    configFile: false,
    define: { 'import.meta.env.SLOY_CATALOG_MODULE': JSON.stringify(moduleUrl) },
    build: {
      ...webTargets,
      write: false,
      minify: true,
      lib: { entry: catalog + '/main.ts', formats: ['es'] },
      rollupOptions: { output: { inlineDynamicImports: true } },
    },
  })
  const [files] = Array.isArray(portable) ? portable : [portable]
  const js = files.output.find(item => item.type === 'chunk')
  const css = files.output.find(item => item.type === 'asset' && item.fileName.endsWith('.css'))
  // Deferred component styles remain separate assets in regular apps; the
  // portable single page already imports the complete stylesheet.
  const extra = files.output.filter(
    item => item !== js && item !== css && !(item.type === 'asset' && item.fileName.endsWith('.css')),
  )
  if (!js || !css || extra.length || !js.code.includes(moduleUrl))
    throw new Error('Portable catalog requires bundled CSS, JS and Wasm')
  const html = readFileSync(catalog + '/index.html', 'utf8')
    .replace(
      '../../templates/app/public/icon.svg',
      dataUrl('templates/app/public/icon.svg', 'image/svg+xml'),
    )
    .replace(
      '</head>',
      () => '<style>' + String(css.source).replaceAll(/<\/style/gi, '<\\/style') + '</style></head>',
    )
    .replace(
      '<script type="module" src="./main.ts"></script>',
      () => '<script type="module">' + inlineScript(js.code) + '</script>',
    )
  if (!html.includes(moduleUrl)) throw new Error('Catalog module entry is missing in index.html')
  writeFileSync(catalog + '/dist/catalog.html', html + notice)

  // Pack the interactive, client-only theme reference into a single local file.
  // The example imports the same public Sloy components used in real apps.
  const bundle = await build({
    configFile: false,
    build: {
      ...webTargets,
      write: false,
      minify: true,
      lib: { entry: 'examples/catalog/themes.ts', formats: ['iife'], name: 'SloyThemes' },
    },
  })
  const [{ output }] = Array.isArray(bundle) ? bundle : [bundle]
  if (output.length !== 1 || output[0].type !== 'chunk')
    throw new Error('The theme reference must be self-contained')
  writeFileSync(
    'examples/catalog/dist/themes.html',
    `<!doctype html>
<html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<title>Sloy · Оформление</title>
<style>body{margin:0}main{max-width:880px;margin-inline:auto}</style>
</head><body><main class="standalone"></main><script>${inlineScript(output[0].code)}</script></body></html>` +
      notice,
  )
}

import { writeFileSync } from 'node:fs'
import { build } from 'vite'
import { buildOffline } from '../packages/sloy/offline.mjs'
for (const app of ['counter', 'packing', 'catalog']) {
  const root = 'examples/' + app
  await build({ configFile: false, root, base: './', build: { target: 'es2022', emptyOutDir: true } })
  if (app === 'packing') buildOffline(root + '/dist')
}

// Pack the interactive, client-only theme reference into a single local file.
// The example imports the same public Sloy components used in real apps.
const bundle = await build({
  configFile: false,
  build: {
    target: 'es2022',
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
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>Sloy · Оформление</title>
<style>body{margin:0}main{max-width:800px;margin-inline:auto}</style>
</head><body><main></main><script>${output[0].code.replaceAll(/<\/script/gi, '<\\/script')}</script></body></html>`,
)

import { execFileSync } from 'node:child_process'
import { cpSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'

const root = resolve('packages/sloy'),
  dest = join(root, 'lib')
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
rmSync(dest, { recursive: true, force: true })
execFileSync(process.execPath, ['node_modules/typescript/bin/tsc', '-p', root], { stdio: 'inherit' })
// Keep the worker's recovery module byte-identical in source and SDK builds.
for (const file of readdirSync(join(root, 'src')).filter(f => f.endsWith('.css') || f === 'pwa-retry.js'))
  cpSync(join(root, 'src', file), join(dest, file))
for (const file of ['offline.mjs', 'offline.d.mts', 'worker.js', 'README.md'])
  cpSync(join(root, file), join(dest, file))
cpSync('LICENSE', join(dest, 'LICENSE'))
const publish = {
  ...manifest,
  types: './index.d.ts',
  exports: {
    '.': { types: './index.d.ts', import: './index.js' },
    './host': { types: './host.d.ts', import: './host.js' },
    './page': { types: './page.d.ts', import: './page.js' },
    './page.css': './page.css',
    './page-themes.css': './page-themes.css',
    './stack': { types: './stack.d.ts', import: './stack.js' },
    './stack-images': { types: './stack-images.d.ts', import: './stack-images.js' },
    './stack-images.css': './stack-images.css',
    './stack.css': './stack.css',
    './stack-themes.css': './stack-themes.css',
    './shell.css': './shell.css',
    './base.css': './base.css',
    './scenes.css': './scenes.css',
    './themes.css': './themes.css',
    './shaders': { types: './shaders.d.ts', import: './shaders.js' },
    './offline': { types: './offline.d.mts', import: './offline.mjs' },
  },
}
writeFileSync(join(dest, 'package.json'), JSON.stringify(publish, null, 2) + '\n')
console.log('ESM + types in', dest)

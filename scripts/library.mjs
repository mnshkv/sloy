import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { resolve, join } from 'node:path'

const root = resolve('packages/sloy'),
  src = join(root, 'src'),
  dest = join(root, 'lib')

function regular(path) {
  if (!lstatSync(path).isFile()) throw new Error('Expected a regular file: ' + path)
  return path
}

function directory(dir) {
  if (!lstatSync(dir).isDirectory()) throw new Error('Expected a directory: ' + dir)
}

function checkTree(dir) {
  directory(dir)
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) checkTree(path)
    else if (!entry.isFile()) throw new Error('Expected a regular file: ' + path)
  }
}

// A running app may request any file in lib. Replace files by rename on
// the same filesystem, then remove only the obsolete entries in this output.
function install(from, to) {
  const current = lstatSync(to, { throwIfNoEntry: false })
  if (!current) return renameSync(from, to)
  if (!current.isDirectory()) throw new Error('Expected a directory: ' + to)
  const obsolete = new Set(readdirSync(to))
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const file = join(from, entry.name)
    const target = join(to, entry.name)
    if (entry.isDirectory()) install(file, target)
    else renameSync(file, target)
    obsolete.delete(entry.name)
  }
  for (const name of obsolete) rmSync(join(to, name), { recursive: true, force: true })
}

directory(resolve('packages'))
directory(root)
const manifest = JSON.parse(readFileSync(regular(join(root, 'package.json')), 'utf8'))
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
    './core.css': './core.css',
    './themes.css': './themes.css',
    './shaders': { types: './shaders.d.ts', import: './shaders.js' },
    './offline': { types: './offline.d.mts', import: './offline.mjs' },
  },
}
checkTree(src)
const staging = mkdtempSync(join(root, '.lib-'))
const output = join(staging, 'lib')
try {
  execFileSync(process.execPath, ['node_modules/typescript/bin/tsc', '-p', root, '--outDir', output], {
    stdio: 'inherit',
  })
  checkTree(output)
  // Keep the worker's recovery module byte-identical in source and SDK builds.
  for (const file of readdirSync(src).filter(f => f.endsWith('.css') || f === 'pwa-retry.js'))
    copyFileSync(regular(join(src, file)), join(output, file))
  for (const file of ['offline.mjs', 'offline.d.mts', 'worker.js', 'README.md'])
    copyFileSync(regular(join(root, file)), join(output, file))
  copyFileSync(regular('LICENSE'), join(output, 'LICENSE'))
  writeFileSync(join(output, 'package.json'), JSON.stringify(publish, null, 2) + '\n')
  for (const entry of Object.values(publish.exports))
    for (const file of typeof entry === 'string' ? [entry] : Object.values(entry))
      regular(join(output, file))
  install(output, dest)
} finally {
  rmSync(staging, { recursive: true, force: true })
}
console.log('ESM + types in', dest)

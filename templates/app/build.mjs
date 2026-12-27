import { execFileSync } from 'node:child_process'
import { copyFileSync } from 'node:fs'
import { buildOffline } from '@sloy/ui/offline'
import { build } from 'vite'
import { wasmPaths } from './wasm-paths.mjs'

if (process.argv[2] === 'wasm') {
  const target = 'wasm32-unknown-unknown'
  const output = execFileSync(
    'cargo',
    [
      'build',
      '--locked',
      '--release',
      '--target',
      target,
      '--message-format=json-render-diagnostics',
      ...wasmPaths(),
    ],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] },
  )
  const files = output
    .trim()
    .split('\n')
    .map(line => JSON.parse(line))
    .filter(event => event.reason === 'compiler-artifact' && event.target.kind.includes('cdylib'))
    .flatMap(event => event.filenames.filter(file => file.endsWith('.wasm')))
  if (files.length !== 1) throw new Error('Ожидался один Wasm-модуль приложения')
  const [from] = files
  copyFileSync(from, 'public/app.wasm')
} else if (process.argv[2] === 'web') {
  await build({ base: './', build: { target: 'es2022' } })
  const { hash } = buildOffline()
  console.log('PWA', hash)
} else throw new Error('Use npm run build')

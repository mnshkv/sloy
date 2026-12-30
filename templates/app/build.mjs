import { spawnSync } from 'node:child_process'
import { copyFileSync, readFileSync } from 'node:fs'
import { webTargets } from './web-targets.mjs'
import { wasmPaths } from './wasm-paths.mjs'
import { runtimeMismatch } from './sdk-version.mjs'

const { sloy } = JSON.parse(readFileSync('package.json', 'utf8'))
const mismatch = runtimeMismatch(process.cwd(), sloy?.version)
if (mismatch) throw new Error(mismatch.code + ' · ' + mismatch.message)
const mode = sloy?.target === undefined ? 'pwa' : sloy.target
if (!['pwa', 'web', 'embedded'].includes(mode))
  throw new Error('Выберите sloy.target pwa, web или embedded')

if (process.argv[2] === 'wasm') {
  const target = 'wasm32-unknown-unknown'
  const result = spawnSync(
    'cargo',
    [
      'build',
      '--locked',
      '--release',
      '--target',
      target,
      '--message-format=json-render-diagnostics',
      ...wasmPaths({ compact: sloy?.compact, stackKiB: sloy?.stackKiB }),
    ],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] },
  )
  // Cargo already wrote the human-readable diagnostic to stderr. Don't
  // dump its entire artifact manifest into the dev-server error overlay.
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
  const files = result.stdout
    .trim()
    .split('\n')
    .map(line => JSON.parse(line))
    .filter(event => event.reason === 'compiler-artifact' && event.target.kind.includes('cdylib'))
    .flatMap(event => event.filenames.filter(file => file.endsWith('.wasm')))
  if (files.length !== 1) throw new Error('Ожидался один Wasm-модуль приложения')
  const [from] = files
  copyFileSync(from, 'public/app.wasm')
} else if (process.argv[2] === 'web') {
  const { build } = await import('vite')
  await build({ base: './', build: webTargets })
  if (mode === 'pwa') {
    const { buildOffline } = await import('@sloy/ui/offline')
    const { hash } = buildOffline()
    console.log('PWA', hash)
  }
} else throw new Error('Use npm run build')

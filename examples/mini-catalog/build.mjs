import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve, relative } from 'node:path'
import { parseArgs } from 'node:util'
import { build } from 'vite'
import { wasmPaths } from '../../templates/app/wasm-paths.mjs'
import { webTargets } from '../../templates/app/web-targets.mjs'

const root = import.meta.dirname
const rustup = resolve(root, '../../.tools/rustup')
export const rustEnv = existsSync(join(rustup, 'toolchains'))
  ? { ...process.env, RUSTUP_HOME: rustup }
  : process.env
export function variant({ embedded = false, photos = false, profile = 'full' } = {}) {
  return profile + (photos ? '-photos' : '') + (embedded ? '-embedded' : '')
}
const profiles = ['full', 'stack']
export const variants = profiles.flatMap(profile => [false, true].map(photos => ({ profile, photos })))
export async function buildAll(configs) {
  for (const config of configs)
    for (const embedded of [false, true]) {
      await buildCatalog({ ...config, embedded })
    }
}

export async function buildCatalog({ embedded = false, photos = false, profile = 'full' } = {}) {
  const compact = profile === 'stack'
  if (!compact && profile !== 'full') throw new Error('Unknown catalog profile')
  const ui = photos ? '@sloy/ui/stack-images' : '@sloy/ui/stack'
  const id = variant({ embedded, photos, profile })
  const outDir = join(root, 'dist', id)
  const target = 'wasm32-unknown-unknown'
  const args = [
    'build',
    '--locked',
    '--release',
    '--target',
    target,
    '--message-format=json-render-diagnostics',
    ...wasmPaths({ manifest: join(root, 'Cargo.toml') }),
    ...(compact ? ['--no-default-features'] : []),
    ...(photos ? ['--features', compact ? 'stack-photos' : 'photos'] : []),
  ]
  const messages = execFileSync('cargo', args, {
    cwd: root,
    env: rustEnv,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  })
    .trim()
    .split('\n')
    .map(line => JSON.parse(line))
  const [module] = messages
    .filter(m => m.reason === 'compiler-artifact' && m.target.kind.includes('cdylib'))
    .flatMap(m => m.filenames)
    .filter(name => name.endsWith('.wasm'))
  if (!module) throw new Error('Missing catalog Wasm')
  const code = new Set()
  await build({
    root,
    logLevel: 'warn',
    configFile: false,
    // Same application source, optimizer, data and memory settings for both profiles.
    resolve: compact
      ? {
          alias: [
            { find: /^@sloy\/ui$/, replacement: ui },
            { find: '@sloy/ui/scenes.css', replacement: ui + '.css' },
            { find: '@sloy/ui/themes.css', replacement: '@sloy/ui/stack-themes.css' },
          ],
        }
      : undefined,
    publicDir: false,
    base: './',
    define: { 'import.meta.env.SLOY_EMBEDDED': JSON.stringify(embedded) },
    build: { ...webTargets, outDir, emptyOutDir: true, reportCompressedSize: false },
    plugins: [
      {
        name: 'sloy:inspect-dependencies',
        generateBundle(_options, bundle) {
          for (const chunk of Object.values(bundle)) {
            if (chunk.type !== 'chunk') continue
            for (const [file, stats] of Object.entries(chunk.modules)) {
              if (!stats.renderedLength || file.startsWith('\0')) continue
              const path = relative(resolve(root, '../..'), file).replaceAll('\\', '/')
              if (path.startsWith('packages/sloy/')) code.add(path)
            }
          }
        },
      },
    ],
  })
  copyFileSync(module, join(outDir, 'app.wasm'))
  copyFileSync(join(root, '../../LICENSE'), join(outDir, 'sloy-license.txt'))
  const audit = join(root, 'dist', 'reports')
  mkdirSync(audit, { recursive: true })
  writeFileSync(join(audit, id + '.json'), JSON.stringify([...code].sort(), null, 2) + '\n')
  return outDir
}
if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  const { values } = parseArgs({
    options: { stack: { type: 'boolean' }, embedded: { type: 'boolean' }, photos: { type: 'boolean' } },
  })
  console.log('Sloy · ' + (await buildCatalog({ ...values, profile: values.stack ? 'stack' : 'full' })))
}

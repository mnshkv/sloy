import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { build } from 'vite'
import { buildInfo, read } from './provenance.mjs'
import { webTargets, inlineEntryStyles } from '../../../templates/app/web-targets.mjs'
import { wasmPaths } from '../../../templates/app/wasm-paths.mjs'
import { apps, buildable, dist, repo, web } from './config.mjs'

const { positionals: selected, values } = parseArgs({
  allowPositionals: true,
  options: { baseline: { type: 'string' } },
})
if (!selected.length) selected.push(...apps)
if (selected.some(id => !buildable.includes(id))) throw Error(`Expected any of ${buildable.join(', ')}`)

if (values.baseline) {
  // Import an independent clean build without rebuilding it against this SDK.
  const from = resolve(values.baseline)
  const full = read(join(from, 'sloy.json'))
  for (const id of ['sloy', 'sloy-page', 'react']) {
    const target = join(dist, id + '-base')
    if (
      (id === 'react' && !selected.includes('sloy-stack')) ||
      (id !== 'sloy' && !existsSync(join(from, id)))
    ) {
      // Never mix in a leftover build from a previous comparison.
      rmSync(target, { recursive: true, force: true })
      rmSync(target + '.json', { force: true })
      continue
    }
    const info = read(join(from, id + '.json'))
    if (
      !info.clean ||
      !info.revision ||
      info.revision !== full.revision ||
      !(id === 'react' ? info.react : info.sloy) ||
      !existsSync(join(from, id, id === 'react' ? 'index.html' : 'atlas.wasm'))
    )
      throw Error('Expected a clean ' + id + ' build from the baseline revision')
    rmSync(target, { recursive: true, force: true })
    cpSync(join(from, id), target, { recursive: true })
    cpSync(join(from, id + '.json'), target + '.json')
  }
}

const env = {
  ...process.env,
  CI: '1',
  NODE_ENV: 'production',
  EXPO_NO_TELEMETRY: '1',
  EXPO_NO_DOTENV: '1',
  FLUTTER_SUPPRESS_ANALYTICS: 'true',
  DART_SUPPRESS_ANALYTICS: 'true',
}
if (existsSync(join(repo, '.tools/rustup/toolchains'))) env.RUSTUP_HOME = join(repo, '.tools/rustup')
const meta = buildInfo(selected, env)
const run = (file, args, cwd = web) => execFileSync(file, args, { cwd, stdio: 'inherit', env })
const fontFile = join(web, 'node_modules/@expo-google-fonts/roboto/400Regular/Roboto_400Regular.ttf')
const vite = { configFile: false, mode: 'production', base: './', logLevel: 'warn' }

// Match the generated SDK manifests: every entry uses the release profile
// of the shared Cargo.toml, and all three compile the same application code.
function buildSloy(id) {
  const target = resolve(web, 'sloy/target')
  const features = id === 'sloy' ? [] : ['--no-default-features']
  if (id === 'sloy-stack') features.push('--features', 'stack')
  run(
    'cargo',
    [
      'build',
      '--manifest-path',
      join(web, 'sloy/Cargo.toml'),
      '--locked',
      '--release',
      ...features,
      '--target',
      'wasm32-unknown-unknown',
      '--target-dir',
      target,
      ...wasmPaths({ manifest: join(web, 'sloy/Cargo.toml'), compact: id !== 'sloy' }),
    ],
    repo,
  )
  cpSync(join(target, 'wasm32-unknown-unknown/release/atlas.wasm'), join(web, 'sloy/public/atlas.wasm'))
}
if (selected.some(id => id.startsWith('flutter'))) {
  cpSync(fontFile, join(web, 'flutter/assets/Bench.ttf'))
  run('flutter', ['pub', 'get', '--enforce-lockfile'], join(web, 'flutter'))
}
// One initial script request per Sloy app: optional features stay in their
// deferred chunks, while everything needed before first paint shares a file.
const initial = {
  output: {
    codeSplitting: {
      groups: [{ name: 'initial', tags: ['$initial'], includeDependenciesRecursively: false }],
    },
  },
}
for (const id of selected) {
  console.log('Production build', id)
  const output = join(dist, id)
  rmSync(output, { force: true, recursive: true })
  if (id.startsWith('flutter')) {
    run(
      'flutter',
      [
        'build',
        'web',
        '--release',
        '--no-pub',
        '--no-web-resources-cdn',
        ...(id === 'flutter-wasm' ? ['--wasm'] : ['--no-wasm-dry-run']),
        '--output',
        output,
      ],
      join(web, 'flutter'),
    )
    continue
  }
  if (id === 'expo') {
    run(join(web, 'node_modules/.bin/expo'), [
      'export',
      '--platform',
      'web',
      '--output-dir',
      output,
      '--max-workers',
      '2',
    ])
  } else {
    // Only Sloy builds take the single-chunk and inline-style optimizations;
    // baseline apps keep their own bundler output.
    const sloy = id.startsWith('sloy')
    if (sloy) buildSloy(id)
    const entry = id === 'sloy-page' ? '@sloy/ui/page' : id === 'sloy-stack' ? '@sloy/ui/stack' : null
    await build({
      ...vite,
      root: join(web, entry ? 'sloy' : id),
      resolve: entry
        ? {
            alias: [
              { find: /^@sloy\/ui$/, replacement: entry },
              { find: /^@sloy\/ui\/scenes\.css$/, replacement: entry + '.css' },
            ],
          }
        : undefined,
      plugins: sloy ? [inlineEntryStyles()] : [],
      build: {
        ...webTargets,
        outDir: output,
        emptyOutDir: true,
        ...(sloy ? { rollupOptions: initial } : {}),
      },
    })
  }
  // Roboto is also bundled as a Flutter font. Never rely on a host-installed face or CDN.
  cpSync(fontFile, join(output, 'Bench.ttf'))
  const file = join(output, 'index.html')
  const html = readFileSync(file, 'utf8').replace(/<link\b[^>]*?rel="icon"[^>]*>/gi, '')
  writeFileSync(
    file,
    html.replace(
      '<head>',
      `<head><link rel="icon" href="data:,"><link rel="preload" as="font" type="font/ttf" href="./Bench.ttf" crossorigin><style>html{-webkit-font-smoothing:antialiased;-webkit-tap-highlight-color:transparent;-webkit-text-size-adjust:100%}@font-face{font-family:Roboto;font-weight:400;src:url('./Bench.ttf') format('truetype')}</style>`,
    ),
  )
}

// Entirely separate: the runner injects this exact file after cold measurements.
mkdirSync(dist, { recursive: true })
await build({
  ...vite,
  root: web,
  build: {
    target: 'es2022',
    outDir: join(dist, 'effect'),
    emptyOutDir: true,
    lib: {
      name: 'AtlasEffect',
      entry: join(repo, 'packages/sloy/src/shaders.ts'),
      formats: ['iife'],
      fileName: () => 'mesh.js',
    },
  },
})

for (const id of selected) writeFileSync(join(dist, id + '.json'), JSON.stringify(meta, null, 2) + '\n')

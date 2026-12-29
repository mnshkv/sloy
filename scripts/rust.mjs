// Prefer a project-local toolchain when present. A regular rustup installation also works.
import { existsSync, copyFileSync, mkdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { basename, dirname, resolve } from 'node:path'
import { wasmPaths } from '../templates/app/wasm-paths.mjs'
const args = process.argv.slice(2)
if (existsSync('.tools/rustup/toolchains')) process.env.RUSTUP_HOME = resolve('.tools/rustup')
const outFlag = args.indexOf('--wasm-out')
const out = outFlag < 0 ? undefined : args.splice(outFlag, 2)[1]
const manifest = args.indexOf('--manifest-path')
const crate = manifest < 0 ? undefined : dirname(args[manifest + 1])
const wasm = args.includes('wasm32-unknown-unknown') && args.includes('build')
if (wasm)
  args.push(
    ...wasmPaths({
      release: args.includes('--release'),
      manifest: manifest < 0 ? undefined : args[manifest + 1],
    }),
  )
const { status, error } = spawnSync('cargo', args, { stdio: 'inherit' })
if (error) throw error
if (status !== 0) process.exit(status ?? 1)
if (wasm) {
  const target = process.env.CARGO_TARGET_DIR || resolve(crate || '.', 'target')
  if (crate && !out) throw new Error('Specify --wasm-out for a separate workspace')
  const selected = args.flatMap((arg, i) => {
    if (arg === '--package' || arg === '-p') return [args[i + 1]]
    if (arg.startsWith('--package=')) return [arg.slice('--package='.length)]
    return []
  })
  const examples = ['counter', 'packing', 'catalog', 'notebook', 'tabs', 'conversation']
  const names = crate
    ? [basename(crate)]
    : selected.length && !args.includes('--workspace')
      ? examples.filter(name => selected.includes(name))
      : examples
  for (const name of names) {
    const dest = out || 'examples/' + name + '/public'
    mkdirSync(dest, { recursive: true })
    copyFileSync(
      resolve(target, 'wasm32-unknown-unknown/release', name + '.wasm'),
      dest + '/' + name + '.wasm',
    )
  }
}

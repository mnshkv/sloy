// Prefer a project-local toolchain when present. A regular rustup installation also works.
import { existsSync, copyFileSync, mkdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { wasmPaths } from '../templates/app/wasm-paths.mjs'
const args = process.argv.slice(2)
if (existsSync('.tools/rustup/toolchains')) process.env.RUSTUP_HOME = resolve('.tools/rustup')
const wasm = args.includes('wasm32-unknown-unknown') && args.includes('build')
if (wasm) args.push(...wasmPaths())
const { status, error } = spawnSync('cargo', args, { stdio: 'inherit' })
if (error) throw error
if (status !== 0) process.exit(status ?? 1)
if (wasm) {
  for (const [name, dest] of [
    ['notes', 'apps/notes/public'],
    ['counter', 'examples/counter/public'],
    ['packing', 'examples/packing/public'],
  ]) {
    mkdirSync(dest, { recursive: true })
    copyFileSync(
      resolve(process.env.CARGO_TARGET_DIR || 'target', 'wasm32-unknown-unknown/release', name + '.wasm'),
      dest + '/' + name + '.wasm',
    )
  }
}

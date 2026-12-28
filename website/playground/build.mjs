// Standalone crate. It shouldn't change the SDK workspace or the examples shipped with it.
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { wasmPaths } from '../../templates/app/wasm-paths.mjs'

const cwd = fileURLToPath(new URL('.', import.meta.url))
const env = { ...process.env }
const toolchain = resolve(cwd, '../../.tools/rustup')
if (existsSync(join(toolchain, 'toolchains'))) env.RUSTUP_HOME = toolchain
const target = join(cwd, 'target')
const arch = 'wasm32-unknown-unknown'
const args = wasmPaths({ manifest: join(cwd, 'Cargo.toml'), compact: true })
execFileSync(
  'cargo',
  ['build', '--locked', '--release', '--target', arch, '--target-dir', target, ...args],
  {
    cwd,
    env,
    stdio: 'inherit',
  },
)
mkdirSync(join(cwd, 'dist'), { recursive: true })
copyFileSync(join(target, arch, 'release/sloy_playground.wasm'), join(cwd, 'dist/playground.wasm'))

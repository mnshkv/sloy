import { homedir } from 'node:os'
import { resolve } from 'node:path'

// Even stripped Wasm can include Rust panic locations inside Cargo's registry.
// Pass paths as an array so spaces in a developer's home directory stay intact.
export function wasmPaths() {
  const home = homedir()
  const cargo = resolve(process.env.CARGO_HOME || resolve(home, '.cargo'))
  const flags = [
    `--remap-path-prefix=${home}=/build`,
    `--remap-path-prefix=${cargo}=/cargo`,
    `--remap-path-prefix=${process.cwd()}=/workspace`,
  ]
  return ['--config', 'build.rustflags=' + JSON.stringify(flags)]
}

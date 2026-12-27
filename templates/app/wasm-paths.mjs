import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { resolve } from 'node:path'

// rust-lld rejects compressed relocations with debug info. Only opt in for
// explicit strip settings we recognize. Unfamiliar Cargo profiles stay usable.
function stripped(manifest) {
  const override = process.env.CARGO_PROFILE_RELEASE_STRIP
  if (override !== undefined) return ['true', 'symbols', 'debuginfo'].includes(override)
  const profile = readFileSync(manifest, 'utf8')
    .split(/(?=^[ \t]*\[)/m)
    .find(section => /^[ \t]*\[profile\.release\][ \t]*(?:#.*)?$/m.test(section))
  return (
    !!profile && /^[ \t]*strip[ \t]*=[ \t]*(?:true|"symbols"|"debuginfo")[ \t]*(?:#.*)?$/m.test(profile)
  )
}

// Even stripped Wasm can include Rust panic locations inside Cargo's registry.
// Pass paths as an array so spaces in a developer's home directory stay intact.
export function wasmPaths({ release = true, manifest = 'Cargo.toml' } = {}) {
  const home = homedir()
  const cargo = resolve(process.env.CARGO_HOME || resolve(home, '.cargo'))
  const flags = [
    `--remap-path-prefix=${home}=/build`,
    `--remap-path-prefix=${cargo}=/cargo`,
    `--remap-path-prefix=${process.cwd()}=/workspace`,
  ]
  if (release && stripped(manifest)) flags.push('-Clink-arg=--compress-relocations')
  return ['--config', 'build.rustflags=' + JSON.stringify(flags)]
}

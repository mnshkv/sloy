import { readFileSync } from 'node:fs'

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

// The pinned Cargo toolchain knows the location of every workspace and
// path dependency. Absolute remaps in rustflags would themselves change
// crate fingerprints when building the same app in another directory.
export function wasmPaths({ release = true, manifest = 'Cargo.toml' } = {}) {
  const profile = release ? 'release' : 'dev'
  const args = ['--config', `profile.${profile}.trim-paths="all"`]
  if (release && stripped(manifest))
    args.push('--config', 'build.rustflags=["-Clink-arg=--compress-relocations"]')
  return args
}

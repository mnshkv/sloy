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
export function wasmPaths({
  release = true,
  manifest = 'Cargo.toml',
  compact = false,
  stackKiB = compact === true ? 256 : undefined,
} = {}) {
  const profile = release ? 'release' : 'dev'
  const args = ['--config', `profile.${profile}.trim-paths="all"`]
  const flags = []
  if (release && stripped(manifest)) flags.push('-Clink-arg=--compress-relocations')
  // This sets the Rust data stack in linear memory, not a limit on the heap.
  // Leave dev builds and the default full release profile to rust-lld.
  if (release && stackKiB !== undefined) {
    if (!Number.isInteger(stackKiB) || stackKiB <= 0 || stackKiB >= 2 ** 22)
      throw new RangeError('sloy.stackKiB must be a positive integer below 4194304 for wasm32')
    flags.push('-Clink-arg=-zstack-size=' + stackKiB * 1024)
  }
  if (flags.length) args.push('--config', 'build.rustflags=' + JSON.stringify(flags))
  return args
}

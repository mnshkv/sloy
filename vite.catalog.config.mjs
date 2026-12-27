import { resolve } from 'node:path'
import base, { rustReload } from './templates/app/vite.config.mjs'

export default {
  root: 'examples/catalog',
  server: { ...base.server, fs: { allow: [resolve('.')] } },
  plugins: [
    rustReload({
      command: [
        'scripts/rust.mjs',
        'build',
        '--release',
        '--locked',
        '--target',
        'wasm32-unknown-unknown',
        '--workspace',
      ],
      watch: ['crates/sloy', 'examples/catalog', 'Cargo.toml', 'Cargo.lock', 'rust-toolchain.toml'],
    }),
  ],
}

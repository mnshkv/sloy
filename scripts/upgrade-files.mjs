// This list is deliberately narrower than the starter. Never take main.ts,
// the app crate, themes, PWA assets or credentials from a fresh project.
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, sep } from 'node:path'

export const hash = bytes => createHash('sha256').update(bytes).digest('base64')
export const guide = path => path.endsWith('.md') && !path.startsWith('vendor/')

// Always run the SDK's generator. The project being upgraded is data only.
export function runtimeFiles(create, options) {
  const temp = mkdtempSync(join(tmpdir(), 'sloy-runtime-'))
  try {
    const root = create(join(temp, 'Project'), options)
    const files = new Map()
    for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue
      const file = join(entry.parentPath, entry.name)
      const path = relative(root, file).split(sep).join('/')
      if (
        path.startsWith('vendor/ui/') ||
        path.startsWith('vendor/sloy/') ||
        path.startsWith('docs/') ||
        (!path.includes('/') && path.endsWith('.mjs')) ||
        ['AGENTS.md', 'README.md', 'public/sloy-license.txt', 'rust-toolchain.toml'].includes(path)
      ) {
        files.set(path, readFileSync(file))
      }
    }
    return files
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}

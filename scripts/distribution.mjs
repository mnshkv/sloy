import { resolve } from 'node:path'
export const output = resolve('artifacts/next')
export const references = ['catalog.html', 'themes.html']
export const starters = new Map([
  ['sloy-app', 'app'],
  ['sloy-tabs', 'tabs'],
  ['sloy-minimal', 'minimal'],
  ['sloy-starter', 'stack'],
  ['sloy-split', 'split'],
  ['sloy-notes', 'notes'],
])

// Source bundles can be built and tested without any external demo workspace.
export function frameworkManifest(manifest) {
  const scripts = Object.fromEntries(
    Object.entries(manifest.scripts).filter(
      ([name]) =>
        !name.startsWith('notes:') && !['test:all', 'install:mac', 'bench:library'].includes(name),
    ),
  )
  return { ...manifest, scripts }
}

import { resolve } from 'node:path'
export const output = resolve('artifacts/next')
export const references = ['catalog.html', 'themes.html']
export const starters = new Map([
  ['sloy-app', { template: 'app' }],
  ['sloy-tabs', { template: 'tabs' }],
  ['sloy-minimal', { template: 'minimal' }],
  ['sloy-starter', { template: 'stack' }],
  ['sloy-split', { template: 'split' }],
  ['sloy-notes', { template: 'notes' }],
  ['sloy-page', { template: 'minimal', compact: true }],
  ['sloy-stack', { template: 'stack', compact: true }],
])

// Source bundles can be built and tested without any external demo workspace.
export function frameworkManifest(manifest) {
  const scripts = Object.fromEntries(
    Object.entries(manifest.scripts).filter(
      ([name]) =>
        !name.includes('site:') &&
        !name.includes('create-sloy') &&
        !name.startsWith('notes:') &&
        !['test:all', 'install:mac', 'bench:library'].includes(name),
    ),
  )
  return { ...manifest, scripts }
}

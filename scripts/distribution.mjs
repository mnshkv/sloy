import { resolve } from 'node:path'
export const output = resolve('artifacts/next')
export const references = ['catalog.html', 'themes.html']

// Repository-only guides can refer to files outside the source archive.
export const sourceDocs = [
  'AGENTS.md',
  'README.md',
  'docs/BETA.md',
  'docs/FRAMEWORK.md',
  'docs/APPLICATIONS.md',
  'docs/SDK.md',
  'docs/COMPONENTS.md',
  'docs/THEMING.md',
  'docs/DOCUMENTS.md',
  'docs/PLATFORM.md',
  'docs/MINIAPPS.md',
]

// Public Playwright sources, sorted by filename. Local QA files can also
// be TypeScript, and the source ZIP must rebuild without a Git checkout.
export const sourceTests = [
  'accessory.spec.ts',
  'actions.spec.ts',
  'adaptive-tabs.spec.ts',
  'adaptive.spec.ts',
  'announcements.spec.ts',
  'application.spec.ts',
  'bottom-toolbar.spec.ts',
  'calendar.spec.ts',
  'catalog.spec.ts',
  'color-panel.spec.ts',
  'compact-themes.spec.ts',
  'composition.spec.ts',
  'content-button.spec.ts',
  'conversation.spec.ts',
  'document.spec.ts',
  'dom.spec.ts',
  'edit-menu.spec.ts',
  'empty-states.spec.ts',
  'framework.spec.ts',
  'glass.spec.ts',
  'growing-editor.spec.ts',
  'hig-geometry.spec.ts',
  'hig-type.spec.ts',
  'host-back.spec.ts',
  'host.spec.ts',
  'material-collections.spec.ts',
  'material-kit.spec.ts',
  'material-navigation.spec.ts',
  'material-surfaces.spec.ts',
  'measured.spec.ts',
  'menu-panels.spec.ts',
  'native-buttons.spec.ts',
  'native-controls.spec.ts',
  'native-lists.spec.ts',
  'native-menus.spec.ts',
  'native-navigation.spec.ts',
  'native-prompts.spec.ts',
  'native-settings.spec.ts',
  'native-sheets.spec.ts',
  'native-toolbar-pages.spec.ts',
  'navigation-focus.spec.ts',
  'notebook.spec.ts',
  'notices.spec.ts',
  'page-themes.spec.ts',
  'page-titles.spec.ts',
  'page.spec.ts',
  'photos.spec.ts',
  'popover.spec.ts',
  'reactivity.spec.ts',
  'reading.spec.ts',
  'record-recovery.spec.ts',
  'refreshable.spec.ts',
  'rich-text.spec.ts',
  'runtime.spec.ts',
  'scene-lifetime.spec.ts',
  'scroll-edges.spec.ts',
  'section-index.spec.ts',
  'selection.spec.ts',
  'settings.spec.ts',
  'shaders.spec.ts',
  'sidebar-split.spec.ts',
  'sidebar.spec.ts',
  'stack-compact.spec.ts',
  'storage-failure.spec.ts',
  'tab-panels.spec.ts',
  'text-composition.spec.ts',
  'toolbar-overflow.spec.ts',
  'ui-fixtures.ts',
]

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

// Standalone ZIPs are only a subset of what an installed SDK can generate.
// Enumerate the source SDK, so a new template joins the upgrade checks without
// changing the list of downloads or asking older SDKs to generate it.
export function* upgradeConfigurations({ templates, targets, themes }, filter = {}) {
  function selected(key, available) {
    const value = filter[key]
    if (value === undefined) return available
    if (!available.includes(value)) throw new Error('Expected --' + key + ' ' + available.join('|'))
    return [value]
  }
  const selectedTemplates = selected('template', templates)
  const selectedThemes = selected('theme', themes)
  const selectedTargets = selected('target', targets)
  const compactTemplates = new Set([...starters.values()].filter(p => p.compact).map(p => p.template))
  for (const template of selectedTemplates) {
    for (const theme of selectedThemes) {
      for (const target of selectedTargets) {
        const options = { template, theme, target }
        yield options
        yield { ...options, shaders: true }
        if (compactTemplates.has(template)) yield { ...options, compact: true }
      }
    }
  }
}

// Source bundles can be built and tested without any external demo workspace.
export function frameworkManifest(manifest) {
  const scripts = Object.fromEntries(
    Object.entries(manifest.scripts).filter(
      ([name]) =>
        !name.includes('site:') &&
        !name.includes('create-sloy') &&
        !name.startsWith('notes:') &&
        !['test:all', 'test:changed', 'install:mac', 'bench:library'].includes(name),
    ),
  )
  return { ...manifest, scripts }
}

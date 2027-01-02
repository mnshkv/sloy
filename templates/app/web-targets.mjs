// Keep :dir(rtl) in production. Inferring direction from a language list
// breaks dir overrides on individual controls and duplicates selectors.
// The presets already rely on @scope (Safari 17.4, Firefox 128),
// light-dark() (Safari 17.5, Chrome 123, Firefox 120) and container style
// queries (Safari 18). Targeting older engines made Lightning CSS flatten
// every nested rule and expand light-dark(), adding about 70 KB raw and
// 3.3 KB gzip to the full theme CSS.
// The CSS targets already require browsers with native modulepreload support,
// so Vite does not need to inject its polyfill into every bundle.
export const webTargets = {
  target: 'es2022',
  // Deferred stylesheet URLs must stay real files: strict CSPs allow self
  // styles only, not data: stylesheets, and shared caches reuse the assets.
  assetsInlineLimit: 0,
  cssTarget: ['safari18.0', 'ios18.0', 'chrome123', 'firefox128'],
  modulePreload: { polyfill: false },
}

// Inline the entry stylesheet into index.html. Deferred feature CSS stays as
// separate files because styles.ts loads those on demand. Pages with a strict
// style-src policy can keep the external file by omitting this plugin.
export function inlineEntryStyles() {
  return {
    name: 'sloy:inline-entry-styles',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const text = source => (typeof source === 'string' ? source : new TextDecoder().decode(source))
      for (const [fileName, item] of Object.entries(bundle)) {
        if (item.type !== 'asset' || !fileName.endsWith('.html')) continue
        let changed = false
        const html = text(item.source).replace(
          /<link\b(?=[^>]*\brel="stylesheet")[^>]*\bhref="\.\/([^"]+\.css)"[^>]*>/g,
          (tag, path) => {
            const css = bundle[path]
            if (css?.type !== 'asset') return tag
            delete bundle[path]
            changed = true
            return '<style>' + text(css.source).replaceAll(/<\/style/gi, '<\\/style') + '</style>'
          },
        )
        if (changed) item.source = html
      }
    },
  }
}

import { existsSync, readFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'

const features = new Map([
  ['full', ['extended-ui', 'stack']],
  ['page', []],
  ['stack', ['stack']],
  ['stack-images', ['stack', 'stack-images']],
])

// Some Rust types are declared unconditionally but have no renderer in a
// compact host. In particular, enabling Stack images does not add a picker.
const extended = new Set([
  'Split',
  'Column',
  'Tab',
  'TabContent',
  'Tabs',
  'Alert',
  'AlertAction',
  'Sheet',
  'SheetDetent',
  'DateMode',
  'MenuAction',
  'FilterChip',
  'Transition',
  'RecordState',
  'Stored',
  'RecordMessage',
  'RecordFrame',
  'testing::TestApp::photo_source',
  'testing::TestApp::released_photos',
  'testing::TestApp::reply_photo',
  'testing::TestApp::platform',
  'testing::TestApp::reply_platform',
  'DisplaySettings::allows_mesh_animation',
  'DisplaySettings.mesh_enabled',
  'Changes::keep_files',
  'ui::date_picker',
  'ui::time_picker',
])
const stack = new Set([
  'Stack',
  'Navigation::stack',
  'Navigation::stack_indexed',
  'ToolbarItem',
  'Placement',
  'navigation_stack!',
])

function enabled(lines, i, flags, includeHidden = false) {
  // Follow attributes across derives and Rustdoc. Ignore unknown cfg forms
  // instead of recommending an item whose availability we cannot determine.
  for (let j = i - 1; j >= 0; j--) {
    const attr = lines[j].trim()
    if (attr.startsWith('///')) continue
    if (!attr.startsWith('#[')) break
    if (attr === '#[doc(hidden)]' && !includeHidden) return false
    if (attr.startsWith('#[cfg(')) {
      const condition = attr.slice(6, -2)
      const feature = value => flags.includes(/^feature\s*=\s*"([^"]+)"$/.exec(value.trim())?.[1])
      const any = /^any\((.+)\)$/.exec(condition)
      if (!(any ? any[1].split(',').some(feature) : feature(condition))) return false
    }
  }
  return true
}

function signature(lines, i) {
  let text = lines[i].trim()
  // Multiline generics, closures, arrays and where clauses are preserved.
  // Semicolons inside [T; N] are not declaration terminators.
  if (/^(?:pub )?(?:const )?fn /.test(text)) {
    while (!text.includes('{') && !text.endsWith(';') && i + 1 < lines.length)
      text += ' ' + lines[++i].trim()
    text = text.split('{', 1)[0].trimEnd().replace(/\( /g, '(').replace(/, \)/g, ')')
  }
  return text.replace(/ \{$|[,;]$/, '')
}

// navigation_stack! has two public rustfmt arms: `(\n path: ..., back: ...,
// [depth: ...,] $($branches:tt)*\n)`. Helper `(@...)` and diagnostic arms are
// one-line forms and are intentionally not collected.
function navigationStackPatterns(lines, start) {
  const patterns = []
  for (let j = start; j < lines.length && lines[j] !== '}'; j++) {
    if (lines[j] !== '    (') continue
    const body = []
    let k = j + 1
    while (k < lines.length && !/^    \)/.test(lines[k])) body.push(lines[k++].trim())
    if (
      body.some(part => part.startsWith('path:')) &&
      body.some(part => part.startsWith('back:')) &&
      /^\$\(\$\w+:tt\)\*$/.test(body.at(-1) ?? '')
    ) {
      patterns.push('navigation_stack!(' + body.join(' ') + ')')
      j = k
    }
  }
  return patterns
}

export function scan(root, profile, { variants } = {}) {
  const flags = features.get(profile)
  // An inherent impl may live in a different module from its type.
  const files = [
    'lib',
    'view',
    'layout',
    'style',
    'map',
    'lazy',
    'retained',
    'lazy/selection',
    'local',
    'state',
    'search',
    'colors',
  ]
  if (existsSync(join(root, 'ui.rs'))) files.push('ui')
  if (flags.includes('stack')) files.push('icon', 'application', 'application/testing', 'store', 'routes')
  if (profile === 'full') files.push('document', 'application/platform')
  // Earlier SDKs may lack these modules. An external CLI must reflect the
  // actual vendored sources, even when its own SDK is newer.
  if (profile === 'full')
    for (const name of [
      'form',
      'row',
      'actions',
      'accessory',
      'popover',
      'calendar',
      'color_panel',
      'sidebar_split',
      'multi_selection',
      'lazy/anchor',
      'growing_editor',
      'glass',
      'rich_text',
      'tab_bar',
    ])
      if (existsSync(join(root, name + '.rs'))) files.push(name)
  const available = symbol =>
    (profile === 'full' || !extended.has(symbol)) &&
    (profile !== 'page' || !stack.has(symbol)) &&
    ((symbol !== 'ImageFit' && symbol !== 'ui::image') || profile === 'full' || profile === 'stack-images')

  // Read the SDK on every invocation. An edited or upgraded vendor tree must
  // be reflected immediately, without rebuilding an index or invoking Cargo.
  const types = new Set()
  const items = []
  for (const module of files) {
    const file = module + '.rs'
    const lines = readFileSync(join(root, file), 'utf8').split(/\r?\n/)
    const prefix =
      module === 'application/testing'
        ? 'testing::'
        : module === 'colors'
          ? 'colors::'
          : module === 'ui'
            ? 'ui::'
            : ''
    let scope, wire
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]
      const indent = line.search(/\S/)
      if (indent < 0) continue
      if (indent === 0) {
        scope = undefined
        wire = line === 'wire_enum! {'
      }
      const text = line.trim()
      const emit = (symbol, value = signature(lines, i)) => {
        if (available(symbol)) items.push({ symbol, signature: value, file, line: i + 1 })
      }
      if (indent === 0 || (wire && indent === 4)) {
        if (!enabled(lines, i, flags)) continue
        const decl = /^pub (struct|trait|enum|type|fn|mod) (\w+)/.exec(text)
        if (decl) {
          const [, kind, id] = decl
          if (kind === 'mod' && module !== 'colors') continue
          const name = module === 'application' && id === 'Frame' ? 'application::Frame' : prefix + id
          if (!available(name)) continue
          emit(name)
          if (kind !== 'fn') {
            types.add(name)
            scope = { name, kind, indent }
            if (kind === 'enum') variants?.set(name, new Map())
          }
          continue
        }
        const impl = /^impl(?:<[^>]*>)? (?:crate::)?(\w+)(?:<[^>]*>)? \{$/.exec(text)
        if (impl && types.has(prefix + impl[1])) scope = { name: prefix + impl[1], kind: 'impl', indent }
        const macro = /^macro_rules! (\w+)/.exec(text)
        if (macro && lines[i - 1] === '#[macro_export]') {
          const name = macro[1] + '!'
          if (name === 'bindings!') {
            const patterns = []
            for (let j = i + 1; j < lines.length && lines[j] !== '}'; j++) {
              if (/^    \((?!@)/.test(lines[j])) patterns.push(lines[j].trim().split(' => {')[0])
            }
            if (patterns.length) emit(name, patterns.map(pattern => name + pattern).join(' | '))
            continue
          }
          if (name === 'navigation_stack!') {
            const patterns = navigationStackPatterns(lines, i + 1)
            if (patterns.length) emit(name, patterns.join(' | '))
            continue
          }
          const pattern = lines.slice(i + 1).find(s => s.startsWith('    ($'))
          if (pattern) emit(name, name + pattern.trim().split(' => {')[0])
        }
        continue
      }
      if (!scope || indent !== scope.indent + 4) continue
      const { name, kind } = scope
      // The maintainer check must also see multi-line and doc-hidden cases
      // that Rust requires in a match. Keep them out of agent suggestions.
      if (variants && kind === 'enum') {
        const variant = /^([A-Z]\w*)\s*(?:[({,=]|$)/.exec(text)
        if (variant && enabled(lines, i, flags, true))
          variants.get(name).set(variant[1], { file, line: i + 1 })
      }
      if (!enabled(lines, i, flags)) continue
      if (kind === 'struct') {
        const field = /^pub (\w+):/.exec(text)
        if (field) emit(name + '.' + field[1])
        continue
      }
      const member = {
        impl: /^pub (?:const )?fn (\w+)/,
        trait: /^(?:type|fn|const) (\w+)/,
        mod: /^pub const (\w+):/,
        enum: /^([A-Z]\w*)(?:\(.*\)| \{.*\})?,$/,
      }[kind]?.exec(text)
      // View's serialized variants are an implementation detail. Point the
      // agent to its public constructors, including those in other modules.
      if (member && !(name === 'View' && kind === 'enum')) emit(name + '::' + member[1])
    }
  }
  return items
}

const uiMacros = new Set(['vstack!', 'hstack!', 'zstack!', 'children!', 'bindings!', 'navigation_stack!'])
function priority(symbol, query) {
  const path = symbol.toLowerCase()
  const name = path.replace(/^(?:testing|colors)::/, '')
  const alias = uiMacros.has(path) ? query.replace(/^ui::/, '') : query
  if (path === alias || name === alias) return 0
  const member = name.replace('.', '::')
  query = query.replaceAll('.', '::')
  if (path === query || member === query) return 1
  if (name.startsWith(query + '::') || path.startsWith(query + '::')) return 1
  if (path.endsWith('::' + query)) return 2
  if (path.startsWith(query) || member.startsWith(query)) return 3
  if (path.includes('::' + query)) return 4
  if (path.includes('_' + query) || path.includes('.' + query)) return 5
}

// Follow one public field through its actual declaration, e.g. cx.records
// has type Changes<A::Record>. Restrict suggestions to methods with a self
// receiver from the selected profile. Associated constructors aren't calls
// on that field, and the similarly named Records alias is just a Vec.
function fieldMethods(items, term) {
  const expression = term
    .replaceAll('::', '.')
    .replace(/^application\./, '')
    .replace(/^records(?=\.|$)/, 'context.records')
  const match = /^(\w+\.\w+)(?:\.(\w*))?$/.exec(expression)
  if (!match) return
  const field = items.find(item => item.symbol.toLowerCase() === match[1])
  if (!field) return
  const type = /^pub \w+:\s*(?:crate::)?(\w+)/.exec(field.signature)?.[1]
  if (!type) return
  const prefix = type.toLowerCase() + '::' + (match[2] ?? '')
  return item => {
    if (item === field && !match[2]) return 1
    const path = item.symbol.toLowerCase()
    if (!path.startsWith(prefix) || !/\((?:&(?:'\w+ )?)?(?:mut )?self[,)]/.test(item.signature)) return
    return path === prefix ? 1 : 2
  }
}

/**
 * Search the bundled Sloy Rust API by symbol, ignoring case. This lookup
 * uses the SDK's rustfmt layout and known cfg attribute patterns. It covers
 * declarations, public fields, inherent methods, trait requirements, simple
 * enum variants, palettes and exported macro patterns. No macro expansion,
 * trait resolution, dependency sources, generated routes or TypeScript.
 * File names are relative to root and line numbers start at 1.
 *
 * Try View::button, lazy_list or Page for UI, cx.after for timers,
 * cx.records.put for storage, app.action for testing::TestApp methods.
 * Profiles describe host capabilities independently of the app's model.
 * Page has no Application host. Both Stack hosts support application data
 * and timers but omit platform services.
 */
export function lookupApi({ root, profile = 'full', query, limit = 8, offset = 0 }) {
  if (!isAbsolute(root)) throw new TypeError('Укажите абсолютный путь к исходникам Sloy')
  if (!features.has(profile)) throw new RangeError('Неизвестный профиль Sloy: ' + profile)
  if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError('limit должен быть целым числом от 1')
  if (!Number.isSafeInteger(offset) || offset < 0)
    throw new RangeError('offset должен быть целым числом от 0')
  if (typeof query !== 'string' || !query.trim()) throw new TypeError('Укажите имя типа или метода')
  const term = query
    .trim()
    .toLowerCase()
    .replace(/^(?:sloy::)?(?:prelude::)?/, '')
    .replace(/^\./, '')
    .replace(/\(\)$/, '')
    .replace(/^cx(?=[.:]|$)/, 'context')
    .replace(/^app\./, 'testapp.')
  if (!term) throw new TypeError('Укажите имя типа или метода')
  // The public application module and the Application trait share a name.
  // Prefer the original path before considering the crate-root re-export.
  const alias = term.startsWith('application::') ? term.slice('application::'.length) : ''
  const matches = []
  const items = scan(root, profile)
  const related = fieldMethods(items, term)
  for (const item of items) {
    let rank = priority(item.symbol, term)
    if (rank === undefined && alias && item.file.startsWith('application'))
      rank = priority(item.symbol, alias)
    const viaField = related?.(item)
    if (viaField !== undefined) rank = Math.min(rank ?? Infinity, viaField)
    if (rank !== undefined) matches.push({ rank, item })
  }
  matches.sort((a, b) => a.rank - b.rank)
  return {
    total: matches.length,
    items: matches.slice(offset, offset + limit).map(match => match.item),
  }
}

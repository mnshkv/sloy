// Maintainer check. Both inputs must be trusted builds. Like check-upgrade,
// this imports the old SDK's own discovery code, never an application.
import assert from 'node:assert/strict'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import ts from 'typescript'
import { compareTypes, compilerOptions, declaration } from './api-types.mjs'
import { scan } from '../templates/app/agent-api.mjs'

const json = path => JSON.parse(readFileSync(path, 'utf8'))
const load = path => import(pathToFileURL(path).href)
const profiles = ['full', 'page', 'stack', 'stack-images']

// Resolve re-exports with the project's compiler. Count names separately by
// entry point: moving a symbol from /page to the root breaks existing imports.
async function webSurface(directory) {
  const manifest = json(join(directory, 'package.json'))
  assert.equal(manifest.name, '@sloy/ui')
  const entries = Object.entries(manifest.exports)
  const program = ts.createProgram(
    entries.filter(([, item]) => item.types).map(([, item]) => join(directory, item.types)),
    compilerOptions,
  )
  const checker = program.getTypeChecker()
  const surface = []
  const declarations = new Map()
  for (const [name, item] of entries) {
    if (name.endsWith('.css')) {
      assert(statSync(join(directory, item)).isFile(), name)
      surface.push('style ' + name)
      continue
    }
    const source = program.getSourceFile(join(directory, item.types))
    const module = source && checker.getSymbolAtLocation(source)
    assert(module, 'Missing declarations for ' + name)
    const exports = checker.getExportsOfModule(module)
    const js = await load(join(directory, item.import))
    for (const key of Object.keys(js)) surface.push('runtime ' + name + ' ' + key)
    for (const symbol of exports) {
      const target = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol
      function add(kind) {
        const key = kind + ' ' + name + ' ' + symbol.name
        surface.push(key)
        declarations.set(key, declaration(source.fileName, symbol.name, target, checker))
      }
      if (target.flags & ts.SymbolFlags.Type) add('type')
      if (
        target.flags & ts.SymbolFlags.Value &&
        !symbol.declarations?.some(ts.isTypeOnlyImportOrExportDeclaration)
      )
        add('value')
    }
  }
  return { names: surface.sort(), declarations }
}

const variantFeatures = new Map([
  ['full', ['extended-ui', 'stack']],
  ['page', []],
  ['stack', ['stack']],
  ['stack-images', ['stack', 'stack-images']],
])

function cfgEnabled(condition, flags) {
  const feature = value => flags.includes(/^feature\s*=\s*"([^"]+)"$/.exec(value.trim())?.[1])
  const any = /^any\((.+)\)$/.exec(condition)
  return any ? any[1].split(',').some(feature) : feature(condition)
}

function rustSources(text) {
  let clean = ''
  let code = ''
  let line = false
  let block = 0
  let string = false
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    const next = text[i + 1]
    if (line) {
      clean += char === '\n' ? '\n' : ' '
      code += char === '\n' ? '\n' : ' '
      if (char === '\n') line = false
    } else if (block) {
      if (char === '/' && next === '*') {
        block++
        clean += '  '
        code += '  '
        i++
      } else if (char === '*' && next === '/') {
        block--
        clean += '  '
        code += '  '
        i++
      } else {
        clean += char === '\n' ? '\n' : ' '
        code += char === '\n' ? '\n' : ' '
      }
    } else if (string) {
      clean += char
      code += char === '\n' ? '\n' : ' '
      if (char === '\\' && next) {
        clean += text[++i]
        code += ' '
      } else if (char === '"') string = false
    } else if (char === '"') {
      string = true
      clean += char
      code += ' '
    } else if (char === '/' && next === '/') {
      line = true
      clean += '  '
      code += '  '
      i++
    } else if (char === '/' && next === '*') {
      block = 1
      clean += '  '
      code += '  '
      i++
    } else {
      clean += char
      code += char
    }
  }
  return { clean, code }
}

function matching(code, start) {
  const open = code[start]
  const close = { '{': '}', '(': ')', '[': ']' }[open]
  let depth = 1
  for (let i = start + 1; i < code.length; i++) {
    if (code[i] === open) depth++
    else if (code[i] === close && --depth === 0) return i
  }
  return code.length
}

function fieldRanges(code, from, to) {
  const ranges = []
  let start = from
  let angle = 0
  let round = 0
  let square = 0
  let curly = 0
  for (let i = from; i < to; i++) {
    const char = code[i]
    if (char === '<') angle++
    else if (char === '>' && code[i - 1] !== '-') angle = Math.max(0, angle - 1)
    else if (char === '(') round++
    else if (char === ')') round--
    else if (char === '[') square++
    else if (char === ']') square--
    else if (char === '{') curly++
    else if (char === '}') curly--
    else if (char === ',' && !angle && !round && !square && !curly) {
      ranges.push([start, i])
      start = i + 1
    }
  }
  if (code.slice(start, to).trim()) ranges.push([start, to])
  return ranges
}

function fieldText(file, from, to, flags) {
  const { clean, code } = file
  let text = ''
  let cursor = from
  for (let i = from; i < to; i++) {
    if (code[i] !== '#' || code[i + 1] !== '[') continue
    const end = matching(code, i + 1)
    text += clean.slice(cursor, i)
    const attribute = clean.slice(i, end + 1)
    const cfg = /^#\[cfg\(([\s\S]*)\)\]$/.exec(attribute)
    if (cfg && !cfgEnabled(cfg[1].trim(), flags)) return
    cursor = end + 1
    i = end
  }
  return text + clean.slice(cursor, to)
}

function trailingCommas(text) {
  const stack = []
  let result = ''
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    const open = { '(': ')', '[': ']', '<': '>' }[char]
    if (open) stack.push({ close: open, commas: 0 })
    const current = stack.at(-1)
    if (char === ',' && current) {
      if (text[i + 1] === current.close && (current.close === '>' || current.commas > 0)) continue
      current.commas++
    }
    result += char
    if (current && char === current.close) stack.pop()
  }
  return result
}

function normalizeType(text) {
  const normalized = text
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/\s*::\s*/g, '::')
    .replace(/\s*<\s*/g, '<')
    .replace(/\s+>/g, '>')
    .replace(/>\s*/g, '>')
    .replace(/\s*([(),\[\]])\s*/g, '$1')
  return trailingCommas(normalized)
}

function variantShape(file, line, flags) {
  const { clean, code, lineStarts } = file
  const start = lineStarts[line - 1]
  const end = clean.indexOf('\n', start)
  const head = /^\s*[A-Z]\w*\s*/.exec(code.slice(start, end < 0 ? clean.length : end))
  const open = start + head[0].length
  const delimiter = code[open]
  if (delimiter !== '{' && delimiter !== '(') return { kind: 'unit', fields: [] }
  const close = matching(code, open)
  const named = delimiter === '{'
  const fields = []
  for (const [from, to] of fieldRanges(code, open + 1, close)) {
    const text = fieldText(file, from, to, flags)
    if (text === undefined) continue
    const declaration = named
      ? /^\s*(?:pub(?:\s*\([^)]*\))?\s+)?(\w+)\s*:\s*([\s\S]+)$/.exec(text)
      : /^\s*([\s\S]+)$/.exec(text)
    if (!declaration) continue
    const type = normalizeType(declaration[named ? 2 : 1])
    if (type) fields.push(named ? { name: declaration[1], type } : type)
  }
  if (named) fields.sort((a, b) => a.name.localeCompare(b.name))
  return { kind: named ? 'named' : 'tuple', fields }
}

function shapeVariants(src, variants, profile, cache) {
  const flags = variantFeatures.get(profile)
  for (const cases of variants.values())
    for (const location of cases.values()) {
      let file = cache.get(location.file)
      if (!file) {
        const source = readFileSync(join(src, location.file), 'utf8')
        const lineStarts = [0]
        for (let i = 0; i < source.length; i++) if (source[i] === '\n') lineStarts.push(i + 1)
        file = { ...rustSources(source), lineStarts }
        cache.set(location.file, file)
      }
      location.shape = variantShape(file, location.line, flags)
    }
}

async function surface(root) {
  const version = json(join(root, 'package.json')).version
  const lib = join(root, 'packages/sloy/lib')
  assert.equal(json(join(lib, 'package.json')).version, version, 'Build the matching @sloy/ui first')
  const api = join(root, 'templates/app/agent-api.mjs')
  const ui = join(root, 'templates/app/agent-ui.mjs')
  // Alpha 3 predates the UI index and kept its API scanner private.
  const { scan: discover = scan } = await load(api)
  const lookup = existsSync(ui) ? (await load(ui)).lookupUi : undefined
  const src = join(root, 'crates/sloy/src')
  const result = { version, profiles: {}, variants: {}, web: await webSurface(lib) }
  const variantFiles = new Map()
  for (const profile of profiles) {
    const declarations = discover(src, profile)
    const signatures = declarations.map(item => item.symbol + ' ' + item.signature)
    assert(signatures.length > 0, 'Empty API for ' + profile)
    // Use the same parser on both trees even if an older SDK only knew
    // about simple variants. Discovery still uses each SDK's own contract.
    const variants = new Map()
    if (declarations.some(item => item.signature.startsWith('pub enum '))) {
      scan(src, profile, { variants })
      shapeVariants(src, variants, profile, variantFiles)
    }
    result.variants[profile] = variants
    const { views = [], modifiers = [] } = lookup?.({ root: src, profile }) ?? {}
    result.profiles[profile] = { signatures, views, modifiers }
  }
  return result
}

export function assertSdkPair(previous, candidate) {
  assert.equal(json(join(previous, 'package.json')).name, 'sloy-sdk', 'Expected an unpacked public SDK')
  if (candidate !== resolve(import.meta.dirname, '..'))
    assert.equal(
      json(join(candidate, 'package.json')).name,
      'sloy-sdk',
      'Expected an unpacked candidate SDK',
    )
}

function variantReasons(before, after) {
  if (before.kind !== after.kind) return [`kind changed from ${before.kind} to ${after.kind}`]
  const reasons = []
  if (before.kind === 'tuple') {
    if (before.fields.length !== after.fields.length)
      reasons.push(`tuple field count changed from ${before.fields.length} to ${after.fields.length}`)
    for (let i = 0; i < Math.min(before.fields.length, after.fields.length); i++)
      if (before.fields[i] !== after.fields[i])
        reasons.push(`tuple field ${i + 1} changed type from ${before.fields[i]} to ${after.fields[i]}`)
    return reasons
  }
  if (before.kind === 'unit') return reasons
  const previous = new Map(before.fields.map(field => [field.name, field.type]))
  const current = new Map(after.fields.map(field => [field.name, field.type]))
  for (const [name, type] of previous) {
    if (!current.has(name)) reasons.push(`field ${name} was removed (was ${type})`)
    else if (current.get(name) !== type)
      reasons.push(`field ${name} changed type from ${type} to ${current.get(name)}`)
  }
  for (const [name, type] of current)
    if (!previous.has(name)) reasons.push(`field ${name} was added (${type})`)
  return reasons
}

export async function compareApi(previous, candidate = resolve(import.meta.dirname, '..')) {
  assertSdkPair(previous, candidate)
  const before = await surface(previous)
  const after = await surface(candidate)
  const missing = []
  function check(scope, saved, current) {
    const available = new Set(current)
    for (const name of saved) if (!available.has(name)) missing.push({ scope, name })
    return saved.length
  }
  const checked = {}
  const variantCounts = {}
  const added = new Map()
  const variantErrors = new Map()
  for (const profile of profiles) {
    const counts = {}
    for (const [kind, names] of Object.entries(before.profiles[profile]))
      counts[kind] = check(profile + '.' + kind, names, after.profiles[profile][kind])
    checked[profile] = counts
    variantCounts[profile] = 0
    for (const [type, previousCases] of before.variants[profile]) {
      const currentCases = after.variants[profile].get(type)
      if (!currentCases) continue // Entire missing enums already fail the signature check.
      variantCounts[profile] += previousCases.size
      for (const key of previousCases.keys()) {
        if (!currentCases.has(key)) {
          missing.push({ scope: profile + '.variants', name: type + '::' + key })
          continue
        }
        const previousCase = previousCases.get(key)
        const currentCase = currentCases.get(key)
        const reasons = variantReasons(previousCase.shape, currentCase.shape)
        if (!reasons.length) continue
        const name = type + '::' + key
        missing.push({ scope: profile + '.variants', name })
        const id = JSON.stringify([name, previousCase, currentCase, reasons])
        if (!variantErrors.has(id))
          variantErrors.set(id, {
            name,
            profiles: [],
            previous: previousCase,
            current: currentCase,
            reasons,
          })
        variantErrors.get(id).profiles.push(profile)
      }

      for (const [key, location] of currentCases) {
        if (previousCases.has(key)) continue
        const name = type + '::' + key
        if (!added.has(name)) {
          const { file, line } = location
          added.set(name, { name, file, line, profiles: [] })
        }
        added.get(name).profiles.push(profile)
      }
    }
  }
  check('web', before.web.names, after.web.names)
  const types = compareTypes(before.web.declarations, after.web.declarations)
  const web = {}
  for (const item of before.web.names) {
    const [kind] = item.split(' ')
    web[kind] = (web[kind] ?? 0) + 1
  }
  return {
    schemaVersion: 1,
    command: 'check-api',
    ok: missing.length === 0 && types.errors.length === 0,
    fromVersion: before.version,
    toVersion: after.version,
    profiles: checked,
    variants: {
      checked: variantCounts,
      added: [...added.keys()].sort().map(name => added.get(name)),
      errors: [...variantErrors.values()],
    },
    web,
    types,
    missing,
  }
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  let report
  try {
    const { positionals } = parseArgs({ allowPositionals: true, options: { json: { type: 'boolean' } } })
    if (!positionals.length || positionals.length > 2)
      throw new Error('node scripts/check-api.mjs <previous-sdk> [current-sdk] [--json]')
    report = await compareApi(resolve(positionals[0]), positionals[1] && resolve(positionals[1]))
  } catch (error) {
    report = { schemaVersion: 1, command: 'check-api', ok: false, error: { message: error.message } }
  }
  console.log(JSON.stringify(report, null, process.argv.includes('--json') ? 0 : 2))
  if (!report.ok) process.exitCode = 1
}

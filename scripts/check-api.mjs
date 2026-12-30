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
  for (const profile of profiles) {
    const declarations = discover(src, profile)
    const signatures = declarations.map(item => item.symbol + ' ' + item.signature)
    assert(signatures.length > 0, 'Empty API for ' + profile)
    // Use the same parser on both trees even if an older SDK only knew
    // about simple variants. Discovery still uses each SDK's own contract.
    const variants = new Map()
    if (declarations.some(item => item.signature.startsWith('pub enum '))) scan(src, profile, { variants })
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
      for (const key of previousCases.keys())
        if (!currentCases.has(key)) missing.push({ scope: profile + '.variants', name: type + '::' + key })
      for (const [key, location] of currentCases) {
        if (previousCases.has(key)) continue
        const name = type + '::' + key
        if (!added.has(name)) added.set(name, { name, ...location, profiles: [] })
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
    variants: { checked: variantCounts, added: [...added.keys()].sort().map(name => added.get(name)) },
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

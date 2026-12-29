// Compile a consumer of both trusted SDKs in memory. Checking just the names
// won't catch an extra required option, a narrowed action or a changed return.
import { resolve } from 'node:path'
import ts from 'typescript'

export const compilerOptions = {
  target: ts.ScriptTarget.ESNext,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  strict: true,
  types: [],
  noEmit: true,
}

// Two copies of a class have different private identities even if the SDKs
// are byte-identical. Omit private fields from this structural comparison,
// keeping constructor visibility and the actual public declarations intact.
function publicSource(source) {
  if (!source?.isDeclarationFile || source.hasNoDefaultLib || !/\bprivate\b|#/.test(source.text))
    return source
  const spans = []
  for (const node of source.statements) {
    if (!ts.isClassDeclaration(node)) continue
    for (const member of node.members) {
      if (ts.isConstructorDeclaration(member)) continue
      if (
        member.modifiers?.some(m => m.kind === ts.SyntaxKind.PrivateKeyword) ||
        (member.name && ts.isPrivateIdentifier(member.name))
      )
        spans.push([member.getStart(source), member.end])
    }
  }
  if (!spans.length) return source
  let text = source.text
  for (const [start, end] of spans.reverse()) text = text.slice(0, start) + text.slice(end)
  return ts.createSourceFile(source.fileName, text, source.languageVersion, true)
}

export function declaration(file, name, symbol, checker) {
  const decl = symbol.declarations?.find(node => node.typeParameters)
  return {
    ref: 'import(' + JSON.stringify(file) + ').' + name,
    params: Array.from(decl?.typeParameters ?? [], p => ({
      name: p.name.text,
      // Qualify references to other exports in the original declaration.
      // The consumer has none of the SDK module's local imports in scope.
      constraint:
        p.constraint &&
        checker.typeToString(
          checker.getTypeAtLocation(p.constraint),
          undefined,
          ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.UseFullyQualifiedType,
        ),
      optional: !!p.default,
    })),
    instance: !!(symbol.flags & ts.SymbolFlags.Class),
  }
}

export function compareTypes(before, after) {
  const cases = []
  function check(name, rule, params, to, from) {
    const variables = params.map(p => (p.constraint ? p.name + ' extends ' + p.constraint : p.name))
    const args = variables.length ? '<' + variables.join(', ') + '>' : ''
    cases.push({
      name,
      rule,
      code: 'type Probe' + cases.length + args + ' = Accept<' + to + ', ' + from + '>',
    })
  }
  for (const [name, old] of before) {
    const next = after.get(name)
    if (!next) continue // missing names are already reported by check-api
    if (name.startsWith('value ')) {
      // Existing callers must be able to use the new function or constructor.
      check(name, 'call', [], 'typeof ' + old.ref, 'typeof ' + next.ref)
      continue
    }
    const required = old.params.filter(p => !p.optional).length
    for (let n = required; n <= old.params.length; n++) {
      const params = old.params.slice(0, n)
      const args = n ? '<' + params.map(p => p.name).join(', ') + '>' : ''
      const a = old.ref + args,
        b = next.ref + args
      // Existing object literals and type arguments remain valid. A class
      // instance is obtained from the SDK, so compare its outputs instead.
      if (old.instance) check(name, 'instance', params, a, b)
      else check(name, 'input', params, b, a)
      // Structural assignment alone accepts removed optional properties.
      check(name, 'keys', params, 'Keys<' + b + '>', 'Keys<' + a + '>')
    }
  }
  const header = ['type Accept<T, U extends T> = U', 'type Keys<T> = T extends unknown ? keyof T : never']
  const text = [...header, ...cases.map(c => c.code)].join('\n')
  const file = resolve(import.meta.dirname, 'sloy-consumer.ts')
  const host = ts.createCompilerHost(compilerOptions)
  const getSource = host.getSourceFile
  host.getSourceFile = (path, ...args) =>
    path === file
      ? ts.createSourceFile(file, text, compilerOptions.target, true)
      : publicSource(getSource(path, ...args))
  const program = ts.createProgram([file], compilerOptions, host)
  const errors = []
  for (const issue of ts.getPreEmitDiagnostics(program)) {
    const message = ts.flattenDiagnosticMessageText(issue.messageText, ' ')
    const n = issue.file?.getLineAndCharacterOfPosition(issue.start ?? 0).line
    const probe = issue.file?.fileName === file && cases[n - header.length]
    if (!probe) throw new Error('TS' + issue.code + ': ' + message)
    errors.push({ name: probe.name, rule: probe.rule, code: 'TS' + issue.code, message })
  }
  return { checked: cases.length, errors }
}

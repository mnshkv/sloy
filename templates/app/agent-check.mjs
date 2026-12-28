import { spawn } from 'node:child_process'
import { readFileSync, realpathSync, statSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { testReport } from './agent-test.mjs'
import { runtimeMismatch } from './sdk-version.mjs'

// Each compiler gets its own budget, even if the other fails very noisily.
const MAX_DIAGNOSTICS = 24
const MAX_LINE = 256 * 1024
const TARGET = 'wasm32-unknown-unknown'

function problem(tool, code, message, details) {
  return {
    check: { name: tool, ok: false, exitCode: null },
    diagnostics: [{ tool, code, severity: 'error', message, ...details }],
  }
}

function fileExists(file) {
  try {
    return statSync(file).isFile()
  } catch {
    return false
  }
}

// A single Rust JSON line may include a long explanation and rendered source.
// Never buffer the entire build, and keep draining both pipes after truncation.
function lines(stream, receive) {
  let line = '',
    cut = false
  function flush() {
    if (line) receive(line, cut)
    line = ''
    cut = false
  }
  stream.setEncoding('utf8')
  stream.on('data', text => {
    let start = 0
    while (start < text.length) {
      const end = text.indexOf('\n', start)
      const chunk = text.slice(start, end < 0 ? undefined : end)
      if (line.length + chunk.length > MAX_LINE) cut = true
      line += chunk.slice(0, MAX_LINE - line.length)
      if (end < 0) break
      flush()
      start = end + 1
    }
  })
  stream.on('end', flush)
}

function collect(root, tool, testing) {
  const diagnostics = []
  let truncated = false
  let failed = false
  let other = ''
  let summary = ''
  const clean = value =>
    stripVTControlCharacters(String(value))
      .replaceAll(root + sep, '')
      .trim()
  function clip(value, max) {
    const text = clean(value)
    if (text.length <= max) return text
    truncated = true
    return text.slice(0, max - 1) + '…'
  }
  function add(code, message, severity = 'error', hint, file, line, column) {
    if (severity === 'error') failed = true
    if (diagnostics.length >= MAX_DIAGNOSTICS) {
      truncated = true
      const replace = diagnostics.findIndex(issue => issue.severity === 'warning')
      if (severity !== 'error' || replace < 0) return
      diagnostics.splice(replace, 1)
    }
    const issue = { tool, code, severity, message: clip(message, 800) }
    if (hint) issue.hint = clip(hint, 480)
    if (typeof file === 'string' && file && !file.startsWith('<')) {
      const name = relative(root, resolve(root, file))
      if (name && name !== '..' && !isAbsolute(name) && !name.startsWith('..' + sep)) {
        issue.file = clip(name.split(sep).join('/'), 512)
        if (Number.isSafeInteger(+line) && +line > 0) issue.line = +line
        if (Number.isSafeInteger(+column) && +column > 0) issue.column = +column
      }
    }
    diagnostics.push(issue)
    return issue
  }
  function rust(info) {
    if (
      typeof info?.message !== 'string' ||
      !['error', 'warning', 'error: internal compiler error'].includes(info.level)
    )
      return
    const severity = info.level === 'warning' ? 'warning' : 'error'
    const code = info.code?.code
    const spans = Array.isArray(info.spans) ? info.spans : []
    const at = spans.find(span => span?.is_primary) ?? spans[0]
    const children = Array.isArray(info.children) ? info.children : []
    const help =
      children.find(child => child?.level === 'help') ?? children.find(child => child?.level === 'note')
    const replacement =
      Array.isArray(help?.spans) &&
      help.spans.find(span => span?.suggested_replacement)?.suggested_replacement
    const hint = [at?.label, help?.message, replacement].filter(Boolean).join(' · ')
    add(
      typeof code === 'string' && /^[\w:-]{1,80}$/.test(code) ? code : 'RUST_' + severity.toUpperCase(),
      info.message,
      severity,
      hint,
      at?.file_name,
      at?.line_start,
      at?.column_start,
    )
  }
  const report = testing ? testReport(add, clip) : undefined
  function listen(stream, stdout) {
    let previous
    lines(stream, (raw, cut) => {
      if (report && stdout && report.read(clean(raw))) {
        if (cut) truncated = true
        return
      }
      if (tool === 'cargo' && raw.trimStart().startsWith('{')) {
        // Compiler artifacts, build scripts and build-finished messages aren't diagnostics.
        if (cut) {
          truncated = true
          return
        }
        try {
          const event = JSON.parse(raw)
          rust(event?.reason === 'compiler-message' ? event.message : event)
          return
        } catch {
          /* a tool may emit plain text */
        }
      }
      if (cut) truncated = true
      const line = clean(raw)
      if (!line) return
      if (tool === 'tsc') {
        const match = /^(?:(.+)\((\d+),(\d+)\):\s*)?(error|warning)\s+(TS\d{1,10}):\s*(.*)$/.exec(line)
        if (match) {
          const [, file, row, col, severity, code, message] = match
          previous = add(code, message, severity, undefined, file, row, col)
          return
        }
        if (previous && /^\s/.test(raw)) {
          previous.hint = clip([previous.hint, line].filter(Boolean).join(' '), 480)
          return
        }
        previous = undefined
      }
      if (tool === 'cargo') {
        if (report && /^\x60--(?:test|lib|doc|bin|examples?|all-targets)(?: .*?)?\x60$/.test(line)) return
        if (report && /^error: (?:test failed,|doctest failed,|\d+ targets? failed:)/.test(line)) {
          summary = clip(line, 800)
          return
        }
        if (/^error: could not compile .* due to /.test(line)) {
          summary = clip(line, 800)
          return
        }
        if (
          /^(?:warning: .* generated \d+ warnings?|Compiling |Checking |Finished |(?:\d+\s*)?\|)/.test(line)
        )
          return
      }
      // Preserve the actual error even if verbose startup output consumed the budget.
      if (/^error:/i.test(line) && other.length > 400 && !/^error:/im.test(other)) {
        other = ''
        truncated = true
      }
      other = clip([other, line].filter(Boolean).join('\n'), 800)
    })
  }
  function finish(exitCode, signal) {
    const tests = report?.finish(exitCode)
    if ((exitCode !== 0 || summary || /^error:/im.test(other)) && (!failed || other)) {
      const status = signal ? 'сигнал ' + signal : 'код ' + exitCode
      const at = other.match(/^-->\s+(.+):(\d+):(\d+)$/m)
      add(
        tool.toUpperCase() + '_FAILED',
        other || summary || tool + ' завершился с ошибкой (' + status + ').',
        'error',
        undefined,
        at?.[1],
        at?.[2],
        at?.[3],
      )
    } else if (other && /^warning:/im.test(other)) {
      add(tool.toUpperCase() + '_WARNING', other, 'warning')
    }
    if (truncated)
      diagnostics.push({
        tool,
        code: 'OUTPUT_TRUNCATED',
        severity: 'warning',
        message: 'Часть диагностики сокращена. Запустите проверку инструмента отдельно для полного вывода.',
      })
    return { check: { name: tool, ok: exitCode === 0 && !failed, exitCode }, diagnostics, tests }
  }
  return { listen, finish }
}

function run(root, tool, command, args, testing = false) {
  return new Promise((done, fail) => {
    const output = collect(root, tool, testing)
    const child = spawn(command, args, { cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    child.once('error', fail)
    output.listen(child.stdout, true)
    output.listen(child.stderr)
    child.once('close', (code, signal) => done(output.finish(code, signal)))
  }).catch(error => {
    if (error.code === 'ENOENT')
      return problem(tool, tool.toUpperCase() + '_NOT_FOUND', 'Команда ' + tool + ' не найдена.', {
        hint: 'Проверьте установку ' + (tool === 'cargo' ? 'Rust' : 'Node.js') + ' и переменную PATH.',
      })
    return problem(
      tool,
      tool.toUpperCase() + '_FAILED',
      'Не удалось запустить ' + tool + ' (' + error.code + ').',
    )
  })
}

function cargo(root, testFilter) {
  if (!fileExists(join(root, 'Cargo.toml')))
    return problem('cargo', 'CARGO_MANIFEST_MISSING', 'В проекте отсутствует Cargo.toml.', {
      file: 'Cargo.toml',
    })
  const common = [
    '--locked',
    '--manifest-path',
    'Cargo.toml',
    '--message-format=json',
    '--quiet',
    '--color=never',
  ]
  if (testFilter === undefined) return run(root, 'cargo', 'cargo', ['check', '--target', TARGET, ...common])
  return run(
    root,
    'cargo',
    'cargo',
    [
      'test',
      '--no-fail-fast',
      ...common,
      '--',
      '--format',
      'pretty',
      '--color',
      'never',
      ...(testFilter ? [testFilter] : []),
    ],
    true,
  )
}

function typescript(root) {
  if (!fileExists(join(root, 'tsconfig.json')))
    return problem('tsc', 'TSC_CONFIG_MISSING', 'В проекте отсутствует tsconfig.json.', {
      file: 'tsconfig.json',
    })
  const compiler = join(root, 'node_modules', 'typescript', 'bin', 'tsc')
  if (!fileExists(compiler))
    return problem('tsc', 'TSC_NOT_FOUND', 'Локальный TypeScript не найден.', {
      hint: 'Выполните npm ci в каталоге проекта.',
    })
  return run(root, 'tsc', process.execPath, [
    compiler,
    '--noEmit',
    '--pretty',
    'false',
    '--project',
    'tsconfig.json',
  ])
}

export async function checkProject(directory = process.cwd(), { testFilter } = {}) {
  let root, manifest
  try {
    root = realpathSync(directory)
    manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  } catch {
    /* outside a generated project */
  }
  const project = manifest?.sloy
  let results
  if (
    typeof project?.version !== 'string' ||
    !project.version ||
    typeof project.template !== 'string' ||
    !project.template ||
    typeof manifest.dependencies?.['@sloy/ui'] !== 'string'
  ) {
    results = [
      problem('project', 'NOT_SLOY_PROJECT', 'Откройте корневой каталог приложения Sloy.', {
        file: 'package.json',
      }),
    ]
  } else {
    const mismatch = runtimeMismatch(root, project.version, { installed: testFilter === undefined })
    if (mismatch) results = [problem('project', mismatch.code, mismatch.message, { file: mismatch.file })]
    else
      results =
        testFilter === undefined
          ? await Promise.all([cargo(root), typescript(root)])
          : [await cargo(root, testFilter)]
  }
  const checks = results.map(result => result.check)
  return {
    ok: checks.every(check => check.ok),
    checks,
    ...(results[0].tests && { tests: results[0].tests }),
    diagnostics: results.flatMap(result => result.diagnostics),
  }
}

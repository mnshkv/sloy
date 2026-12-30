// This list is deliberately narrower than the starter. Never take main.ts,
// the app crate, themes, PWA assets or credentials from a fresh project.
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, relative, sep } from 'node:path'

export const hash = bytes => createHash('sha256').update(bytes).digest('base64')
export const guide = path =>
  path === 'docs/replay.json' || (path.endsWith('.md') && !path.startsWith('vendor/'))
const projectFiles = new Set([
  'Cargo.toml',
  'main.ts',
  'vite.config.mjs',
  'index.html',
  'tsconfig.json',
  'theme.css',
  'direct.css',
  'mock-host.ts',
  'public/manifest.webmanifest',
  'package.json',
])

// Always run the SDK's generator. The project being upgraded is data only.
export function runtimeFiles(create, options, starter, directory = 'Project') {
  const temp = mkdtempSync(join(tmpdir(), 'sloy-runtime-'))
  try {
    const root = create(join(temp, basename(directory) || 'Project'), options)
    const files = new Map()
    for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue
      const file = join(entry.parentPath, entry.name)
      const path = relative(root, file).split(sep).join('/')
      // Only review modules created by this template. Never enumerate the
      // user's src tree or put their Rust code in the write set or journal.
      if (projectFiles.has(path) || (path.startsWith('src/') && path.endsWith('.rs'))) {
        starter?.set(path, readFileSync(file))
        continue
      }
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
// Keep a release-specific set of trusted hashes even for files shared by
// many versions. An old file from another release must still be a conflict.
export function releaseHistory() {
  const releases = JSON.parse(readFileSync(new URL('./upgrade-releases.json', import.meta.url)))
  let files = {}
  return releases.map(release => {
    files = { ...files }
    for (const [path, allowed] of Object.entries(release.files)) {
      if (allowed === null) delete files[path]
      else files[path] = allowed
    }
    return { version: release.version, files }
  })
}

// Describe source differences without returning a storage key, endpoint,
// command body or user code in agent logs. Ranges are one-based, count can
// be zero for a pure insertion/deletion. CRLF-only edits are ignored.
function lineRange(template, local) {
  const lines = data => data.toString().replaceAll('\r\n', '\n').split('\n')
  const a = lines(template)
  const b = lines(local)
  let first = 0,
    tail = 0
  const common = Math.min(a.length, b.length)
  while (first < common && a[first] === b[first]) first++
  if (first === a.length && first === b.length) return
  while (first + tail < common && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++
  return { line: first + 1, templateLines: a.length - first - tail, projectLines: b.length - first - tail }
}

function changedKeys(a = {}, b = {}) {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(key => a[key] !== b[key]).sort()
}

export function projectDifferences(starter, read, manifest) {
  const result = []
  for (const [path, template] of starter) {
    if (path === 'package.json') {
      const expected = JSON.parse(template)
      const fields = {}
      for (const section of ['scripts', 'dependencies', 'devDependencies']) {
        const keys = changedKeys(expected[section], manifest[section] ?? {})
        if (keys.length) fields[section] = keys
      }
      if (Object.keys(fields).length) result.push({ path, status: 'modified', ...fields })
      continue
    }
    let local
    try {
      local = read(path)
    } catch (error) {
      // A custom app file is outside the write set. A symlink or unreadable
      // file is an incomplete comparison, never permission to follow it.
      if (!['UNSAFE_PROJECT_PATH', 'PREVIEW_LIMIT', 'EACCES', 'EPERM'].includes(error.code)) throw error
      result.push({ path, status: 'skipped', reason: error.code })
      continue
    }
    if (!local) result.push({ path, status: 'missing' })
    else if (!local.equals(template)) {
      const range = lineRange(template, local)
      if (range) {
        // Only recognize the unmodified old scaffold. A custom bootstrap
        // can have its own renderer lifecycle and must remain private.
        const meshOnly =
          path === 'main.ts' &&
          template.includes('enableShaders()') &&
          local.toString().replaceAll('\r\n', '\n') ===
            template.toString().replaceAll('enableShaders', 'enableMeshGradients')
        result.push({
          path,
          status: 'modified',
          ...range,
          ...(meshOnly && {
            hint: 'Для преломления стекла замените enableMeshGradients на enableShaders в импорте и вызове. Существующий запуск градиента продолжит работать.',
          }),
        })
      }
    }
  }
  return result.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
}

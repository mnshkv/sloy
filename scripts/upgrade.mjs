import {
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { resolve, join, dirname } from 'node:path'
import { parseArgs, isDeepStrictEqual } from 'node:util'
import { failure } from '../templates/app/agent.mjs'
import { createApp, version } from './new.mjs'
import { guide, hash, runtimeFiles, releaseHistory, projectDifferences } from './upgrade-files.mjs'

const backup = 'upgrade.sloy.json' // Already ignored by generated projects.
const staging = '.sloy-upgrading'
const busy = () =>
  failure(
    'UPGRADE_BUSY',
    'Проверьте, выполняется ли другое обновление.',
    'Если процесс аварийно завершился, перенесите .sloy-upgrading из проекта. При наличии upgrade.sloy.json выполните --rollback --dry-run.',
  )
const stat = file => lstatSync(file, { throwIfNoEntry: false })
const same = (a, b) => a === b || (a !== null && b !== null && a.equals(b))

// Only paths supplied by the SDK can become filenames. Don't follow a project
// symlink (even a parent of a new file) or read a pipe/device as a manifest.
function read(root, path, limit = Infinity) {
  let file = root
  for (const part of path.split('/')) {
    file = join(file, part)
    const entry = stat(file)
    if (!entry) return null
    if (file === join(root, path) ? !entry.isFile() : !entry.isDirectory())
      throw failure('UNSAFE_PROJECT_PATH', 'Нужен обычный файл без символических ссылок: ' + path)
    if (entry.isFile() && entry.size > limit)
      throw failure('PREVIEW_LIMIT', 'Файл слишком большой для сравнения.')
  }
  return readFileSync(file)
}
function json(bytes, path) {
  try {
    if (bytes) return JSON.parse(bytes)
  } catch {}
  throw failure('INVALID_MANIFEST', 'Проверьте файл ' + path)
}

const isVendorFile = path => path.startsWith('vendor/sloy/') || path.startsWith('vendor/ui/')

// Ancestors strictly inside vendor/sloy or vendor/ui. Never include vendor/
// itself or the package root.
function vendorAncestors(path) {
  const parts = path.split('/').slice(0, -1)
  const ancestors = []
  for (let length = 3; length <= parts.length; length++) ancestors.push(parts.slice(0, length).join('/'))
  return ancestors
}

// Only directories that were absent before an upgrade can be removed on
// rollback. Existing empty directories must survive.
function missingDirectories(root, path) {
  if (!isVendorFile(path)) return []
  let directory = root
  for (const part of path.split('/').slice(0, -1)) {
    directory = join(directory, part)
    const entry = stat(directory)
    if (!entry) return vendorAncestors(path).filter(name => !stat(join(root, name)))
    if (!entry.isDirectory()) return []
  }
  return []
}

function newVendorDirectories(current, base, saved) {
  const allowed = new Set()
  for (const path of current.keys()) {
    if (
      !isVendorFile(path) ||
      Object.hasOwn(base?.files ?? {}, path) ||
      !Object.hasOwn(saved?.files ?? {}, path) ||
      saved.files[path] !== null
    )
      continue
    for (const directory of vendorAncestors(path)) allowed.add(directory)
  }
  return allowed
}

function plainDirectories(root, path) {
  let directory = root
  for (const part of path.split('/')) {
    directory = join(directory, part)
    if (!stat(directory)?.isDirectory()) return false
  }
  return true
}

// Best effort and non-throwing: a later foreign file or an error must keep the
// directory and must never revert the committed operation.
function removeEmptyDirectories(root, paths) {
  const sorted = [...new Set(paths)].sort((a, b) => {
    const depth = path => path.split('/').length
    return depth(b) - depth(a) || (a < b ? -1 : a > b ? 1 : 0)
  })
  for (const path of sorted) {
    try {
      if (!plainDirectories(root, path)) continue
      rmdirSync(join(root, path))
    } catch {
      // Foreign files or permissions keep the directory; cleanup is best effort.
    }
  }
}

// The upgrade keeps src/ intact. An Alpha model can return a whole scene for
// events the new starter handles with region patches. Keep the same scenario
// and full-vs-visible comparisons, including the deferred native input pair.
function replayForExistingModel(generated) {
  const scenario = JSON.parse(generated)
  for (const step of scenario.steps.slice(1)) if (!step.defer) delete step.expect
  return Buffer.from(JSON.stringify(scenario, null, 2) + '\n')
}

// The original --name is only present in the generated document, not in
// package.json. Decode the three entities emitted by new.mjs, without
// evaluating any project markup or loading its scripts.
function projectTitle(root) {
  try {
    const title = read(root, 'index.html', 128 * 1024)
      ?.toString()
      .match(/<title>([^<>\r\n]{1,4096})<\/title>/i)?.[1]
    if (title?.trim() && !/[\x00-\x1f\x7f]/.test(title))
      return title.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&')
  } catch {
    // The per-file diagnostic below describes unreadable documents.
  }
}

// In this migration no dependency graph changes. Patch only the version in
// its actual JSON object, preserving user scripts, custom dependencies and whitespace.
function patchManifest(bytes, path, from, to) {
  const text = bytes.toString()
  const data = json(bytes, path)
  const item = path === 'package.json' ? data?.sloy : data?.packages?.['vendor/ui']
  if (item?.version !== from) return null
  item.version = to
  for (const match of text.matchAll(/"version"\s*:\s*"([^"]+)"/g)) {
    if (match[1] !== from) continue
    const start = match.index + match[0].length - from.length - 1
    const result = text.slice(0, start) + to + text.slice(start + from.length)
    if (isDeepStrictEqual(JSON.parse(result), data)) return Buffer.from(result)
  }
  return null
}

function metadata(bytes, path, from, to) {
  if (!bytes) return null
  if (path !== 'Cargo.lock') return patchManifest(bytes, path, from, to)
  const text = bytes.toString()
  const entries = [...text.matchAll(/^\[\[package\]\]\r?\nname = "sloy"\r?\nversion = "([^"]+)"\r?$/gm)]
  if (entries.length !== 1 || entries[0][1] !== from) return null
  return Buffer.from(text.replace(entries[0][0], entries[0][0].replace(from, to)))
}

function options(config) {
  const { template, target = 'pwa', theme = 'hig', compact = false, shaders = false } = config
  if (
    typeof template !== 'string' ||
    typeof theme !== 'string' ||
    typeof target !== 'string' ||
    typeof compact !== 'boolean' ||
    typeof shaders !== 'boolean'
  )
    throw failure('INVALID_PROJECT', 'Проверьте настройки sloy в package.json.')
  return { template, target, theme, compact, shaders }
}

function inspect(root, { rollback = false, dryRun = false }, releases) {
  if (!stat(root)?.isDirectory())
    throw failure('INVALID_PROJECT', 'Укажите папку созданного приложения Sloy.')
  if (stat(join(root, staging))) throw busy()
  const manifest = json(read(root, 'package.json'), 'package.json')
  const config = manifest?.sloy
  if (
    !config?.version ||
    manifest.dependencies?.['@sloy/ui'] !== 'file:vendor/ui' ||
    !read(root, 'Cargo.toml')
      ?.toString()
      .match(/path\s*=\s*"vendor\/sloy"/)
  )
    throw failure('INVALID_PROJECT', 'Нужен созданный SDK проект с локальными vendor/sloy и vendor/ui.')
  const installed = config.version
  const chain = releases.map(release => release.version)
  if (!chain.includes(version)) chain.push(version)
  if (!chain.includes(installed))
    throw failure('UNSUPPORTED_VERSION', 'Поддерживаемые версии SDK — ' + chain.join(', ') + '.')
  const project = options(config)
  const starter = dryRun ? new Map() : undefined
  const current = runtimeFiles(
    createApp,
    dryRun ? { ...project, name: projectTitle(root) } : project,
    starter,
    root,
  )
  const changes = [],
    preserved = [],
    conflicts = []
  const invalid = () =>
    failure('INVALID_BACKUP', 'Копия ' + backup + ' не подходит к этому проекту и версии SDK.')
  const journal = read(root, backup)
  const saved = rollback && journal ? json(journal, backup) : undefined
  const base = releases.find(release => release.version === (rollback ? saved?.from : installed))
  if (
    rollback &&
    (!saved?.files ||
      !base ||
      saved.to !== version ||
      (saved.schemaVersion !== undefined && saved.schemaVersion !== 1) ||
      (installed !== saved.from && installed !== version) ||
      !isDeepStrictEqual(saved.project, project))
  )
    throw invalid()
  const from = rollback ? version : installed
  const to = rollback ? base.version : version
  const obsolete = Object.keys(base?.files ?? {})
    .filter(path => isVendorFile(path) && !current.has(path))
    .sort()
  const previous = new Map(obsolete.map(path => [path, read(root, path)]))
  const pristine = (path, bytes) => {
    const allowed = base?.files[path]
    return allowed ? !!bytes && allowed.includes(hash(bytes)) : bytes === null
  }
  // A development SDK can change just the agent, CSS or Rust. The published
  // entry point is still required, but it need not be one of the changes.
  // Check the whole old release below, including files already equal to local.
  const marker = 'vendor/ui/index.js'
  const entry = installed === version && base && !rollback ? read(root, marker) : null
  const refresh = !!(
    entry &&
    pristine(marker, entry) &&
    (obsolete.some(path => previous.get(path) !== null) ||
      [...current].some(([path, latest]) => {
        const bytes = read(root, path)
        return !same(bytes, latest) && pristine(path, bytes)
      }))
  )
  if (!rollback && (installed !== version || refresh) && journal)
    throw failure(
      'BACKUP_EXISTS',
      'Сохранён файл ' + backup + '. Проверьте предыдущую операцию перед обновлением.',
    )
  const add = (path, before, after) => {
    if (!same(before, after)) changes.push({ path, before, after })
  }

  for (const [path, generated] of current) {
    const bytes = read(root, path)
    let latest = generated
    if (path === 'docs/replay.json' && !base?.files[path]) {
      const sample = replayForExistingModel(generated)
      // Rollback must check the exact bytes originally seeded. On an
      // idempotent run recognize either starter without rewriting it.
      if (rollback || installed !== version || refresh || same(bytes, sample)) latest = sample
    }
    if (rollback) {
      // Untrusted journals cannot introduce paths or executable content.
      // Check every restored byte against the previous public release.
      if (!Object.hasOwn(saved.files, path)) {
        if (guide(path)) {
          if (!same(bytes, latest)) preserved.push(path)
          continue
        }
        if (!pristine(path, latest)) throw invalid()
        if (!same(bytes, latest)) conflicts.push(path)
        continue
      }
      const data = saved.files[path]
      if (data !== null && typeof data !== 'string') throw invalid()
      const prior = data === null ? null : Buffer.from(data, 'base64')
      if (!pristine(path, prior)) throw invalid()
      if (!same(bytes, latest) && !same(bytes, prior)) conflicts.push(path)
      else add(path, bytes, prior)
    } else if (installed === version && !refresh ? same(bytes, latest) : pristine(path, bytes)) {
      add(path, bytes, latest)
    } else if (guide(path)) {
      preserved.push(path)
    } else conflicts.push(path)
  }
  for (const path of obsolete) {
    const bytes = previous.get(path)
    if (rollback) {
      if (!Object.hasOwn(saved.files, path)) {
        if (bytes === null && saved.schemaVersion === 1) throw invalid()
        if (bytes !== null && !pristine(path, bytes)) conflicts.push(path)
        continue
      }
      const data = saved.files[path]
      if (data === null) {
        if (saved.schemaVersion !== 1) throw invalid()
        continue
      }
      if (typeof data !== 'string') throw invalid()
      const prior = Buffer.from(data, 'base64')
      if (!pristine(path, prior)) throw invalid()
      if (bytes !== null && !same(bytes, prior)) conflicts.push(path)
      else add(path, bytes, prior)
    } else if (bytes !== null && (installed !== version || refresh)) {
      if (pristine(path, bytes)) add(path, bytes, null)
      else conflicts.push(path)
    }
  }
  // package.json is committed last. A journal can recover a partially applied
  // upgrade, including the case where no version markers have changed yet.
  for (const path of ['Cargo.lock', 'package-lock.json', 'package.json']) {
    const before = read(root, path)
    const after = metadata(before, path, from, to) ?? (rollback && metadata(before, path, to, to))
    if (!after) conflicts.push(path)
    else add(path, before, after)
  }
  const report = {
    schemaVersion: 1,
    command: 'upgrade',
    ok: !conflicts.length,
    version,
    directory: root,
    project,
    fromVersion: from,
    toVersion: to,
    migrationChain: rollback ? chain.slice(chain.indexOf(to)).reverse() : chain.slice(chain.indexOf(from)),
    operation: rollback ? 'rollback' : refresh ? 'refresh' : from === to ? 'current' : 'upgrade',
    ...(starter && {
      userDiffs: projectDifferences(starter, path => read(root, path, 1024 * 1024), manifest),
    }),
    dryRun,
    rollback,
    files: changes.map(({ path }) => path).sort(),
    removed: changes
      .filter(({ after }) => after === null)
      .map(({ path }) => path)
      .sort(),
    preserved: preserved.sort(),
    conflicts: conflicts.sort(),
    ...(conflicts.length
      ? {
          error: {
            code: 'UPGRADE_CONFLICT',
            message: 'Найдены несовместимые или изменённые файлы. Проект не изменён.',
          },
        }
      : {}),
  }
  let directories = []
  if (rollback) {
    const allowed = newVendorDirectories(current, base, saved)
    const requested = Array.isArray(saved?.createdDirectories) ? saved.createdDirectories : []
    directories = [...new Set(requested.filter(path => typeof path === 'string' && allowed.has(path)))]
  }
  return { report, changes, journal, obsolete, directories }
}

// Stage a single file at a time on this filesystem, then atomically replace it.
// Keep a journal until the developer asks to roll back, even after a process exit.
function commit(root, { report, changes, journal, obsolete, directories }) {
  const lock = join(root, staging)
  try {
    mkdirSync(lock, { mode: 0o700 })
  } catch (error) {
    if (error.code === 'EEXIST') throw busy()
    throw error
  }
  const createdDirectories = new Set()
  const replace = (path, before, after) => {
    if (!same(read(root, path), before))
      throw failure('UPGRADE_CONFLICT', 'Во время обновления изменён файл ' + path)
    const dest = join(root, path)
    if (after === null) return unlinkSync(dest)
    const stage = join(lock, 'next')
    mkdirSync(dirname(dest), { recursive: true })
    writeFileSync(stage, after, { mode: stat(dest)?.mode ?? 0o644 })
    renameSync(stage, dest)
  }
  const applied = []
  let createdJournal = false
  try {
    if (!same(read(root, backup), journal))
      throw failure('UPGRADE_CONFLICT', 'Во время обновления изменён ' + backup)
    if (!report.rollback) {
      // Only SDK files are backed up. Never record package scripts, models, keys or app data.
      const files = {}
      for (const { path, before } of changes)
        if (!['package.json', 'Cargo.lock', 'package-lock.json'].includes(path))
          files[path] = before?.toString('base64') ?? null
      for (const path of obsolete) if (!Object.hasOwn(files, path)) files[path] = null
      const planned = [
        ...new Set(
          changes.flatMap(({ path, before, after }) =>
            before === null && after !== null ? missingDirectories(root, path) : [],
          ),
        ),
      ].sort((a, b) => a.split('/').length - b.split('/').length || (a < b ? -1 : a > b ? 1 : 0))
      const record = {
        schemaVersion: 1,
        from: report.fromVersion,
        to: report.toVersion,
        project: report.project,
        files,
        ...(planned.length ? { createdDirectories: planned } : {}),
      }
      writeFileSync(join(root, backup), JSON.stringify(record) + '\n', { mode: 0o600, flag: 'wx' })
      createdJournal = true
      for (const directory of planned) {
        const parent = directory.split('/').slice(0, -1).join('/')
        if (!plainDirectories(root, parent))
          throw failure('UPGRADE_CONFLICT', 'Во время обновления изменён каталог ' + directory)
        try {
          mkdirSync(join(root, directory))
        } catch (error) {
          if (error.code === 'EEXIST')
            throw failure('UPGRADE_CONFLICT', 'Во время обновления появился каталог ' + directory)
          throw error
        }
        createdDirectories.add(directory)
      }
    }
    for (const change of changes) {
      replace(change.path, change.before, change.after)
      applied.push(change)
    }
    if (report.rollback) {
      replace(backup, journal, null)
      removeEmptyDirectories(root, directories)
    }
  } catch (error) {
    for (const { path, before, after } of applied.reverse()) replace(path, after, before)
    if (createdJournal) unlinkSync(join(root, backup))
    if (!report.rollback) removeEmptyDirectories(root, createdDirectories)
    throw error
  } finally {
    rmSync(lock, { recursive: true, force: true })
  }
}

export function upgradeProject(directory, flags = {}, base) {
  const root = resolve(directory)
  const result = inspect(root, flags, base ? [base] : releaseHistory())
  const { report } = result
  if (report.ok && !report.dryRun && (report.files.length || report.rollback)) commit(root, result)
  if (report.files.length || result.journal) report.backup = backup
  report.applied = report.ok && !report.dryRun && !!report.files.length
  return report
}

export function upgrade(args) {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      'dry-run': { type: 'boolean' },
      rollback: { type: 'boolean' },
      json: { type: 'boolean' },
    },
  })
  if (positionals.length !== 1)
    throw failure('INVALID_ARGUMENTS', 'sloy upgrade <папка> [--dry-run] [--rollback] [--json]')
  const report = upgradeProject(positionals[0], {
    dryRun: !!values['dry-run'],
    rollback: !!values.rollback,
  })
  if (!report.ok) process.exitCode = 1
  if (values.json) return console.log(JSON.stringify(report))
  const label = report.dryRun
    ? 'План'
    : report.applied
      ? 'Готово'
      : report.ok
        ? 'Без изменений'
        : 'Конфликт'
  console.log(label + ' · ' + report.migrationChain.join(' → ') + ' · ' + report.directory)
  if (report.operation === 'refresh')
    console.log('Перенос из опубликованной сборки в локальную сборку той же версии.')
  for (const diff of report.userDiffs ?? []) {
    const details =
      diff.status === 'missing'
        ? 'нет файла'
        : diff.status === 'skipped'
          ? 'сравнение пропущено'
          : diff.line
            ? 'с строки ' +
              diff.line +
              ' · строк в проекте ' +
              diff.projectLines +
              ', в шаблоне ' +
              diff.templateLines
            : [diff.scripts, diff.dependencies, diff.devDependencies].flat().filter(Boolean).join(', ')
    console.log('Файл приложения ' + diff.path + ' · ' + details)
    if (diff.hint) console.log('  ' + diff.hint)
  }
  if (report.error) console.log(report.error.message)
  for (const path of report.conflicts) console.log('! ' + path)
  if (report.ok)
    for (const path of report.files) console.log((report.removed.includes(path) ? '- ' : '  ') + path)
  for (const path of report.preserved) console.log('Сохранён пользовательский файл ' + path)
  if (report.applied && !report.rollback) console.log('Для отката используйте ту же команду с --rollback.')
  if (report.applied)
    console.log(
      report.rollback
        ? 'В папке приложения проверьте node agent.mjs check --json, npm test и npm run build.'
        : 'В папке приложения выполните node agent.mjs verify --json и проверьте основной сценарий в браузере.',
    )
}

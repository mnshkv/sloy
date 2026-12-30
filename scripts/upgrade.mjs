import { lstatSync, mkdirSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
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
      (installed !== saved.from && installed !== version) ||
      !isDeepStrictEqual(saved.project, project))
  )
    throw invalid()
  const from = rollback ? version : installed
  const to = rollback ? base.version : version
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
    [...current].some(([path, latest]) => {
      const bytes = read(root, path)
      return !same(bytes, latest) && pristine(path, bytes)
    })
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
  return { report, changes, journal }
}

// Stage a single file at a time on this filesystem, then atomically replace it.
// Keep a journal until the developer asks to roll back, even after a process exit.
function commit(root, { report, changes, journal }) {
  const lock = join(root, staging)
  try {
    mkdirSync(lock, { mode: 0o700 })
  } catch (error) {
    if (error.code === 'EEXIST') throw busy()
    throw error
  }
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
  let created = false
  try {
    if (!same(read(root, backup), journal))
      throw failure('UPGRADE_CONFLICT', 'Во время обновления изменён ' + backup)
    if (!report.rollback) {
      // Only SDK files are backed up. Never record package scripts, models, keys or app data.
      const files = {}
      for (const { path, before } of changes)
        if (!['package.json', 'Cargo.lock', 'package-lock.json'].includes(path))
          files[path] = before?.toString('base64') ?? null
      const record = { from: report.fromVersion, to: report.toVersion, project: report.project, files }
      writeFileSync(join(root, backup), JSON.stringify(record) + '\n', { mode: 0o600, flag: 'wx' })
      created = true
    }
    for (const change of changes) {
      replace(change.path, change.before, change.after)
      applied.push(change)
    }
    if (report.rollback) replace(backup, journal, null)
  } catch (error) {
    for (const { path, before, after } of applied.reverse()) replace(path, after, before)
    if (created) unlinkSync(join(root, backup))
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
  if (report.ok) for (const path of report.files) console.log('  ' + path)
  for (const path of report.preserved) console.log('Сохранён пользовательский файл ' + path)
  if (report.applied && !report.rollback) console.log('Для отката используйте ту же команду с --rollback.')
  if (report.applied)
    console.log(
      report.rollback
        ? 'В папке приложения проверьте node agent.mjs check --json, npm test и npm run build.'
        : 'В папке приложения выполните node agent.mjs verify --json и проверьте основной сценарий в браузере.',
    )
}

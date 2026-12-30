// Only an explicit replay runs the built application. No browser storage,
// network requests, clock, package scripts or application JS are involved.
import { lstatSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isDeepStrictEqual as same } from 'node:util'
import { runtimeMismatch } from './sdk-version.mjs'

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const fields = (value, keys) => object(value) && Object.keys(value).every(key => keys.includes(key))
const kinds = ['scene', 'regions', 'reconcile', 'unchanged']
const issue = (code, message, step, hint) => ({
  tool: 'replay',
  severity: 'error',
  code,
  message,
  step,
  hint,
})

function validate(scenario) {
  if (
    !fields(scenario, ['schemaVersion', 'steps']) ||
    scenario.schemaVersion !== 1 ||
    !Array.isArray(scenario.steps) ||
    !scenario.steps.length
  )
    return issue('SLOY_REPLAY_INVALID', 'Укажите schemaVersion 1 и непустой массив steps.')
  for (const [i, step] of scenario.steps.entries()) {
    if (!fields(step, ['event', 'expect', 'defer']))
      return issue('SLOY_REPLAY_INVALID', 'Шаг поддерживает только event, expect и defer.', i + 1)
    const { event, expect, defer } = step
    if (event !== 'idle' && !(object(event) && Object.keys(event).length === 1))
      return issue('SLOY_REPLAY_INVALID', 'В event укажите одно событие Sloy.', i + 1)
    if (
      expect !== undefined &&
      !kinds.includes(expect) &&
      !(Array.isArray(expect) && expect.length && expect.every(key => typeof key === 'string'))
    )
      return issue(
        'SLOY_REPLAY_INVALID',
        'В expect укажите вид обновления или непустой массив имён областей.',
        i + 1,
      )
    if (
      defer !== undefined &&
      (typeof defer !== 'boolean' ||
        (defer &&
          (expect !== 'unchanged' ||
            !(Object.hasOwn(event, 'input') || Object.hasOwn(event, 'toggle')) ||
            i + 1 === scenario.steps.length)))
    )
      return issue(
        'SLOY_REPLAY_INVALID',
        'defer разрешён для input или toggle с expect "unchanged". Добавьте следующий шаг для сверки экрана.',
        i + 1,
      )
  }
}

function updateKind(frame) {
  if (frame.unchanged) return 'unchanged'
  if (!frame.regions) return 'scene'
  return frame.regions.length ? 'regions' : 'reconcile'
}

function matches(expect, kind, regions) {
  if (!Array.isArray(expect)) return expect === undefined || expect === kind
  // A root region path uses the UTF-8 length, including for names with slashes.
  return (
    kind === 'regions' &&
    expect.length === regions.length &&
    expect.every((key, i) => regions[i].name === '@/' + Buffer.byteLength(key) + ':' + key)
  )
}

function report(diagnostic, replay) {
  const ok = !diagnostic
  return { ok, checks: [{ name: 'replay', ok }], replay, diagnostics: ok ? [] : [diagnostic] }
}

// Compare real expanded scenes, including the previous visible one when
// the host received no patch. Never echo action payloads or application data.
export function compareSteps(steps, reference, host) {
  const replay = {
    steps: steps.length,
    checked: 0,
    deferred: 0,
    updates: { scene: 0, regions: 0, reconcile: 0, unchanged: 0 },
  }
  let visible, saved
  for (const [i, { event, expect, defer }] of steps.entries()) {
    const fail = (code, message, hint) => report(issue(code, message, i + 1, hint), replay)
    let full
    try {
      full = reference.send(event)
    } catch {
      return fail(
        'SLOY_REPLAY_EVENT',
        'Модель не приняла событие.',
        'Проверьте тип и поля события в исходниках Rust.',
      )
    }
    try {
      const frame = host.update(event, scene => {
        visible = scene
      })
      const kind = updateKind(frame)
      if ('snapshot' in frame) {
        saved = frame.snapshot
        host.saved(frame.snapshotVersion)
      }
      if (!same(saved, full.snapshot))
        return fail(
          'SLOY_REPLAY_SNAPSHOT',
          'Сохранённые данные расходятся.',
          'Проверьте snapshot_version и snapshot.',
        )
      if (!same(frame.changes, full.changes) || !same(frame.commands, full.commands))
        return fail('SLOY_REPLAY_EFFECTS', 'Записи или команды модели расходятся.')
      if (!defer && !same(visible, full.scene ?? full))
        return fail(
          'SLOY_REPLAY_SCENE',
          'Экран после ' + kind + ' отличается от полного представления.',
          'Проверьте зависимости State в корне и областях, ключи и вызовы preserve_scene().',
        )
      if (!matches(expect, kind, frame.regions))
        return fail(
          'SLOY_REPLAY_EXPECT',
          'Получено обновление ' + kind + '. Проверьте expect и порядок областей.',
        )
      replay.updates[kind]++
      replay.checked++
      if (defer) replay.deferred++
    } catch {
      return fail(
        'SLOY_REPLAY_FRAME',
        'Не удалось применить обновление. Проверьте версию модуля и ключи областей.',
      )
    }
  }
  return report(undefined, replay)
}

export async function replayProject(directory, filename, version, { sdkRoot, fromPublic } = {}) {
  let scenario
  try {
    const path = resolve(directory, filename)
    if (lstatSync(path).isFile()) scenario = JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return report(issue('SLOY_REPLAY_READ', 'Не удалось прочитать JSON сценария.'))
  }
  const invalid = validate(scenario)
  if (invalid) return report(invalid)
  const mismatch = runtimeMismatch(directory, version, { installed: false })
  if (mismatch) return report({ ...mismatch, tool: 'replay', severity: 'error' })
  // Never fall back to a different build when the selected file is missing.
  const source = fromPublic ? 'public/app.wasm' : 'dist/app.wasm'
  let module
  try {
    const path = join(directory, source)
    if (lstatSync(path).isFile()) module = await WebAssembly.compile(readFileSync(path))
  } catch {
    // IO and compiler errors can contain paths, data or module contents.
  }
  if (!module)
    return report(
      issue(
        'SLOY_REPLAY_WASM',
        fromPublic
          ? 'Соберите public/app.wasm командой node build.mjs wasm.'
          : 'Соберите dist/app.wasm командой npm run build.',
      ),
    )
  // An external SDK invocation must not load JavaScript from the inspected project.
  const ui = sdkRoot ? join(sdkRoot, 'packages/sloy/lib') : join(directory, 'vendor/ui')
  try {
    const { openBridge } = await import(pathToFileURL(join(ui, 'bridge.js')).href)
    const { sceneBridge } = await import(pathToFileURL(join(ui, 'retained.js')).href)
    const result = compareSteps(scenario.steps, await openBridge(module), await sceneBridge(module, true))
    result.replay.source = source
    return result
  } catch {
    return report(issue('SLOY_REPLAY_HOST', 'Проверьте целостность библиотеки UI и экспорт Wasm.'))
  }
}

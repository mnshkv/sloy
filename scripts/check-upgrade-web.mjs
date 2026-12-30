// Rehearse upgrading a customized, independently generated Web application.
// Use a verified SDK with the conversation template (Alpha 7 or later).
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium, expect, webkit } from '@playwright/test'
import { npmCommand } from './npm.mjs'
import { withBuild } from './test-server.mjs'

const [previous, candidate = '.'] = process.argv.slice(2)
if (!previous) throw new Error('node scripts/check-upgrade-web.mjs <previous-sdk> [current-sdk]')
const cli = path => resolve(path, 'scripts/sloy.mjs')
const temp = mkdtempSync(join(tmpdir(), 'Sloy Web migration '))
const project = join(temp, 'Проект с правками')
const read = file => readFileSync(join(project, file), 'utf8')
function json(cwd, ...args) {
  const result = JSON.parse(execFileSync(process.execPath, [...args, '--json'], { cwd }))
  assert(result.ok)
  return result
}

async function exercise(engine, url) {
  const browser = await engine.launch()
  try {
    const page = await browser.newPage({
      viewport: { width: 382, height: 678 },
      hasTouch: true,
      isMobile: true,
      reducedMotion: 'reduce',
    })
    page.setDefaultTimeout(10000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    const button = name => page.getByRole('button', { name, exact: true })
    const editor = page.getByRole('textbox', { name: 'Текст ответа' })
    await page.goto(url)
    await editor.fill('Сохранить при переходе')
    await button('Назад').tap()
    await button('Поездка').tap()
    await expect(editor).toHaveValue('')
    await editor.fill('Второй черновик')
    await page.setViewportSize({ width: 844, height: 760 })
    await button('Редакция').tap()
    await expect(editor).toHaveValue('Сохранить при переходе')
    await button('Отправить').tap()
    await expect(editor).toHaveValue('')
    await expect(button('Отправить')).toBeDisabled()
    await button('Обсуждение записи 10001').tap()
    await expect(page.getByText('Сохранить при переходе', { exact: true }).last()).toBeVisible()
    await button('К разговору').tap()
    await button('Поездка').tap()
    await expect(editor).toHaveValue('Второй черновик')
    assert.equal(
      await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length),
      0,
    )
    assert.deepEqual(errors, [])
    console.log(engine.name(), 'custom Web screens, independent drafts, send and return verified')
  } finally {
    await browser.close()
  }
}

try {
  const create = [cli(previous), 'new', project, '--template', 'conversation', '--target', 'web']
  const preview = json(temp, ...create, '--dry-run')
  assert(!existsSync(project))
  assert.deepEqual(json(temp, ...create).project, preview.project)
  assert(read('AGENTS.md').includes('agent.mjs'))
  const agent = (...args) => json(project, 'agent.mjs', ...args)
  assert.equal(agent('context').project.target, 'web')
  const edits = new Map([
    ['src/lib.rs', read('src/lib.rs').replace('"Мастерская"', '"Редакция"')],
    ['src/screens.rs', read('src/screens.rs').replaceAll('"Сообщение"', '"Текст ответа"')],
    ['src/tests.rs', read('src/tests.rs').replaceAll('"Сообщение"', '"Текст ответа"')],
    ['theme.css', read('theme.css') + '\n:root { color-scheme: light; }\n'],
  ])
  for (const [path, content] of edits) {
    assert.notEqual(read(path), content, path)
    writeFileSync(join(project, path), content)
  }
  const entry = read('main.ts')
  const upgrade = (...args) => json(temp, cli(candidate), 'upgrade', project, ...args)
  const plan = upgrade('--dry-run')
  for (const file of edits.keys()) {
    assert(
      plan.userDiffs.some(d => d.path === file && d.status === 'modified'),
      file,
    )
    assert(!plan.files.includes(file))
  }
  assert(!JSON.stringify(plan).includes('Текст ответа'))
  const changed = upgrade()
  assert.deepEqual(changed.files, plan.files)
  assert.equal(agent('context').version, plan.toVersion)
  assert.deepEqual(upgrade().files, [])
  const checkEdits = () => {
    for (const [path, content] of edits) assert.equal(read(path), content, path)
    assert.equal(read('main.ts'), entry)
  }
  checkEdits()
  const [npm, ...prefix] = npmCommand()
  const run = (...args) => execFileSync(npm, [...prefix, ...args], { cwd: project, stdio: 'inherit' })
  run('ci', '--prefer-offline', '--no-audit', '--no-fund')
  const verified = agent('verify')
  assert(verified.tests.passed >= 2)
  assert.equal(verified.artifacts.target, 'web')
  assert.equal(verified.artifacts.offline, false)
  const { replay } = agent('replay', 'docs/replay.json')
  assert.equal(replay.source, 'dist/app.wasm')
  assert.equal(replay.checked, JSON.parse(read('docs/replay.json')).steps.length)
  run('test')
  await withBuild(join(project, 'dist'), async url => {
    for (const engine of [webkit, chromium]) await exercise(engine, url)
  })
  if (changed.applied) {
    const rollback = upgrade('--rollback', '--dry-run')
    assert.deepEqual(upgrade('--rollback').files, rollback.files)
    assert.equal(agent('context').version, plan.fromVersion)
    checkEdits()
    console.log('Restored SDK and retained all application edits')
  }
} finally {
  rmSync(temp, { recursive: true, force: true })
}

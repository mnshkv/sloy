// Release rehearsal with a verified previous SDK. Keep one browser origin and
// a real service worker through install, upgrade, rollback and offline restarts.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium, webkit } from '@playwright/test'
import { npmCommand } from './npm.mjs'
import { updateServiceWorker, withBuild } from './test-server.mjs'

const [oldSDK, currentSDK = '.'] = process.argv.slice(2)
if (!oldSDK) throw new Error('node scripts/check-upgrade-pwa.mjs <previous-sdk> [current-sdk]')
const cli = root => resolve(root, 'scripts/sloy.mjs')
const temp = mkdtempSync(join(tmpdir(), 'Sloy PWA migration '))
const project = join(temp, 'Profile')
const read = path => readFileSync(join(project, path), 'utf8')
const [npm, ...args] = npmCommand()
const run = (program, ...args) => execFileSync(program, args, { cwd: project, stdio: 'inherit' })
const install = () => run(npm, ...args, 'ci', '--prefer-offline', '--no-audit', '--no-fund')
const build = stage => {
  run(process.execPath, 'agent.mjs', 'check', '--json')
  run(process.execPath, 'agent.mjs', 'test', 'edit_profile', '--json')
  run(npm, ...args, 'test')
  run(npm, ...args, 'run', 'build')
  if (stage === 'after') run(process.execPath, 'agent.mjs', 'replay', 'docs/replay.json', '--json')
  renameSync(join(project, 'dist'), join(temp, stage))
}

async function exercise(engine) {
  const root = join(temp, engine.name())
  cpSync(join(temp, 'before'), root, { recursive: true })
  await withBuild(root, async url => {
    const browser = await engine.launch()
    try {
      const page = await browser.newPage({
        viewport: { width: 382, height: 678 },
        hasTouch: true,
        isMobile: true,
      })
      page.setDefaultTimeout(10000)
      const errors = []
      page.on('pageerror', error => errors.push(error.message))
      await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }))
      await page.goto(url)
      const name = page.getByRole('textbox', { name: 'Имя' })
      const alerts = page.getByRole('switch', { name: 'Уведомления' })
      const team = page.getByRole('radio', { name: 'Команда' })
      const buildId = () => page.locator('meta[name="sloy-build"]').getAttribute('content')
      const save = async text => {
        await name.fill(text)
        await name.press('Enter')
        await page.getByText('Профиль сохранён').waitFor()
      }
      async function check(text, enabled) {
        await name.waitFor()
        assert.equal(await name.inputValue(), text)
        assert.equal(await alerts.isChecked(), enabled)
        assert(await team.isChecked())
      }
      await name.waitFor()
      await page.waitForFunction(() => navigator.serviceWorker.controller)
      await team.tap()
      await alerts.tap()
      await save('Вера')
      await page.reload()
      const initial = await buildId()
      for (const [stage, text, enabled] of [
        ['after', 'Вера', true],
        ['rollback', 'Анна', false],
      ]) {
        await check(text, enabled)
        const previous = await buildId()
        // Keep the origin and storage key stable when replacing the release.
        const next = root + '-next'
        cpSync(join(temp, stage), next, { recursive: true })
        const deployed = JSON.parse(readFileSync(join(next, 'release.json'), 'utf8')).hash
        const sameWorker = readFileSync(join(next, 'sw.js')).equals(readFileSync(join(root, 'sw.js')))
        assert.equal(sameWorker, deployed === previous)
        const interrupted = stage === 'after' && !sameWorker
        const wasm = join(temp, engine.name() + '.wasm')
        if (interrupted) renameSync(join(next, 'app.wasm'), wasm)
        renameSync(root, root + '-' + stage)
        renameSync(next, root)
        const accept = page.getByRole('button', { name: 'Обновить', exact: true })
        if (interrupted) {
          // A partial upload must leave the working app and its data available.
          assert.equal(await updateServiceWorker(page), 'redundant')
          assert.equal(
            await page.evaluate(async () => !!(await navigator.serviceWorker.ready).waiting),
            false,
          )
          assert.equal(await accept.count(), 0)
          await page.context().setOffline(true)
          await page.reload()
          await check(text, enabled)
          assert.equal(await buildId(), previous)
          assert.equal(page.url(), url)
          renameSync(wasm, join(root, 'app.wasm'))
          await page.context().setOffline(false)
          console.log(engine.name(), 'incomplete update rejected, original profile reopened offline')
        }
        await page.evaluate(async () => {
          await (await navigator.serviceWorker.ready).update()
        })
        if (sameWorker) {
          // Updating only the agent can leave the production bundle identical.
          // No update must be offered for an already active build.
          assert(
            !(await page.evaluate(async () => {
              const registration = await navigator.serviceWorker.ready
              return !!(registration.installing || registration.waiting)
            })),
          )
          assert.equal(await accept.count(), 0)
        } else {
          await accept.waitFor()
          assert.equal(await buildId(), previous)
          await check(text, enabled)
          await Promise.all([page.waitForEvent('load'), accept.click()])
        }
        const current = await buildId()
        assert.equal(current, deployed)
        assert.equal(page.url(), url)
        if (stage === 'rollback') assert.equal(current, initial)
        await check(text, enabled)
        await page.context().setOffline(true)
        await page.reload()
        assert.equal(await buildId(), current)
        await check(text, enabled)
        if (stage === 'after') {
          await alerts.tap()
          await save('Анна')
          await page.reload()
          await check('Анна', false)
        }
        await page.context().setOffline(false)
        console.log(
          engine.name(),
          stage,
          sameWorker ? 'unchanged build' : 'activated update',
          'persisted offline',
        )
      }
      assert.deepEqual(errors, [])
    } finally {
      await browser.close()
    }
  })
}

try {
  execFileSync(process.execPath, [cli(oldSDK), 'new', project, '--theme', 'material3'], {
    stdio: 'inherit',
  })
  const code = read('docs/forms.md').split('```rust\n')[1]?.split('\n```')[0]
  assert(code?.includes('fn edit_profile()'))
  const source = code + '\n\nsloy::app!(Profile);\n'
  writeFileSync(join(project, 'src/lib.rs'), source)
  // The app now uses different actions from the starter. A custom scenario
  // must survive an SDK upgrade and rollback alongside its Rust model.
  const scenario = JSON.stringify({
    schemaVersion: 1,
    steps: [
      { event: { launch: [[], { online: true, visible: true }] }, expect: 'scene' },
      { event: { input: ['Name', 'Вера'] } },
      { event: { toggle: ['Notifications', true] } },
      { event: { action: 'Save' } },
    ],
  })
  writeFileSync(join(project, 'docs/replay.json'), scenario)
  const entry = read('main.ts')
  install()
  build('before')
  for (const stage of ['after', 'rollback']) {
    const cmd = [
      cli(currentSDK),
      'upgrade',
      project,
      '--json',
      ...(stage === 'rollback' ? ['--rollback'] : []),
    ]
    const plan = JSON.parse(execFileSync(process.execPath, [...cmd, '--dry-run']))
    const changed = JSON.parse(execFileSync(process.execPath, cmd))
    assert(changed.applied)
    assert.deepEqual(changed.files, plan.files)
    assert.equal(read('main.ts'), entry)
    assert.equal(read('src/lib.rs'), source)
    assert.equal(read('docs/replay.json'), scenario)
    install()
    build(stage)
  }
  for (const engine of [webkit, chromium]) await exercise(engine)
} finally {
  rmSync(temp, { recursive: true, force: true })
}

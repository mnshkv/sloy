// Exercise the generated projects outside the monorepo. No ancestor workspace,
// global JS package, previously built wasm file or running server is required.
import { execFileSync } from 'node:child_process'
import { withBuild } from './test-server.mjs'
import { existsSync, mkdtempSync, rmSync, readFileSync, writeFileSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { strict as assert } from 'node:assert'
import { webkit, chromium } from '@playwright/test'
import { createApp } from './new.mjs'
import { buildOffline } from '../packages/sloy/offline.mjs'

const temp = mkdtempSync(join(tmpdir(), 'sloy-sdk-'))
const env = { ...process.env, CARGO_TARGET_DIR: join(temp, 'target') }
if (existsSync('.tools/rustup/toolchains')) env.RUSTUP_HOME = resolve('.tools/rustup')

async function checkBrowser(engine, url, split, directory) {
  const browser = await engine.launch()
  try {
    const page = await browser.newPage({
      viewport: { width: 382, height: 678 },
      screen: { width: 466, height: 678 },
      hasTouch: true,
      isMobile: true,
    })
    page.setDefaultTimeout(8000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(url)
    await page.locator('.install').waitFor()
    assert.equal(await page.locator('.sl-page').count(), 0)
    await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }))
    await page.reload()
    const open = async () => {
      if (split) {
        const search = page.getByRole('searchbox')
        await search.fill('паспорт')
        await page.getByRole('button', { name: /Документы/ }).waitFor()
        assert.equal(await page.getByRole('button', { name: /Техника/ }).count(), 0)
        await search.press('Enter')
      }
    }
    await open()
    const input = page.getByRole('textbox')
    await input.fill('Сменная обувь')
    await input.press('Enter')
    let row = page.getByRole('checkbox', { name: 'Сменная обувь' })
    await row.check()
    assert(await row.isChecked())
    assert.equal(await page.locator('#app').getAttribute('data-axis'), 'vertical')
    if (!split) {
      const edit = page.getByRole('button', { name: 'Изменить список' })
      const field = page.getByRole('textbox', { name: 'Вещь 1' })
      const previous = await input.elementHandle()
      const history = await page.evaluate(() => window.history.length)
      await input.fill('Ввод в первом экране')
      await edit.click()
      await field.fill('Не сохранять')
      await page.setViewportSize({ width: 867, height: 669 })
      await page.waitForSelector('#app[data-layout=split][data-depth="2"]')
      assert.equal(await field.inputValue(), 'Не сохранять')
      await page.setViewportSize({ width: 382, height: 678 })
      await page.waitForSelector('#app[data-layout=stack]')
      // The responsive path retains its live root. Verify a real release
      // as well as a cancelled pan with a pending, uncommitted field.
      const pan = cancel =>
        page.locator('[data-route=edit]').evaluate((target, cancel) => {
          for (const [name, x] of [
            ['touchstart', 4],
            ['touchmove', 218],
            [cancel ? 'touchcancel' : 'touchend', null],
          ]) {
            const event = new Event(name, { bubbles: true, cancelable: true })
            Object.defineProperty(event, 'touches', {
              value: x === null ? [] : [{ target, clientX: x, clientY: 90 }],
            })
            target.dispatchEvent(event)
          }
        }, cancel)
      await pan(true)
      assert.equal(await field.inputValue(), 'Не сохранять')
      await pan(false)
      await page.locator('[data-route=edit]').waitFor({ state: 'detached' })
      assert(await previous.evaluate(node => node.isConnected))
      assert.equal(await input.inputValue(), 'Ввод в первом экране')
      assert(await row.isChecked())
      await edit.click()
      await page.getByRole('button', { name: 'Назад' }).click()
      await page.locator('[data-route=edit]').waitFor({ state: 'detached' })
      await edit.click()
      await field.fill('Кроссовки')
      await page.getByRole('button', { name: 'Готово' }).click()
      row = page.getByRole('checkbox', { name: 'Кроссовки' })
      assert(await row.isChecked())
      assert.equal(await page.evaluate(() => window.history.length), history)
    }
    try {
      await page.waitForFunction(() => !!navigator.serviceWorker.controller)
    } catch (error) {
      const diagnostics = await page.evaluate(async () => {
        const r = await navigator.serviceWorker.getRegistration()
        return {
          build: document.querySelector('meta[name="sloy-build"]')?.content,
          controlled: !!navigator.serviceWorker.controller,
          active: r?.active?.state,
          installing: r?.installing?.state,
          waiting: r?.waiting?.state,
          caches: await caches.keys(),
        }
      })
      console.error({ engine: engine.name(), diagnostics, errors })
      throw error
    }
    const version = () => page.locator('meta[name="sloy-build"]').getAttribute('content')
    const previous = await version()
    const accept = page.getByRole('button', { name: 'Обновить', exact: true })
    assert.equal(await accept.count(), 0)
    // Change only this temporary installed app. The old version must keep
    // running until a person explicitly accepts the replacement worker.
    writeFileSync(join(directory, 'revision.txt'), engine.name())
    const { hash } = buildOffline(directory)
    assert.notEqual(previous, hash)
    await page.evaluate(async () => {
      await (await navigator.serviceWorker.ready).update()
    })
    await accept.waitFor()
    assert.equal(await version(), previous)
    assert(await row.isChecked())
    await Promise.all([page.waitForEvent('load'), accept.click()])
    assert.equal(await version(), hash)
    await open()
    assert(await row.isChecked())
    await page.context().setOffline(true)
    await page.reload()
    assert.equal(await version(), hash)
    assert.equal(await page.evaluate(async () => (await fetch('./revision.txt')).text()), engine.name())
    await open()
    assert(await row.isChecked())
    assert.deepEqual(errors, [])
    console.log(
      engine.name(),
      split ? 'split' : 'single',
      'installed, typed, saved, updated and reopened offline',
    )
  } finally {
    await browser.close()
  }
}

// Build the two complete code blocks from the getting-started guide, not
// hard-coded copies. A change to either side of the API should fail here.
async function checkGuide(cwd) {
  const guide = readFileSync('docs/FRAMEWORK.md', 'utf8')
  const block = language => {
    const snippet = guide.split('```' + language + '\n')[1]?.split('\n```')[0]
    assert(snippet, 'Missing example in guide: ' + language)
    return snippet + '\n'
  }
  writeFileSync(join(cwd, 'src/lib.rs'), block('rust'))
  writeFileSync(join(cwd, 'main.ts'), block('ts'))
  execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build'], {
    cwd,
    env,
    stdio: 'inherit',
  })
  await withBuild(join(cwd, 'dist'), async url => {
    const browser = await webkit.launch()
    try {
      const page = await browser.newPage()
      page.setDefaultTimeout(6000)
      await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }))
      await page.goto(url)
      const input = page.getByRole('textbox', { name: 'Имя' })
      assert(await page.getByRole('button', { name: 'Поздороваться' }).isDisabled())
      await input.fill('Анна')
      await input.press('Enter')
      await page.getByText('Привет, Анна!', { exact: true }).waitFor()
      console.log('webkit guide example built, typed and submitted')
    } finally {
      await browser.close()
    }
  })
}

try {
  const crates = new Set()
  const storageKeys = new Set()
  for (const split of [false, true]) {
    const cwd = createApp(join(temp, split ? 'Split example' : 'Single example'), { split })
    assert.throws(() => createApp(cwd), /уже существует/)
    // A zip extractor can give both sources the same timestamp. The two
    // templates must still build independently in a shared Cargo target.
    utimesSync(join(cwd, 'src/lib.rs'), 1609459200, 1609459200)
    const crate = readFileSync(join(cwd, 'Cargo.toml'), 'utf8').match(/^name = "([^"]+)"/m)?.[1]
    const key = readFileSync(join(cwd, 'main.ts'), 'utf8').match(/key: '([^']+)'/)?.[1]
    assert(crate && !crates.has(crate), 'Duplicate crate name')
    assert(key && !storageKeys.has(key), 'Duplicate storage key')
    crates.add(crate)
    storageKeys.add(key)
    const npm = (...args) =>
      execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', args, { cwd, env, stdio: 'inherit' })
    npm('ci', '--no-audit', '--no-fund', '--prefer-offline')
    npm('test')
    npm('run', 'build')
    assert.equal(readFileSync(join(cwd, 'dist/app.wasm')).subarray(1, 4).toString(), 'asm')
    await withBuild(join(cwd, 'dist'), async url => {
      for (const engine of [webkit, chromium]) await checkBrowser(engine, url, split, join(cwd, 'dist'))
    })
    if (!split) await checkGuide(cwd)
  }
} finally {
  rmSync(temp, { recursive: true, force: true })
}

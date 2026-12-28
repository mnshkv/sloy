// Production acceptance. Only the string transport is emulated, not standalone,
// the model, network, renderer, storage or the OS itself.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, cpSync, mkdirSync, rmSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { webkit, chromium } from 'playwright'
import { createApp } from './new.mjs'
import { npmCommand } from './npm.mjs'
import { withBuild } from './test-server.mjs'

const folder = mkdtempSync(join(tmpdir(), 'sloy-direct-'))
const base = 'apps/agenda/v3/'
const [bin, ...prefix] = npmCommand()

async function build(target, template) {
  const project = join(folder, target + '-' + template)
  const compact = ['minimal', 'stack'].includes(template)
  createApp(project, { target, template, compact })
  const run = (...args) =>
    execFileSync(bin, [...prefix, ...args], {
      cwd: project,
      stdio: 'inherit',
      env: {
        ...process.env,
        CARGO_TARGET_DIR: join(folder, 'target'),
      },
    })
  run('ci', '--prefer-offline', '--no-audit', '--no-fund')
  run('run', 'build')
  const dist = join(project, 'dist')
  const paths = readdirSync(dist, { recursive: true })
  for (const p of paths) {
    assert.doesNotMatch(p, /^(sw\.js|release\.json|.*webmanifest|icon.*|apple-touch.*|mock-host.*)$/)
    if (p.endsWith('.js'))
      assert.doesNotMatch(
        readFileSync(join(dist, p), 'utf8'),
        /sloy-host=mock|sloy\.mock|release\.json|serviceWorker\.register/,
      )
  }
  const root = join(folder, 'www-' + target + '-' + template)
  mkdirSync(root)
  cpSync(dist, join(root, base), { recursive: true })
  return root
}

function installBridge({ scope, allow }) {
  let sid = '',
    id = 0
  const wire = []
  const post = (type, params) =>
    window.sloyHost.onmessage(
      new MessageEvent('message', { data: JSON.stringify({ v: 1, sid, type, ...params }) }),
    )
  const init = () => post('init', { appId: 'agenda', scope, appearance: 'system' })
  window.sloyHost = {
    postMessage(json) {
      const m = JSON.parse(json)
      wire.push(m)
      if (m.type === 'hello') {
        sid = m.sid
        if (allow) init()
      }
    },
  }
  window.testBridge = {
    wire,
    init,
    command(type, params) {
      post(type, { ...params, id: ++id })
      return id
    },
  }
}

async function command(page, type, params = {}, expected = 'ok') {
  const id = await page.evaluate(
    ([type, params]) => window.testBridge.command(type, params),
    [type, params],
  )
  await page.waitForFunction(id => window.testBridge.wire.some(m => m.id === id), id)
  const reply = await page.evaluate(id => window.testBridge.wire.find(m => m.id === id), id)
  assert.equal(reply.value ?? reply.code, expected, JSON.stringify({ type, reply }))
}
async function test(engine, url, target, template) {
  const browser = await engine.launch()
  try {
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      locale: 'ru-RU',
      reducedMotion: 'reduce',
      hasTouch: true,
      isMobile: true,
    })
    const embedded = target === 'embedded',
      errors = []
    ctx.setDefaultTimeout(8000)
    ctx.on('weberror', e => errors.push(e.error().message))
    const open = async (scope = 'account_A', manual = false) => {
      const page = await ctx.newPage()
      if (embedded) await page.addInitScript(installBridge, { scope, allow: !manual })
      const requests = []
      page.on('request', r => requests.push(new URL(r.url()).pathname))
      await page.goto(url)
      if (embedded) {
        if (manual) {
          await page.waitForFunction(() => window.testBridge?.wire[0]?.type === 'hello')
          assert.equal(await page.locator('#app .sl-page').count(), 0)
          await page.evaluate(() => window.testBridge.init())
        }
        await page.waitForFunction(() => window.testBridge?.wire.some(m => m.type === 'ready'))
        assert.equal(
          await page.evaluate(() => window.testBridge.wire.filter(m => m.type === 'ready').length),
          1,
        )
      }
      await page.locator('#app .sl-page:visible').first().waitFor()
      assert.equal(
        await page
          .locator(
            'link[data-sloy-wasm][rel=preload][as=fetch][href="./app.wasm"]:not([media]):not([crossorigin])',
          )
          .count(),
        1,
      )
      assert.equal(
        await page
          .locator('.install,link[rel=manifest],link[rel=apple-touch-icon],meta[name=sloy-build]')
          .count(),
        0,
      )
      assert.equal(requests.filter(r => r.endsWith('/app.wasm')).length, 1, JSON.stringify(requests))
      assert(!requests.some(r => /\/(sw\.js|release\.json)$/.test(r)))
      assert.equal(
        await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length),
        0,
      )
      return page
    }
    let page = await open('account_A', embedded)
    const button = name => page.getByRole('button', { name, exact: true })
    const check = name => page.getByRole('checkbox', { name, exact: true })
    const back = () => (embedded ? command(page, 'back', {}, 'handled') : button('Назад').click())
    const first = () => page.getByRole('tabpanel').getByText('Тихие интерфейсы', { exact: true })
    const wireLength = () => page.evaluate(() => window.testBridge.wire.length)
    const finish = async () => {
      if (embedded) {
        if (template === 'notes') {
          await page.locator('#app[data-layout="stack"]').waitFor()
          await button('Выходные у моря').waitFor()
          await command(page, 'back', {}, 'handled')
        }
        await command(page, 'back', {}, 'unhandled')
        await command(page, 'close', {}, 'closed')
        assert.equal(await page.locator('#app .sl-page,dialog[open],.sl-toast').count(), 0)
      }
      await page.close()
    }
    const failure = async isLocal => {
      await page.evaluate(local => {
        const type = local ? Storage.prototype : IDBObjectStore.prototype
        const method = local ? 'setItem' : 'put'
        const original = type[method]
        window.restoreStorage = () => {
          type[method] = original
        }
        type[method] = function (...args) {
          if (local || this.name === 'rows') throw new DOMException('test', 'QuotaExceededError')
          return original.apply(this, args)
        }
      }, isLocal)
    }
    const retry = async () => {
      await page.getByText('Не удалось сохранить данные на устройстве.', { exact: false }).waitFor()
      await command(page, 'close', {}, 'storage_failed')
      assert.equal(await page.locator('#app').evaluate(root => root.inert), false)
      await page.evaluate(() => window.restoreStorage())
      await command(page, 'retry')
    }
    const add = async () => {
      if (template === 'minimal') {
        if (embedded) await failure(true)
        await button('Значение +1').click()
        if (embedded) await retry()
      } else if (template === 'stack') {
        const input = page.getByRole('textbox')
        await input.fill('Чай')
        await input.press('Enter')
        await check('Чай').check()
        await button('Изменить список').click()
        await page.getByRole('textbox', { name: 'Пункт 1' }).waitFor()
        await back()
        await check('Чай').waitFor()
      } else if (template === 'tabs') {
        await first().click()
        await button('Добавить в план').waitFor()
        if (embedded) {
          await command(page, 'close', {}, 'blocked')
          await command(page, 'flush')
          await failure(false)
        }
        const before = embedded && (await wireLength())
        await button('Добавить в план').click()
        await button('Убрать из плана').waitFor()
        if (embedded) assert.equal(await wireLength(), before)
        await back()
        await first().waitFor()
        if (embedded) await retry()
      } else {
        await button('Выходные у моря').click()
        await check('Загрузить карту').check()
        await back()
      }
    }
    const verify = async saved => {
      if (template === 'minimal') {
        const progress = page.getByRole('progressbar')
        await progress.waitFor()
        assert.equal(await progress.getAttribute('aria-valuenow'), saved ? '1' : '0')
      } else if (template === 'stack') {
        await page.getByRole('textbox').waitFor()
        if (saved) assert(await check('Чай').isChecked())
        else assert.equal(await check('Чай').count(), 0)
      } else if (template === 'tabs') {
        await first().click()
        await button(saved ? 'Убрать из плана' : 'Добавить в план').waitFor()
        await back()
      } else {
        await button('Выходные у моря').click()
        assert.equal(await check('Загрузить карту').isChecked(), saved)
        await back()
      }
    }
    await add()
    if (embedded) {
      await command(page, 'suspend')
      assert(await page.locator('#app').evaluate(root => root.inert))
      await command(page, 'back', {}, 'blocked')
      await page.setViewportSize({ width: 844, height: 390 })
      await command(page, 'setAppearance', { appearance: 'dark' })
      await command(page, 'resume')
      assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark')
      await page.setViewportSize({ width: 390, height: 844 })
    }
    await finish()
    if (embedded) {
      page = await open('account_B')
      await verify(false)
      await finish()
    }
    page = await open()
    await verify(true)
    await finish()
    assert.deepEqual(errors, [])
    console.log(
      'PASS',
      engine.name(),
      target,
      template,
      'production · one Wasm · persisted',
      embedded ? '· A → B → A' : '',
    )
  } finally {
    await browser.close()
  }
}

try {
  for (const target of ['embedded', 'web']) {
    for (const template of ['notes', 'minimal', 'tabs', 'stack']) {
      const directory = await build(target, template)
      await withBuild(directory, async origin => {
        for (const engine of [webkit, chromium]) await test(engine, origin + base, target, template)
      })
    }
  }
} finally {
  rmSync(folder, { recursive: true, force: true })
}

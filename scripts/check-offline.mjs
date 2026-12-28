// Rehearse a non-atomic upload on a single loopback origin. The stale file
// deliberately returns HTTP 200. A status check alone must not accept it.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { webkit, chromium } from '@playwright/test'
import { buildOffline, verifyOffline } from '../packages/sloy/offline.mjs'
import { withBuild } from './test-server.mjs'

const fixture = mkdtempSync(join(tmpdir(), 'Sloy partial update '))
const file = name => join(fixture, name)
const put = (name, bytes) => writeFileSync(file(name), bytes)
const moduleBytes = release => Buffer.from([0, 97, 115, 109, 1, 0, 0, 0, 0, 2, 0, release])
const html = version => '<!doctype html><head><title>Sloy</title></head><body>Build ' + version + '</body>'
function publish(version) {
  put('index.html', html(version))
  put('app.wasm', moduleBytes(version))
  put('Тема #1.txt', 'Версия ' + version)
  const build = buildOffline(fixture)
  assert.deepEqual(verifyOffline(fixture), build)
  assert.deepEqual(buildOffline(fixture), build, 'a completed build should be reproducible')
  return build
}

async function update(page) {
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready
    const result = new Promise(resolve => {
      registration.addEventListener(
        'updatefound',
        () => {
          const installing = registration.installing
          if (!installing) return resolve('redundant')
          const onState = () => {
            if (['installed', 'redundant'].includes(installing.state)) resolve(installing.state)
          }
          installing.addEventListener('statechange', onState)
          onState()
        },
        { once: true },
      )
    })
    window.sloyInstall = null
    result.then(state => {
      window.sloyInstall = state
    })
    await registration.update()
  })
  return page.waitForFunction(() => window.sloyInstall).then(handle => handle.jsonValue())
}
async function exercise(engine) {
  const first = publish(1)
  await withBuild(fixture, async url => {
    const browser = await engine.launch()
    try {
      const page = await browser.newPage({ viewport: { width: 320, height: 540 }, colorScheme: 'dark' })
      page.setDefaultTimeout(9000)
      const errors = []
      page.on('pageerror', error => errors.push(error.message))
      await page.goto(url)
      const neighbor = 'sloy-/-other/-feedfeeddeadbeef'
      await page.evaluate(async key => {
        await caches.open(key)
        await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
        const registration = await navigator.serviceWorker.ready
        registration.active.postMessage('claim')
      }, neighbor)
      await page.waitForFunction(() => navigator.serviceWorker.controller)
      const assertBuild = async (build, version) => {
        assert.equal(await page.locator('body').textContent(), 'Build ' + version)
        assert.equal(await page.locator('meta[name="sloy-build"]').getAttribute('content'), build.hash)
        const result = await page.evaluate(async () => ({
          bytes: Array.from(new Uint8Array(await (await fetch('./app.wasm')).arrayBuffer())),
          text: await (await fetch('./Тема%20%231.txt')).text(),
          keys: await caches.keys(),
        }))
        assert.deepEqual(result.bytes, [...moduleBytes(version)])
        assert.equal(result.text, 'Версия ' + version)
        assert.deepEqual(result.keys.sort(), [neighbor, 'sloy-/-' + build.hash].sort())
      }
      const reloadOffline = async (build, version) => {
        await page.context().setOffline(true)
        try {
          await page.reload()
          await assertBuild(build, version)
        } finally {
          await page.context().setOffline(false)
        }
      }
      await assertBuild(first, 1)
      const second = publish(2)
      assert.notEqual(second.hash, first.hash)
      put('app.wasm', moduleBytes(1))
      assert.throws(() => verifyOffline(fixture), /mismatch/)
      assert.equal(await update(page), 'redundant', 'mixed Wasm and HTML accepted')
      assert.equal(await page.evaluate(async () => !!(await navigator.serviceWorker.ready).waiting), false)
      await reloadOffline(first, 1)
      put('app.wasm', moduleBytes(2))
      const index = readFileSync(file('index.html'))
      put('index.html', html(1))
      assert.throws(() => verifyOffline(fixture), /mismatch/)
      assert.equal(await update(page), 'redundant', 'stale HTML accepted')
      await assertBuild(first, 1)
      put('index.html', index)
      assert.deepEqual(verifyOffline(fixture), second)
      assert.equal(await update(page), 'installed')
      await page.evaluate(async () => {
        const registration = await navigator.serviceWorker.ready
        const previous = navigator.serviceWorker.controller
        window.sloyActivated = false
        navigator.serviceWorker.addEventListener(
          'controllerchange',
          () => {
            window.sloyActivated = previous !== navigator.serviceWorker.controller
          },
          { once: true },
        )
        registration.waiting.postMessage('activate')
      })
      await page.waitForFunction(() => window.sloyActivated)
      await reloadOffline(second, 2)
      assert(
        await page.evaluate(
          async hash => (await caches.open('sloy-/-' + hash)).delete('./app.wasm'),
          second.hash,
        ),
      )
      put('app.wasm', moduleBytes(1))
      assert.deepEqual(
        await page.evaluate(async () => {
          const response = await fetch('./app.wasm?retry=1')
          return [response.status, response.headers.get('Cache-Control')]
        }),
        [503, 'no-store'],
      )
      put('app.wasm', moduleBytes(2))
      await assertBuild(second, 2)
      await reloadOffline(second, 2)
      // A cache eviction must not send the user to a dead browser error
      // or require clearing the entire origin to recover.
      assert(
        await page.evaluate(async hash => {
          localStorage.setItem('draft', 'draft kept')
          return (await caches.open('sloy-/-' + hash)).delete('./index.html')
        }, second.hash),
      )
      await page.context().setOffline(true)
      assert.equal((await page.reload()).status(), 503)
      const retry = page.getByRole('link', { name: 'Повторить' })
      await retry.waitFor()
      assert((await retry.boundingBox()).height >= 44)
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      await page.context().setOffline(false)
      await Promise.all([page.waitForEvent('load'), retry.click()])
      await assertBuild(second, 2)
      await reloadOffline(second, 2)
      assert.equal(await page.evaluate(() => localStorage.getItem('draft')), 'draft kept')
      // The server can publish a new build while the entry document is
      // missing. Only a complete new install is safe to launch in this case.
      await page.context().setOffline(true)
      assert(
        await page.evaluate(
          async hash => (await caches.open('sloy-/-' + hash)).delete('./index.html'),
          second.hash,
        ),
      )
      assert.equal((await page.goto(url + '?item=42#detail')).status(), 503)
      const third = publish(3)
      put('app.wasm', moduleBytes(2))
      await page.context().setOffline(false)
      await Promise.all([page.waitForEvent('load'), retry.click()])
      await retry.waitFor()
      assert.equal(await page.evaluate(async () => !!(await navigator.serviceWorker.ready).waiting), false)
      assert.equal(await page.evaluate(() => localStorage.getItem('draft')), 'draft kept')
      put('app.wasm', moduleBytes(3))
      await Promise.all([page.waitForEvent('load'), retry.click()])
      await assertBuild(third, 3)
      assert.equal(page.url(), url + '?item=42#detail')
      await reloadOffline(third, 3)
      assert.equal(await page.evaluate(() => localStorage.getItem('draft')), 'draft kept')
      // Unlisted API calls must always go to the server, even on the same origin.
      put('api.json', '{"private":true}')
      assert.equal(await page.evaluate(() => fetch('./api.json').then(r => r.ok)), true)
      assert.equal(await page.evaluate(async () => !!(await caches.match('./api.json'))), false)
      rmSync(file('api.json'))
      assert.deepEqual(errors, [])
      console.log(
        engine.name(),
        'partial Wasm and HTML rejected, offline restart, retry after eviction, new build and neighboring scopes checked',
      )
    } finally {
      await browser.close()
    }
  })
}

try {
  for (const engine of [webkit, chromium]) await exercise(engine)
} finally {
  rmSync(fixture, { recursive: true, force: true })
}

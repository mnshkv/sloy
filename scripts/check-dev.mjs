// Check a disposable downstream project, including failure recovery. No exit
// handlers, watchers or toolchain settings survive this test.
import { strict as assert } from 'node:assert'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { webkit } from '@playwright/test'

export async function checkDev(cwd, env) {
  const { createServer } = await import(
    pathToFileURL(join(cwd, 'node_modules/vite/dist/node/index.js')).href
  )
  const from = process.cwd()
  const model = join(cwd, 'src/lib.rs')
  const original = readFileSync(model, 'utf8')
  const keys = ['CARGO_TARGET_DIR', 'RUSTUP_HOME', 'CARGO_NET_OFFLINE']
  const saved = keys.map(key => [key, process.env[key]])
  let browser, server
  try {
    process.chdir(cwd)
    for (const key of keys) if (env[key]) process.env[key] = env[key]
    server = await createServer({ server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' })
    await server.listen()
    const url = server.resolvedUrls.local[0]
    browser = await webkit.launch()
    const page = await browser.newPage()
    page.setDefaultTimeout(22000)
    await page.goto(url)
    const increase = page.getByRole('button', { name: 'Значение +1' })
    await increase.click()
    const progress = page.getByRole('progressbar')
    assert.equal(await progress.getAttribute('aria-valuenow'), '1')
    // An unsuccessful build must expose diagnostics, without losing the
    // currently running application. The next save clears the overlay.
    const mounted = await increase.elementHandle()
    writeFileSync(model, original + '\ncompile_error!("SLOY_CHECK_DIAGNOSTIC");\n')
    await page.locator('vite-error-overlay').waitFor({ state: 'attached' })
    assert(await mounted.evaluate(node => node.isConnected))
    assert(
      (await page.locator('vite-error-overlay').evaluate(node => node.shadowRoot.textContent)).includes(
        'SLOY_CHECK_DIAGNOSTIC',
      ),
    )
    writeFileSync(model, original.replace('"Прогресс"', '"Обновлено"'))
    await page.getByRole('progressbar', { name: 'Обновлено' }).waitFor()
    assert.equal(await progress.getAttribute('aria-valuenow'), '1')
    assert.equal(await page.locator('vite-error-overlay').count(), 0)
    assert.equal(await page.evaluate(() => navigator.serviceWorker.controller), null)
    console.log('Developer server: Rust diagnostics, recovery, reload and saved state OK')
  } finally {
    await browser?.close()
    await server?.close()
    process.chdir(from)
    for (const [key, old] of saved) {
      if (old === undefined) delete process.env[key]
      else process.env[key] = old
    }
    writeFileSync(model, original)
  }
}

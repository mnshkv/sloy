// Exercise an already built tabs project. Use a separate context so that an
// earlier tap, a cache entry or a saved plan can't make keyboard checks pass.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, expect, webkit } from '@playwright/test'
import { withBuild } from './test-server.mjs'

export async function checkKeyboard(browser, url, pwa) {
  const context = await browser.newContext({
    viewport: { width: 320, height: 600 },
    reducedMotion: 'reduce',
    locale: 'ru-RU',
  })
  try {
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.addInitScript(standalone => {
      if (standalone) Object.defineProperty(navigator, 'standalone', { value: true })
      document.addEventListener('DOMContentLoaded', () => {
        document.documentElement.style.fontSize = '200%'
      })
      // Fail only the model's initial request, leaving service worker
      // installation and the offline cache intact.
      const fetch = window.fetch.bind(window)
      window.fetch = (input, init) => {
        const url = input instanceof Request ? input.url : new URL(input, location.href).href
        if (url.endsWith('/sessions.json') && !sessionStorage.failed) {
          sessionStorage.failed = '1'
          return Promise.resolve(new Response('', { status: 503 }))
        }
        return fetch(input, init)
      }
    }, pwa)

    const button = name => page.getByRole('button', { name, exact: true })
    const tab = name => page.getByRole('tab', { name, exact: true })
    const next = process.platform === 'darwin' && browser.browserType() === webkit ? 'Alt+Tab' : 'Tab'
    // Locator.press() would focus the target even if a keyboard user could
    // never reach it. Follow the actual focus order, including roving tabs.
    async function focus(target) {
      await target.waitFor()
      for (let i = 0; i < 24; i++) {
        if (await target.evaluate(el => el === document.activeElement)) {
          await expect
            .poll(
              () =>
                target.evaluate(el => {
                  const r = el.getBoundingClientRect()
                  for (const overlay of document.querySelectorAll('.sl-toast, [role=tablist]')) {
                    if (overlay.contains(el)) continue
                    const box = overlay.getBoundingClientRect()
                    if (
                      r.right > box.left &&
                      r.left < box.right &&
                      r.bottom > box.top &&
                      r.top < box.bottom
                    )
                      return false
                  }
                  return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
                }),
              { message: 'Obscured focus on ' + target },
            )
            .toBe(true)
          return
        }
        await page.keyboard.press(next)
      }
      assert.fail('Unreachable by keyboard ' + target)
    }
    async function press(target, key = 'Enter') {
      await focus(target)
      await page.keyboard.press(key)
    }

    await page.goto(url)
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize), '32px')
    await expect(page.getByRole('status')).toContainText('503')
    await expect(button('Повторить')).toHaveAccessibleDescription(/503/)
    await press(button('Повторить'))
    const talk = button(/^Тихие интерфейсы/)
    await talk.waitFor()
    await expect(page.getByRole('status').filter({ hasText: '503' })).toHaveCount(0)
    await expect(talk).toHaveAccessibleDescription(/Алиса Ким/)
    await expect(page.getByRole('tabpanel')).toHaveAccessibleName('Программа')
    await expect(page.getByRole('heading', { level: 1, name: 'Программа', exact: true })).toBeFocused()
    const search = page.getByRole('searchbox', { name: 'Тема, спикер или зал' })
    await focus(search)
    await page.keyboard.insertText('Алиса')
    await page.keyboard.press('Enter')
    await expect(page.locator('.sl-destination')).toHaveCount(1)
    await press(talk)
    await expect(page.getByRole('heading', { level: 1, name: /^Тихие интерфейсы/ })).toBeFocused()
    await expect(page.getByRole('searchbox')).toHaveCount(0)
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
    await press(button('Добавить в план'))
    const saved = button('Убрать из плана')
    await saved.waitFor()
    const status = page.getByRole('status').filter({ hasText: 'Добавлено в план' })
    await status.waitFor()
    await expect(status).toHaveAttribute('aria-atomic', 'true')
    await expect(saved).toBeFocused()
    const notice = await status.boundingBox()
    const bar = await page.getByRole('tablist').boundingBox()
    assert(notice && notice.x >= 0 && notice.x + notice.width <= page.viewportSize().width, 'Clipped toast')
    assert(bar && notice.y >= 0 && notice.y + notice.height <= bar.y, 'Toast overlaps tabs')
    await focus(page.getByRole('switch', { name: 'Не гасить экран' }))
    await press(button('Назад'))
    await expect(talk).toBeFocused()
    await expect(search).toHaveValue('Алиса')
    const refresh = page.getByRole('switch', { name: 'Обновлять при возвращении' })
    await press(tab('Программа'), 'End')
    await press(refresh, 'Space')
    await expect(refresh).toBeChecked()

    if (pwa) {
      await page.waitForFunction(() => !!navigator.serviceWorker.controller)
      await context.setOffline(true)
    }
    await page.reload()
    await talk.waitFor()
    const plan = tab('Мой план, 1')
    await plan.waitFor()
    await press(tab('Программа'), 'End')
    await expect(refresh).toBeChecked()
    await press(tab('Настройки'), 'ArrowLeft')
    await expect(plan).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByRole('tabpanel')).toHaveAccessibleName('Мой план, 1')
    await press(talk)
    await saved.waitFor()
    await expect(status).toHaveCount(0)
    assert.deepEqual(errors, [])
    console.log(browser.browserType().name(), pwa ? 'PWA offline' : 'Web', 'keyboard, 320px, 200% text OK')
  } finally {
    await context.close()
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dist = resolve(process.argv[2] ?? 'examples/tabs/dist')
  for (const file of ['index.html', 'sessions.json', 'app.wasm'])
    assert(existsSync(join(dist, file)), 'Missing tabs build file ' + join(dist, file))
  await withBuild(dist, async url => {
    for (const engine of [webkit, chromium]) {
      const browser = await engine.launch()
      try {
        await checkKeyboard(browser, url, existsSync(join(dist, 'sw.js')))
      } finally {
        await browser.close()
      }
    }
  })
}

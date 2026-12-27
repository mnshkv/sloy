import { action, duo, expect, phone, test, gesture } from './ui-fixtures'
import type { Page } from '@playwright/test'

const url = 'http://127.0.0.1:14978/'
const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true })
const first = (page: Page) => page.getByRole('tabpanel').getByText('Тихие интерфейсы', { exact: true })
async function launch(page: Page) {
  await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }))
  await page.goto(url)
}

test.describe('application', () => {
  test.use({ ...phone, reducedMotion: 'reduce' })

  test('installed PWA restores records, search, tab paths and mapped settings', async ({ page }) => {
    await page.goto(url)
    await expect(page.locator('.install')).toBeVisible()
    expect(
      await page.evaluate(() =>
        performance.getEntriesByType('resource').some(r => r.name.endsWith('sessions.json')),
      ),
    ).toBe(false)
    await launch(page)
    await expect(first(page)).toBeVisible()
    await expect(page.getByRole('tablist')).toHaveAttribute('aria-orientation', 'horizontal')
    const search = page.getByRole('searchbox')
    const input = await search.elementHandle()
    await search.fill('Несуществующий доклад')
    await action(page, 'Показать все доклады').click()
    await expect(search).toHaveValue('')
    await expect(first(page)).toBeVisible()
    await search.fill('ти')
    await search.fill('типо')
    await expect(page.locator('.sl-destination')).toHaveCount(1)
    await expect(page.getByText('Типографика на ходу')).toBeVisible()
    expect(await input!.evaluate(el => document.activeElement === el)).toBe(true)
    await search.fill('Алиса')
    await search.press('Enter')
    await first(page).click()
    await action(page, 'Добавить в план').click()
    await expect(page.getByRole('status')).toHaveText('Добавлено в план')
    await tab(page, 'Мой план, 1').click()
    await first(page).click()
    await tab(page, 'Настройки').click()
    const refresh = page.getByRole('switch', { name: 'Обновлять при возвращении' })
    await refresh.check()
    await tab(page, 'Программа').click()
    await expect(action(page, 'Убрать из плана')).toBeVisible()
    await action(page, 'Назад').click()
    await expect(search).toHaveValue('Алиса')
    expect(await input!.evaluate(el => el.isConnected)).toBe(true)
    await tab(page, 'Мой план, 1').click()
    await expect(action(page, 'Убрать из плана')).toBeVisible()
    await action(page, 'Назад').click()
    await page.waitForFunction(() => !!navigator.serviceWorker.controller)
    await page.context().setOffline(true)
    await page.reload()
    await expect(first(page)).toBeVisible()
    await tab(page, 'Настройки').click()
    await expect(refresh).toBeChecked()
    await tab(page, 'Мой план, 1').click()
    await first(page).click()
    await action(page, 'Убрать из плана').click()
    await action(page, 'Назад').click()
    await expect(page.getByText(/Откройте выступление/)).toBeVisible()
    await expect(tab(page, 'Мой план')).toHaveAttribute('aria-selected', 'true')
  })

  test('system share stays in the gesture, cancellation is silent and copying is explicit', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperties(navigator, {
        canShare: { configurable: true, value: () => true },
        share: {
          configurable: true,
          value: async (data: ShareData) => {
            document.documentElement.dataset.share = JSON.stringify(data)
            document.documentElement.dataset.active = String(navigator.userActivation?.isActive ?? true)
            throw new DOMException('dismiss', 'AbortError')
          },
        },
        clipboard: {
          configurable: true,
          value: {
            writeText: async (text: string) => {
              document.documentElement.dataset.copy = text
              if (!document.documentElement.dataset.allowCopy)
                throw new DOMException('denied', 'NotAllowedError')
            },
          },
        },
      })
    })
    await launch(page)
    const html = page.locator('html')
    await first(page).click()
    const share = action(page, 'Поделиться')
    await expect(html).not.toHaveAttribute('data-share', /.+/)
    await share.tap()
    await expect(html).toHaveAttribute('data-share', /Тихие интерфейсы/)
    await expect(html).toHaveAttribute('data-active', 'true')
    await expect(page.getByRole('alertdialog')).toHaveCount(0)
    await expect(html).not.toHaveAttribute('data-copy', /.+/)
    await page.evaluate(() => Object.defineProperty(navigator, 'share', { value: undefined }))
    await share.tap()
    const dialog = page.getByRole('alertdialog')
    await expect(dialog).toHaveAccessibleName('Поделиться текстом')
    await expect(dialog).toContainText('Алиса Ким')
    await expect(html).not.toHaveAttribute('data-copy', /.+/)
    await action(dialog, 'Скопировать').tap()
    await expect(html).toHaveAttribute('data-copy', /Алиса Ким/)
    await expect(dialog).toHaveAccessibleName('Выделите текст и скопируйте вручную')
    await expect(dialog.locator('p')).toHaveCSS('user-select', 'text')
    await html.evaluate(el => el.setAttribute('data-allow-copy', 'yes'))
    await action(dialog, 'Скопировать').tap()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByRole('status')).toHaveText('Скопировано')
    await expect(share).toBeVisible()
  })

  test('app icon badges require an opt-in, update by count and can be cleared', async ({ page }) => {
    await page.addInitScript(() => {
      const calls: number[] = []
      const record = async (n: number) => {
        calls.push(n)
        document.documentElement.dataset.badges = calls.join(',')
      }
      Object.defineProperties(navigator, {
        setAppBadge: { configurable: true, value: record },
        clearAppBadge: { configurable: true, value: () => record(0) },
      })
    })
    await launch(page)
    await first(page).click()
    await action(page, 'Добавить в план').click()
    const html = page.locator('html')
    await expect(html).not.toHaveAttribute('data-badges', /.+/)
    await tab(page, 'Настройки').click()
    const enabled = page.getByRole('switch', { name: 'Счётчик на иконке' })
    await enabled.check()
    await expect(html).toHaveAttribute('data-badges', '1')
    await tab(page, 'Программа').click()
    await action(page, 'Убрать из плана').click()
    await expect(html).toHaveAttribute('data-badges', '1,0')
    await action(page, 'Добавить в план').click()
    await tab(page, 'Настройки').click()
    await enabled.uncheck()
    await expect(html).toHaveAttribute('data-badges', '1,0,1,0')
    await page.evaluate(() => Object.defineProperty(navigator, 'setAppBadge', { value: undefined }))
    await enabled.click()
    await expect(enabled).not.toBeChecked()
    await expect(page.getByRole('status')).toHaveText('Системный счётчик недоступен')
  })

  test('screen locks end on a tab change, user cancellation, system release or page hide', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      let grants = 0,
        releases = 0
      const state = () => document.documentElement.dataset
      class Lock extends EventTarget {
        released = false
        async release() {
          if (this.released) throw new Error('already released')
          this.released = true
          state().released = String(++releases)
          this.dispatchEvent(new Event('release'))
        }
      }
      Object.defineProperty(navigator, 'wakeLock', {
        value: {
          async request(type: string) {
            if (type !== 'screen') throw new Error('expected a screen lock')
            if (state().deny) throw new DOMException('denied', 'NotAllowedError')
            const lock = new Lock()
            state().grants = String(++grants)
            if (state().late)
              await new Promise(resolve => window.addEventListener('grant', resolve, { once: true }))
            window.addEventListener(
              'os-release',
              () => {
                if (!lock.released) void lock.release()
              },
              { once: true },
            )
            return lock
          },
        },
      })
    })
    await launch(page)
    await first(page).click()
    const screen = page.getByRole('switch', { name: 'Не гасить экран' })
    const html = page.locator('html')
    await expect(screen).not.toBeChecked()
    await expect(html).not.toHaveAttribute('data-grants', /.+/)
    await screen.check()
    await expect(html).toHaveAttribute('data-grants', '1')
    await tab(page, 'Настройки').click()
    await expect(html).toHaveAttribute('data-released', '1')
    await tab(page, 'Программа').click()
    await expect(screen).not.toBeChecked()
    await screen.check()
    await page.evaluate(() => window.dispatchEvent(new Event('os-release')))
    await expect(html).toHaveAttribute('data-released', '2')
    await expect(screen).not.toBeChecked()
    await html.evaluate(el => el.setAttribute('data-late', 'yes'))
    await screen.check()
    await screen.uncheck()
    await page.evaluate(() => window.dispatchEvent(new Event('grant')))
    await expect(html).toHaveAttribute('data-released', '3')
    await html.evaluate(el => el.removeAttribute('data-late'))
    await screen.check()
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
    await expect(screen).not.toBeChecked()
    await expect(html).toHaveAttribute('data-released', '4')
    await page.evaluate(() => window.dispatchEvent(new Event('pageshow')))
    await html.evaluate(el => el.setAttribute('data-deny', 'yes'))
    await screen.click()
    await expect(page.getByRole('status')).toHaveText('Система не разрешила оставить экран включённым')
    await expect(screen).not.toBeChecked()
    await expect(html).toHaveAttribute('data-grants', '4')
  })

  test('a replaced fetch is aborted and a late response cannot overwrite the active view', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const original = window.fetch.bind(window)
      const state = { count: 0, aborted: false, finish: () => {} }
      Object.assign(window, { probe: state })
      window.fetch = (request, init) => {
        if (request instanceof Request && request.url.endsWith('/sessions.json') && ++state.count === 1) {
          request.signal.addEventListener('abort', () => (state.aborted = true))
          return new Promise(resolve => {
            state.finish = () => resolve(new Response('[]'))
          })
        }
        return original(request, init)
      }
    })
    await launch(page)
    await expect(page.getByText('Обновляем программу…')).toBeVisible()
    await action(page, 'Обновить').click()
    await expect(first(page)).toBeVisible()
    const probe = await page.evaluate(async () => {
      const state = (window as unknown as { probe: { finish(): void; aborted: boolean; count: number } })
        .probe
      state.finish()
      await new Promise(requestAnimationFrame)
      return [state.aborted, state.count]
    })
    expect(probe).toEqual([true, 2])
    await expect(first(page)).toBeVisible()
  })

  test('errors, malformed JSON and size limits allow retry without throwing away local data', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const original = window.fetch.bind(window)
      let count = 0
      window.fetch = async (request, init) => {
        if (request instanceof Request && request.url.endsWith('/sessions.json')) {
          count++
          if (count === 2) return new Response('down', { status: 503 })
          if (count === 3) return new Response('<html>')
          if (count === 4) return new Response(' '.repeat(4 * 1024 * 1024) + '[]')
          if (count === 5) throw new TypeError('network unavailable')
        }
        return original(request, init)
      }
    })
    await launch(page)
    await expect(first(page)).toBeVisible()
    await action(page, 'Обновить').click()
    await expect(page.getByText(/ошибку 503/)).toBeVisible()
    for (const message of [
      'Не удалось прочитать расписание',
      'Не удалось прочитать расписание',
      'Нет связи с сервером',
    ]) {
      await action(page, 'Повторить').click()
      await expect(page.getByText(message)).toBeVisible()
      await expect(first(page)).toBeVisible()
    }
    await action(page, 'Повторить').click()
    await expect(action(page, 'Повторить')).toHaveCount(0)
    await expect(page.getByText('Обновляем программу…')).toHaveCount(0)
    await expect(first(page)).toBeVisible()
  })

  test('the timeout aborts the transport and a retry can recover', async ({ page }) => {
    await page.clock.install()
    await page.addInitScript(() => {
      const original = window.fetch.bind(window)
      let pending = true
      window.fetch = (input, init) => {
        if (pending && input instanceof Request && input.url.endsWith('/sessions.json')) {
          pending = false
          return new Promise((_, reject) => {
            input.signal.addEventListener('abort', () => {
              document.documentElement.dataset.aborted = 'true'
              reject(input.signal.reason)
            })
          })
        }
        return original(input, init)
      }
    })
    await launch(page)
    await expect(page.getByRole('progressbar', { name: 'Обновляем программу…' })).toBeVisible()
    await expect(page.getByText('В программе пока нет выступлений.')).toHaveCount(0)
    await page.clock.fastForward(8001)
    await expect(page.getByText('Сервер долго не отвечает')).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('data-aborted', 'true')
    await action(page, 'Повторить').click()
    await expect(first(page)).toBeVisible()
  })

  test('large data stays windowed while scrolling, filtering and switching tabs', async ({ page }) => {
    await page.addInitScript(() => {
      const original = window.fetch.bind(window)
      window.fetch = (input, init) => {
        if (input instanceof Request && input.url.endsWith('/sessions.json')) {
          const rows = Array.from({ length: 5000 }, (_, index) => ({
            id: index + 1,
            time: '10:30',
            speaker: 'Ира',
            room: 'B',
            title: 'Доклад ' + (index + 1),
            description: 'Описание ' + (index + 1),
          }))
          return Promise.resolve(new Response(JSON.stringify(rows)))
        }
        return original(input, init)
      }
    })
    await launch(page)
    const panel = page.getByRole('tabpanel')
    const scroll = panel.locator('.sl-page-scroll')
    const rows = panel.locator('.sl-window-row')
    await expect(rows.first()).toHaveAttribute('aria-setsize', '5000')
    await scroll.evaluate(el => (el.scrollTop = el.scrollHeight))
    const last = panel.getByText('Доклад 5000', { exact: true })
    await expect(last).toBeVisible()
    await expect(rows.last()).toHaveAttribute('aria-posinset', '5000')
    const y = await scroll.evaluate(el => el.scrollTop)
    expect(y).toBeGreaterThan(330000)
    expect(await rows.count()).toBeLessThan(42)
    await tab(page, 'Настройки').click()
    await tab(page, 'Программа').click()
    await expect(last).toBeVisible()
    expect(await scroll.evaluate(el => el.scrollTop)).toBe(y)
    await last.click()
    await expect(panel.getByText('Описание 5000')).toBeVisible()
    await action(page, 'Добавить в план').click()
    await tab(page, 'Мой план, 1').click()
    await expect(last).toBeVisible()
    await tab(page, 'Программа').click()
    await action(page, 'Назад').click()
    const search = page.getByRole('searchbox')
    await search.fill('доклад 1456')
    await expect(panel.locator('.sl-destination')).toHaveCount(1)
    await expect(panel.getByText('Доклад 1456', { exact: true })).toBeVisible()
    await search.fill('')
    await expect(rows.first()).toHaveAttribute('aria-posinset', '1')
    await expect(panel.getByText('Доклад 1', { exact: true })).toBeVisible()
  })

  test('visibility and connectivity events are coalesced before forwarding to Rust', async ({ page }) => {
    await page.addInitScript(() => {
      const original = window.fetch.bind(window)
      window.fetch = (request, init) => {
        if (request instanceof Request && request.url.endsWith('/sessions.json'))
          document.documentElement.dataset.requests = String(
            Number(document.documentElement.dataset.requests ?? 0) + 1,
          )
        return original(request, init)
      }
    })
    await launch(page)
    await expect(first(page)).toBeVisible()
    await tab(page, 'Настройки').click()
    await page.getByRole('switch', { name: 'Обновлять при возвращении' }).check()
    await page.evaluate(() => {
      for (const event of ['pagehide', 'pagehide', 'pageshow', 'pageshow'])
        window.dispatchEvent(new Event(event))
    })
    await expect(page.locator('html')).toHaveAttribute('data-requests', '2')
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
      window.dispatchEvent(new Event('offline'))
    })
    await expect(page.getByText('Без сети', { exact: true })).toBeVisible()
  })
})

test.describe('Duo application', () => {
  test.use(duo)
  test('interactive back leaves the tab rail in place, changing layout preserves the input', async ({
    page,
  }) => {
    await launch(page)
    await expect(first(page)).toBeVisible()
    const rail = page.getByRole('tablist')
    await expect(rail).toHaveAttribute('aria-orientation', 'vertical')
    const initial = await rail.boundingBox()
    const search = page.getByRole('searchbox')
    await search.fill('тихие')
    await first(page).tap()
    await expect(action(page, 'Добавить в план')).toBeVisible()
    expect(await rail.boundingBox()).toEqual(initial)
    await gesture(page.locator('[data-route="1"]'), 240)
    await expect(search).toBeVisible()
    await page.setViewportSize({ width: 1050, height: 820 })
    await expect(page.locator('#app')).toHaveAttribute('data-dock', 'leading')
    await expect(search).toHaveValue('тихие')
    const leading = (await rail.boundingBox())!
    expect(leading.x).toBeLessThan(8)
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(rail).toHaveAttribute('aria-orientation', 'horizontal')
    await expect(search).toHaveValue('тихие')
  })
})

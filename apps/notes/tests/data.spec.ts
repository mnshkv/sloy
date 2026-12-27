import { test, expect, action, editor, installed, create, row, menuItem, abortUpdate } from './fixtures'
import type { Page } from '@playwright/test'

async function append(page: Page, text: string) {
  await editor(page).locator('p').last().click()
  await page.keyboard.press('End')
  await page.keyboard.insertText(text)
}

test('concurrent writes to different notes rebase once, same-note conflicts preserve both versions', async ({
  page,
  context,
}) => {
  // With notifications suspended the second window works from an older
  // database generation until its next write. This models a suspended PWA.
  await context.addInitScript(() => Object.defineProperty(window, 'BroadcastChannel', { value: undefined }))
  await installed(page)
  await create(page, 'Запись А', 'Начало')
  await create(page, 'Запись Б', 'Начало')
  const other = await context.newPage()
  await installed(other)
  await row(page, 'Запись А').click()
  await expect(editor(page)).toContainText('Запись А')
  await append(page, ' огонь')
  await expect(row(page, 'Запись А')).toContainText('огонь')
  await row(other, 'Запись Б').click()
  await expect(editor(other)).toContainText('Запись Б')
  await append(other, ' вода')
  await expect(row(other, 'Запись Б')).toContainText('вода')
  await expect(other.locator('.save-problem')).toBeEmpty()
  await append(page, ' землю')
  await expect(row(page, 'Запись А')).toContainText('землю')
  await row(other, 'Запись А').click()
  await expect(editor(other)).toContainText('огонь')
  await append(page, ' горы')
  await expect(row(page, 'Запись А')).toContainText('горы')
  await append(other, ' океан')
  await expect(other.locator('.save-problem')).toContainText('изменили в другом окне')
  await expect(editor(other)).toContainText('океан')
  await action(other, 'Сохранить копию').click()
  await expect(row(other, 'Запись А')).toHaveCount(2)
  await page.reload()
  await expect(row(page, 'Запись А').filter({ hasText: 'горы' })).toHaveCount(1)
  await expect(row(page, 'Запись А').filter({ hasText: 'океан' })).toHaveCount(1)
  await expect(row(page, 'Запись Б')).toContainText('вода')
  await other.close()
})
test('a transaction abort leaves the editor and previous commit intact and Retry persists the draft', async ({
  notes: page,
}) => {
  await create(page, 'Откат', 'Старая строка')
  await abortUpdate(page)
  await append(page, ' Новая часть')
  await expect(action(page, 'Повторить')).toBeVisible()
  await expect(editor(page)).toContainText('Новая часть')
  await expect(row(page, 'Откат')).not.toContainText('Новая часть')
  await action(page, 'Повторить').click()
  await expect(row(page, 'Откат')).toContainText('Новая часть')
  await page.reload()
  await expect(editor(page)).toContainText('Новая часть')
})
test('pasted local URL becomes a note link and never launches a browser', async ({
  notes: page,
  baseURL,
  context,
}) => {
  await create(page, 'Куда идти', 'Здесь будет маршрут')
  const link = new URL('?note=demo-dolomites', baseURL).href
  const intercepted = await editor(page).evaluate((el, url) => {
    const data = new DataTransfer()
    data.setData('text/plain', url)
    const event = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'clipboardData', { value: data })
    el.dispatchEvent(event)
    return event.defaultPrevented
  }, link)
  expect(intercepted).toBe(true)
  await expect(editor(page).locator('a')).toHaveAttribute('href', '#note-demo-dolomites')
  await editor(page).locator('a').click()
  await expect(editor(page)).toContainText('Северная Италия')
  expect(context.pages()).toHaveLength(1)
})

test('renaming a tag across marked text and a smart folder is atomic on failure', async ({
  notes: page,
}) => {
  await create(page, 'Тёплые вещи', 'Взять #общий и #общийплюс')
  await create(page, 'Документы в поездку', 'План #общ')
  await action(page, 'Формат').click()
  await action(page, 'Жирный').click()
  await page.keyboard.insertText('ий. Важно')
  const tag = (label: string) =>
    page.locator('.tag-cloud .tag-pill').filter({ hasText: new RegExp('^#' + label + '$') })
  await expect(row(page, 'Документы в поездку')).toContainText('План #общий')
  await tag('общий').click({ button: 'right' })
  await menuItem(page, 'Создать смарт-папку').click()
  const sheet = page.getByRole('dialog')
  await sheet.getByRole('textbox', { name: 'Название папки' }).fill('К поездке')
  await action(sheet, 'Создать').click()
  await expect(page.locator('.list-head h1')).toHaveText('К поездке')
  await expect(page.locator('.list-scroll .note-row')).toHaveCount(2)
  await tag('общий').click({ button: 'right' })
  await menuItem(page, 'Переименовать тег').click()
  await sheet.getByRole('textbox', { name: 'Название тега' }).fill('Сборы2027')
  await abortUpdate(page, 2)
  await action(sheet, 'Готово').click()
  await expect(sheet.getByRole('alert')).not.toBeEmpty()
  await expect(row(page, 'Тёплые вещи')).toContainText('#общий и #общийплюс')
  await expect(row(page, 'Документы в поездку')).toContainText('План #общий')
  await action(sheet, 'Готово').click()
  await expect(sheet).toHaveCount(0)
  await expect(tag('общий')).toHaveCount(0)
  await expect(row(page, 'Тёплые вещи')).toContainText('#сборы2027 и #общийплюс')
  await expect(row(page, 'Документы в поездку')).toContainText('План #сборы2027')
  await page.reload()
  await page.locator('.folders .folder-name').filter({ hasText: 'К поездке' }).click()
  await expect(page.locator('.list-scroll .note-row')).toHaveCount(2)
  await row(page, 'Документы в поездку').click()
  await expect(editor(page).locator('strong')).toHaveText('. Важно')
})

test('v1 inline photo survives first upgrade, failed edit, retry and a cold restart', async ({
  browser,
  baseURL,
}) => {
  // WebKit's private contexts reject IDB put(Blob) before the old version
  // can even be seeded. A blank temporary profile supports those v1 writes.
  const profile = await browser.browserType().launchPersistentContext('', { baseURL, locale: 'ru-RU' })
  try {
    const page = await profile.newPage()
    const errors: string[] = []
    page.on('pageerror', err => errors.push(err.message))
    // Use an empty installer origin to reproduce the first launch after an update.
    // This is a separate Playwright database, with no access to an installed PWA.
    await page.goto('./')
    await page.locator('.install').waitFor()
    const photo = await page.evaluate(async () => {
      const file = await (await fetch('./photos/coffee.webp')).blob()
      const id = 'old-photo-note',
        title = 'Фотография из поездки',
        text = 'Встреча на площади',
        now = Date.now()
      await new Promise<void>((resolve, reject) => {
        const request = indexedDB.open('sloy-notes', 1)
        request.onerror = () => reject(request.error)
        request.onupgradeneeded = () => {
          const db = request.result
          const prefs = db.createObjectStore('prefs')
          prefs.put(1, 'initialized')
          prefs.put(5, 'generation')
          db.createObjectStore('folders').put(
            { id: 'inbox', name: 'Заметки', order: 0, parent: null, rule: null },
            'inbox',
          )
          db.createObjectStore('notes').put(
            {
              id,
              folder: 'inbox',
              title,
              text,
              keywords: 'Кофе',
              created: now,
              updated: now,
              todos: 0,
              pending: 0,
              revision: 4,
              deleted: null,
              locked: false,
              pinned: true,
              kinds: ['image'],
              preview: 'photo',
            },
            id,
          )
          db.createObjectStore('docs').put(
            {
              assets: { photo: file },
              paper: 'grid',
              doc: {
                type: 'doc',
                content: [
                  { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: title }] },
                  { type: 'media', attrs: { kind: 'image', name: 'Кофе', id: 'photo' } },
                  { type: 'paragraph', content: [{ type: 'text', text }] },
                ],
              },
            },
            id,
          )
        }
        request.onsuccess = () => {
          request.result.close()
          resolve()
        }
      })
      return file.size
    })
    expect(photo).toBeGreaterThan(1000)
    await installed(page)
    const original = row(page, 'Фотография из поездки')
    await expect(page.locator('.list-scroll .note-row')).toHaveCount(1)
    await expect(original).toContainText('Встреча на площади')
    const image = editor(page).locator('img')
    await expect.poll(() => image.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
    await abortUpdate(page)
    await append(page, ' в полдень')
    await expect(action(page, 'Повторить')).toBeVisible()
    const inspect = () =>
      page.evaluate(
        () =>
          new Promise<{ version: number; inline: number; stored: number; grid: string }>(
            (resolve, reject) => {
              const open = indexedDB.open('sloy-notes')
              open.onerror = () => reject(open.error)
              open.onsuccess = () => {
                const db = open.result
                const tx = db.transaction(['docs', 'assets'])
                const raw = tx.objectStore('docs').get('old-photo-note')
                const asset = tx.objectStore('assets').get(['old-photo-note', 'photo'])
                tx.oncomplete = () => {
                  db.close()
                  resolve({
                    version: db.version,
                    inline: raw.result.assets?.photo?.size ?? 0,
                    stored: asset.result?.bytes.byteLength ?? 0,
                    grid: raw.result.paper,
                  })
                }
                tx.onabort = () => reject(tx.error)
              }
            },
          ),
      )
    expect(await inspect()).toEqual({ version: 2, inline: photo, stored: 0, grid: 'grid' })
    await action(page, 'Повторить').click()
    await expect(original).toContainText('в полдень')
    expect(await inspect()).toEqual({ version: 2, inline: 0, stored: photo, grid: 'grid' })
    await page.reload()
    await expect(editor(page)).toContainText('в полдень')
    await expect.poll(() => image.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
    await expect(page.locator('.list-scroll .note-row')).toHaveCount(1)
    expect(errors).toEqual([])
  } finally {
    await profile.close()
  }
})

import { test, expect, action, editor, row, duo, menuItem, create, abortUpdate } from './fixtures'
import type { Page } from '@playwright/test'
type FilePayload = { name: string; mimeType: string; buffer: Buffer }
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { readFile } from 'node:fs/promises'

async function pick(page: Page, command: string, files: FilePayload[]) {
  const choosing = page.waitForEvent('filechooser')
  await menuItem(page, command).click()
  const input = await choosing
  await input.setFiles(files)
}
async function attach(page: Page, files: FilePayload[], command = 'Выбрать файл') {
  await action(page, 'Прикрепить').click()
  await pick(page, command, files)
}
async function sheet(page: Page): Promise<FilePayload> {
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 1000
    canvas.height = 320
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, 1000, 320)
    ctx.fillStyle = '#111111'
    ctx.font = 'bold 64px Arial, sans-serif'
    ctx.fillText('TRAVEL NOTES', 80, 130)
    ctx.fillText('SUMMER 2027', 80, 220)
    return canvas.toDataURL('image/png').split(',')[1]
  })
  return { name: 'page.png', mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') }
}
async function downloadJSON(page: Page) {
  await action(page, 'Поделиться').click()
  const saving = page.waitForEvent('download')
  await menuItem(page, 'Заметка с вложениями').click()
  return JSON.parse(await readFile(await (await saving).path(), 'utf8'))
}
async function importFiles(page: Page, files: FilePayload[]) {
  await action(page.locator('.list'), 'Действия с папкой').click()
  await pick(page, 'Импортировать', files)
}
test('attachment bytes, undo removal, backup and restoration under a new id', async ({ notes: page }) => {
  await create(page, 'Отчёт', 'Данные для сверки')
  const image = await sheet(page)
  await attach(page, [
    image,
    { name: 'утренний.txt', mimeType: 'text/plain', buffer: Buffer.from('Текст') },
  ])
  await expect(editor(page).locator('.media')).toHaveCount(2)
  await expect
    .poll(() =>
      editor(page)
        .locator('img')
        .evaluate(el => (el as HTMLImageElement).naturalWidth),
    )
    .toBe(1000)
  await action(editor(page), 'Действия с вложением').last().click()
  await menuItem(page, 'Удалить вложение').click()
  await action(page.getByRole('dialog'), 'Удалить').click()
  await expect(editor(page).locator('.media')).toHaveCount(1)
  await action(page, 'Отменить ввод').click()
  await expect(editor(page).locator('.media')).toHaveCount(2)
  const copy = await downloadJSON(page)
  expect(copy.entries).toHaveLength(1)
  expect(Object.keys(copy.entries[0].data.assets)).toHaveLength(2)
  expect(Object.values(copy.entries[0].data.assets)).toContain(
    'data:image/png;base64,' + image.buffer.toString('base64'),
  )
  await importFiles(page, [
    { name: 'restore.sloy.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(copy)) },
  ])
  await expect(row(page, 'Отчёт')).toHaveCount(2)
  await page.reload()
  await row(page, 'Отчёт').first().click()
  await expect(editor(page).locator('img')).toBeVisible()
  await expect(editor(page)).toContainText('утренний.txt')
})

test('quick attachment edits remain separate undo steps', async ({ notes: page }) => {
  await create(page, 'Файлы', 'Текст')
  // Reproduce a fast pair of edits even on a slow runner. Only Date is fixed.
  await page.clock.setFixedTime(Date.now())
  await attach(page, [
    { name: '1.txt', mimeType: 'text/plain', buffer: Buffer.from('one') },
    { name: '2.txt', mimeType: 'text/plain', buffer: Buffer.from('two') },
  ])
  const files = editor(page).locator('.media')
  await expect(files).toHaveCount(2)
  await action(editor(page), 'Действия с вложением').last().click()
  await menuItem(page, 'Удалить вложение').click()
  await action(page.getByRole('dialog'), 'Удалить').click()
  await expect(files).toHaveCount(1)
  await action(page, 'Отменить ввод').click()
  await expect(files).toHaveCount(2)
  await action(page, 'Отменить ввод').click()
  await expect(files).toHaveCount(0)
  await expect(editor(page)).toContainText('Текст')
  await action(page, 'Повторить ввод').click()
  await expect(files).toHaveCount(2)
  await action(page, 'Повторить ввод').click()
  await expect(files).toHaveCount(1)
  await expect(files).toContainText('1.txt')
})

test('PDF search reads embedded text, damaged PDF remains downloadable', async ({ notes: page }) => {
  await create(page, 'Печать PDF')
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  pdf.addPage().drawText('Paleontology Briefing', { font, x: 50, y: 110 })
  const buffer = Buffer.from(await pdf.save())
  await attach(page, [{ name: 'report.pdf', mimeType: 'application/pdf', buffer }])
  await expect(editor(page)).toContainText('report.pdf')
  await expect
    .poll(
      async () => {
        const json = await page.evaluate(async () => {
          const request = indexedDB.open('sloy-notes')
          const db = await new Promise<IDBDatabase>(
            resolve => (request.onsuccess = () => resolve(request.result)),
          )
          const req = db.transaction('notes').objectStore('notes').getAll()
          const values = await new Promise<Array<{ keywords: string }>>(
            resolve => (req.onsuccess = () => resolve(req.result)),
          )
          db.close()
          return values.some(v => v.keywords.includes('Paleontology'))
        })
        return json
      },
      { timeout: 12000 },
    )
    .toBe(true)
  await page.getByRole('searchbox').fill('paleontology')
  await expect(row(page, 'Печать PDF')).toHaveCount(1)
  await page.getByRole('searchbox').fill('')
  await attach(page, [
    { name: 'broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('Not a PDF') },
  ])
  await expect(editor(page)).toContainText('broken.pdf')
  const bundle = await downloadJSON(page)
  expect(Object.values(bundle.entries[0].data.assets)).toContain(
    'data:application/pdf;base64,' + buffer.toString('base64'),
  )
})
test('drawing can be undone, saved as a PNG and edited after reloading', async ({ notes: page }) => {
  await create(page, 'На полях')
  await action(page, 'Рисунок').click()
  const modal = page.getByRole('dialog')
  const canvas = modal.locator('.draw-canvas')
  await expect(canvas).toBeVisible()
  await canvas.evaluate(el =>
    Promise.all(
      el
        .closest('dialog')!
        .getAnimations()
        .map(a => a.finished),
    ),
  )
  const rect = (await canvas.boundingBox())!
  await page.mouse.move(rect.x + 50, rect.y + 60)
  await page.mouse.down()
  await page.mouse.move(rect.x + 150, rect.y + 175, { steps: 12 })
  await page.mouse.up()
  await action(modal, 'Отменить штрих').click()
  await expect(action(modal, 'Вернуть штрих')).toBeEnabled()
  await action(modal, 'Вернуть штрих').click()
  await page.keyboard.press('Escape')
  await action(page.getByRole('dialog', { name: 'Закрыть без сохранения?' }), 'Продолжить').click()
  await expect(action(modal, 'Отменить штрих')).toBeEnabled()
  await action(modal, 'Готово').click()
  await expect(editor(page).locator('img')).toBeVisible()
  await expect(modal).toHaveCount(0)
  await page.reload()
  await editor(page).locator('.photo').click()
  await expect(action(modal, 'Отменить штрих')).toBeEnabled()
  await action(modal, 'Отмена').click()
  await expect(modal).toHaveCount(0)
})
test('two images produce a real two-page PDF scan', async ({ notes: page }) => {
  await create(page, 'Копии')
  const file = await sheet(page)
  await attach(page, [file, { ...file, name: 'second.png' }], 'Сканировать документы')
  const modal = page.getByRole('dialog')
  await expect(modal).toContainText('1 из 2')
  await action(modal, 'Следующий лист').click()
  await action(modal, 'Повернуть').click()
  await action(modal, 'Отмена').click()
  await action(page.getByRole('dialog', { name: 'Закрыть без сохранения?' }), 'Продолжить').click()
  await expect(modal).toContainText('2 из 2')
  await action(modal, 'Сохранить скан').click()
  await expect(editor(page)).toContainText('Скан документа.pdf')
  await expect(modal).toHaveCount(0)
  const bundle = await downloadJSON(page)
  const url = Object.values<string>(bundle.entries[0].data.assets)[0]
  const pdf = await PDFDocument.load(Buffer.from(url.split(',')[1], 'base64'))
  expect(pdf.getPageCount()).toBe(2)
  expect(pdf.getPage(1).getSize().height).toBeGreaterThan(pdf.getPage(1).getSize().width)
})
test('OCR is local and works with network disabled', async ({ notes: page, context }) => {
  test.setTimeout(50000)
  const outbound: string[] = []
  page.on('request', r => {
    if (r.url().startsWith('http') && new URL(r.url()).hostname !== '127.0.0.1') outbound.push(r.url())
  })
  await create(page, 'Надпись')
  await attach(page, [await sheet(page)])
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  await context.setOffline(true)
  try {
    await action(editor(page), 'Действия с вложением').click()
    await menuItem(page, 'Распознать текст').click()
    await expect(editor(page).locator('.media-caption')).toContainText('2027', { timeout: 28000 })
    expect(outbound).toEqual([])
  } finally {
    await context.setOffline(false)
  }
})
test('audio record, pause, preview and restore use a synthetic silent stream', async ({ notes: page }) => {
  // No real microphone access. Only the browser's media pipeline is used.
  await page.evaluate(() => {
    const ctx = new AudioContext()
    const source = ctx.createConstantSource()
    source.offset.value = 0
    const dest = ctx.createMediaStreamDestination()
    source.connect(dest)
    source.start()
    // WebKit may discard a MediaDevices wrapper between evaluations. Pin the
    // fake on this test page's navigator so it cannot fall back to a real mic.
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: async () => {
          await ctx.resume()
          return dest.stream
        },
      },
    })
  })
  await create(page, 'Голосовая')
  await action(page, 'Прикрепить').click()
  await menuItem(page, 'Записать аудио').click()
  const modal = page.getByRole('dialog')
  await action(modal, 'Начать запись').click()
  await expect(modal.locator('.record-time')).not.toHaveText('0:00')
  await action(modal, 'Пауза').click()
  await action(modal, 'Продолжить').click()
  await page.keyboard.press('Escape')
  const guard = page.getByRole('dialog', { name: 'Закрыть без сохранения?' })
  await action(guard, 'Продолжить').click()
  await expect(action(modal, 'Продолжить')).toBeVisible()
  await action(modal, 'Закончить запись').click()
  await expect(modal.locator('.audio-review')).toBeVisible()
  await modal.getByLabel('Текст к записи').fill('Кофе с Катей')
  await action(modal, 'Отмена').click()
  await action(guard, 'Продолжить').click()
  await expect(modal.getByLabel('Текст к записи')).toHaveValue('Кофе с Катей')
  await expect(modal.locator('.audio-review')).toBeVisible()
  await abortUpdate(page)
  await action(modal, 'Вставить').click()
  await expect(modal.getByRole('alert')).not.toBeEmpty()
  await expect(modal.locator('.audio-review')).toBeVisible()
  await expect(modal.locator('form')).not.toHaveAttribute('aria-busy')
  await action(modal, 'Вставить').click()
  // The preview behind the form can be visible before IndexedDB commits.
  // The sheet only closes once the transaction has succeeded.
  await expect(modal).toHaveCount(0)
  await expect(editor(page).locator('.voice audio')).toHaveCount(1)
  await expect(editor(page).locator('.voice audio')).toBeVisible()
  await expect(editor(page)).toContainText('Кофе с Катей')
  await page.reload()
  await expect(editor(page).locator('.voice audio')).toBeVisible()
})

test('Markdown and HTML imports keep rich text and block active content', async ({ notes: page }) => {
  const outbound: string[] = []
  page.on('request', r => {
    if (r.url().startsWith('http') && new URL(r.url()).hostname !== '127.0.0.1') outbound.push(r.url())
  })
  await importFiles(page, [
    {
      name: 'List.md',
      mimeType: 'text/markdown',
      buffer: Buffer.from('# Мои задачи\n\n- [ ] Сделать **всё**\n- [x] Проверить план'),
    },
    {
      name: 'Plan.html',
      mimeType: 'text/html',
      buffer: Buffer.from(
        '<h1>Безопасная запись</h1><script>window.bad=1</script><p><b>План</b><img src="https://example.invalid/test.png"><a href="javascript:alert(1)">Данные</a></p>',
      ),
    },
  ])
  await expect(editor(page)).toContainText('Безопасная запись')
  await expect(editor(page).locator('img,a,script')).toHaveCount(0)
  expect(outbound).toEqual([])
  await row(page, 'Мои задачи').click()
  await expect(editor(page).locator('strong')).toHaveText('всё')
  await expect(editor(page).getByRole('checkbox')).toHaveCount(2)
  await expect(editor(page).getByRole('checkbox').last()).toBeChecked()
})

test('a broken attachment rejects the whole backup before any folder or note is written', async ({
  notes: page,
}) => {
  const previous = page.locator('.list .note-row')
  const count = await previous.count()
  const time = Date.now()
  const entry = {
    id: 'memo-a',
    title: 'Неделимая копия',
    created: time,
    updated: time,
    pinned: false,
    deleted: null,
    folder: 'restore-box',
    data: {
      doc: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Неделимая копия' }] }],
      },
      assets: {},
    },
  }
  const broken = {
    ...entry,
    id: 'memo-b',
    data: {
      doc: {
        type: 'doc',
        content: [{ type: 'media', attrs: { id: 'missing', name: 'lost.jpg', kind: 'image' } }],
      },
      assets: {},
    },
  }
  const bundle = {
    format: 'sloy-notes/1',
    folders: [{ id: 'restore-box', name: 'Сломанная папка', rule: null, parent: null, order: 0 }],
    entries: [entry, broken],
  }
  await importFiles(page, [
    {
      name: 'damaged.sloy.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(bundle)),
    },
  ])
  await expect(page.locator('.sl-toast')).toContainText('Повреждённое вложение')
  await expect(previous).toHaveCount(count)
  await page.reload()
  await expect(previous).toHaveCount(count)
  await expect(page.getByText('Сломанная папка')).toHaveCount(0)
  await expect(row(page, 'Неделимая копия')).toHaveCount(0)
})
test('scan text adds editable OCR output directly without retaining the camera file', async ({
  notes: page,
}) => {
  test.setTimeout(40000)
  await create(page, 'Скан текста', 'Содержание')
  await attach(page, [await sheet(page)], 'Сканировать текст')
  await expect(editor(page)).toContainText('2027', { timeout: 22000 })
  await expect(editor(page).locator('figure')).toHaveCount(0)
  await expect(row(page, 'Скан текста')).toContainText('2027')
  await page.reload()
  await expect(editor(page)).toContainText('2027')
})

test.describe('Duo tool surfaces', () => {
  test.use(duo)
  test('the same drawing, paper and pen follow the toolbar through a fold, rotation and save', async ({
    notes: page,
  }) => {
    await row(page, 'Доломитовые Альпы').tap()
    await action(page, 'Рисунок').tap()
    const modal = page.getByRole('dialog', { name: 'Рисунок' })
    const canvas = modal.locator('.draw-canvas')
    await expect(canvas).toBeVisible()
    await modal.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)))
    const element = await canvas.elementHandle()
    const bar = modal.getByRole('toolbar')
    const cancel = action(bar, 'Отмена'),
      done = action(bar, 'Готово')
    await expect(bar).toHaveAttribute('aria-orientation', 'vertical')
    const x = (await cancel.boundingBox())!,
      check = (await done.boundingBox())!
    expect(x.x).toBeGreaterThan(318)
    expect(check.x).toBe(x.x)
    expect(check.y - x.y).toBeGreaterThanOrEqual(44)
    const paper = (await canvas.boundingBox())!
    expect(paper.height).toBeGreaterThan(paper.width)
    await action(modal, 'Синий').tap()
    await canvas.tap()
    await expect(action(bar, 'Отменить штрих')).toBeEnabled()
    const signature = async () =>
      canvas.evaluate((el: HTMLCanvasElement) => {
        // A blue mark near the center remains at the same position on the paper.
        const bytes = el.getContext('2d')!.getImageData(el.width / 2 - 12, el.height / 2 - 12, 24, 24).data
        let blue = 0
        for (let i = 0; i < bytes.length; i += 4) if (bytes[i + 2] - bytes[i] > 80) blue++
        return [el.width, el.height, blue]
      })
    const initial = await signature()
    expect(initial[2]).toBeGreaterThan(0)
    for (const [width, height, axis] of [
      [594, 466, 'vertical'],
      [867, 669, 'vertical'],
      [669, 867, 'horizontal'],
    ] as const) {
      await page.setViewportSize({ width, height })
      await expect(bar).toHaveAttribute('aria-orientation', axis)
      await expect(action(modal, 'Синий')).toHaveAttribute('aria-pressed', 'true')
      expect(await element!.evaluate(el => el.isConnected)).toBe(true)
      expect(await signature()).toEqual(initial)
      expect(
        await modal
          .locator('.sl-tool-layout,.sl-tool-body,.draw-tools,.draw-colors,.sl-toolbar')
          .evaluateAll(els =>
            els
              .filter(el => el.scrollWidth - el.clientWidth > 1 || el.scrollHeight - el.clientHeight > 1)
              .map(el => el.className),
          ),
      ).toEqual([])
    }
    expect((await done.boundingBox())!.x).toBeGreaterThan(590)
    expect((await cancel.boundingBox())!.x).toBeLessThan(24)
    // Force an in-flight encoder and try to dismiss the surface before a write.
    await canvas.evaluate((el: HTMLCanvasElement) => {
      const encode = el.toBlob.bind(el)
      el.toBlob = (...args) => {
        el.addEventListener('allow-export', () => encode(...args), { once: true })
      }
    })
    await done.click()
    await expect(modal).toHaveAttribute('aria-busy', 'true')
    await page.keyboard.press('Escape')
    await expect(page.locator('dialog[open]')).toHaveCount(1)
    await expect(modal.getByRole('status')).toContainText('Сохранение рисунка')
    await canvas.dispatchEvent('allow-export')
    await expect(modal).toHaveCount(0)
    await page.setViewportSize({ width: 867, height: 669 })
    await page.reload()
    const drawing = editor(page).locator('[data-kind=drawing] .photo')
    await expect(drawing).toHaveCount(1)
    await drawing.tap()
    await expect(canvas).toBeVisible()
    expect(await signature()).toEqual(initial)
    await action(bar, 'Отмена').tap()
    await expect(modal).toHaveCount(0)
  })
  test('current page and filters survive a scan rotation and a discard is explicit', async ({
    notes: page,
  }) => {
    await row(page, 'Список покупок').tap()
    const photo = await sheet(page)
    await attach(page, [photo, { ...photo, name: 'two.png' }], 'Сканировать документы')
    const modal = page.getByRole('dialog', { name: 'Сканирование' })
    const bar = modal.getByRole('toolbar')
    await expect(bar).toHaveAttribute('aria-orientation', 'vertical')
    await action(modal, 'Следующий лист').tap()
    await modal.getByLabel('Фильтр').selectOption('gray')
    await action(bar, 'Повернуть').tap()
    await expect
      .poll(() => modal.locator('canvas').evaluate((el: HTMLCanvasElement) => el.height > el.width))
      .toBe(true)
    await page.setViewportSize({ width: 669, height: 867 })
    await expect(bar).toHaveAttribute('aria-orientation', 'horizontal')
    await expect(modal.locator('.page-number')).toHaveText('2 из 2')
    await expect(modal.getByLabel('Фильтр')).toHaveValue('gray')
    await page.setViewportSize({ width: 867, height: 669 })
    await expect(bar).toHaveAttribute('aria-orientation', 'vertical')
    await expect(modal.locator('.page-number')).toHaveText('2 из 2')
    await expect(action(bar, 'Сохранить скан')).toBeVisible()
    await action(bar, 'Отмена').tap()
    await action(page.getByRole('dialog', { name: 'Закрыть без сохранения?' }), 'Не сохранять').tap()
    await expect(modal).toHaveCount(0)
    await expect(editor(page).locator('[data-kind=scan]')).toHaveCount(0)
  })
})

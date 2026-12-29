import { test, expect, action, duo } from './ui-fixtures'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import type { DocumentBlock, EditorCommand, Scene } from '@sloy/ui'
type UI = typeof import('@sloy/ui')

test.use({ ...duo, reducedMotion: 'reduce' })
test.beforeEach(async ({ page }) => {
  await page.route('**/runtime/**', route => {
    const file = new URL(route.request().url()).pathname.slice('/runtime/'.length)
    if (!file)
      return route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><html lang=ru data-sl-theme=hig><meta charset=utf-8><meta name=viewport content="width=device-width, initial-scale=1"><link rel=stylesheet href=base.css><link rel=stylesheet href=themes.css><main></main>',
      })
    if (!/^[a-z-]+\.(?:js|css)$/.test(file)) return route.abort()
    return route.fulfill({ path: join('packages/sloy/lib', file) })
  })
  await page.goto('./runtime/')
})
test('the page toolbar follows focus into an overlay editor and releases it on dismissal', async ({
  page,
}) => {
  const events = await page.evaluate(async entry => {
    const ui: UI = await import(entry)
    const main = document.querySelector('main')!
    const events: string[] = []
    const host = ui.createScene<string>(main, () => events.push('fallback'), {
      editor(root) {
        const edit = document.createElement('textarea')
        root.append(edit)
        return {
          update: view => {
            edit.value = view.label
          },
          command: c => events.push(edit.value + '-' + c),
          dispose: () => events.push(edit.value + '-release'),
        }
      },
    })
    const draft = {
      kind: 'documentEditor' as const,
      collection: 'd',
      blocks: [],
      label: 'draft',
      on: 'input',
    }
    const page: Scene<string> = {
      kind: 'page',
      title: '',
      body: draft,
      toolbar: [{ label: 'Undo', on: 'undo', editorCommand: 'undo', placement: 'primary', symbol: '↶' }],
    }
    host.update({ ...page, overlay: { ...draft, label: 'preview' } })
    const editors = main.querySelectorAll('textarea')
    const undo = main.querySelector<HTMLButtonElement>('.sl-toolbar button')!
    editors[1].focus()
    undo.focus()
    undo.click()
    editors[0].focus()
    undo.click()
    editors[1].focus()
    host.update(page)
    undo.click()
    host.dispose()
    return events
  }, './index.js')
  expect(events).toEqual(['preview-undo', 'draft-undo', 'preview-release', 'draft-undo', 'draft-release'])
})

async function setup(page: Page, commands: EditorCommand[] = ['format', 'checklist', 'undo', 'redo']) {
  return page.evaluateHandle(
    async ({ entry, commands }) => {
      const ui: UI = await import(entry)
      const main = document.querySelector('main')!
      const blocks: DocumentBlock[] = [
        { id: 'a', style: 'title', text: 'Тест' },
        { id: 'b', style: 'paragraph', text: 'Идея' },
      ]
      const changes: { at: number; remove: string[]; insert: DocumentBlock[] }[] = []
      const files = new Map<string, Blob>()
      const host = ui.createScene<string>(
        main,
        event => {
          if (!('input' in event)) throw Error('Unexpected fallback')
          const data = JSON.parse(event.input[1])
          changes.push(data)
          blocks.splice(data.at, data.remove.length, ...data.insert)
        },
        {
          editor: ui.documentEditor({
            file: async (_, id) => files.get(id),
            submit: (batch, send) => {
              for (const op of batch) files.set(op.id, op.data)
              send()
            },
          }),
        },
      )
      const frame: Scene<string> = {
        kind: 'page',
        title: '',
        body: {
          kind: 'documentEditor',
          label: 'Заметка',
          collection: 'd',
          on: 'edit',
          blocks: blocks.slice(),
        },
        toolbar: commands.map((editorCommand, i) => ({
          on: 'fallback',
          placement: i === 0 ? 'navigation' : 'bottom',
          label: editorCommand,
          symbol: editorCommand.slice(0, 2),
          editorCommand,
        })),
      }
      host.update(frame)
      return { host, frame, blocks, changes, files }
    },
    { entry: './index.js', commands },
  )
}
const editor = (p: Page) => p.getByRole('textbox', { name: 'Заметка', exact: true })
const rows = (p: Page) => editor(p).locator('.sl-block')
async function select(page: Page, i: number, start: number, end = start) {
  await rows(page)
    .nth(i)
    .evaluate(
      (row, [start, end]) => {
        const target = row.querySelector('[data-text]')!
        const text = target.firstChild!
        const r = document.createRange()
        r.setStart(text, start)
        r.setEnd(text, end)
        const s = getSelection()!
        row.closest<HTMLElement>('.sl-document')!.focus()
        s.removeAllRanges()
        s.addRange(r)
      },
      [start, end],
    )
}

test('native text, Enter, Backspace, a checked row and local history send only changed blocks', async ({
  page,
}) => {
  const model = await setup(page)
  const title = await rows(page).first().elementHandle()
  await select(page, 1, 4)
  await page.keyboard.insertText(' 💡')
  await expect(rows(page).nth(1)).toHaveText('Идея 💡')
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('Пункт')
  await expect(rows(page)).toHaveCount(3)
  await expect(rows(page).last()).toHaveText('Пункт')
  await action(page, 'checklist').click()
  const checkbox = page.getByRole('checkbox', { name: 'Пункт' })
  await expect(checkbox).not.toBeChecked()
  await checkbox.click()
  await expect(checkbox).toBeChecked()
  await action(page, 'undo').click()
  await expect(checkbox).not.toBeChecked()
  await action(page, 'redo').click()
  await expect(checkbox).toBeChecked()
  await select(page, 2, 0)
  await page.keyboard.press('Backspace')
  await expect(checkbox).toHaveCount(0)
  await page.keyboard.press('Backspace')
  await expect(rows(page)).toHaveCount(2)
  await expect(rows(page).last()).toHaveText('Идея 💡Пункт')
  expect(await title!.evaluate(node => node.isConnected)).toBe(true)
  expect(
    await model.evaluate(({ changes }) => changes.every(c => c.remove.length <= 2 && c.insert.length <= 2)),
  ).toBe(true)
  expect(await model.evaluate(({ blocks }) => blocks.map(b => b.text))).toEqual(['Тест', 'Идея 💡Пункт'])
})

test('formatting preserves a real DOM selection, including nested marks and a side change', async ({
  page,
}) => {
  const model = await setup(page)
  await select(page, 1, 0, 4)
  await action(page, 'format').click()
  await page.getByRole('menuitemcheckbox', { name: 'Жирный' }).click()
  const run = editor(page).locator('[data-marks~=bold]')
  await expect(run).toHaveText('Идея')
  expect(await page.evaluate(() => getSelection()?.toString())).toBe('Идея')
  await page.keyboard.press('Meta+i')
  await expect(run).toHaveAttribute('data-marks', /italic/)
  await model.evaluate(({ host }) => host.swapSide())
  await page.setViewportSize({ width: 469, height: 668 })
  await expect(editor(page)).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.insertText('!')
  await expect(rows(page).last()).toHaveText('Идея!')
  expect(await model.evaluate(({ blocks }) => blocks[1].text)).toBe('Идея!')
})

test('composition stays native and a multiline paste treats markup as text', async ({ page }) => {
  const model = await setup(page)
  await select(page, 1, 4)
  await editor(page).evaluate(el => {
    const text = el.querySelectorAll('[data-text]')[1].firstChild!
    el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    text.nodeValue = 'Идея世'
    el.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true }))
  })
  expect(await model.evaluate(({ changes }) => changes)).toHaveLength(0)
  await editor(page).evaluate(el => {
    const text = el.querySelectorAll('[data-text]')[1].firstChild!
    text.nodeValue = 'Идея世界'
    getSelection()!.collapse(text, 6)
    el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
  })
  expect(await model.evaluate(({ changes }) => changes)).toHaveLength(1)
  await select(page, 1, 6)
  await editor(page).evaluate(el => {
    const data = new DataTransfer()
    data.setData('text/plain', '\n<a href="untrusted">Ссылка</a>\nДобро')
    const event = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'clipboardData', { value: data })
    el.dispatchEvent(event)
  })
  await expect(rows(page)).toHaveCount(4)
  await expect(editor(page).locator('a')).toHaveCount(0)
  await expect(rows(page).nth(2)).toHaveText('<a href="untrusted">Ссылка</a>')
  await expect(rows(page).last()).toHaveText('Добро')
  await action(page, 'undo').click()
  await expect(rows(page).last()).toHaveText('Идея世界')
})
test('table, attachment and sketch are typed blocks and file bytes stay out of event JSON', async ({
  page,
}) => {
  const model = await setup(page, ['attach', 'table', 'draw'])
  await select(page, 1, 4)
  await action(page, 'table').click()
  const cell = page.getByRole('textbox', { name: 'Строка 1, столбец 1' })
  await cell.fill('12.00')
  await expect(cell).toHaveValue('12.00')
  await action(page, 'Изменить таблицу').click()
  await page.getByRole('menuitem', { name: 'Добавить строку' }).click()
  await expect(page.getByRole('row')).toHaveCount(3)
  await action(page, 'attach').click()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('menuitem', { name: 'Выбрать файл' }).click()
  await (
    await chooser
  ).setFiles({ name: 'Смета.txt', mimeType: 'text/plain', buffer: Buffer.from('hidden-body') })
  await expect(action(page, 'Смета.txt')).toBeVisible()
  await action(page, 'draw').click()
  const canvas = page.locator('canvas')
  const box = (await canvas.boundingBox())!
  await page.mouse.move(box.x + 20, box.y + 20)
  await page.mouse.down()
  await page.mouse.move(box.x + 90, box.y + 43, { steps: 6 })
  await page.mouse.up()
  await action(page, 'Вставить').click()
  await expect(editor(page).locator('img')).toHaveCount(1)
  expect(await model.evaluate(({ files }) => files.size)).toBe(2)
  expect(await model.evaluate(({ changes }) => JSON.stringify(changes))).not.toContain('hidden-body')
  expect(await model.evaluate(({ blocks }) => blocks.find(b => b.style === 'table')?.cells?.[0][0])).toBe(
    '12.00',
  )
  await model.evaluate(({ host }) => host.dispose())
  await expect(editor(page)).toHaveCount(0)
})

test('long documents keep the caret and native copy across unmounted paragraphs', async ({ page }) => {
  const model = await setup(page, ['find', 'undo', 'redo', 'bold'])
  await model.evaluate(({ blocks, host, frame }) => {
    blocks.splice(
      0,
      blocks.length,
      ...Array.from({ length: 1000 }, (_, i) => ({
        id: 'p' + i,
        style: 'paragraph' as const,
        text: 'Абзац ' + i,
      })),
    )
    if (frame.kind !== 'page' || frame.body.kind !== 'documentEditor') throw Error('Wrong fixture')
    host.update({ ...frame, body: { ...frame.body, blocks: blocks.slice() } })
  })
  const doc = editor(page)
  const scroll = page.locator('.sl-page-scroll')
  await expect(doc).toContainText('Абзац 999')
  expect(await doc.locator('.sl-block-page').count()).toBeLessThan(10)
  const first = await doc.locator('[data-block=p0]').elementHandle()
  await expect(doc).not.toContainText('Абзац 500')
  const ends = await doc.evaluate(el => {
    el.focus()
    const r = document.createRange()
    r.selectNodeContents(el)
    getSelection()!.removeAllRanges()
    getSelection()!.addRange(r)
    const clipboardData = new DataTransfer()
    el.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData }))
    const lines = clipboardData.getData('text/plain').split('\n')
    return [lines.length, lines[0], lines[500], lines.at(-1)]
  })
  expect(ends).toEqual([1000, 'Абзац 0', 'Абзац 500', 'Абзац 999'])
  await action(page, 'find').click()
  await page.getByRole('searchbox', { name: 'Искать в документе' }).fill('Абзац 500')
  await action(page, 'Перейти').click()
  const middle = doc.locator('[data-block=p500] [data-text]')
  await expect(middle).toBeInViewport()
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('Абзац 500')
  await page.keyboard.insertText('Анна')
  await expect(middle).toHaveText('Анна')
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('Проверка')
  expect(await first.evaluate(el => el.isConnected)).toBe(true)
  await expect(doc.getByText('Проверка', { exact: true })).toBeInViewport()
  const cursor = await doc.getByText('Проверка', { exact: true }).elementHandle()
  await scroll.evaluate(el => {
    el.scrollTop = el.scrollHeight
  })
  await expect(doc.locator('[data-block=p995]')).toBeInViewport()
  expect(await cursor.evaluate(el => el.isConnected && el.contains(getSelection()!.focusNode))).toBe(true)
  await scroll.evaluate(el => {
    el.scrollTop = 0
  })
  await expect(doc.locator('[data-block=p4]')).toBeInViewport()
  await expect(doc.locator('[data-block=p995]')).toHaveCount(0)
  expect(await rows(page).count()).toBeLessThan(128)
  await action(page, 'undo').click()
  await action(page, 'undo').click()
  await expect(middle).toBeInViewport()
  await action(page, 'redo').click()
  await action(page, 'redo').click()
  await expect(doc.getByText('Проверка', { exact: true })).toBeInViewport()
  expect(await model.evaluate(({ blocks }) => blocks.slice(500, 503).map(b => b.text))).toEqual([
    'Анна',
    'Проверка',
    'Абзац 501',
  ])
  await model.evaluate(({ host }) => host.dispose())
})

test('overlay editors window long documents against their own scrollport', async ({ page }) => {
  const model = await setup(page, [])
  await model.evaluate(({ host, frame }) => {
    if (frame.kind !== 'page' || frame.body.kind !== 'documentEditor') throw Error('Unexpected test page')
    const blocks = Array.from({ length: 1000 }, (_, i) => ({
      id: 'p' + i,
      style: 'paragraph' as const,
      text: 'Строка ' + i,
    }))
    host.update({ ...frame, body: { kind: 'text', text: 'Список' }, overlay: { ...frame.body, blocks } })
  })
  const layer = page.locator('.sl-page-overlay')
  await expect(editor(page).locator('[data-block=p4]')).toBeInViewport()
  expect(await rows(page).count()).toBeLessThan(128)
  await layer.evaluate(el => (el.scrollTop = el.scrollHeight))
  await expect(editor(page).locator('[data-block=p995]')).toBeInViewport()
  await expect(editor(page).locator('[data-block=p4]')).toHaveCount(0)
  expect(await rows(page).count()).toBeLessThan(128)
  await expect(page.locator('.sl-page-scroll')).toHaveJSProperty('scrollTop', 0)
  await model.evaluate(({ host }) => host.dispose())
})

test('repeated paragraph breaks split a live page and join again without rebuilding distant rows', async ({
  page,
}) => {
  const model = await setup(page, ['undo', 'redo'])
  await model.evaluate(({ blocks, host, frame }) => {
    blocks.splice(
      0,
      blocks.length,
      ...Array.from({ length: 10000 }, (_, i) => ({
        id: 'p' + i,
        style: 'paragraph' as const,
        text: 'Строка ' + i,
      })),
    )
    if (frame.kind !== 'page' || frame.body.kind !== 'documentEditor') throw Error('Wrong fixture')
    host.update({ ...frame, body: { ...frame.body, blocks: blocks.slice() } })
  })
  const doc = editor(page)
  const first = await doc.locator('[data-block=p0]').elementHandle()
  await doc.locator('[data-block=p9999] [data-text]').evaluate(el => {
    const root = el.closest<HTMLElement>('.sl-document')!
    root.focus({ preventScroll: true })
    const text = el.firstChild as Text
    getSelection()!.collapse(text, text.length)
    for (let i = 0; i < 52; i++) {
      root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    }
  })
  await page.keyboard.insertText('Последняя строка')
  await expect(doc.getByText('Последняя строка', { exact: true })).toBeInViewport()
  expect(await model.evaluate(m => m.blocks.length)).toBe(10052)
  expect(await doc.locator('.sl-block-page').count()).toBeLessThan(12)
  expect(await rows(page).count()).toBeLessThan(128)
  const copy = await doc.evaluate(el => {
    const range = document.createRange()
    range.selectNodeContents(el)
    getSelection()!.removeAllRanges()
    getSelection()!.addRange(range)
    const clipboardData = new DataTransfer()
    el.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData }))
    const lines = clipboardData.getData('text/plain').split('\n')
    return [lines.length, lines[0], lines[5020], lines[9999], lines.at(-1)]
  })
  expect(copy).toEqual([10052, 'Строка 0', 'Строка 5020', 'Строка 9999', 'Последняя строка'])
  await doc.evaluate(el => {
    for (let i = 0; i < 53; i++) {
      el.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'z',
          code: 'KeyZ',
          metaKey: true,
          bubbles: true,
          cancelable: true,
        }),
      )
    }
  })
  await expect(doc.locator('[data-block=p9999]')).toBeInViewport()
  expect(await model.evaluate(m => m.blocks.length)).toBe(10000)
  expect(await first.evaluate(el => el.isConnected)).toBe(true)
  await model.evaluate(({ host }) => host.dispose())
})

test('block payloads repair orphan UTF-16 units without interpreting literal escapes', async ({ page }) => {
  const model = await setup(page)
  await select(page, 1, 4)
  await editor(page).evaluate(el => {
    const text = el.querySelectorAll('[data-text]')[1].firstChild!
    text.nodeValue = 'Идея\ud800 🌱 \\udc00'
    getSelection()!.collapse(text, text.nodeValue.length)
    el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }))
  })
  expect(await model.evaluate(({ changes }) => changes.at(-1))).toMatchObject({
    at: 1,
    remove: ['b'],
    insert: [{ id: 'b', text: 'Идея� 🌱 \\udc00' }],
  })
})

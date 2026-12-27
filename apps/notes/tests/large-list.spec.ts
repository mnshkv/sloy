import { test, expect, duo, view, editor, action, menuItem, gesture } from './fixtures'

test.use({ ...duo, reducedMotion: 'reduce' })

test('long sections support jumping, swiping, searching, selecting all and reopening the last note', async ({
  notes: page,
}) => {
  // The fixture owns a fresh origin and its own IndexedDB database.
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open('sloy-notes')
      open.onsuccess = () => resolve(open.result)
      open.onerror = () => reject(open.error)
    })
    const bytes = await (await fetch('./icon-192.png')).arrayBuffer()
    const tx = db.transaction(['notes', 'docs', 'assets'], 'readwrite')
    const now = new Date().setHours(12, 0, 0, 0)
    for (let i = 0; i < 1000; i++) {
      const id = 'test-' + i,
        title = 'Перевал ' + i
      const text = i % 100 === 0 ? 'Родник' : 'Тропа'
      const preview = i % 10 === 0 || i === 999 ? 'icon' : null
      if (preview) tx.objectStore('assets').put({ mime: 'image/png', bytes }, [id, preview])
      tx.objectStore('notes').put(
        {
          id,
          title,
          folder: 'inbox',
          text,
          keywords: '',
          locked: false,
          revision: 1,
          pinned: false,
          deleted: null,
          created: now - i,
          updated: now - i,
          kinds: [],
          todos: 0,
          pending: 0,
          preview,
        },
        id,
      )
      tx.objectStore('docs').put(
        {
          files: preview ? [preview] : [],
          doc: {
            type: 'doc',
            content: [
              { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: title }] },
              { type: 'paragraph', content: [{ type: 'text', text }] },
            ],
          },
        },
        id,
      )
    }
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error)
    })
    db.close()
  })
  await page.reload()
  await expect(view(page)).toHaveClass(/ready/)
  const search = page.getByRole('searchbox', { name: 'Поиск заметок' })
  await search.fill('Перевал')
  const list = page.locator('.list-scroll')
  const note = (i: number) => list.locator('[data-note="test-' + i + '"]')
  await expect(note(0)).toBeVisible()
  expect(await list.locator('.note-row').count()).toBeLessThan(30)
  await expect(list.locator('.inline-count')).toHaveText('1000 заметок')
  await note(0).focus()
  await page.keyboard.press('End')
  await expect(note(999)).toBeFocused()
  await expect(note(999)).toBeInViewport()
  await page.keyboard.press('ArrowUp')
  await expect(note(998)).toBeFocused()
  await page.keyboard.press('Home')
  await expect(note(0)).toBeFocused()
  await search.focus()
  const thumb = note(0).locator('img.thumb')
  await expect(thumb).toHaveAttribute('src', /^blob:/)
  const revoked = await thumb.evaluateHandle((img: HTMLImageElement) => {
    const original = URL.revokeObjectURL
    const first = img.src
    const state = { count: 0 }
    URL.revokeObjectURL = url => {
      if (url === first) state.count++
      original.call(URL, url)
    }
    return state
  })
  await list.evaluate(el => {
    el.scrollTop = el.scrollHeight
  })
  await expect(note(999)).toBeInViewport()
  await expect(note(999).locator('img.thumb')).toHaveAttribute('src', /^blob:/)
  expect(await revoked.evaluate(state => state.count)).toBe(1)
  await gesture(note(999), -157, 1, 'touchend', 200)
  await expect(list.locator('.move-action')).toBeVisible()
  await note(999).click({ position: { x: 210, y: 30 } })
  await expect(view(page)).toHaveAttribute('data-screen', 'list')
  const position = await list.evaluate(el => el.scrollTop)
  await note(999).click()
  await expect(editor(page)).toContainText('Перевал 999')
  await action(page.locator('.writer'), 'Назад к заметкам').click()
  await expect(note(999)).toBeInViewport()
  expect(await list.evaluate(el => el.scrollTop)).toBeCloseTo(position, 0)
  await search.fill('Перевал Родник')
  await expect(list.locator('.note-row')).toHaveCount(10)
  await expect(note(0)).toBeInViewport()
  await expect.poll(() => thumb.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
  expect(await revoked.evaluate(state => state.count)).toBe(1)
  await search.fill('Перевал')
  await action(page.locator('.list'), 'Действия с папкой').click()
  await menuItem(page, 'Выбрать заметки').click()
  await action(page.locator('.list'), 'Выбрать все').click()
  await expect(page.locator('.list-head h1')).toHaveText('Выбрано: 1000')
  await list.evaluate(el => {
    el.scrollTop = el.scrollHeight
  })
  await expect(note(999)).toHaveClass(/chosen-row/)
  await note(999).click()
  await expect(page.locator('.list-head h1')).toHaveText('Выбрано: 999')
  await expect(note(999)).toBeInViewport()
  await action(page.locator('.list'), 'Готово').click()
  await page.setViewportSize({ width: 867, height: 669 })
  await expect(view(page)).toHaveAttribute('data-layout', 'split')
  await list.evaluate(el => {
    el.scrollTop = el.scrollHeight
  })
  await expect(note(999)).toBeInViewport()
  await note(999).click()
  await expect(editor(page)).toContainText('Перевал 999')
})

import { test, expect, action, view, installed, create, row, editor } from './fixtures'
test('browser, deep link, home screen shortcut and fullscreen only show the installer', async ({
  page,
}) => {
  const executed: string[] = []
  await page.addInitScript(() => {
    const match = window.matchMedia.bind(window)
    window.matchMedia = q => (q.includes('display-mode: fullscreen') ? match('all') : match(q))
    localStorage.setItem('standalone', 'true')
  })
  page.on('request', r => {
    if (/main-[\w-]+\.js/.test(r.url()) && r.resourceType() === 'script') executed.push(r.url())
  })
  await page.goto('./?note=demo-alps&new&standalone=true#editor')
  await expect(page.getByRole('heading', { name: 'Заметки' })).toBeVisible()
  await expect(page.locator('.list,.writer,.note-content')).toHaveCount(0)
  expect(await page.evaluate(() => indexedDB.databases().then(d => d.map(x => x.name)))).not.toContain(
    'sloy-notes',
  )
  expect(executed).toEqual([])
  await action(page, 'iPhone и iPad').click()
  await expect(page.locator('.install-steps')).toContainText('Поделиться')
  await action(page, 'Mac').click()
  await expect(page.locator('.install-steps')).toContainText('Dock')
  await action(page, 'Chrome и Edge').click()
  await expect(page.locator('.install-steps')).toContainText('Установить приложение')
})
test('standalone display mode mounts without Apple-only properties', async ({ page }) => {
  await page.addInitScript(() => {
    const match = window.matchMedia.bind(window)
    window.matchMedia = q => (q.includes('display-mode: standalone') ? match('all') : match(q))
  })
  await page.goto('./')
  await expect(view(page)).toHaveClass(/ready/)
  await expect(row(page, 'Доломитовые Альпы')).toBeVisible()
  await expect(editor(page)).toContainText('Северная Италия')
})
test('standalone offline restart keeps edits, wasm and bundled images', async ({ page, context }) => {
  await installed(page)
  await create(page, 'Заметка без сети', 'При перезагрузке текст сохраняется')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  await context.setOffline(true)
  try {
    await page.reload({ waitUntil: 'domcontentloaded' })
    await expect(view(page)).toHaveClass(/ready/)
    await expect(editor(page)).toContainText('При перезагрузке текст сохраняется')
    await row(page, 'Доломитовые Альпы').click()
    await expect
      .poll(() =>
        page
          .locator('.note-content img')
          .first()
          .evaluate(el => (el as HTMLImageElement).naturalWidth),
      )
      .toBeGreaterThan(0)
    await expect
      .poll(() => page.evaluate(async () => !!(await caches.match(new URL('notes.wasm', location.href)))))
      .toBeTruthy()
    await page.goto('./?quick=1')
    await expect(editor(page)).toBeFocused()
    expect(new URL(page.url()).search).toBe('')
  } finally {
    await context.setOffline(false)
  }
})
test('real release has a relative scope, installable icons, and Wasm MIME', async ({ request }) => {
  const manifest = await (await request.get('./manifest.webmanifest')).json()
  expect(manifest).toMatchObject({ display: 'standalone', scope: './', start_url: './' })
  for (const icon of manifest.icons) expect((await request.get(icon.src)).ok()).toBe(true)
  const wasm = await request.get('./notes.wasm')
  expect(wasm.headers()['content-type']).toBe('application/wasm')
  expect((await wasm.body()).subarray(0, 4)).toEqual(Buffer.from([0, 97, 115, 109]))
  expect((await request.post('./index.html', { data: 'not stored' })).status()).toBe(405)
  expect((await request.get('./Cargo.toml')).status()).toBe(404)
})

test.describe('installed startup', () => {
  test.use({ serviceWorkers: 'block' })
  test('requests Wasm once while the editor module is still in flight', async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }))
    let resume!: () => void
    const wait = new Promise<void>(resolve => {
      resume = resolve
    })
    let editorWaiting = false
    let requests = 0
    await page.route('**/assets/main-*.js', async route => {
      editorWaiting = true
      await wait
      await route.continue()
    })
    page.on('request', request => {
      if (new URL(request.url()).pathname.endsWith('/notes.wasm')) requests++
    })
    try {
      await page.goto('./', { waitUntil: 'commit' })
      await expect.poll(() => [editorWaiting, requests]).toEqual([true, 1])
      await expect(page.locator('.note-content')).toHaveCount(0)
    } finally {
      resume()
    }
    await expect(view(page)).toHaveClass(/ready/)
    await expect(row(page, 'Доломитовые Альпы')).toBeVisible()
    expect(requests).toBe(1)
  })
})

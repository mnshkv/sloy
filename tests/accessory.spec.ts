import { expect, test, phone, openRuntime, action } from './ui-fixtures'
import type { Page } from '@playwright/test'
import type { AccessoryBar, ActionItem, Scene, Sheet, UiEvent, View } from '@sloy/ui'

const size = { width: 402, height: 874 }
test.use({ ...phone, viewport: size, screen: size, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)
test.beforeEach(async ({ page }) => {
  await page.addStyleTag({ url: './themes.css' })
})
const cmd = (id: string, on = id): ActionItem<string> => ({ id, on, label: id })
const fields: View<string> = {
  kind: 'column',
  children: [
    { kind: 'field', label: 'Name', value: 'Ada', on: 'name' },
    { kind: 'formField', label: 'Code', value: '123', on: 'code', readOnly: true },
    { kind: 'formField', label: 'Hidden', value: '', on: 'off', disabled: true },
    { kind: 'formField', label: 'City', value: 'Lima', on: 'city' },
    { kind: 'textEditor', label: 'Notes', value: '', on: 'note' },
  ],
}
const form: AccessoryBar<string> = {
  style: 'form',
  title: 'Profile',
  previous: 'Previous',
  next: 'Next',
  items: [cmd('Done')],
}
const find: AccessoryBar<string> = {
  style: 'find',
  search: { label: 'Find', value: 'hello', on: 'find' },
  status: '3 of 6',
  items: [cmd('Previous'), cmd('Next'), cmd('Done')],
  options: ['Scope', [{ ...cmd('Words'), selected: true }, cmd('All')]],
}
const bar = (config: AccessoryBar<string>): View<string> => ({ kind: 'accessoryBar', ...config })
type Content = Exclude<Scene<string>, { kind: 'themed' }>
const base = (
  bottomBar?: View<string>,
  keyboardBar?: View<string>,
): Extract<Content, { kind: 'page' }> => ({
  kind: 'page',
  title: 'Contact',
  body: fields,
  bottomBar,
  keyboardBar,
})
async function start(page: Page, scene: Content) {
  return page.evaluateHandle(
    async ({ scene, entry }) => {
      const { createScene }: typeof import('@sloy/ui') = await import(entry)
      const events: UiEvent<string>[] = []
      const host = createScene<string>(document.querySelector('main')!, e => events.push(e), {
        externalBack: true,
      })
      function render(s: Content, name: 'hig' | 'material3' = 'hig') {
        host.update({ kind: 'themed', theme: { name }, base: s })
      }
      render(scene)
      return { render, events, host }
    },
    { scene, entry: './index.js' },
  )
}

test('form navigation skips read-only and disabled fields and keeps the editor in its own scrollport', async ({
  page,
}) => {
  const h = await start(page, base(undefined, bar(form)))
  const dock = page.locator('.sl-keyboard-panel')
  await expect(dock).toBeHidden()
  const input = (label: string) => page.getByRole('textbox', { name: label, exact: true })
  await input('Name').focus()
  await expect(dock).toBeVisible()
  await expect(action(dock, 'Previous')).toBeDisabled()
  await expect(dock.locator('.sl-accessory-bar')).toHaveCSS('height', '86px')
  await expect(dock.locator('.sl-accessory-controls')).toHaveCSS('width', '380px')
  await action(dock, 'Next').tap()
  await expect(input('City')).toBeFocused()
  await expect(action(dock, 'Previous')).toBeEnabled()
  await action(dock, 'Next').tap()
  await expect(input('Notes')).toBeFocused()
  await expect(action(dock, 'Next')).toBeDisabled()
  await action(dock, 'Previous').tap()
  await expect(input('City')).toBeFocused()
  await h.evaluate(
    (h, scene) => h.render(scene),
    base(undefined, bar({ ...form, title: '', items: [cmd('Done', 'finish')] })),
  )
  await expect(dock.locator('.sl-accessory-bar')).toHaveCSS('height', '48px')
  await action(dock, 'Done').tap()
  await expect(dock).toBeHidden()
  await expect(input('City')).not.toBeFocused()
  expect(await h.evaluate(h => h.events)).toEqual([{ action: 'finish' }])
  await input('Code').focus()
  await expect(dock).toBeHidden()
  await input('City').focus()
  await h.evaluate(h => h.host.dispose())
  await expect(dock).toHaveCount(0)
})

test('a keyboard bar preserves scroll for a wide toolbar search and reveals the next content field', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1210, height: 834 })
  await start(page, {
    ...base(undefined, bar(form)),
    titleDisplayMode: 'inline',
    toolbar: [{ placement: 'bottom', label: 'Add', symbol: { icon: 'plus' }, on: 'add' }],
    search: { label: 'Query', value: '', on: 'query', toolbarOnWide: true },
    body: {
      kind: 'column',
      children: [
        ...Array.from({ length: 55 }, (_, i) => ({ kind: 'text' as const, text: 'Row ' + i })),
        { kind: 'field', label: 'City', value: '', on: 'city' },
      ],
    },
  })
  const scroll = page.locator('.sl-page-scroll')
  const query = page.getByRole('searchbox')
  const panel = page.locator('.sl-keyboard-panel')
  await expect(page.locator('.sl-search')).toHaveCSS('position', 'absolute')
  await scroll.evaluate(el => (el.scrollTop = 420))
  const focusSearch = async () => {
    await query.focus()
    await expect(panel).toBeVisible()
    // Let the keyboard bar's deferred reveal run before reading the position.
    const y = await scroll.evaluate(
      el => new Promise<number>(resolve => requestAnimationFrame(() => resolve(el.scrollTop))),
    )
    expect(y).toBe(420)
  }
  await focusSearch()
  await query.blur()
  await expect(panel).toBeHidden()
  await focusSearch()
  const city = page.getByRole('textbox', { name: 'City' })
  await expect(city).not.toBeInViewport()
  await action(panel, 'Next').tap()
  await expect(city).toBeFocused()
  await expect(city).toBeInViewport({ ratio: 1 })
})

test('Find keeps focus and the composition across changes. Return, Shift+Return and Escape have distinct effects', async ({
  page,
}) => {
  const h = await start(page, base(bar(find)))
  const query = page.getByRole('searchbox', { name: 'Find' })
  await query.focus()
  const toolbar = page.getByRole('toolbar', { name: 'Find' })
  await expect(toolbar).toHaveCSS('width', '402px')
  await expect(toolbar).toHaveCSS('height', '50px')
  const rects = await toolbar.evaluate(el =>
    [...el.children].map(n => {
      const r = n.getBoundingClientRect(),
        b = el.getBoundingClientRect()
      return [r.x - b.x, r.y - b.y, r.width, r.height]
    }),
  )
  expect(rects).toEqual([
    [11, 1, 84, 48],
    [103, 0, 228, 50],
    [341, 0, 50, 50],
  ])
  await query.press('Enter')
  await query.press('Shift+Enter')
  await expect(query).toBeFocused()
  await query.evaluate(el => {
    el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    ;(el as HTMLInputElement).value = 'さ'
    el.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true }))
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, isComposing: true }))
  })
  const updated: AccessoryBar<string> = {
    ...find,
    search: { label: 'Find', value: 'hello', on: 'q2', submit: 'search' },
    status: '12 of 28',
    items: [cmd('Previous'), { ...cmd('Next'), disabled: true }, cmd('Done', 'close')],
  }
  await h.evaluate((h, s) => h.render(s), base(bar(updated)))
  await expect(query).toHaveValue('さ')
  await expect(toolbar.getByRole('status')).toHaveText('12 of 28')
  await expect(action(toolbar, 'Next')).toBeDisabled()
  await query.evaluate(el => el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true })))
  await query.press('Enter')
  await query.press('Escape')
  await expect(query).toHaveValue('')
  await expect(query).toBeFocused()
  await query.press('Escape')
  await expect(query).not.toBeFocused()
  expect(await h.evaluate(h => h.events)).toEqual([
    { action: 'Next' },
    { action: 'Previous' },
    { input: ['q2', 'さ'] },
    { action: 'search' },
    { input: ['q2', ''] },
    { action: 'close' },
  ])
})

test('Find offers a live menu, updates its local bindings and handles a narrow RTL window', async ({
  page,
}) => {
  const h = await start(page, base(bar(find)))
  const scope = action(page, 'Scope')
  await scope.tap()
  await expect(scope).toHaveAttribute('aria-expanded', 'true')
  await page.getByRole('menuitemcheckbox', { name: 'Words' }).click()
  expect(await h.evaluate(h => h.events)).toEqual([{ action: 'Words' }])
  await page.setViewportSize({ width: 245, height: 480 })
  await page.locator('html').evaluate(el => el.setAttribute('dir', 'rtl'))
  await h.evaluate(
    (h, s) => h.render(s, 'material3'),
    base(bar({ ...find, status: '12 из 30 результатов поиска'.repeat(5) })),
  )
  const toolbar = page.getByRole('toolbar', { name: 'Find' })
  await expect(toolbar).toBeVisible()
  expect(await toolbar.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0)
  await action(page, 'Previous').tap()
  expect(await h.evaluate(h => h.events.at(-1))).toEqual({ action: 'Previous' })
  await scope.tap()
  const removed = await page.getByText('Words', { exact: true }).elementHandle()
  await h.evaluate((h, s) => h.render(s), base(bar({ ...find, options: undefined })))
  await expect(page.getByRole('menu')).toHaveCount(0)
  await removed!.evaluate(el => (el as HTMLElement).click())
  expect(await h.evaluate(h => h.events)).toHaveLength(2)
})

for (const theme of ['material3', 'hig'] as const) {
  test(`Find keeps room for the caret, status and commands when Clear appears in ${theme}`, async ({
    page,
  }) => {
    const h = await start(page, base())
    const dock = page.getByRole('toolbar', { name: 'Find' })
    const query = dock.getByRole('searchbox')
    const clear = action(dock.getByRole('search'), 'Очистить поиск')
    const minTarget = theme === 'material3' ? 48 : 44
    for (const [width, leading] of [
      [375, true],
      [375, false],
      [320, true],
      [412, true],
    ] as const) {
      await page.setViewportSize({ width, height: size.height })
      const search: AccessoryBar<string> = {
        ...find,
        search: {
          ...find.search,
          value: '',
          leadingAction: leading ? ['Filter', { icon: 'filter' }, 'filter'] : undefined,
        },
      }
      const replace: AccessoryBar<string> = {
        ...search,
        replacement: [{ label: 'Replace with', value: 'y', on: 'with' }, cmd('Replace')],
      }
      for (const dir of ['ltr', 'rtl']) {
        await page.evaluate(dir => (document.documentElement.dir = dir), dir)
        for (const config of [search, { ...replace, options: undefined }, replace]) {
          await h.evaluate((h, p) => h.render(p.scene, p.theme), { scene: base(bar(config)), theme })
          if (config.replacement) {
            // A menu added to a live query must reflow both fields together.
            const [first, second] = await dock
              .locator('.sl-search-field')
              .evaluateAll(fields => fields.map(field => field.getBoundingClientRect().width))
            expect(second).toBe(first)
          }
          await expect(clear).toBeHidden()
          await query.press('x')
          await expect(query).toBeFocused()
          await expect(clear).toBeVisible()
          expect(await query.evaluate((el: HTMLInputElement) => [el.value, el.selectionStart])).toEqual([
            'x',
            1,
          ])
          const failed = await dock.evaluate((el, min) => {
            const bar = el.getBoundingClientRect()
            const controls = [...el.querySelectorAll('input, button:not([hidden])')]
            const rects = controls.map(c => c.getBoundingClientRect())
            return controls.flatMap((control, i) => {
              const r = rects[i]
              const overlap = rects.some(
                (b, j) =>
                  i !== j && r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top,
              )
              const fits = r.left >= bar.left && r.right <= bar.right && r.width >= min && r.height >= min
              return fits && !overlap ? [] : [control.getAttribute('aria-label')]
            })
          }, minTarget)
          expect(failed, JSON.stringify({ width, dir, leading, config })).toEqual([])
          expect(await dock.getByRole('status').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
        }
      }
    }
    await action(dock, 'Filter').tap()
    await clear.tap()
    await expect(query).toBeFocused()
    await expect(query).toHaveValue('')
    expect(await h.evaluate(h => h.events.slice(-2))).toEqual([
      { action: 'filter' },
      { input: ['find', ''] },
    ])
  })
}

test('editing commands retain focus, identity and current event across reorder and removal', async ({
  page,
}) => {
  const item = (id: string, on = id): ActionItem<string> => ({ ...cmd(id, on), symbol: { icon: 'attach' } })
  const tools = (items: ActionItem<string>[]) => bar({ style: 'toolbar', label: 'Add', items })
  const h = await start(page, base(undefined, tools([item('File'), item('Image'), item('Link')])))
  const query = page.getByRole('textbox', { name: 'Name' })
  await query.focus()
  await query.evaluate(el => (el as HTMLInputElement).setSelectionRange(1, 2))
  const file = action(page, 'File')
  const group = page.locator('.sl-accessory-controls')
  await expect(group).toHaveCSS('width', '144px')
  await expect(file).toHaveCSS('height', '48px')
  await file.tap()
  await expect(query).toBeFocused()
  expect(
    await query.evaluate(el => [
      (el as HTMLInputElement).selectionStart,
      (el as HTMLInputElement).selectionEnd,
    ]),
  ).toEqual([1, 2])
  const old = await file.elementHandle()
  await file.focus()
  await h.evaluate((h, s) => h.render(s), base(undefined, tools([item('Link'), item('File', 'new-file')])))
  await expect(file).toBeFocused()
  await file.press('Enter')
  await query.focus()
  await h.evaluate((h, s) => h.render(s), base(undefined, tools([item('Link')])))
  await expect(group).toHaveCSS('width', '48px')
  await old!.evaluate(el => (el as HTMLButtonElement).click())
  await h.evaluate((h, s) => h.render(s), base())
  await expect(query).toBeFocused()
  await expect(group).toHaveCount(0)
  expect(await h.evaluate(h => h.events)).toEqual([{ action: 'File' }, { action: 'new-file' }])
})

test('Search keeps its own clear and close actions and never submits its enclosing sheet', async ({
  page,
}) => {
  const body = bar({
    style: 'search',
    search: {
      label: 'Query',
      value: '',
      on: 'search',
      submit: 'go',
      accessory: ['Filter', { icon: 'filter' }, 'filter'],
    },
    items: [cmd('Close query')],
  })
  const sheet: Sheet<string> = {
    id: 'results',
    title: 'Browse',
    detent: 'medium',
    cancel: 'cancel',
    confirm: 'save',
    body,
  }
  const h = await start(page, { kind: 'presented', base: base(), sheet })
  const input = page.getByRole('searchbox', { name: 'Query' })
  await action(page, 'Filter').tap()
  await input.fill('page')
  await expect(action(page, 'Filter')).toBeHidden()
  await action(page, 'Очистить поиск').tap()
  await input.fill('item')
  await input.press('Enter')
  await action(page, 'Close query').tap()
  expect(await h.evaluate(h => h.events)).toEqual([
    { action: 'filter' },
    { input: ['search', 'page'] },
    { input: ['search', ''] },
    { input: ['search', 'item'] },
    { action: 'go' },
    { action: 'Close query' },
  ])
})

test('a sheet owns its form controls, preserves the parent input and scrolls to a distant field', async ({
  page,
}) => {
  const root = base(undefined, bar(form))
  const h = await start(page, root)
  const parent = page.getByRole('textbox', { name: 'Name' })
  await parent.focus()
  const sheet: Sheet<string> = {
    id: 'modal',
    title: 'Shipping',
    detent: 'medium',
    cancel: 'back',
    confirm: 'save',
    keyboardBar: bar({ ...form, title: 'Address' }),
    body: {
      kind: 'column',
      children: [
        { kind: 'field', label: 'Street', value: '', on: 's' },
        ...Array.from({ length: 15 }, (_, i) => ({ kind: 'text' as const, text: 'Row ' + i })),
        { kind: 'field', label: 'Country', value: '', on: 'c' },
      ],
    },
  }
  await h.evaluate((h, s) => h.render(s), { kind: 'presented' as const, base: root, sheet })
  const modal = page.locator('.sl-sheet')
  await modal.getByRole('textbox', { name: 'Street' }).focus()
  await expect(page.locator('.sl-page .sl-keyboard-panel')).toBeHidden()
  await expect(action(modal, 'Previous')).toBeDisabled()
  await action(modal, 'Next').tap()
  const country = modal.getByRole('textbox', { name: 'Country' })
  await expect(country).toBeFocused()
  await expect(country).toBeInViewport()
  await expect
    .poll(() =>
      modal.evaluate(el => {
        const panel = el.querySelector('.sl-keyboard-panel')!.getBoundingClientRect()
        const field = el.querySelectorAll('input')[1].getBoundingClientRect()
        return panel.top >= field.bottom && panel.bottom <= el.getBoundingClientRect().bottom + 1
      }),
    )
    .toBe(true)
  await expect(action(modal, 'Next')).toBeDisabled()
  await h.evaluate((h, s) => h.render(s), root)
  await expect(parent).toBeFocused()
  await expect(action(page, 'Previous')).toBeDisabled()
  expect(await h.evaluate(h => h.events)).toEqual([])
})

test('@webkit-gtk URL keyboard keeps input intact and never navigates', async ({ page }) => {
  const h = await start(
    page,
    base(
      bar({
        style: 'url',
        search: { label: 'Address', value: 'https://www.', on: 'link', submit: 'apply' },
        items: [cmd('Cancel')],
      }),
    ),
  )
  const url = page.url()
  const textbox = page.getByRole('textbox', { name: 'Address' })
  await expect(textbox).toHaveAttribute('inputmode', 'url')
  await expect(textbox).toHaveAttribute('enterkeyhint', 'go')
  await expect(textbox).toHaveAttribute('autocapitalize', 'none')
  await expect(page.locator('.sl-search-icon')).toBeHidden()
  await expect(page.locator('.sl-search-field')).toHaveCSS('width', '330px')
  await expect(page.locator('.sl-accessory-bar')).toHaveCSS('height', '48px')
  await textbox.fill('  example.com/дела   ')
  await textbox.press('Enter')
  expect(await h.evaluate(h => h.events)).toEqual([
    { input: ['link', '  example.com/дела   '] },
    { action: 'apply' },
  ])
  expect(page.url()).toBe(url)
})

test('two live columns never share an accessory or a form cycle', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 740 })
  const h = await start(page, {
    kind: 'split',
    current: 'detail',
    back: 'back',
    dismiss: 'dismiss',
    showSidebar: false,
    sidebar: { title: 'Home', body: { kind: 'text', text: 'Test' } },
    content: {
      title: 'People',
      body: { kind: 'field', label: 'Filter list', value: '', on: 'filter' },
      keyboardBar: bar({ ...form, title: 'List form' }),
    },
    detail: { title: 'Details', body: fields, keyboardBar: bar(form) },
  })
  const left = page.getByRole('toolbar', { name: 'List form' })
  const right = page.getByRole('toolbar', { name: 'Profile' })
  await page.getByRole('textbox', { name: 'Filter list' }).focus()
  await expect(left).toBeVisible()
  await expect(action(left, 'Next')).toBeDisabled()
  await expect(right).toHaveCount(0)
  await page.getByRole('textbox', { name: 'Name' }).focus()
  await expect(left).toHaveCount(0)
  await expect(action(right, 'Previous')).toBeDisabled()
  await action(right, 'Next').tap()
  await expect(page.getByRole('textbox', { name: 'City' })).toBeFocused()
  await page.setViewportSize({ width: 382, height: 678 })
  await expect(right).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'City' })).toBeFocused()
  expect(await h.evaluate(h => h.events)).toEqual([])
})

test('Find and Replace retains separate inputs, respects the live command, IME and keyboard focus', async ({
  page,
}) => {
  const config = (enabled: boolean, override?: string): AccessoryBar<string> => ({
    ...find,
    replacement: [
      { label: 'Replace with', value: '', on: enabled ? 'with' : 'draft', submit: override },
      { ...cmd('Replace'), disabled: !enabled },
    ],
  })
  const h = await start(page, base(bar(find)))
  const query = page.getByRole('searchbox', { name: 'Find' })
  await query.focus()
  const old = await query.elementHandle()
  await h.evaluate((h, s) => h.render(s), base(bar(config(false))))
  await expect(query).toBeFocused()
  const field = page.getByRole('textbox', { name: 'Replace with' })
  const dock = page.getByRole('toolbar', { name: 'Find' })
  await expect(dock).toHaveCSS('height', '101px')
  const rects = await dock.evaluate(el => {
    const b = el.getBoundingClientRect()
    return [...el.querySelectorAll('.sl-search-field')].map(node => {
      const r = node.getBoundingClientRect()
      return [r.x - b.x, r.y - b.y, r.width, r.height]
    })
  })
  // Text can expand either outer grid track. Done overhangs its track by 1pt.
  const replace = (await action(dock, 'Replace').boundingBox())!
  const done = (await action(dock, 'Done').boundingBox())!
  const left = 24 + Math.max(62, replace.width) + 8
  const right = 24 + Math.max(43, done.width - 1) + 8
  const width = size.width - left - right
  if (process.platform === 'darwin') expect([left, width]).toEqual([94, 233])
  expect(rects).toEqual([
    [left, 10, width, 36],
    [left, 56, width, 36],
  ])
  await field.press('Enter')
  await expect(action(page, 'Replace')).toBeDisabled()
  await field.evaluate(el => {
    el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    ;(el as HTMLInputElement).value = '春'
    el.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true }))
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, isComposing: true }))
  })
  await h.evaluate((h, s) => h.render(s), base(bar(config(true))))
  expect(await h.evaluate(h => h.events)).toEqual([])
  await expect(field).toHaveValue('春')
  await expect(field).toBeFocused()
  await field.evaluate(el => el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true })))
  await field.press('Enter')
  await expect(query).toHaveValue('hello')
  await expect(field).toBeFocused()
  await field.press('Escape')
  await expect(field).toHaveValue('')
  await field.press('Enter')
  await h.evaluate((h, s) => h.render(s), base(bar(config(true, 'other'))))
  await field.press('Enter')
  await expect(field).toBeFocused()
  const previous = await field.elementHandle()
  await h.evaluate((h, s) => h.render(s), base(bar(find)))
  await expect(query).toBeFocused()
  expect(await old!.evaluate(el => el === document.activeElement)).toBe(true)
  await previous!.evaluate(el => {
    ;(el as HTMLInputElement).value = 'stale'
    el.dispatchEvent(new InputEvent('input'))
  })
  expect(await h.evaluate(h => h.events)).toEqual([
    { input: ['with', '春'] },
    { action: 'Replace' },
    { input: ['with', ''] },
    { action: 'Replace' },
    { action: 'other' },
  ])
  await h.evaluate(h => h.host.dispose())
})

test('replacement commands validate IDs and stay reachable in narrow sheets and RTL', async ({ page }) => {
  const replacement: AccessoryBar<string> = {
    ...find,
    replacement: [{ label: 'Чем заменить', value: '', on: 'with' }, cmd('Заменить')],
  }
  const h = await start(page, base(bar(replacement)))
  const field = page.getByRole('textbox', { name: 'Чем заменить' })
  for (const width of [402, 324, 253, 225]) {
    await page.setViewportSize({ width, height: 655 })
    await page.evaluate(() => (document.documentElement.dir = 'rtl'))
    const bounds = await page.getByRole('toolbar', { name: 'Find' }).evaluate(el => {
      const bar = el.getBoundingClientRect()
      return [...el.querySelectorAll('input,button')]
        .filter(b => b.getClientRects().length)
        .map(b => {
          const r = b.getBoundingClientRect()
          return [Math.round(r.x - bar.x), Math.round(bar.right - r.right), Math.round(r.width)]
        })
    })
    expect(
      bounds.every(([l, r, w]) => l >= 0 && r >= 0 && w > 0),
      JSON.stringify(bounds),
    ).toBe(true)
    await expect(field).toBeVisible()
    await action(page, 'Заменить').tap()
  }
  expect(await h.evaluate(h => h.events)).toHaveLength(4)
  const duplicate: AccessoryBar<string> = {
    ...find,
    replacement: [replacement.replacement![0], cmd('Next')],
  }
  await expect(h.evaluate((h, s) => h.render(s), base(bar(duplicate)))).rejects.toThrow(
    /Duplicate action ID/,
  )
  await h.evaluate(h => h.host.dispose())
})

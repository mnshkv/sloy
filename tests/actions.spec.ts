import { action, duo, expect, gesture, openRuntime, test } from './ui-fixtures'
import type { ActionItem, Page as SloyPage, Scene, Tool, View } from '@sloy/ui'
import type { Locator, Page } from '@playwright/test'

type UI = typeof import('@sloy/ui')
test.use({ ...duo, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)

type Options = {
  version?: number
  reorder?: boolean
  disabled?: boolean
  blockPin?: boolean
  rename?: boolean
  noItems?: boolean
  sheet?: boolean
  stack?: boolean
  noRows?: boolean
  many?: boolean
  duplicate?: boolean
  windowed?: boolean
  compactRow?: boolean
  fullWidth?: boolean
  localized?: boolean
  appearance?: 'hig' | 'material3'
}
async function inbox(page: Page) {
  return page.evaluateHandle(async entry => {
    const { createScene }: UI = await import(entry)
    const root = document.querySelector('main')!
    const css = document.createElement('link')
    css.rel = 'stylesheet'
    css.href = 'themes.css'
    await new Promise<void>(resolve => {
      css.onload = () => resolve()
      document.head.append(css)
    })
    const events: string[] = []
    const scene = createScene<string>(
      root,
      e => {
        if ('action' in e) events.push(e.action)
      },
      { externalBack: true },
    )
    const render = (options: Options = {}) => {
      const { version = 1, appearance = 'hig' } = options
      const label = options.rename ? 'Закрепить' : 'Pin'
      const row = (id: string): View<string> => {
        const items: ActionItem<string>[] = [
          {
            id: 'pin',
            label,
            on: 'pin.' + id + '.' + version,
            symbol: { icon: 'pin' },
            selected: true,
            disabled: !!options.blockPin,
            swipe: 'leading',
            shortcut: { key: 'k', shift: true },
          },
          { id: 'move', label: 'Move', on: 'move.' + id, disabled: true, swipe: 'trailing' },
          {
            id: 'delete',
            label: 'Delete',
            on: 'delete.' + id + '.' + version,
            symbol: { icon: 'trash' },
            destructive: true,
            swipe: 'trailing',
          },
          { id: 'share', label: 'Share', on: 'share.' + id, symbol: { icon: 'share' } },
        ]
        if (options.many) {
          for (let n = 0; n < 5; n++)
            items.push({ id: 'extra' + n, label: 'Extra ' + n, swipe: 'trailing', on: 'extra' + n })
        }
        if (options.duplicate)
          items.push({ id: 'more', label: 'Conflict', on: 'bad', shortcut: { key: 'K', shift: true } })
        if (options.localized) {
          items.push(
            { id: 'cyrillic', label: 'Личное', on: 'local', shortcut: { key: 'л', shift: true } },
            { id: 'one', label: 'Первая', on: 'one', shortcut: { key: '1', shift: true } },
          )
        }
        return {
          kind: 'keyed',
          key: id,
          body: {
            kind: 'actions',
            label: 'Actions ' + id,
            items: options.noItems ? [] : items,
            body: options.compactRow
              ? { kind: 'button', text: 'Open ' + id, on: 'open.' + id }
              : { kind: 'actionRow', title: 'Open ' + id, subtitle: 'Private ' + id, on: 'open.' + id },
          },
        }
      }
      const body: View<string> = {
        kind: 'styled',
        style: { disabled: !!options.disabled, listStyle: options.fullWidth ? 'fullWidth' : undefined },
        body: options.windowed
          ? {
              kind: 'section',
              title: '',
              rowHeight: 80,
              children: Array.from({ length: 120 }, (_, i) => row(String(i))),
            }
          : {
              kind: 'list',
              children: options.noRows ? [] : (options.reorder ? ['b', 'a'] : ['a', 'b']).map(row),
            },
      }
      const tools: Tool<string>[] = [
        {
          id: 'global',
          placement: 'primary',
          label: options.rename ? 'Обновить' : 'Global',
          symbol: { icon: 'refresh' },
          on: 'global.' + version,
          selected: !!options.rename,
          shortcut: { key: 'k', shift: true },
        },
        {
          id: 'archive',
          placement: 'secondary',
          label: 'Archive',
          menuOnly: true,
          symbol: { icon: 'folder' },
          on: 'archive.' + version,
          shortcut: { key: 'b', alt: true },
          destructive: true,
        },
      ]
      const list: SloyPage<string> = { title: 'Inbox', body, toolbar: tools }
      const base: Scene<string> = options.stack
        ? {
            kind: 'stack',
            back: 'back',
            pages: [
              { id: 'root', page: { title: 'Home', body: { kind: 'text', text: 'Hello' } } },
              { id: 'list', page: list },
            ],
          }
        : { kind: 'page', ...list }
      const screen: Scene<string> = options.sheet
        ? {
            kind: 'presented',
            base,
            sheet: { id: 'editor', title: 'Edit', cancel: 'cancel', confirm: 'save', body: row('modal') },
          }
        : base
      scene.update({ kind: 'themed', theme: { name: appearance }, base: screen })
    }
    render()
    return { scene, render, events }
  }, './index.js')
}
const group = (page: Page, id = 'a') => page.locator('.sl-actions[data-key="' + id + '"]')
const tray = (row: Locator) => row.locator(':scope > .sl-action-tray')
const pan = (row: Locator, distance: number) =>
  gesture(row.locator('.sl-action-content'), distance, 0, 'touchend', 140)

for (const appearance of ['hig', 'material3'] as const) {
  test(
    appearance + ' · context, More and keyboard share the latest action after a keyed reorder',
    async ({ page }) => {
      const model = await inbox(page)
      await model.evaluate((m, appearance) => m.render({ appearance }), appearance)
      const row = group(page)
      const original = await row.elementHandle()
      const more = action(row, 'Actions a')
      const open = action(page, 'Open a')
      await expect(more).toHaveAttribute('aria-haspopup', 'menu')
      await expect(more).toHaveAttribute('aria-expanded', 'false')
      await expect(open).toHaveAccessibleDescription('Private a')
      await expect(row.locator('button button')).toHaveCount(0)
      await expect(tray(row)).toHaveCount(0)
      await open.tap()
      await open.click({ button: 'right' })
      const menu = page.getByRole('menu', { name: 'Actions a' })
      const pin = menu.getByRole('menuitemcheckbox', { name: 'Pin' })
      await expect(pin).toBeChecked()
      await expect(pin).toHaveAttribute('data-sl-action', 'pin')
      await expect(pin).toHaveAttribute('aria-keyshortcuts', /^(Meta|Control)\+Shift\+K$/)
      await expect(menu.getByRole('menuitem', { name: 'Move' })).toBeDisabled()
      await expect(menu.getByRole('menuitem', { name: 'Delete' })).toHaveClass(/sl-danger/)
      await expect(more).toHaveAttribute('aria-expanded', 'true')
      await model.evaluate(
        (m, appearance) => m.render({ appearance, reorder: true, version: 2 }),
        appearance,
      )
      expect(await original!.evaluate(el => el.isConnected)).toBe(true)
      await pin.tap()
      await expect(menu).toHaveCount(0)
      await more.press('ArrowUp')
      await expect(menu.getByRole('menuitem', { name: 'Share' })).toBeFocused()
      await page.keyboard.press('ArrowDown')
      await expect(pin).toBeFocused()
      await page.keyboard.press('ArrowDown')
      await expect(menu.getByRole('menuitem', { name: 'Delete' })).toBeFocused()
      await page.keyboard.press('Escape')
      await expect(menu).toHaveCount(0)
      await open.press('Shift+F10')
      await expect(menu).toBeVisible()
      await model.evaluate((m, appearance) => m.render({ appearance, rename: true }), appearance)
      await expect(menu).toHaveCount(0)
      await more.tap()
      await menu.getByRole('menuitemcheckbox', { name: 'Закрепить' }).tap()
      expect(await model.evaluate(m => m.events)).toEqual(['open.a', 'pin.a.2', 'pin.a.1'])
      await model.evaluate(m => m.scene.dispose())
    },
  )

  test(
    appearance + ' · a swipe exposes logical actions, never auto-deletes and respects RTL',
    async ({ page }) => {
      const model = await inbox(page)
      await model.evaluate((m, appearance) => m.render({ appearance }), appearance)
      const row = group(page)
      const open = action(page, 'Open a')
      await pan(row, 100)
      await expect(row).toHaveAttribute('data-revealed', 'leading')
      const pin = action(tray(row), 'Pin')
      await expect(pin).toHaveAttribute('aria-pressed', 'true')
      await expect(pin).toHaveAttribute('data-sl-action', 'pin')
      expect((await pin.boundingBox())!.width).toBeGreaterThanOrEqual(44)
      expect((await pin.boundingBox())!.height).toBeGreaterThanOrEqual(44)
      expect((await pin.boundingBox())!.x).toBeLessThan((await open.boundingBox())!.x)
      await model.evaluate((m, appearance) => m.render({ version: 2, appearance }), appearance)
      await open.focus()
      await pin.tap()
      expect(await model.evaluate(m => m.events)).toEqual(['pin.a.2'])
      await expect(row).not.toHaveAttribute('data-revealed', /.+/)
      await pan(row, -360)
      await expect(row).toHaveAttribute('data-revealed', 'trailing')
      await expect(action(tray(row), 'Move')).toBeDisabled()
      const remove = action(tray(row), 'Delete')
      await expect(remove).toHaveAttribute('data-destructive', '')
      expect(await model.evaluate(m => m.events)).toEqual(['pin.a.2'])
      await remove.tap()
      expect(await model.evaluate(m => m.events)).toEqual(['pin.a.2', 'delete.a.2'])
      await page.locator('main').evaluate(el => el.setAttribute('dir', 'rtl'))
      await pan(row, -92)
      await expect(row).toHaveAttribute('data-revealed', 'leading')
      expect((await pin.boundingBox())!.x).toBeGreaterThan((await open.boundingBox())!.x)
      await pin.tap()
      await pan(row, 200)
      await expect(row).toHaveAttribute('data-revealed', 'trailing')
      await expect(remove).toBeVisible()
      expect(await model.evaluate(m => m.events)).toEqual(['pin.a.2', 'delete.a.2', 'pin.a.2'])
      await model.evaluate(m => m.scene.dispose())
    },
  )
}

test('horizontal intent, cancellation, exclusivity, outside presses and Back arbitrate with the stack', async ({
  page,
}) => {
  const model = await inbox(page)
  const row = group(page),
    other = group(page, 'b')
  await gesture(row, 10, 92, 'touchend', 120)
  await expect(tray(row)).toHaveCount(0)
  await gesture(row, 82, 2, 'touchcancel', 120)
  await expect(row).not.toHaveAttribute('data-revealed', /.+/)
  expect(await model.evaluate(m => m.scene.canGoBack)).toBe(false)
  await pan(row, 110)
  expect(await model.evaluate(m => [m.scene.canGoBack, m.scene.handleBack(), m.scene.canGoBack])).toEqual([
    true,
    'handled',
    false,
  ])
  await pan(row, 110)
  await pan(other, -131)
  await expect(row).not.toHaveAttribute('data-revealed', /.+/)
  await expect(other).toHaveAttribute('data-revealed', 'trailing')
  await page.keyboard.press('Escape')
  await expect(other).not.toHaveAttribute('data-revealed', /.+/)
  await pan(row, 110)
  await action(row, 'Open a').tap()
  await expect(row).not.toHaveAttribute('data-revealed', /.+/)
  expect(await model.evaluate(m => m.events)).toEqual([])
  await pan(row, 110)
  await action(other, 'Open b').tap()
  await expect(row).not.toHaveAttribute('data-revealed', /.+/)
  await model.evaluate(m => m.render({ stack: true }))
  const front = row.locator('.sl-action-front')
  await gesture(front, 232, 2, 'touchend', 4 - (await front.boundingBox())!.x)
  await expect(row).not.toHaveAttribute('data-revealed', /.+/)
  expect(await model.evaluate(m => m.events)).toEqual(['open.b', 'back'])
  await pan(row, 105)
  expect(await model.evaluate(m => [m.scene.handleBack(), m.scene.handleBack(), m.events])).toEqual([
    'handled',
    'handled',
    ['open.b', 'back', 'back'],
  ])
  await model.evaluate(m => m.scene.dispose())
})

test('a removed, disabled or suspended row cannot dispatch from an old menu or tray', async ({ page }) => {
  const model = await inbox(page)
  const row = group(page)
  await pan(row, 119)
  const oldPin = await action(tray(row), 'Pin').elementHandle()
  await model.evaluate(m => m.render({ blockPin: true }))
  await expect(row).not.toHaveAttribute('data-revealed', /.+/)
  await oldPin!.evaluate(b => (b as HTMLElement).click())
  await pan(row, 119)
  await expect(row).not.toHaveAttribute('data-revealed', /.+/)
  const more = action(row, 'Actions a')
  await more.tap()
  await expect(page.getByRole('menuitemcheckbox')).toBeDisabled()
  const oldEntry = await page.getByRole('menuitem', { name: 'Share' }).elementHandle()
  await model.evaluate(m => m.render({ disabled: true }))
  await expect(more).toBeDisabled()
  await expect(page.getByRole('menu')).toHaveCount(0)
  await oldEntry!.evaluate(b => (b as HTMLElement).click())
  await model.evaluate(m => m.render({ noItems: true }))
  await expect(more).toHaveCount(0)
  await model.evaluate(m => m.render())
  await pan(row, -152)
  await model.evaluate(m => m.scene.setInputEnabled(false))
  await expect(row).not.toHaveAttribute('data-revealed', /.+/)
  await pan(row, -152)
  await expect(row).not.toHaveAttribute('data-revealed', /.+/)
  await model.evaluate(m => m.scene.setInputEnabled(true))
  await more.click()
  await expect(page.getByRole('menu')).toHaveCount(1)
  expect(
    await model.evaluate(m => {
      m.render({ noRows: true })
      return [m.scene.canGoBack, m.events]
    }),
  ).toEqual([false, []])
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await model.evaluate(m => m.scene.dispose())
})

test('a second finger landing on another row cancels the pan even if it lifts first', async ({ page }) => {
  const model = await inbox(page)
  const row = group(page)
  await row.evaluate(first => {
    const second = first.nextElementSibling!
    const touch = (target: Element, type: string, ...positions: number[]) => {
      const event = new Event(type, { bubbles: true, cancelable: true })
      Object.defineProperty(event, 'touches', {
        value: positions.map(clientX => ({ target, clientX, clientY: 120 })),
      })
      target.dispatchEvent(event)
      return event.defaultPrevented
    }
    touch(first, 'touchstart', 70)
    if (!touch(first, 'touchmove', 160)) throw new Error('Pan did not start')
    touch(second, 'touchstart', 160, 191)
    touch(second, 'touchend', 160)
    touch(first, 'touchend')
  })
  await expect(tray(row)).toHaveCount(0)
  await expect(row).not.toHaveAttribute('data-swiping', '')
  expect(await model.evaluate(m => [m.scene.canGoBack, m.events])).toEqual([false, []])
  await pan(row, 110)
  await action(tray(row), 'Pin').tap()
  expect(await model.evaluate(m => m.events)).toEqual(['pin.a.1'])
  await model.evaluate(m => m.scene.dispose())
})

// Explicit modifiers let the same suite exercise Apple and non-Apple hosts.
async function chord(
  target: Locator,
  init: Pick<
    KeyboardEventInit,
    'key' | 'code' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey' | 'isComposing' | 'repeat'
  > = {},
) {
  return target.evaluate((el, init) => {
    const event = new KeyboardEvent('keydown', {
      key: 'K',
      code: 'KeyK',
      ctrlKey: true,
      shiftKey: true,
      bubbles: true,
      cancelable: true,
      ...init,
    })
    el.dispatchEvent(event)
    return event.defaultPrevented
  }, init)
}

test('keyboard chords follow the focused row and never fall through an unavailable local binding', async ({
  page,
}) => {
  await page.evaluate(() =>
    Object.defineProperty(navigator, 'platform', { value: 'Win32', configurable: true }),
  )
  const model = await inbox(page)
  const row = group(page)
  const focused = action(row, 'Open a')
  await focused.focus()
  await expect(row).toHaveAttribute('aria-keyshortcuts', 'Control+Shift+K')
  expect(await chord(focused)).toBe(true)
  expect(await chord(focused, { key: 'Л' })).toBe(true)
  for (const ignored of [
    { ctrlKey: false, metaKey: true },
    { metaKey: true },
    { repeat: true },
    { altKey: true },
    { isComposing: true },
    { shiftKey: false },
    { key: 'J' },
  ])
    expect(await chord(focused, ignored)).toBe(false)
  await model.evaluate(m => m.render({ blockPin: true }))
  expect(await chord(focused)).toBe(false)
  await model.evaluate(m => m.render({ duplicate: true }))
  expect(await chord(focused)).toBe(false)
  await model.evaluate(m => m.render({ version: 3 }))
  expect(await chord(action(group(page, 'b'), 'Open b'))).toBe(true)
  await focused.press('Shift+F10')
  const pin = page.getByRole('menuitemcheckbox', { name: 'Pin' })
  await expect(pin).toHaveAttribute('aria-keyshortcuts', 'Control+Shift+K')
  expect(await chord(pin)).toBe(true)
  await expect(page.getByRole('menu')).toHaveCount(0)
  expect(await model.evaluate(m => m.events)).toEqual(['pin.a.1', 'pin.a.1', 'pin.b.3', 'pin.a.3'])
  await model.evaluate(m => m.scene.dispose())
})

test('shortcuts prefer localized letters and recognize shifted digits', async ({ page }) => {
  await page.evaluate(() => Object.defineProperty(navigator, 'platform', { value: 'Linux' }))
  const model = await inbox(page)
  const target = action(group(page), 'Open a')
  await model.evaluate(m => m.render({ localized: true }))
  expect(await chord(target, { key: 'Л', code: 'KeyK' })).toBe(true)
  expect(await chord(target, { key: '!', code: 'Digit1' })).toBe(true)
  expect(await chord(target, { key: '!', code: 'Digit2' })).toBe(false)
  expect(await model.evaluate(m => m.events)).toEqual(['local', 'one'])
  await model.evaluate(m => m.scene.dispose())
})

test('an anchored menu reuses a command among legacy items and takes precedence over its row', async ({
  page,
}) => {
  await page.evaluate(() => Object.defineProperty(navigator, 'platform', { value: 'Linux' }))
  const model = await page.evaluateHandle(async entry => {
    const { createScene }: UI = await import(entry)
    const events: string[] = []
    const scene = createScene<string>(document.querySelector('main')!, e => {
      if ('action' in e) events.push(e.action)
    })
    const render = (version: number, disabled = false) => {
      const command = { id: 'pin', label: 'Pin', selected: true, shortcut: { key: 'k', shift: true } }
      scene.update({
        kind: 'page',
        title: 'Inbox',
        body: {
          kind: 'actions',
          label: 'Row options',
          items: [{ ...command, on: 'parent' }],
          body: {
            kind: 'menu',
            label: 'Sort',
            items: [
              { ...command, on: 'pin.' + version, disabled },
              { label: 'Legacy', on: 'legacy.' + version },
            ],
          },
        },
      })
    }
    render(1)
    return { scene, render, events }
  }, './index.js')
  const trigger = action(page, 'Sort')
  await expect(trigger).toHaveAttribute('aria-keyshortcuts', 'Control+Shift+K')
  await trigger.focus()
  expect(await chord(trigger)).toBe(true)
  await trigger.tap()
  const pin = page.getByRole('menuitemcheckbox', { name: 'Pin' })
  await expect(pin).toHaveAttribute('data-sl-action', 'pin')
  await expect(pin).toBeChecked()
  await model.evaluate(m => m.render(2))
  await pin.tap()
  await trigger.press('ArrowDown')
  await model.evaluate(m => m.render(3, true))
  await expect(page.getByRole('menu')).toHaveCount(0)
  await expect(trigger).not.toHaveAttribute('aria-keyshortcuts', /.+/)
  expect(await chord(trigger)).toBe(false)
  await trigger.tap()
  await expect(pin).toBeDisabled()
  await page.getByRole('menuitem', { name: 'Legacy' }).tap()
  expect(await model.evaluate(m => m.events)).toEqual(['pin.1', 'pin.2', 'legacy.3'])
  await model.evaluate(m => m.scene.dispose())
})

test('invalid action identities or key bindings are rejected at the render boundary', async ({ page }) => {
  const errors = await page.evaluate(async entry => {
    const { createScene }: UI = await import(entry)
    const item = { id: 'pin', label: 'Pin', on: 'pin' }
    const body = { kind: 'text', text: 'A' } as const
    const frames: Scene<string>[] = [
      { kind: 'page', title: 'A', body: { kind: 'actions', label: ' ', items: [item], body } },
      {
        kind: 'page',
        title: 'B',
        body: { kind: 'actions', label: 'Menu', items: [{ ...item, id: ' ' }], body },
      },
      { kind: 'page', title: 'C', body: { kind: 'actions', label: 'Menu', items: [item, item], body } },
      { kind: 'page', title: 'D', body: { kind: 'menu', label: 'Menu', items: [item, item] } },
      {
        kind: 'page',
        title: 'E',
        body: { kind: 'menu', label: 'Menu', items: [{ ...item, shortcut: { key: 'Shift' } }] },
      },
      {
        kind: 'page',
        title: 'F',
        body,
        toolbar: [item, item].map(i => ({ ...i, placement: 'primary', symbol: '+' })),
      },
    ]
    return frames.map(frame => {
      const scene = createScene<string>(document.querySelector('main')!, () => {})
      try {
        scene.update(frame)
        return 'accepted'
      } catch (e) {
        return (e as Error).message
      } finally {
        scene.dispose()
      }
    })
  }, './index.js')
  expect(errors).toEqual([
    'An action group requires a label',
    'An action requires an ID and a label',
    'Duplicate action ID: pin',
    'Duplicate action ID: pin',
    'A shortcut requires one letter or digit',
    'Duplicate toolbar action: Pin',
  ])
})

test('a page action retains its identity and current binding across toolbar, overflow and label changes', async ({
  page,
}) => {
  await page.evaluate(() =>
    Object.defineProperty(navigator, 'platform', { value: 'MacIntel', configurable: true }),
  )
  const model = await inbox(page)
  const tool = action(page, 'Global')
  const original = await tool.elementHandle()
  await expect(tool).toHaveAttribute('aria-keyshortcuts', 'Meta+Shift+K')
  await expect(tool).toHaveAttribute('aria-pressed', 'false')
  const initialFill = await tool.evaluate(el => getComputedStyle(el).backgroundColor)
  await expect(page.getByRole('toolbar')).toHaveAttribute('aria-orientation', 'vertical')
  expect(await chord(tool, { ctrlKey: false, metaKey: true })).toBe(true)
  await action(page, 'Ещё').tap()
  const archive = page.getByRole('menuitem', { name: 'Archive' })
  await expect(archive).toHaveAttribute('data-sl-action', 'archive')
  await expect(archive).toHaveAttribute('aria-keyshortcuts', 'Meta+Alt+B')
  await expect(archive).toHaveClass(/sl-danger/)
  await model.evaluate(m => m.render({ version: 2 }))
  await expect(archive).toBeVisible()
  await archive.tap()
  await model.evaluate(m => m.render({ version: 3, rename: true }))
  await expect(action(page, 'Обновить')).toHaveAttribute('aria-pressed', 'true')
  await expect(action(page, 'Обновить')).not.toHaveCSS('background-color', initialFill)
  expect(await original!.evaluate(el => [el.isConnected, el.getAttribute('aria-label')])).toEqual([
    true,
    'Обновить',
  ])
  expect(
    await chord(action(page, 'Обновить'), {
      ctrlKey: false,
      metaKey: true,
      key: 'b',
      code: 'KeyB',
      altKey: true,
      shiftKey: false,
    }),
  ).toBe(true)
  await action(page, 'Обновить').tap()
  expect(await model.evaluate(m => m.events)).toEqual(['global.1', 'archive.2', 'archive.3', 'global.3'])
  await model.evaluate(m => m.scene.dispose())
  await original!.evaluate(el => (el as HTMLElement).click())
  expect(await model.evaluate(m => m.events.length)).toBe(4)
})

test('page shortcuts work on first open, never guess between windows and ignore editable content', async ({
  page,
}) => {
  await page.evaluate(() => Object.defineProperty(navigator, 'platform', { value: 'Linux' }))
  const model = await inbox(page)
  const body = page.locator('body')
  expect(await chord(body)).toBe(true)
  const second = await page.evaluateHandle(async entry => {
    const { createScene }: UI = await import(entry)
    const root = document.createElement('section')
    document.body.append(root)
    const events: string[] = []
    const scene = createScene<string>(root, e => {
      if ('action' in e) events.push(e.action)
    })
    scene.update({
      kind: 'page',
      title: 'Second',
      toolbar: [
        {
          id: 'second',
          placement: 'primary',
          label: 'Other',
          symbol: 'S',
          on: 'other',
          shortcut: { key: 'k', shift: true },
        },
      ],
      body: {
        kind: 'actions',
        label: 'Edit actions',
        items: [
          {
            id: 'apply',
            label: 'Apply',
            on: 'apply',
            shortcut: { key: 'k', shift: true },
            swipe: 'leading',
          },
        ],
        body: { kind: 'field', label: 'Draft', value: 'text', on: 'edit' },
      },
    })
    return { scene, events, root }
  }, './index.js')
  expect(await chord(body)).toBe(false)
  const field = page.getByRole('textbox', { name: 'Draft' })
  await field.focus()
  expect(await chord(field)).toBe(false)
  await gesture(field, 106, 0, 'touchend', 105)
  await expect(page.locator('.sl-action-tray')).toHaveCount(0)
  expect(
    await field.evaluate(el => {
      const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
      el.dispatchEvent(e)
      return e.defaultPrevented
    }),
  ).toBe(false)
  await expect(page.getByRole('menu')).toHaveCount(0)
  expect(await chord(action(page, 'Other'))).toBe(true)
  expect(await second.evaluate(m => m.events)).toEqual(['other'])
  await second.evaluate(m => {
    m.scene.dispose()
    m.root.remove()
  })
  expect(await chord(body)).toBe(true)
  await model.evaluate(m => m.scene.setInputEnabled(false))
  expect(await chord(body)).toBe(false)
  await model.evaluate(m => m.scene.dispose())
  expect(await chord(body)).toBe(false)
  expect(await model.evaluate(m => m.events)).toEqual(['global.1', 'global.1'])
})

test('sheet commands own their Back gesture and block shortcuts behind them', async ({ page }) => {
  await page.evaluate(() => Object.defineProperty(navigator, 'platform', { value: 'Linux' }))
  const model = await inbox(page)
  await model.evaluate(m => m.render({ sheet: true }))
  const row = group(page, 'modal')
  const open = action(row, 'Open modal')
  await expect(open).toBeVisible()
  expect(await chord(group(page).locator('.sl-list-row'))).toBe(false)
  expect(await chord(open)).toBe(true)
  await pan(row, 120)
  await expect(row).toHaveAttribute('data-revealed', 'leading')
  expect(await model.evaluate(m => m.scene.handleBack())).toBe('handled')
  await expect(row).not.toHaveAttribute('data-revealed', /.+/)
  await open.click({ button: 'right' })
  await expect(page.getByRole('menu', { name: 'Actions modal' })).toBeVisible()
  expect(await model.evaluate(m => m.scene.handleBack())).toBe('handled')
  await expect(page.getByRole('menu')).toHaveCount(0)
  await expect(page.getByRole('dialog', { name: 'Edit' })).toBeVisible()
  expect(await model.evaluate(m => m.scene.handleBack())).toBe('handled')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(await model.evaluate(m => m.events)).toEqual(['pin.modal.1', 'cancel'])
  await model.evaluate(m => m.scene.dispose())
})

test('a narrow swipe keeps excess actions accessible in the menu and cancels on resize', async ({
  page,
}) => {
  const model = await inbox(page)
  await model.evaluate(m => m.render({ many: true }))
  const row = group(page)
  await row.evaluate(el => ((el as HTMLElement).style.width = '168px'))
  await pan(row, -180)
  await expect(tray(row).getByRole('button')).toHaveCount(2)
  const all = action(tray(row), 'Actions a')
  await expect(all).toHaveAttribute('aria-haspopup', 'menu')
  expect((await all.boundingBox())!.width).toBeGreaterThanOrEqual(44)
  await all.tap()
  await expect(row).not.toHaveAttribute('data-revealed', /.+/)
  await page.getByRole('menuitem', { name: 'Extra 4' }).tap()
  expect(await model.evaluate(m => m.events)).toEqual(['extra4'])
  // At one slot the leading disabled command must not hide all choices.
  await row.evaluate(el => ((el as HTMLElement).style.width = '120px'))
  await pan(row, -110)
  await expect(tray(row).getByRole('button')).toHaveCount(1)
  await expect(all).toBeEnabled()
  await all.tap()
  await page.getByRole('menuitem', { name: 'Extra 3' }).tap()
  expect(await model.evaluate(m => m.events)).toEqual(['extra4', 'extra3'])
  await pan(row, 90)
  await expect(row).toHaveAttribute('data-revealed', 'leading')
  await row.evaluate(el => ((el as HTMLElement).style.width = '200px'))
  await expect(row).not.toHaveAttribute('data-revealed', /.+/)
  await pan(row, 90)
  await page.setViewportSize({ width: 465, height: 655 })
  await expect(row).not.toHaveAttribute('data-revealed', /.+/)
  await model.evaluate(m => m.scene.dispose())
})

test('long press opens exactly once and cancels on motion, scroll, second contact or lost pointer', async ({
  page,
}) => {
  await page.clock.install()
  const model = await inbox(page)
  const row = group(page)
  const other = group(page, 'b')
  const first = action(row, 'Open a')
  const pointer = {
    pointerType: 'touch',
    pointerId: 7,
    isPrimary: true,
    button: 0,
    clientX: 125,
    clientY: 161,
  }
  const press = () => first.dispatchEvent('pointerdown', pointer)
  await press()
  await first.dispatchEvent('pointermove', { ...pointer, clientY: 202 })
  await press()
  await first.dispatchEvent('pointercancel', pointer)
  await press()
  await other.dispatchEvent('pointerdown', { ...pointer, pointerId: 8, isPrimary: false })
  await page.clock.runFor(550)
  await expect(page.getByRole('menu')).toHaveCount(0)
  await press()
  await page.locator('.sl-page-scroll').dispatchEvent('scroll')
  await page.clock.runFor(550)
  await expect(page.getByRole('menu')).toHaveCount(0)
  await press()
  await first.dispatchEvent('pointermove', { ...pointer, clientX: 133 })
  await page.clock.runFor(550)
  await expect(page.getByRole('menu')).toHaveCount(0)
  await press()
  await page.clock.runFor(500)
  await expect(page.getByRole('menu')).toHaveCount(1)
  await first.dispatchEvent('contextmenu', { clientX: 125, clientY: 161 })
  await expect(page.getByRole('menu')).toHaveCount(1)
  await model.evaluate(m => m.scene.handleBack())
  await first.dispatchEvent('click', { detail: 1 })
  expect(await model.evaluate(m => m.events)).toEqual([])
  await first.tap()
  expect(await model.evaluate(m => m.events)).toEqual(['open.a'])
  await model.evaluate(m => m.scene.dispose())
})

test('releasing a long press keeps the menu open without stealing the next tap', async ({
  page,
  browserName,
}) => {
  const model = await inbox(page)
  const first = action(group(page), 'Open a')
  const box = (await first.boundingBox())!
  const point = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) }
  const menu = page.getByRole('menu', { name: 'Actions a' })
  if (browserName === 'chromium') {
    // Synthesizing a DOM click would miss Chromium retargeting the real
    // touch compatibility click at the newly created dialog's backdrop.
    const input = await page.context().newCDPSession(page)
    try {
      await input.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] })
      await expect(menu).toBeVisible()
      await input.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    } finally {
      await input.detach()
    }
  } else {
    const pointer = {
      pointerType: 'touch',
      pointerId: 6,
      isPrimary: true,
      button: 0,
      clientX: point.x,
      clientY: point.y,
    }
    await first.dispatchEvent('pointerdown', pointer)
    await expect(menu).toBeVisible()
    await first.dispatchEvent('pointerup', pointer)
    const ended = await first.evaluate(el => {
      const event = new Event('touchend', { bubbles: true, cancelable: true })
      Object.defineProperty(event, 'touches', { value: [] })
      el.dispatchEvent(event)
      return event.defaultPrevented
    })
    expect(ended).toBe(true)
  }
  await menu.getByRole('menuitemcheckbox', { name: 'Pin' }).tap()
  await first.tap()
  expect(await model.evaluate(m => m.events)).toEqual(['pin.a.1', 'open.a'])
  await model.evaluate(m => m.scene.dispose())
})

test('windowed actions release their tray, menu and Back ownership when the row leaves the window', async ({
  page,
}) => {
  const model = await inbox(page)
  await model.evaluate(m => m.render({ windowed: true }))
  const top = group(page, '0')
  const bottom = group(page, '119')
  const scroll = page.locator('.sl-page-scroll')
  await expect(top).toBeInViewport()
  await pan(top, -145)
  const previous = await action(tray(top), 'Delete').elementHandle()
  await scroll.evaluate(el => (el.scrollTop = el.scrollHeight))
  await expect(top).toHaveCount(0)
  await expect(bottom).toBeInViewport()
  await previous!.evaluate(el => (el as HTMLElement).click())
  expect(await model.evaluate(m => [m.scene.canGoBack, m.events])).toEqual([false, []])
  await action(bottom, 'Actions 119').tap()
  await expect(page.getByRole('menu')).toBeVisible()
  await scroll.evaluate(el => (el.scrollTop = 0))
  await expect(bottom).toHaveCount(0)
  await expect(page.getByRole('menu')).toHaveCount(0)
  await pan(top, 90)
  await action(tray(top), 'Pin').tap()
  expect(await model.evaluate(m => [m.scene.canGoBack, m.events])).toEqual([false, ['pin.0.1']])
  await model.evaluate(m => m.scene.dispose())
})

test('small Material rows keep 44px targets and discard the tray even without a transform transition', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.addStyleTag({ content: '.sl-action-front { transition: none !important }' })
  const model = await inbox(page)
  await model.evaluate(m => m.render({ appearance: 'material3', compactRow: true }))
  const row = group(page)
  await pan(row, 100)
  const pin = action(tray(row), 'Pin')
  expect((await pin.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await pin.tap()
  await expect(tray(row)).toHaveCount(0)
  await model.evaluate(m => m.scene.dispose())
})

test.describe('Duo split windows', () => {
  test.use({ viewport: { width: 469, height: 669 }, screen: { width: 951, height: 669 } })
  test('the menu keeps clear of the system strip before and after swapping windows', async ({ page }) => {
    await page.evaluate(() => Object.defineProperty(window, 'screenX', { value: 0, configurable: true }))
    const model = await inbox(page)
    const html = page.locator('html')
    const menu = page.locator('.sl-popup')
    const open = action(group(page), 'Open a')
    await expect(html).toHaveAttribute('data-sl-side-bar', 'shared')
    await expect(html).toHaveAttribute('data-sl-window-side', 'left')
    await open.click({ button: 'right', position: { x: 4, y: 10 } })
    await expect(menu).toBeVisible()
    await model.evaluate(m => m.scene.swapSide())
    await expect(html).toHaveAttribute('data-sl-window-side', 'right')
    await expect
      .poll(async () => {
        const box = (await menu.boundingBox())!
        return box.x + box.width
      })
      .toBeLessThanOrEqual(469 - 84 - 10)
    await model.evaluate(m => m.scene.handleBack())
    await open.click({ button: 'right', position: { x: 4, y: 10 } })
    await model.evaluate(m => m.scene.swapSide())
    await expect(html).toHaveAttribute('data-sl-window-side', 'left')
    await expect.poll(async () => (await menu.boundingBox())!.x).toBeGreaterThanOrEqual(84 + 10)
    await page.getByRole('menuitem', { name: 'Share' }).tap()
    expect(await model.evaluate(m => m.events)).toEqual(['share.a'])
    await model.evaluate(m => m.scene.dispose())
  })
})

for (const theme of ['hig', 'material3'] as const) {
  test(
    theme +
      ' · direct command and reversible feedback stay reachable across payload, focus and layout changes',
    async ({ page }) => {
      await page.addStyleTag({ url: 'themes.css' })
      const app = await page.evaluateHandle(async theme => {
        const entry = './index.js'
        const { createScene }: UI = await import(entry)
        const events: string[] = []
        const root = document.querySelector('main')!
        const scene = createScene<string>(root, e => {
          if ('action' in e) events.push(e.action)
        })
        const render = (step: number, blocked = false, modal = false) => {
          const command: ActionItem<string> = {
            id: 'pin',
            label: step === 1 ? 'Pin' : 'Закрепить',
            on: 'pin.' + step,
            selected: step > 1,
            shortcut: { key: 'k', shift: true },
            symbol: { icon: 'pin' },
          }
          const undo: ActionItem<string> = {
            id: 'undo',
            label: 'Восстановить запись',
            on: 'undo.' + step,
            disabled: blocked,
          }
          const base: Scene<string> = {
            kind: 'page',
            title: 'Archive',
            body: {
              kind: 'styled',
              style: { disabled: blocked },
              body: { kind: 'actionButton', item: command },
            },
            overlay:
              step !== 5
                ? { kind: 'snackbar', message: 'Посещение перенесено в архив', item: undo }
                : undefined,
          }
          scene.update({
            kind: 'themed',
            theme: { name: theme },
            base: modal
              ? {
                  kind: 'presented',
                  base,
                  sheet: {
                    id: 'edit',
                    title: 'Details',
                    cancel: 'close',
                    confirm: 'save',
                    body: { kind: 'text', text: 'Modal' },
                  },
                }
              : base,
          })
        }
        render(1)
        return { render, events, scene }
      }, theme)
      const pin = page.locator('button[data-sl-action="pin"]')
      const undo = action(page, 'Восстановить запись')
      const status = page.getByRole('status')
      await expect(status).toHaveText('Посещение перенесено в архив')
      await expect(pin).toHaveAccessibleName('Pin')
      await expect(pin).toHaveAttribute('aria-pressed', 'false')
      await pin.focus()
      const original = await pin.elementHandle()
      const oldNotice = await undo.elementHandle()
      await app.evaluate(m => m.render(2))
      await expect(pin).toHaveAccessibleName('Закрепить')
      await expect(pin).toHaveAttribute('aria-pressed', 'true')
      expect(await original!.evaluate(el => el === document.activeElement)).toBe(true)
      const mac = (await pin.getAttribute('aria-keyshortcuts'))!.startsWith('Meta')
      expect(await chord(pin, { metaKey: mac, ctrlKey: !mac })).toBe(true)
      await pin.press('Space')
      await undo.focus()
      await app.evaluate(m => m.render(3))
      await expect(undo).toBeFocused()
      await undo.press('Enter')
      await app.evaluate(m => m.render(3, true))
      await expect(pin).toBeDisabled()
      await expect(undo).toBeDisabled()
      await app.evaluate(m => m.render(4, false, true))
      await original!.evaluate(el => (el as HTMLButtonElement).click())
      await oldNotice!.evaluate(el => (el as HTMLButtonElement).click())
      await app.evaluate(m => m.render(4))
      await page.setViewportSize({ width: 320, height: 510 })
      await page.evaluate(() => {
        document.documentElement.dir = 'rtl'
        document.documentElement.style.fontSize = '24px'
      })
      const toast = page.locator('.sl-snackbar')
      await expect(toast).toBeVisible()
      await expect
        .poll(() =>
          toast.evaluate(el => {
            const a = el.getBoundingClientRect(),
              b = el.parentElement!.getBoundingClientRect()
            const r = el.querySelector('button')!.getBoundingClientRect()
            return (
              a.x >= b.x - 1 &&
              a.right <= b.right + 1 &&
              a.bottom <= b.bottom + 1 &&
              a.bottom >= b.bottom - 54 &&
              r.width >= 44 &&
              r.height >= 44 &&
              r.right <= a.right + 1 &&
              el.scrollWidth <= el.clientWidth + 1
            )
          }),
        )
        .toBe(true)
      await undo.tap()
      await app.evaluate(m => m.render(5))
      await expect(status).toHaveCount(0)
      await oldNotice!.evaluate(el => (el as HTMLButtonElement).click())
      expect(await app.evaluate(m => m.events)).toEqual(['pin.2', 'pin.2', 'undo.3', 'undo.4'])
      await app.evaluate(m => m.scene.dispose())
    },
  )
}

test('HIG uses the three swipe variants and folds excess commands into the two-sided menu', async ({
  page,
}) => {
  const model = await inbox(page)
  const row = group(page)
  const sizes = () =>
    tray(row)
      .getByRole('button')
      .evaluateAll(ns => ns.map(n => [n.clientWidth, n.clientHeight]))
  await model.evaluate(m => m.render({ appearance: 'hig' }))
  await pan(row, -280)
  await expect(tray(row)).toHaveAttribute('data-layout', 'tall')
  expect(await sizes()).toEqual([
    [60, 68],
    [60, 68],
  ])
  await expect(action(tray(row), 'Delete')).toHaveText('Delete')
  const tall = action(tray(row), 'Delete')
  await expect(tall).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(tall.locator('.sl-swipe-symbol')).toHaveCSS('background-color', 'rgb(255, 56, 60)')
  expect(
    await tall.evaluate(el => {
      const r = el.getBoundingClientRect()
      return Array.from(el.children, child => {
        const b = child.getBoundingClientRect()
        return [b.y - r.y, b.width, b.height]
      })
    }),
  ).toEqual([
    [6, 60, 38],
    [49, 60, 15],
  ])
  await page.keyboard.press('Escape')
  await model.evaluate(m => m.render({ appearance: 'hig', compactRow: true }))
  await pan(row, 150)
  await expect(tray(row)).toHaveAttribute('data-layout', 'label')
  expect(await sizes()).toEqual([[84, 44]])
  const pin = action(tray(row), 'Pin')
  await expect(pin).toHaveText('Pin')
  await expect(pin).toHaveCSS('background-color', 'rgb(255, 141, 40)')
  await expect(pin).toHaveCSS('border-radius', '100px')
  await page.keyboard.press('Escape')
  await pan(row, -280)
  await expect(tray(row)).toHaveCSS('gap', '10px')
  expect(await sizes()).toEqual([
    [84, 44],
    [84, 44],
  ])
  await row.evaluate(el => ((el as HTMLElement).style.width = '186px'))
  await expect(tray(row)).toHaveCount(0)
  await pan(row, -260)
  await expect(tray(row)).toHaveAttribute('data-layout', 'symbol')
  expect(await sizes()).toEqual([
    [60, 44],
    [60, 44],
  ])
  const remove = action(tray(row), 'Delete')
  await expect(remove).toHaveText('')
  await expect(remove.locator('svg')).toHaveCount(1)
  await expect(action(tray(row), 'Move')).toHaveText('Move')
  await remove.tap()
  expect(await model.evaluate(m => m.events)).toEqual(['delete.a.1'])
  await model.evaluate(m => m.render({ appearance: 'hig', many: true, compactRow: true }))
  await row.evaluate(el => {
    ;(el as HTMLElement).style.width = '206px'
    el.setAttribute('dir', 'rtl')
  })
  await pan(row, 250)
  expect(await sizes()).toEqual([
    [44, 44],
    [44, 44],
    [44, 44],
  ])
  await action(tray(row), 'Actions a').tap()
  await page.getByRole('menuitem', { name: 'Extra 4' }).tap()
  expect(await model.evaluate(m => m.events)).toEqual(['delete.a.1', 'extra4'])
})

test.describe('HIG full-width swipe actions', () => {
  const screen = { width: 402, height: 874 }
  test.use({ screen, viewport: screen })

  test('the tray keeps the list margin on either edge and mirrors in RTL', async ({ page }) => {
    const model = await inbox(page)
    await model.evaluate(m => m.render({ fullWidth: true, many: true }))
    const row = group(page, 'b')
    const front = row.locator('.sl-action-front')
    const original = await row.boundingBox()
    expect(original).toMatchObject({ x: 0, width: 402, height: 68 })
    for (const direction of ['ltr', 'rtl']) {
      await page.locator('main').evaluate((el, dir) => el.setAttribute('dir', dir), direction)
      const sign = direction === 'ltr' ? 1 : -1
      await pan(row, -sign * 300)
      await expect(row).toHaveAttribute('data-revealed', 'trailing')
      expect(await tray(row).boundingBox()).toMatchObject({
        x: sign > 0 ? 186 : 16,
        width: 200,
        height: 68,
      })
      expect((await front.boundingBox())!.x).toBe(-sign * 226)
      await expect(row).toHaveCSS('box-shadow', 'none')
      await expect(row).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
      await expect(front).toHaveCSS('background-color', 'rgb(229, 229, 234)')
      await page.keyboard.press('Escape')
      expect(await row.boundingBox()).toEqual(original)
      await pan(row, sign * 120)
      await expect(row).toHaveAttribute('data-revealed', 'leading')
      expect(await tray(row).boundingBox()).toMatchObject({ x: sign > 0 ? 16 : 326, width: 60 })
      expect((await front.boundingBox())!.x).toBe(sign * 86)
      await action(tray(row), 'Pin').tap()
    }
    expect(await model.evaluate(m => m.events)).toEqual(['pin.b.1', 'pin.b.1'])
    await model.evaluate(m => m.scene.dispose())
  })

  test('narrow rows yield the gutter before losing touch targets or the More menu', async ({ page }) => {
    const model = await inbox(page)
    await model.evaluate(m => m.render({ fullWidth: true, many: true }))
    const row = group(page)
    for (const width of [206, 96]) {
      await row.evaluate((el, width) => ((el as HTMLElement).style.width = width + 'px'), width)
      await pan(row, -300)
      const targets = tray(row).getByRole('button')
      await expect(targets).toHaveCount(width === 206 ? 3 : 1)
      expect(
        await targets.evaluateAll(ns => ns.every(n => n.clientWidth >= 44 && n.clientHeight >= 44)),
      ).toBe(true)
      const face = (await row.locator('.sl-action-front').boundingBox())!
      expect(face.x + face.width).toBe(44)
      await action(tray(row), 'Actions a').tap()
      await page.getByRole('menuitem', { name: 'Extra 4' }).tap()
    }
    expect(await model.evaluate(m => m.events)).toEqual(['extra4', 'extra4'])
    await model.evaluate(m => m.scene.dispose())
  })

  test('the tray uses the actual inset and closes when the list style changes', async ({ page }) => {
    const model = await inbox(page)
    await model.evaluate(m => m.render({ fullWidth: true, many: true }))
    const row = group(page)
    await page
      .locator('.sl-form-list')
      .evaluate(el => (el as HTMLElement).style.setProperty('--sl-group-inset', '12px'))
    await pan(row, -300)
    expect(await tray(row).boundingBox()).toMatchObject({ x: 190, width: 200 })
    await model.evaluate(m => m.render({ many: true }))
    await expect(tray(row)).toHaveCount(0)
    await pan(row, -300)
    const b = (await row.boundingBox())!
    expect(await tray(row).boundingBox()).toMatchObject({ x: b.x + b.width - 200, width: 200 })
    await model.evaluate(m => m.scene.dispose())
  })
})

test('HIG swipe tints are independent of selection and retain their commands in symbol-only rows', async ({
  page,
}) => {
  // Leave room for all three labelled targets even in the second render.
  await page.setViewportSize({ width: 402, height: 874 })
  await page.addStyleTag({ url: './themes.css' })
  const model = await page.evaluateHandle(async entry => {
    const { createScene }: UI = await import(entry)
    const sent: string[] = []
    const host = createScene<string>(document.querySelector('main')!, event => {
      if ('action' in event) sent.push(event.action)
    })
    const draw = (hidden: boolean, flip = false) => {
      const items: ActionItem<string>[] = [
        {
          id: 'a',
          label: 'Later',
          symbol: { icon: 'clock' },
          swipeTint: 'neutral',
          selected: true,
          swipe: 'trailing',
          on: 'a',
        },
        {
          id: 'b',
          label: 'Send',
          symbol: { icon: 'send' },
          swipeTint: flip ? 'warning' : 'accent',
          swipe: 'trailing',
          on: 'b',
        },
        {
          id: 'c',
          label: 'Done',
          symbol: { icon: 'done' },
          swipeTint: 'success',
          swipe: 'trailing',
          on: 'c',
          destructive: flip,
        },
      ]
      host.update({
        kind: 'themed',
        theme: { name: 'hig', kitColors: true },
        base: {
          kind: 'page',
          title: '',
          body: {
            kind: 'section',
            title: '',
            children: [
              {
                kind: 'styled',
                style: { labelsHidden: hidden },
                body: {
                  kind: 'actions',
                  label: 'Tasks',
                  items,
                  body: { kind: 'actionRow', title: 'Title', on: 'open' },
                },
              },
            ],
          },
        },
      })
    }
    draw(true)
    return { draw, sent }
  }, './index.js')
  const row = page.locator('.sl-actions')
  const start = await row.boundingBox()
  expect(start!.width).toBeGreaterThanOrEqual(326)
  await pan(row, -330)
  const panel = tray(row)
  await expect(panel).toHaveAttribute('data-layout', 'symbol')
  const later = action(panel, 'Later'),
    send = action(panel, 'Send'),
    done = action(panel, 'Done')
  await expect(later).toHaveAttribute('aria-pressed', 'true')
  await expect(send).not.toHaveAttribute('aria-pressed', /.+/)
  await expect(later).toHaveCSS('background-color', 'rgb(174, 174, 178)')
  await expect(send).toHaveCSS('background-color', 'rgb(0, 136, 255)')
  await expect(done).toHaveCSS('background-color', 'rgb(52, 199, 89)')
  await expect(send).toHaveText('')
  expect(await row.boundingBox()).toEqual(start)
  expect((await panel.boundingBox())!.height).toBe(44)
  const stale = await done.elementHandle()
  await model.evaluate(m => m.draw(false, true))
  await expect(panel).toHaveCount(0)
  await stale!.evaluate(n => (n as HTMLButtonElement).click())
  await pan(row, -330)
  await expect(panel).toHaveAttribute('data-layout', 'label')
  await expect(send).toHaveCSS('background-color', 'rgb(255, 141, 40)')
  await expect(done).toHaveCSS('background-color', 'rgb(255, 56, 60)')
  await send.tap()
  expect(await model.evaluate(m => m.sent)).toEqual(['b'])
})

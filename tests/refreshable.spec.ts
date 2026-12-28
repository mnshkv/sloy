import { action, duo, expect, gesture, openRuntime, test } from './ui-fixtures'
import type { ActionItem, Scene, View } from '@sloy/ui'
import type { Locator, Page } from '@playwright/test'

type UI = typeof import('@sloy/ui')
test.use({ ...duo, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)

type State = {
  name?: string
  version?: number
  busy?: boolean
  blocked?: boolean
  disableGroup?: boolean
  nested?: boolean
  empty?: boolean
  sheet?: boolean
  removed?: boolean
}

async function feed(page: Page, theme: 'hig' | 'material3' = 'hig') {
  await page.addStyleTag({ url: 'themes.css' })
  return page.evaluateHandle(async theme => {
    const entry = './index.js'
    const { createScene }: UI = await import(entry)
    const events: string[] = []
    const scene = createScene<string>(
      document.querySelector('main')!,
      e => {
        if ('action' in e) events.push(e.action)
      },
      { externalBack: true },
    )
    const render = ({
      name = 'refresh',
      version = 1,
      busy = false,
      blocked = false,
      disableGroup = false,
      nested = false,
      empty = false,
      sheet = false,
      removed = false,
    }: State = {}) => {
      const item: ActionItem<string> = {
        id: name,
        label: 'Refresh',
        on: name + '.' + version,
        disabled: blocked,
        shortcut: { key: 'r', shift: true },
      }
      const row: View<string> = {
        kind: 'actions',
        label: 'Options',
        items: [{ id: 'pin', label: 'Pin', on: 'pin', swipe: 'leading' }],
        body: { kind: 'button', text: 'First', on: 'open' },
      }
      const rows = Array.from({ length: 35 }, (_, i) => ({
        kind: 'button' as const,
        text: 'Row ' + i,
        on: 'row.' + i,
      }))
      const list: View<string> = { kind: 'list', children: [row, ...rows] }
      const wrapped: View<string> = {
        kind: 'refreshable',
        refreshing: busy,
        item,
        body: empty
          ? { kind: 'list', children: [] }
          : {
              kind: 'column',
              children: [
                { kind: 'field', label: 'Name', value: 'Vera', on: 'name' },
                nested
                  ? {
                      kind: 'refreshable',
                      refreshing: false,
                      item: { id: 'inner', label: 'Inner', on: 'inner' },
                      body: { kind: 'scroll', axis: 'vertical', label: 'Separate list', children: [list] },
                    }
                  : list,
              ],
            },
      }
      const base: Scene<string> = {
        kind: 'page',
        title: 'Feed',
        body: removed
          ? { kind: 'text', text: 'Gone' }
          : { kind: 'styled', style: { disabled: disableGroup }, body: wrapped },
      }
      scene.update({
        kind: 'themed',
        theme: { name: theme },
        base: sheet
          ? {
              kind: 'presented',
              base,
              sheet: {
                id: 'edit',
                title: 'Editor',
                cancel: 'cancel',
                confirm: 'save',
                body: { kind: 'text', text: 'Modal' },
              },
            }
          : base,
      })
    }
    render()
    return { render, events, scene }
  }, theme)
}

// Keep the finger down while Rust replaces payloads or the host suspends input.
async function touch(target: Locator, phase: 'begin' | 'release' | 'reverse' | 'second') {
  return target.evaluate((node, phase) => {
    const fire = (type: string, y: number) => {
      const e = new Event(type, { bubbles: true, cancelable: true })
      Object.defineProperty(e, 'touches', {
        value: type === 'touchend' ? [] : [{ target: node, clientX: 128, clientY: y }],
      })
      node.dispatchEvent(e)
      return e.defaultPrevented
    }
    if (phase === 'release') return fire('touchend', 208)
    if (phase === 'second') return fire('touchstart', 110)
    if (phase === 'reverse') return fire('touchmove', 114)
    fire('touchstart', 110)
    return fire('touchmove', 208)
  }, phase)
}

for (const theme of ['hig', 'material3'] as const) {
  test(
    theme + ' · one release or activation refreshes and retains the focused field and scroll position',
    async ({ page }) => {
      const m = await feed(page, theme)
      const first = action(page, 'First')
      const refresh = action(page, 'Refresh')
      const area = page.locator('.sl-refreshable')
      const field = page.getByRole('textbox')
      await expect(refresh).toHaveAttribute('data-sl-action', 'refresh')
      expect((await refresh.boundingBox())!.height).toBeGreaterThanOrEqual(44)
      await field.focus()
      await field.evaluate(el => (el as HTMLInputElement).setSelectionRange(1, 3))
      expect(await touch(first, 'begin')).toBe(true)
      await expect(area.locator('[data-ready]')).toHaveCount(1)
      await m.evaluate(m => m.render({ version: 2 }))
      await touch(first, 'release')
      await first.dispatchEvent('click', { detail: 1 })
      expect(await m.evaluate(m => m.events)).toEqual(['refresh.2'])
      await m.evaluate(m => m.render({ busy: true }))
      await expect(refresh).toBeDisabled()
      await expect(page.getByRole('progressbar', { name: 'Refresh' })).toHaveCount(1)
      await expect(area).toHaveAttribute('aria-busy', 'true')
      await expect(field).toBeFocused()
      expect(await field.evaluate(el => (el as HTMLInputElement).selectionStart)).toBe(1)
      await gesture(first, 0, 180, 'touchend', 75)
      await refresh.evaluate(el => (el as HTMLButtonElement).click())
      await first.tap()
      expect(await m.evaluate(m => m.events)).toEqual(['refresh.2', 'open'])
      const scroll = page.locator('.sl-page-scroll')
      await scroll.evaluate(el => (el.scrollTop = 248))
      await m.evaluate(m => m.render({ version: 3 }))
      expect(await scroll.evaluate(el => el.scrollTop)).toBe(248)
      await refresh.focus()
      await refresh.press('Enter')
      await m.evaluate(m => m.render({ busy: true }))
      await expect(refresh).toBeFocused()
      await refresh.press('Enter')
      await m.evaluate(m => m.render({ version: 4 }))
      const mac = (await refresh.getAttribute('aria-keyshortcuts'))!.startsWith('Meta')
      await refresh.press((mac ? 'Meta' : 'Control') + '+Shift+r')
      expect(await m.evaluate(m => m.events)).toEqual(['refresh.2', 'open', 'refresh.3', 'refresh.4'])
      await m.evaluate(m => m.scene.dispose())
    },
  )
}

test('no accidental refresh during scroll, edge Back, horizontal commands, reversal or a cancelled touch', async ({
  page,
}) => {
  const m = await feed(page)
  const row = action(page, 'First')
  const refresh = action(page, 'Refresh')
  await gesture(row, 2, -130, 'touchend', 80)
  await gesture(row, 0, 32, 'touchend', 80)
  await gesture(row, 75, 76, 'touchend', 80)
  await gesture(row, 0, 100, 'touchcancel', 80)
  await gesture(page.getByRole('textbox'), 0, 130, 'touchend', 80)
  await gesture(row, 0, 120, 'touchend', -40)
  await touch(row, 'begin')
  await touch(row, 'reverse')
  await touch(row, 'release')
  await touch(row, 'begin')
  await touch(page.locator('h1'), 'second')
  await touch(row, 'release')
  await touch(row, 'begin')
  await page.setViewportSize({ width: 380, height: 650 })
  await touch(row, 'release')
  const port = page.locator('.sl-page-scroll')
  await port.evaluate(el => (el.scrollTop = 150))
  expect(await touch(row, 'begin')).toBe(false)
  await port.evaluate(async el => {
    el.scrollTop = 0
    // Deliver the scroll event before opening a tray. A scroll while a
    // tray is already visible intentionally dismisses it.
    await new Promise(requestAnimationFrame)
  })
  await touch(row, 'release')
  await gesture(row, 114, 0, 'touchend', 90)
  await expect(page.locator('.sl-actions')).toHaveAttribute('data-revealed', 'leading')
  expect(await m.evaluate(m => m.events)).toEqual([])
  await action(page, 'Pin').tap()
  await refresh.tap()
  expect(await m.evaluate(m => m.events)).toEqual(['pin', 'refresh.1'])
  await m.evaluate(m => m.scene.dispose())
})

test('nested areas arbitrate with their own scroll position and parent scroll', async ({ page }) => {
  const m = await feed(page)
  await m.evaluate(m => m.render({ nested: true }))
  const row = action(page, 'First')
  const list = page.locator('.sl-scroll')
  await list.evaluate(el => (el.style.height = '210px'))
  await gesture(row, 0, 140, 'touchend', 90)
  await list.evaluate(el => (el.scrollTop = 120))
  expect(await touch(row, 'begin')).toBe(false)
  await touch(row, 'release')
  await list.evaluate(el => (el.scrollTop = 0))
  await page.setViewportSize({ width: 382, height: 300 })
  const port = page.locator('.sl-page-scroll')
  await expect.poll(() => port.evaluate(el => el.scrollHeight - el.clientHeight)).toBeGreaterThan(0)
  expect(
    await port.evaluate(el => {
      el.scrollTop = 50
      return el.scrollTop
    }),
  ).toBeGreaterThan(0)
  await gesture(row, 0, 140, 'touchend', 90)
  expect(await m.evaluate(m => m.events)).toEqual(['inner'])
  await m.evaluate(m => m.scene.dispose())
})

test('a busy, disabled, replaced, suspended or covered action cannot finish a stale pull', async ({
  page,
}) => {
  const m = await feed(page)
  const row = action(page, 'First')
  const original = await row.elementHandle()
  const refresh = action(page, 'Refresh')
  for (const opts of [{ name: 'other' }, { busy: true }, { blocked: true }, { disableGroup: true }]) {
    await m.evaluate(m => m.render())
    expect(await touch(row, 'begin')).toBe(true)
    await m.evaluate((m, opts) => m.render(opts), opts)
    await touch(row, 'release')
    await expect(page.locator('[data-ready]')).toHaveCount(0)
  }
  await m.evaluate(m => m.render())
  await touch(row, 'begin')
  await m.evaluate(m => m.scene.setInputEnabled(false))
  await original!.evaluate(el => {
    const e = new Event('touchend', { bubbles: true })
    Object.defineProperty(e, 'touches', { value: [] })
    el.dispatchEvent(e)
  })
  await m.evaluate(m => m.scene.setInputEnabled(true))
  const old = await refresh.elementHandle()
  await m.evaluate(m => m.render({ sheet: true }))
  await old!.evaluate(el => (el as HTMLButtonElement).click())
  await m.evaluate(m => m.render({ removed: true }))
  await old!.evaluate(el => (el as HTMLButtonElement).click())
  expect(await m.evaluate(m => m.events)).toEqual([])
  await m.evaluate(m => m.scene.dispose())
})

test('an empty feed can be pulled from blank space below its button', async ({ page }) => {
  const m = await feed(page)
  await m.evaluate(m => m.render({ empty: true }))
  const area = page.locator('.sl-page-scroll')
  const top = await area.evaluate(el => {
    const box = el.getBoundingClientRect()
    const node = document.elementFromPoint(box.x + box.width / 2, box.bottom - 120)
    return { touchable: !!node?.closest('.sl-refreshable'), overflow: el.scrollHeight - el.clientHeight }
  })
  expect(top).toEqual({ touchable: true, overflow: 0 })
  const root = page.locator('.sl-refreshable')
  expect(await touch(root, 'begin')).toBe(true)
  await touch(root, 'release')
  expect(await m.evaluate(m => m.events)).toEqual(['refresh.1'])
  await m.evaluate(m => m.render())
  await expect.poll(() => area.evaluate(el => el.scrollHeight - el.clientHeight)).toBeGreaterThan(0)
  await m.evaluate(m => m.scene.dispose())
})

test('pull invokes once, lets the next tap through and preserves upward scroll', async ({
  page,
  browserName,
}) => {
  const m = await feed(page)
  const row = action(page, 'First')
  if (browserName === 'chromium') {
    const touch = await page.context().newCDPSession(page)
    const box = (await row.boundingBox())!
    const x = Math.round(box.x + box.width / 2)
    async function drag(y: number, dy: number) {
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
      for (const fraction of [0.1, 0.25, 0.6, 1])
        await touch.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x, y: Math.round(y + dy * fraction) }],
        })
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    }
    await drag(Math.round(box.y + box.height / 2), 127)
    await row.tap()
    await drag(464, -197)
    await expect.poll(() => page.locator('.sl-page-scroll').evaluate(el => el.scrollTop)).toBeGreaterThan(0)
  } else {
    await gesture(row, 1, 127, 'touchend', 85)
    await row.tap()
    expect(
      await row.evaluate(el => {
        const fire = (type: string, y: number) => {
          const event = new Event(type, { bubbles: true, cancelable: true })
          Object.defineProperty(event, 'touches', { value: [{ target: el, clientX: 130, clientY: y }] })
          return el.dispatchEvent(event)
        }
        return fire('touchstart', 300) && fire('touchmove', 220)
      }),
    ).toBe(true)
  }
  expect(await m.evaluate(m => m.events)).toEqual(['refresh.1', 'open'])
  await m.evaluate(m => m.scene.dispose())
})

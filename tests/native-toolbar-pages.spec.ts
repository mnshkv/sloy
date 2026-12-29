import { expect, test, phone, openRuntime } from './ui-fixtures'
import type { Page } from '@playwright/test'
import type { Page as Content, Tool, UiEvent, View } from '@sloy/ui'

type UI = typeof import('@sloy/ui')
test.use({ ...phone, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)
test.beforeEach(async ({ page }) => {
  await page.addStyleTag({ url: './themes.css' })
})

async function tablet(page: Page) {
  return page.evaluateHandle(async entry => {
    const { createScene }: UI = await import(entry)
    const events: UiEvent<string>[] = []
    const host = createScene<string>(document.querySelector('main')!, e => events.push(e))
    document.documentElement.style.setProperty('--sl-safe', '32px')
    const icon = (label: string): View<string> => ({
      kind: 'iconButton',
      label,
      symbol: { icon: 'plus' },
      on: label,
    })
    function draw(toolbarOnWide = true, tabs = false, material = false) {
      const model: Content<string> = {
        title: tabs ? '' : 'Notes',
        titleDisplayMode: tabs ? undefined : 'inline',
        toolbar: [{ placement: 'bottom', label: 'Add', symbol: { icon: 'plus' }, on: 'add' }],
        search: {
          label: 'Query',
          value: '',
          on: 'query',
          toolbarOnWide,
          accessory: ['Filter', { icon: 'filter' }, 'filter'],
        },
        topEdge: { style: 'soft', height: 36 },
        bottomBar: {
          kind: 'bottomToolbar',
          label: 'Tools',
          leading: [icon('A'), icon('B')],
          center: [icon('C'), icon('D')],
          trailing: [icon('E'), icon('F')],
        },
        body: {
          kind: 'column',
          children: Array.from({ length: 40 }, (_, i) => ({
            kind: 'button',
            text: String(i),
            on: String(i),
          })),
        },
      }
      const content = { kind: 'page' as const, ...model }
      host.update({
        kind: 'themed',
        theme: { name: material ? 'material3' : 'hig' },
        base: tabs
          ? {
              kind: 'tabs',
              selected: '0',
              topBarOnWide: true,
              items: [0, 1, 2].map(id => ({
                id: String(id),
                label: 'Tab ' + id,
                symbol: '○',
                on: String(id),
              })),
              content,
            }
          : content,
      })
    }
    draw()
    return { draw, events }
  }, './index.js')
}

const wide = { width: 1210, height: 834 }
test.describe('Wide toolbar search', () => {
  test.use({ viewport: wide, screen: wide })

  test('search stays reachable, reserves command space and survives a resize during composition', async ({
    page,
  }) => {
    const model = await tablet(page)
    const input = page.getByRole('searchbox')
    const field = page.locator('.sl-search-field')
    const edge = page.locator('.sl-scroll-edge[data-edge=top]')
    await expect.poll(() => field.boundingBox()).toEqual({ x: 1020, y: 32, width: 180, height: 44 })
    expect((await page.getByRole('button', { name: 'Add' }).boundingBox())!.x).toBe(964)
    await expect
      .poll(() =>
        page.locator('.sl-page-name').evaluate(el => {
          const box = el.getBoundingClientRect()
          return box.left + box.width / 2
        }),
      )
      .toBeCloseTo(605, 0)
    await page.locator('.sl-page-scroll').evaluate(el => {
      el.scrollTop = 240
    })
    await expect(edge).toBeVisible()
    await expect(edge).toHaveCSS('margin-block-start', '0px')
    await page.getByRole('button', { name: 'Filter' }).tap()
    expect(await model.evaluate(m => m.events)).toEqual([{ action: 'filter' }])
    await input.tap()
    const saved = await input.elementHandle()
    await input.evaluate((el: HTMLInputElement) => {
      el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
      el.value = '東京'
      el.setSelectionRange(1, 2)
      el.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true }))
    })
    for (const width of [430, 740, 1210]) {
      await page.setViewportSize({ width, height: 834 })
      await expect(page.locator('.sl-search')).toHaveCSS('position', width < 720 ? 'sticky' : 'absolute')
      await expect(input).toBeFocused()
      await expect(input).toHaveValue('東京')
      expect(
        await saved!.evaluate(el => {
          const input = el as HTMLInputElement
          return [input === document.activeElement, input.selectionStart, input.selectionEnd]
        }),
      ).toEqual([true, 1, 2])
      await expect(edge).toHaveCSS('margin-block-start', width < 720 ? '62px' : '0px')
    }
    await input.evaluate(el => el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true })))
    expect(await model.evaluate(m => m.events)).toEqual([
      { action: 'filter' },
      { input: ['query', '東京'] },
    ])
    await page.evaluate(() => {
      document.documentElement.dir = 'rtl'
    })
    await expect.poll(() => field.boundingBox()).toEqual({ x: 10, y: 32, width: 180, height: 44 })
    expect((await page.getByRole('button', { name: 'Add' }).boundingBox())!.x).toBe(202)
  })

  test('the search slot is opt-in and goes below top tabs; wide bottom groups use the window edges', async ({
    page,
  }) => {
    const model = await tablet(page)
    const bar = page.getByRole('toolbar', { name: 'Tools' })
    expect(
      await bar.getByRole('button').evaluateAll(buttons => buttons.map(el => el.getBoundingClientRect().x)),
    ).toEqual([10, 66, 555, 611, 1100, 1156])
    const search = page.locator('.sl-search')
    await model.evaluate(m => m.draw(false))
    await expect(search).toHaveCSS('position', 'sticky')
    await model.evaluate(m => m.draw(true, false, true))
    await expect(search).toHaveCSS('position', 'sticky')
    await model.evaluate(m => m.draw(true, true))
    await expect(page.locator('.sl-top-tabs')).toBeVisible()
    await expect
      .poll(() => page.locator('.sl-search-field').boundingBox())
      .toEqual({ x: 355, y: 106, width: 500, height: 44 })
    await page.getByRole('searchbox').tap()
    await expect(page.getByRole('searchbox')).toBeFocused()
  })
})

test('prominent symbols and text use the same phone footer as adjacent commands', async ({ page }) => {
  await page.setViewportSize({ width: 402, height: 874 })
  const log = await page.evaluateHandle(async entry => {
    const { createScene }: UI = await import(entry)
    const events: UiEvent<string>[] = []
    const host = createScene<string>(document.querySelector('main')!, e => events.push(e))
    host.update({
      kind: 'themed',
      theme: { name: 'hig' },
      base: {
        kind: 'page',
        title: '',
        body: { kind: 'text', text: '' },
        bottomBar: {
          kind: 'bottomToolbar',
          label: 'Tools',
          leading: [{ kind: 'button', text: 'Cancel', on: 'cancel' }],
          center: [],
          trailing: [
            {
              kind: 'styled',
              style: { buttonStyle: 'prominent' },
              body: { kind: 'iconButton', label: 'Save', symbol: { icon: 'done' }, on: 'save' },
            },
          ],
        },
      },
    })
    return events
  }, './index.js')
  const footer = page.locator('.sl-page-bottom')
  await expect(footer).toHaveCSS('height', '84px')
  const save = footer.getByRole('button', { name: 'Save' })
  expect(await save.boundingBox()).toEqual({ x: 326, y: 794, width: 48, height: 48 })
  const cancel = footer.getByRole('button', { name: 'Cancel' })
  await expect(cancel).toHaveCSS('height', '48px')
  await save.tap()
  await cancel.tap()
  expect(await log.evaluate(events => events)).toEqual([{ action: 'save' }, { action: 'cancel' }])
})

async function commands(page: Page, tabs = false) {
  return page.evaluateHandle(
    async ([entry, withTabs]) => {
      const { createScene }: UI = await import(entry)
      const events: UiEvent<string>[] = []
      const host = createScene<string>(document.querySelector('main')!, event => events.push(event))
      const group = (labels: string[], name: string, priority: number): Tool<string>[] =>
        labels.map(label => ({
          placement: 'primary',
          group: name,
          symbol: '○',
          label,
          on: label,
          priority,
        }))
      const toolbar = group(['A', 'B', 'C'], 'shapes', 90)
      if (!withTabs) toolbar.push(...group(['D'], 'settings', 80), ...group(['E', 'F', 'G'], 'edit', 20))
      const content = {
        kind: 'page' as const,
        title: '',
        background: 'panel' as const,
        body: { kind: 'text' as const, text: 'Document' },
        toolbar,
      }
      host.update({
        kind: 'themed',
        theme: { name: 'hig' },
        base: withTabs
          ? {
              kind: 'tabs',
              selected: '0',
              content,
              items: Array.from({ length: 5 }, (_, k) => ({
                id: String(k),
                label: 'Tab ' + k,
                symbol: '○',
                on: String(k),
                role: k === 4 ? ('search' as const) : undefined,
              })),
            }
          : content,
      })
      return events
    },
    ['./index.js', tabs] as const,
  )
}

test.describe('Full-screen Duo', () => {
  test.use({ screen: { width: 466, height: 678 }, viewport: { width: 466, height: 678 } })
  test('a short outer rail moves peer commands to More as a group and restores focus on rotation', async ({
    page,
  }) => {
    const log = await commands(page)
    const groups = page.locator('.sl-toolbar .sl-bar-group:visible')
    const dimensions = () =>
      groups.evaluateAll(nodes =>
        nodes.map(el => {
          const { x, y, width, height } = el.getBoundingClientRect()
          return [x, y, width, height]
        }),
      )
    await expect.poll(dimensions).toEqual([
      [394, 169, 48, 164],
      [394, 345, 48, 48],
      [394, 405, 48, 164],
    ])
    const middle = page.getByRole('button', { name: 'F', exact: true })
    await middle.focus()
    await page.setViewportSize({ width: 678, height: 466 })
    await expect.poll(dimensions).toEqual([
      [606, 24, 48, 164],
      [606, 200, 48, 48],
      [606, 260, 48, 48],
    ])
    const more = page.getByRole('button', { name: 'Ещё' })
    await expect(more).toBeFocused()
    await page.setViewportSize({ width: 466, height: 678 })
    await expect(middle).toBeFocused()
    await page.setViewportSize({ width: 678, height: 466 })
    await more.tap()
    await expect(page.getByRole('menuitem')).toHaveCount(3)
    await page.getByRole('menuitem', { name: 'F' }).tap()
    expect(await log.evaluate(events => events)).toEqual([{ action: 'F' }])
  })
})

test.describe('Inner display', () => {
  // Start in one consistent orientation. WebKit can otherwise update
  // innerWidth alone when resizing to the emulated screen's existing size.
  const portrait = { width: 669, height: 951 }
  test.use({ screen: portrait, viewport: portrait })
  test('portrait titles leave room for the status and camera while keeping all commands reachable', async ({
    page,
  }) => {
    const model = await page.evaluateHandle(async entry => {
      const { createScene }: UI = await import(entry)
      const actions: string[] = []
      const host = createScene<string>(document.querySelector('main')!, event => {
        if ('action' in event) actions.push(event.action)
      })
      function draw(mode: 'inline' | 'inlineLarge' | 'large', detail: boolean) {
        const toolbar: Tool<string>[] = [
          { placement: 'navigation', label: 'Back', symbol: { icon: 'back' }, on: 'back' },
        ]
        for (const label of ['A', 'B', 'C'])
          toolbar.push({
            placement: mode === 'large' ? 'bottom' : 'primary',
            label,
            symbol: '○',
            group: 'items',
            on: label,
          })
        host.update({
          kind: 'themed',
          theme: { name: 'hig' },
          base: {
            kind: 'page',
            title: 'Title',
            titleDisplayMode: mode,
            subtitle: detail ? 'Subtitle' : undefined,
            toolbar,
            body: { kind: 'text', text: 'Body' },
          },
        })
      }
      return { draw, actions }
    }, './index.js')
    for (const width of [600, 669]) {
      await page.setViewportSize({ width, height: Math.round((width * 951) / 669) })
      for (const [mode, detail, height] of [
        ['inline', true, 82],
        ['inlineLarge', true, 84],
        ['large', true, 146],
        ['inline', false, 84],
      ] as const) {
        await model.evaluate((m, s) => m.draw(s.mode, s.detail), { mode, detail })
        const group = page
          .locator('.sl-bar-group')
          .filter({ has: page.getByRole('button', { name: 'C', exact: true }) })
        await expect
          .poll(() => group.boundingBox())
          .toEqual({ x: width - 354, y: mode === 'inlineLarge' ? 25 : 24, width: 164, height: 48 })
        const body = await page.locator('.sl-page-body').boundingBox()
        expect(body!.y).toBe(height)
        await page.getByRole('button', { name: 'C', exact: true }).tap()
      }
    }
    expect(await model.evaluate(m => m.actions)).toEqual(Array(8).fill('C'))
  })
  test('a horizontal group leaves room for system indicators and follows the physical edge in paired windows', async ({
    page,
  }) => {
    await page.evaluate(() => Object.defineProperty(window, 'screenX', { value: 0, configurable: true }))
    await commands(page, true)
    const group = page.locator('.sl-toolbar .sl-bar-group:visible')
    const tabs = page.getByRole('tablist')
    for (let turn = 0; turn < 2; turn++) {
      if (turn) await page.setViewportSize(portrait)
      await expect.poll(() => group.boundingBox()).toEqual({ x: 252.5, y: 24, width: 164, height: 48 })
      await expect.poll(() => tabs.boundingBox()).toEqual({ x: 151, y: 868, width: 367, height: 62 })
      await page.setViewportSize({ width: 951, height: 669 })
      await expect.poll(() => group.boundingBox()).toEqual({ x: 879, y: 119, width: 48, height: 164 })
    }
    await page.setViewportSize({ width: 469, height: 669 })
    for (const [offset, x, y] of [
      [0, 24, 24],
      [482, 397, 124],
    ]) {
      await page.evaluate(value => {
        document.documentElement.dir = 'rtl'
        Object.defineProperty(window, 'screenX', { value, configurable: true })
        window.dispatchEvent(new Event('resize'))
      }, offset)
      await expect.poll(() => group.boundingBox()).toEqual({ x, y, width: 48, height: 164 })
      await expect.poll(() => tabs.boundingBox()).toEqual({ x, y: 375, width: 48, height: 270 })
      // Sample the actual painted left margin, page and rail. A transparent
      // motion wrapper can leave gutters even with the correct page bounds.
      const image = await page.screenshot({ scale: 'css', clip: { x: 0, y: 315, width: 469, height: 1 } })
      const pixels = await page.evaluate(async data => {
        const frame = new Image()
        frame.src = 'data:image/png;base64,' + data
        await frame.decode()
        const canvas = document.createElement('canvas')
        canvas.width = frame.width
        const ctx = canvas.getContext('2d')!
        ctx.drawImage(frame, 0, 0)
        return [4, 50, 234, 418, 464].map(x => Array.from(ctx.getImageData(x, 0, 1, 1).data))
      }, image.toString('base64'))
      expect(pixels).toEqual(Array(5).fill(pixels[2]))
      await page.getByRole('button', { name: 'C', exact: true }).tap()
    }
  })
})

import { test, expect, phone, openRuntime } from './ui-fixtures'
import type { View, UiEvent, Theme, ListStyle } from '@sloy/ui'

type UI = typeof import('@sloy/ui')
const size = { width: 402, height: 874 }
test.use({ ...phone, viewport: size, screen: size, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)
test.beforeEach(async ({ page }) => {
  await page.addStyleTag({ url: './themes.css' })
  await page.evaluate(() => document.documentElement.style.setProperty('--sl-safe', '62px'))
})

test('HIG settings match the composed field example without accumulating separator heights', async ({
  page,
}) => {
  const app = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const host = ui.createScene<string>(document.querySelector('main')!, () => {})
    const draw = (theme: Theme = { name: 'hig' }, plain = false) => {
      const children = Array.from({ length: 4 }, (_, i): View<string> => ({
        kind: 'formField',
        label: 'Field ' + i,
        placeholder: 'Placeholder',
        value: 'Text',
        on: 'edit',
        clearButton: 'Clear',
      }))
      host.update({
        kind: 'themed',
        theme,
        base: {
          kind: 'page',
          title: 'Text Fields',
          titleDisplayMode: 'inline',
          body: {
            kind: 'styled',
            style: { labelsHidden: true, listStyle: plain ? 'plain' : undefined },
            body: { kind: 'section', title: '', children },
          },
        },
      })
    }
    draw()
    return { draw }
  }, './index.js')
  const group = page.locator('.sl-form-body')
  expect(await group.boundingBox()).toEqual({ x: 16, y: 126, width: 370, height: 208 })
  await expect(group).toHaveCSS('border-radius', '26px')
  await expect(page.locator('h1')).toHaveCSS('text-align', 'center')
  expect(
    await page
      .locator('.sl-form-field')
      .evaluateAll(rows => rows.map(r => r.getBoundingClientRect().height)),
  ).toEqual([52, 52, 52, 52])
  const field = page.getByRole('textbox', { name: 'Field 1' })
  await field.focus()
  await expect(page.getByRole('button', { name: 'Clear' })).toBeVisible()
  expect((await group.boundingBox())?.height).toBe(208)
  await app.evaluate(a => a.draw({ name: 'hig', radius: 5, controlHeight: 62 }))
  await expect(group).toHaveCSS('border-radius', '5px')
  await expect(group).toHaveCSS('height', '248px')
  await app.evaluate(a => a.draw({ name: 'hig' }, true))
  await expect(group).toHaveCSS('border-radius', '0px')
  await expect(page.locator('.sl-form-field').nth(1)).toHaveCSS('box-shadow', 'none')
  await app.evaluate(a => a.draw({ name: 'material3' }))
  await expect(group).toHaveCSS('border-radius', '24px')
  await app.evaluate(a => a.draw())
  await expect(group).toHaveCSS('border-radius', '26px')
  await expect(field).toBeFocused()
})

test('inline settings in tab stacks keep the kit margins and row heights when revisited', async ({
  page,
}) => {
  const app = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const host = ui.createScene<string>(document.querySelector('main')!, () => {})
    const group = (...children: View<string>[]): View<string> => ({ kind: 'section', title: '', children })
    const sliders = (ticks: boolean) =>
      group(
        ...[0, 50, 100].map((value): View<string> => ({
          kind: 'styled',
          style: { labelsHidden: true },
          body: {
            kind: 'slider',
            label: 'Volume',
            value,
            min: 0,
            max: 100,
            on: 'slide',
            ticks,
            step: ticks ? 25 : 1,
            symbols: ticks ? ['−', '+'] : undefined,
          },
        })),
      )
    const examples: Record<string, View<string>> = {
      Switches: group(
        { kind: 'switch', label: 'Switch is on', checked: true, on: 'on' },
        { kind: 'switch', label: 'Switch is off', checked: false, on: 'off' },
      ),
      Sliders: {
        kind: 'styled',
        style: { layout: { gap: 10 } },
        body: { kind: 'column', children: [sliders(true), sliders(false)] },
      },
      Steppers: group({
        kind: 'styled',
        style: { valueLabelHidden: true },
        body: { kind: 'stepper', label: 'Stepper', value: 1, min: 0, max: 10, on: 'step' },
      }),
      Picker: {
        kind: 'calendar',
        label: 'Date',
        value: '2026-04-20',
        time: ['Time', '09:41', 'clock'],
        on: 'day',
        firstWeekday: 'sunday',
      },
    }
    const items = Object.keys(examples).map(id => ({ id, label: id, on: id, symbol: id[0] }))
    const select = (selected: string) =>
      host.update({
        kind: 'themed',
        theme: { name: 'hig', kitColors: true },
        base: {
          kind: 'tabs',
          items,
          selected,
          content: { kind: 'page', title: selected, titleDisplayMode: 'inline', body: examples[selected] },
        },
      })
    return { select }
  }, './index.js')
  // Examples 87, 93, 104 and 105. The standalone picker has a smaller radius.
  for (const [name, height] of [
    ['Switches', 104],
    ['Sliders', 156],
    ['Steppers', 52],
    ['Picker', 377],
    ['Switches', 104],
  ] as const) {
    await app.evaluate((a, id) => a.select(id), name)
    const tab = page.getByRole('tabpanel')
    const group = tab.locator(name === 'Picker' ? '.sl-calendar-panel' : '.sl-form-body')
    expect(await group.first().boundingBox()).toEqual({ x: 16, y: 126, width: 370, height })
    await expect(group.first()).toHaveCSS('border-radius', name === 'Picker' ? '13px' : '26px')
    if (name === 'Sliders') {
      expect(await group.last().boundingBox()).toEqual({ x: 16, y: 292, width: 370, height })
    }
    const title = (await tab.getByRole('heading', { level: 1 }).boundingBox())!
    expect([title.x + title.width / 2, title.y + title.height / 2]).toEqual([201, 84])
  }
})

test('split settings retain field selection through the keyboard, list style changes and a fold', async ({
  page,
}) => {
  const app = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const host = ui.createScene<string>(document.querySelector('main')!, () => {})
    const children = Array.from({ length: 4 }, (_, i): View<string> => ({
      kind: 'formField',
      label: 'Field ' + i,
      value: 'Text',
      on: 'edit',
      clearButton: 'Clear',
    }))
    const draw = (listStyle?: ListStyle) =>
      host.update({
        kind: 'themed',
        theme: { name: 'hig', kitColors: true },
        base: {
          kind: 'split',
          current: 'detail',
          showSidebar: false,
          back: 'back',
          dismiss: 'dismiss',
          sidebar: { title: 'Sidebar', body: { kind: 'text', text: 'Sidebar' } },
          content: { title: 'Settings', body: { kind: 'text', text: 'Settings' } },
          detail: {
            title: 'Text Fields',
            titleDisplayMode: 'inline',
            body: {
              kind: 'styled',
              style: { labelsHidden: true, listStyle },
              body: { kind: 'section', title: '', children },
            },
          },
        },
      })
    draw()
    return { draw }
  }, './index.js')
  const group = page.locator('.sl-form-body')
  const original = { x: 16, y: 126, width: 370, height: 208 }
  expect(await group.boundingBox()).toEqual(original)
  const field = page.getByRole('textbox', { name: 'Field 3' })
  await field.focus()
  const saved = await field.evaluateHandle(el => {
    ;(el as HTMLInputElement).setSelectionRange(1, 3)
    Object.defineProperty(visualViewport!, 'height', { value: 402, configurable: true })
    visualViewport!.dispatchEvent(new Event('resize'))
    return el
  })
  const html = page.locator('html')
  await expect(html).toHaveAttribute('data-sl-keyboard', '')
  expect(await group.boundingBox()).toEqual(original)
  await app.evaluate(a => a.draw('fullWidth'))
  expect(await group.boundingBox()).toMatchObject({ x: 0, width: 402, height: 208 })
  await expect(field).toBeFocused()
  await expect(field).toBeInViewport({ ratio: 1 })
  await app.evaluate(a => a.draw('insetGrouped'))
  expect(await group.boundingBox()).toMatchObject({ x: 20, width: 362, height: 208 })
  await app.evaluate(a => a.draw())
  await page.evaluate(() => {
    Reflect.deleteProperty(visualViewport!, 'height')
    visualViewport!.dispatchEvent(new Event('resize'))
  })
  await expect(html).not.toHaveAttribute('data-sl-keyboard', '')
  await page.setViewportSize({ width: 1208, height: 834 })
  await expect(html).toHaveAttribute('data-sl-layout', 'columns')
  await expect(group).toHaveCSS('width', '648px')
  await page.setViewportSize(size)
  await expect(html).toHaveAttribute('data-sl-layout', 'stack')
  expect(await group.boundingBox()).toEqual(original)
  expect(await saved.evaluate(el => el === document.activeElement)).toBe(true)
  await expect(field).toHaveJSProperty('selectionStart', 1)
  await expect(field).toHaveJSProperty('selectionEnd', 3)
})

test('a label can include the value while the stepper retains its accessible output and button events', async ({
  page,
}) => {
  const app = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const events: UiEvent<string>[] = []
    const host = ui.createScene<string>(document.querySelector('main')!, event => events.push(event))
    const draw = (value = 2, verbose = false) => {
      const label = verbose ? 'Количество путешественников в одной группе ' + value : value + ' guests'
      host.update({
        kind: 'themed',
        theme: { name: 'hig' },
        base: {
          kind: 'page',
          title: 'Steppers',
          titleDisplayMode: 'inline',
          body: {
            kind: 'styled',
            style: { valueLabelHidden: true },
            body: {
              kind: 'section',
              title: '',
              children: [
                { kind: 'stepper', label, value, min: 1, max: 8, on: 'count' },
                {
                  kind: 'styled',
                  style: { valueLabelHidden: false },
                  body: { kind: 'stepper', label: 'Other', value, min: 1, max: 8, on: 'second' },
                },
                { kind: 'progress', label: 'Completed', value, total: 8 },
                { kind: 'slider', label: 'Volume', value, min: 0, max: 8, on: 'volume' },
              ],
            },
          },
        },
      })
    }
    draw()
    return { draw, events: () => events }
  }, './index.js')
  const step = page.getByRole('group', { name: '2 guests' })
  await expect(step).toHaveCSS('height', '52px')
  await expect(step.getByText('2 guests', { exact: true })).toBeVisible()
  await expect(step.getByRole('status')).toHaveText('2')
  await expect(step.getByRole('status')).toHaveCSS('width', '1px')
  await expect(page.locator('output').last()).not.toHaveCSS('width', '1px')
  await expect(page.getByRole('progressbar', { name: 'Completed' })).toHaveAttribute('aria-valuenow', '2')
  await expect(page.getByRole('slider', { name: 'Volume' })).toHaveValue('2')
  await step.getByRole('button', { name: '2 guests +1' }).tap()
  expect(await app.evaluate(a => a.events())).toContainEqual({ input: ['count', '3'] })
  await page.setViewportSize({ width: 320, height: 640 })
  await page.evaluate(() => {
    document.documentElement.dir = 'rtl'
    document.documentElement.style.fontSize = '21px'
  })
  await app.evaluate(a => a.draw(3, true))
  const expanded = page.locator('.sl-stepper').first()
  expect((await expanded.boundingBox())!.height).toBeGreaterThan(52)
  expect(await expanded.evaluate(e => e.scrollWidth <= e.clientWidth)).toBe(true)
  await expect(expanded.getByRole('status')).toHaveText('3')
  await expect(expanded.getByRole('button').last()).toBeInViewport()
})

test('calendar, date and time controls share the settings insets without double padding', async ({
  page,
}) => {
  await page.evaluate(async entry => {
    const ui: UI = await import(entry)
    const host = ui.createScene<string>(document.querySelector('main')!, () => {})
    const control = (mode: 'date' | 'time' | 'datetime-local'): View<string> => ({
      kind: 'datePicker',
      label: 'Title',
      mode,
      value: '',
      on: mode,
    })
    host.update({
      kind: 'themed',
      theme: { name: 'hig' },
      base: {
        kind: 'page',
        title: 'Title',
        titleDisplayMode: 'inline',
        body: {
          kind: 'styled',
          style: { layout: { gap: 10 } },
          body: {
            kind: 'column',
            children: [
              {
                kind: 'section',
                title: '',
                children: [
                  {
                    kind: 'calendar',
                    label: 'Date',
                    value: '2026-04-20',
                    time: ['Time', '09:41', 'clock'],
                    on: 'day',
                  },
                ],
              },
              {
                kind: 'section',
                title: '',
                children: [control('datetime-local'), control('time'), control('date')],
              },
            ],
          },
        },
      },
    })
  }, './index.js')
  const group = page.locator('.sl-form-body')
  const panel = page.locator('.sl-calendar-panel')
  expect(await panel.boundingBox()).toEqual({ x: 16, y: 126, width: 370, height: 377 })
  await expect(panel).toHaveCSS('border-radius', '26px')
  expect(await group.nth(1).boundingBox()).toEqual({ x: 16, y: 513, width: 370, height: 156 })
})

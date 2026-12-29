import { test, expect, phone, openRuntime } from './ui-fixtures'
import type { View, UiEvent, Theme } from '@sloy/ui'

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

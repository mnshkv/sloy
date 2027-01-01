import { expect, test, phone, openRuntime } from './ui-fixtures'
import type { Page } from '@playwright/test'
import type { Calendar, Scene, UiEvent, View } from '@sloy/ui'

const size = { width: 402, height: 874 }
test.use({ ...phone, viewport: size, screen: size, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)
test.beforeEach(async ({ page }) => {
  await page.addStyleTag({ url: './themes.css' })
})
const april: Calendar<string> = {
  kind: 'calendar',
  label: 'Departure',
  value: '2026-04-20',
  today: '2026-04-01',
  on: 'day',
  firstWeekday: 'sunday',
}
const day = (page: Page, value: string) => page.locator(`[data-day="${value}"]`)
async function start(page: Page, initial: Calendar<string> = april, lang = 'en-US') {
  return page.evaluateHandle(
    async ({ initial, lang, entry }) => {
      const { createScene }: typeof import('@sloy/ui') = await import(entry)
      document.documentElement.lang = lang
      const events: UiEvent<string>[] = []
      const host = createScene<string>(document.querySelector('main')!, event => events.push(event), {
        externalBack: true,
      })
      function render(
        calendar: Calendar<string> | null,
        options: { sheet?: boolean; disabled?: boolean; material?: boolean } = {},
      ) {
        let body: View<string> = calendar ?? { kind: 'text', text: 'Closed' }
        if (options.disabled) body = { kind: 'styled', style: { disabled: true }, body }
        const base: Scene<string> = {
          kind: 'page',
          title: 'Reservation',
          body: options.sheet ? { kind: 'text', text: 'Parent' } : body,
        }
        host.update({
          kind: 'themed',
          theme: options.material ? { name: 'material3' } : { name: 'hig', kitColors: true },
          base: options.sheet
            ? {
                kind: 'presented',
                base,
                sheet: { id: 'booking', title: 'Booking', cancel: 'close', confirm: 'save', body },
              }
            : base,
        })
      }
      render(initial)
      return { events, host, render }
    },
    { initial, lang, entry: './index.js' },
  )
}

test('April uses the measured inline and compact layouts and an independent time binding', async ({
  page,
}) => {
  const view: Calendar<string> = { ...april, time: ['Time', '09:41', 'time'] }
  const h = await start(page, view)
  const panel = page.locator('.sl-calendar-panel')
  const grid = page.getByRole('grid', { name: 'Departure, April 2026' })
  await expect(grid.getByRole('gridcell')).toHaveCount(30)
  await expect(grid.getByRole('columnheader')).toHaveText(['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'])
  await expect(day(page, april.today!)).toHaveAttribute('aria-current', 'date')
  await expect(day(page, april.value)).toHaveAttribute('aria-selected', 'true')
  await expect(day(page, april.value).locator('span')).toHaveCSS('width', '38px')
  await expect(panel).toHaveCSS('height', '377px')
  await expect(grid).toHaveCSS('height', '285px')
  await expect(page.locator('.sl-calendar-clock')).toHaveCSS('height', '52px')
  const preview = page.locator('.sl-calendar-clock sloy-date-field > span')
  await expect(preview).toHaveText('9:41 AM')
  await expect(preview).toHaveCSS('height', '34px')
  await h.evaluate((h, v) => h.render({ ...v, style: 'compact' }), view)
  const trigger = page.getByRole('button', { name: 'Departure, Apr 20, 2026' })
  await expect(panel).toHaveCount(0)
  await trigger.tap()
  await expect(panel).toHaveCSS('width', '370px')
  await expect(panel).toHaveCSS('height', '377px')
  const panelBox = (await panel.boundingBox())!
  const todayBox = (await day(page, april.today!).locator('span').boundingBox())!
  // Rounded gaps keep the middle cell on the exact 166px column in WebKit too.
  expect([todayBox.x - panelBox.x, todayBox.y - panelBox.y, todayBox.width, todayBox.height]).toEqual([
    166, 75, 38, 38,
  ])
  await day(page, '2026-04-09').tap()
  const time = page.getByLabel('Time', { exact: true })
  await expect(time).toHaveValue('09:41')
  await expect(time).toHaveAccessibleName('Time')
  await expect(time).toHaveCSS('height', '44px')
  await expect(preview).toHaveText('9:41 AM')
  await expect(preview).toBeVisible()
  await time.fill('19:27')
  await expect(preview).toHaveText('7:27 PM')
  expect(await h.evaluate(h => h.events)).toEqual([
    { input: ['day', '2026-04-09'] },
    { input: ['time', '19:27'] },
  ])
  await h.evaluate(
    (h, v) =>
      h.render({ ...v, style: 'compact', value: '2026-04-09', time: ['Time', '19:27', 'new-time'] }),
    view,
  )
  await expect(day(page, '2026-04-09')).toHaveAttribute('aria-selected', 'true')
  await time.fill('20:01')
  expect(await h.evaluate(h => h.events.at(-1))).toEqual({ input: ['new-time', '20:01'] })
  await expect(preview).toHaveText('8:01 PM')
  expect(await h.evaluate(h => h.host.handleBack())).toBe('handled')
  await expect(panel).toHaveCount(0)
})

test('the clock follows the calendar locale without changing the native time, focus or availability', async ({
  page,
}) => {
  const view: Calendar<string> = { ...april, time: ['Time', '19:41', 'clock'] }
  const h = await start(page, view)
  const time = page.getByLabel('Time', { exact: true })
  const preview = page.locator('.sl-calendar-clock sloy-date-field > span')
  const input = (await time.elementHandle())!
  await expect(preview).toHaveText('7:41 PM')
  await time.focus()
  await expect(preview).toBeHidden()
  await h.evaluate((h, v) => {
    document.documentElement.lang = 'en-GB'
    h.render(v)
  }, view)
  expect(await input.evaluate(n => document.activeElement === n)).toBe(true)
  await expect(time).toHaveValue('19:41')
  await h.evaluate((h, v) => h.render(v, { material: true }), view)
  expect(await input.evaluate(n => document.activeElement === n)).toBe(true)
  await expect(time).toHaveCSS('height', '48px')
  await h.evaluate((h, v) => h.render(v), view)
  expect(await input.evaluate(n => document.activeElement === n)).toBe(true)
  await day(page, april.value).focus()
  await expect(preview).toHaveText('19:41')
  await expect(preview).toBeVisible()
  await h.evaluate((h, v) => h.render(v, { disabled: true }), view)
  await expect(time).toBeDisabled()
  await h.evaluate((h, v) => h.render(v, { material: true }), view)
  await expect(time).toBeEnabled()
  await expect(time).toHaveCSS('opacity', '1')
  await expect(preview).toBeHidden()
  expect(await h.evaluate(h => h.events)).toEqual([])
})

test('a calendar inherits its container language on mount and keeps the live RTL popup in sync', async ({
  page,
}) => {
  const main = page.locator('main')
  await main.evaluate(el => {
    el.setAttribute('lang', 'en-US')
    el.setAttribute('dir', 'rtl')
  })
  const view: Calendar<string> = { ...april, firstWeekday: undefined, time: ['Time', '09:41', 'time'] }
  const h = await start(page, view, 'ru-RU')
  await expect(page.getByRole('grid', { name: 'Departure, April 2026' })).toBeVisible()
  const preview = page.locator('.sl-calendar-clock sloy-date-field > span')
  await expect(preview).toHaveText('9:41 AM')
  await h.evaluate((h, v) => h.render({ ...v, style: 'compact' }), view)
  const trigger = page.locator('.sl-calendar-trigger')
  await expect(trigger).toHaveAccessibleName('Departure, Apr 20, 2026')
  await trigger.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Departure' })
  await expect(dialog).toHaveAttribute('lang', 'en-US')
  await expect(dialog).toHaveCSS('direction', 'rtl')
  await expect(day(page, april.value)).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect(day(page, '2026-04-21')).toBeFocused()
  await main.evaluate(el => el.setAttribute('lang', 'en-GB'))
  await expect(dialog).toHaveAttribute('lang', 'en-GB')
  await expect(dialog.getByRole('columnheader').first()).toHaveText('MON')
  await expect(trigger).toHaveAttribute('aria-label', 'Departure, 20 Apr 2026')
  await expect(day(page, april.value)).toHaveAttribute('aria-selected', 'true')
  await expect(day(page, '2026-04-21')).toBeFocused()
  await expect(preview).toHaveText('09:41')
  const time = dialog.getByLabel('Time', { exact: true })
  await time.fill('22:13')
  await main.evaluate(el => {
    el.setAttribute('lang', 'en-US')
    el.setAttribute('dir', 'ltr')
  })
  await expect(dialog).toHaveCSS('direction', 'ltr')
  await expect(time).toHaveValue('22:13')
  await expect(preview).toHaveText('10:13 PM')
  await expect(day(page, april.value)).toHaveAttribute('aria-selected', 'true')
  expect(await h.evaluate(h => h.events)).toEqual([{ input: ['time', '22:13'] }])
  expect(await h.evaluate(h => h.host.handleBack())).toBe('handled')
  await expect(trigger).toBeFocused()
})

test('keyboard browsing preserves leap days, range edges and the latest on binding', async ({ page }) => {
  const date = { ...april, value: '2024-01-31', min: '2024-01-30', max: '2024-03-03' }
  const h = await start(page, date)
  await expect(day(page, '2024-01-29')).toBeDisabled()
  await expect(page.getByRole('button', { name: 'December 2023' })).toBeDisabled()
  await day(page, date.value).press('PageDown')
  const leap = day(page, '2024-02-29')
  await expect(leap).toBeFocused()
  await h.evaluate((h, v) => h.render({ ...v, on: 'new' }), date)
  await expect(leap).toBeFocused()
  await leap.press('End')
  await expect(day(page, '2024-03-02')).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(day(page, date.max)).toBeFocused()
  await expect(page.getByRole('button', { name: 'April 2024' })).toBeDisabled()
  await page.keyboard.press('Shift+PageUp')
  await expect(day(page, date.min)).toBeFocused()
  await page.keyboard.press('Home')
  await expect(day(page, date.min)).toBeFocused()
  expect(await h.evaluate(h => h.events)).toEqual([])
  await page.keyboard.press('Enter')
  expect(await h.evaluate(h => h.events)).toEqual([{ input: ['new', date.min] }])
  await expect(page.locator('[role=gridcell][tabindex="0"]')).toHaveCount(1)
})

test('compact picker returns to its owner on selection, Escape, Back or removal', async ({ page }) => {
  const compact: Calendar<string> = { ...april, style: 'compact' }
  const h = await start(page, compact)
  const trigger = page.locator('.sl-calendar-trigger')
  const dialog = page.getByRole('dialog', { name: 'Departure' })
  await trigger.press('Enter')
  await expect(day(page, april.value)).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Space')
  await expect(dialog).toHaveCount(0)
  await expect(trigger).toBeFocused()
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  await trigger.tap()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await h.evaluate((h, v) => h.render(v, { sheet: true }), compact)
  await trigger.tap()
  await expect(dialog).toBeVisible()
  expect(await h.evaluate(h => h.host.handleBack())).toBe('handled')
  await expect(page.locator('.sl-sheet')).toBeVisible()
  await expect(dialog).toHaveCount(0)
  await trigger.tap()
  const stale = await day(page, '2026-04-02').elementHandle()
  await h.evaluate(h => h.render(null))
  await expect(dialog).toHaveCount(0)
  await stale!.evaluate(e => (e as HTMLButtonElement).click())
  expect(await h.evaluate(h => h.events)).toEqual([{ input: ['day', '2026-04-19'] }])
  await h.evaluate(h => h.host.dispose())
})

test('month and year jump browse within bounds, Enter and Escape leave the jump, selection is explicit', async ({
  page,
}) => {
  const h = await start(page, { ...april, min: '2023-12-01', max: '2027-05-31' })
  const title = page.locator('.sl-calendar-title')
  await title.tap()
  const year = page.getByRole('spinbutton')
  await expect(year).toHaveValue('2026')
  await page.getByRole('combobox').selectOption({ index: 1 })
  await year.fill('2024')
  await year.press('Enter')
  await expect(day(page, '2024-02-20')).toBeFocused()
  await title.tap()
  await year.fill('2027')
  await year.press('Tab')
  await expect(page.locator('option').nth(5)).toBeDisabled()
  await year.press('Escape')
  await expect(day(page, '2027-02-20')).toBeFocused()
  expect(await h.evaluate(h => h.events)).toEqual([])
  await day(page, '2027-02-02').tap()
  expect(await h.evaluate(h => h.events)).toEqual([{ input: ['day', '2027-02-02'] }])
})

test('localized first day, RTL, narrow six-week months and dynamic type', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  const value: Calendar<string> = { ...april, firstWeekday: undefined, value: '2026-03-01' }
  const h = await start(page, value, 'ru-RU')
  await expect(page.getByRole('columnheader').first()).toHaveText('ПН')
  await expect(page.getByRole('row')).toHaveCount(7)
  await page.evaluate(() => {
    document.documentElement.dir = 'rtl'
    document.documentElement.style.fontSize = '20px'
  })
  await day(page, value.value).press('ArrowLeft')
  await expect(day(page, '2026-03-02')).toBeFocused()
  await expect(page.locator('.sl-calendar-clock')).toBeHidden()
  await h.evaluate((h, v) => h.render({ ...v, style: 'compact' }, { material: true }), value)
  await page.locator('.sl-calendar-trigger').tap()
  await expect(page.locator('.sl-calendar-panel')).toHaveCSS('width', '300px')
  const clipped = await page.locator('.sl-calendar-panel').evaluate(el => el.scrollWidth > el.clientWidth)
  expect(clipped).toBe(false)
  await day(page, '2026-03-31').tap()
  expect(await h.evaluate(h => h.events)).toEqual([{ input: ['day', '2026-03-31'] }])
})

test('invalid day and min/max, disabled state and years below 100 cannot roll over or dispatch stale actions', async ({
  page,
}) => {
  const h = await start(page, { ...april, value: '2026-02-29', today: '2026-04-10' }, 'bad locale')
  await expect(day(page, '2026-04-10')).toHaveAttribute('tabindex', '0')
  await expect(page.locator('[role=gridcell][aria-selected=true]')).toHaveCount(0)
  await h.evaluate((h, v) => h.render({ ...v, value: '0001-01-01' }), april)
  await expect(day(page, '0001-01-01')).toHaveAttribute('tabindex', '0')
  await day(page, '0001-01-01').press('ArrowLeft')
  await expect(day(page, '0001-01-01')).toBeFocused()
  await h.evaluate((h, v) => h.render({ ...v, value: '9999-12-31' }), april)
  await day(page, '9999-12-31').press('ArrowRight')
  await expect(day(page, '9999-12-31')).toBeFocused()
  await h.evaluate((h, v) => h.render({ ...v, min: '2027-01-01', max: '2026-01-01' }), april)
  await expect(page.locator('.sl-calendar-grid button:enabled')).toHaveCount(0)
  await h.evaluate((h, v) => h.render(v, { disabled: true }), april)
  await expect(page.locator('.sl-calendar button:enabled')).toHaveCount(0)
  await day(page, april.value).dispatchEvent('click')
  expect(await h.evaluate(h => h.events)).toEqual([])
})

import { pathToFileURL } from 'node:url'
import { test, expect, action, duo } from './ui-fixtures'
import type { Page } from '@playwright/test'

function catalog(page: Page) {
  const content = page.locator('[data-column=content]')
  const detail = page.locator('[data-column=detail]')
  const example = (title: string) => action(content, title)
  const open = async (title: string) => {
    await example(title).click()
    await expect(detail.getByRole('heading', { name: title, exact: true })).toBeVisible()
  }
  return {
    content,
    detail,
    example,
    open,
    source: detail.locator('.sl-disclosure code'),
    log: detail.locator('code').last(),
  }
}

test.beforeEach(async ({ page }) => {
  await page.goto('./')
  await expect(page.locator('main')).toHaveAttribute('data-layout', /columns|split|stack/)
})

test('the reference runs every Rust preview, including keyboard controls and child actions', async ({
  page,
}) => {
  const { content, detail, example, open, source, log } = catalog(page)
  const routes = await content
    .locator('.sl-destination')
    .evaluateAll(rows => rows.map(row => row.getAttribute('aria-label')!))
  expect(routes).toHaveLength(46)
  expect(
    await content
      .locator('.sl-destination')
      .evaluateAll(nodes =>
        nodes
          .filter(
            node =>
              !getComputedStyle(node.querySelector('.sl-symbol')!, '::before').maskImage.includes('url('),
          )
          .map(node => node.getAttribute('aria-label')),
      ),
  ).toEqual([])
  expect(new Set(routes).size).toBe(routes.length)
  for (const entry of routes) {
    await open(entry)
    await expect(example(entry)).toHaveAttribute('aria-current', 'page')
    await expect(source).toContainText('View::')
    await expect(content.locator('[aria-current=page]')).toHaveCount(1)
  }
  await open('FormField')
  const seat = detail.getByRole('textbox', { name: 'Номер места', exact: true })
  await expect(source).toContainText('FormField::new')
  await expect(seat).toHaveAttribute('inputmode', 'numeric')
  await expect(seat).toHaveAccessibleDescription('Номер указан на билете')
  await seat.fill('9')
  await action(detail, 'Выбрать место').click()
  await expect(seat).toHaveAttribute('aria-invalid', 'true')
  await expect(seat).toHaveAccessibleDescription('Введите три цифры')
  await seat.fill('007')
  await expect(seat).not.toHaveAttribute('aria-invalid', 'true')
  await seat.press('Enter')
  await expect(seat).toBeFocused()
  await expect(seat).toHaveValue('007')
  await expect(seat).toHaveAccessibleDescription('Выбрано место 007')
  await expect(log).toContainText('Edit(Submit)')
  await open('Segmented')
  const day = detail.getByRole('radio', { name: 'День' })
  const week = detail.getByRole('radio', { name: 'Неделя' })
  await day.press('ArrowRight')
  await expect(week).toBeChecked()
  await expect(week).toBeFocused()
  await expect(log).toContainText('Edit(Select)')
  await expect(log).toContainText('week')
  await expect(source).toContainText('View::segmented')
  await action(detail, 'Код на Rust').click()
  await expect(action(detail, 'Код на Rust')).toHaveAttribute('aria-expanded', 'false')
  await expect(detail.getByRole('code')).toHaveCount(1)
  await action(detail, 'Сбросить').click()
  await expect(day).toBeChecked()
  await expect(log).toHaveText('—')
  await open('Progress')
  await detail.getByRole('slider').press('ArrowRight')
  await expect(detail.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '5')
  await open('Disclosure')
  await action(detail, 'Параметры').click()
  const toggle = detail.getByRole('switch')
  await toggle.uncheck()
  await expect(toggle).not.toBeChecked()
  await expect(log).toContainText('Edit(Check)')
  await open('Motion')
  await action(detail, 'Изменить').click()
  await expect(detail.getByRole('heading', { name: 'Значение · 1' })).toBeVisible()
  await open('Destination')
  await action(detail, 'Stepper').click()
  await action(detail, 'Значение +1').click()
  await expect(detail.locator('output')).toHaveText('5')
})

test('search, composition, sibling identity and modal lifecycle run through real Wasm', async ({
  page,
}) => {
  const { content, detail, open, source, log } = catalog(page)
  const search = content.getByRole('searchbox')
  await search.fill('неизвестно')
  await expect(content.locator('.sl-destination')).toHaveCount(0)
  await expect(content.getByText('Компонентов с таким названием нет.')).toBeVisible()
  await search.fill('СТРОКА С ПОДТ')
  await expect(content.locator('.sl-destination')).toHaveCount(1)
  await search.press('Enter')
  const field = detail.getByRole('textbox')
  const node = await field.elementHandle()
  const code = await source.elementHandle()
  await field.fill('Слой <b>β</b>')
  await field.press('Enter')
  await expect(log).toHaveText('Action(Edit(Submit))')
  await expect(field).toBeFocused()
  await search.fill('')
  await expect(field).toHaveValue('Слой <b>β</b>')
  expect(await node!.evaluate(el => el.isConnected)).toBe(true)
  expect(await code!.evaluate(el => el.isConnected)).toBe(true)
  await open('Modal')
  await action(detail, 'Показать форму').click()
  const dialog = page.getByRole('dialog')
  const submit = action(dialog, 'Готово')
  await expect(dialog.getByRole('textbox')).toBeFocused()
  await expect(submit).toBeDisabled()
  await dialog.getByRole('textbox').fill('Черновик')
  await submit.click()
  await expect(dialog).toHaveCount(0)
  await expect(log).toHaveText('Action(Confirm)')
  await action(detail, 'Показать форму').click()
  await expect(dialog.getByRole('textbox')).toHaveValue('Черновик')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await action(page.locator('[data-column=sidebar]'), 'Навигация').click()
  await expect(content.locator('.sl-destination')).toHaveCount(4)
  await action(page.locator('[data-column=sidebar]'), 'Все компоненты').click()
  await expect(content.locator('.sl-destination')).toHaveCount(46)
})

test('a 1,000-row observed preview keeps its scroll position and produces no redundant DOM edits', async ({
  page,
}) => {
  const { detail, open, log } = catalog(page)
  await open('Windowed')
  const scroll = detail.locator('.sl-page-scroll')
  await scroll.evaluate(el => {
    el.scrollTop = el.scrollHeight
  })
  const last = action(detail, 'Строка 1000')
  await expect(last).toBeVisible()
  expect(await detail.locator('.sl-window-row').count()).toBeLessThan(40)
  await last.scrollIntoViewIfNeeded()
  const position = await scroll.evaluate(el => el.scrollTop)
  const recorder = await detail.locator('.sl-window').evaluateHandle(el => {
    let count = 0
    const observer = new MutationObserver(records => {
      count += records.length
    })
    observer.observe(el, { childList: true, subtree: true, attributes: true, characterData: true })
    return () => {
      observer.disconnect()
      return count
    }
  })
  await expect(last).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(last).toHaveCSS('text-align', 'start')
  const item = await last.elementHandle()
  await last.click()
  await expect(log).toContainText('Choose(1000)')
  expect(await recorder.evaluate(stop => stop())).toBe(0)
  expect(await item!.evaluate(el => el.isConnected)).toBe(true)
  expect(await scroll.evaluate(el => el.scrollTop)).toBe(position)
  // A different destination has an independent reading position.
  await open('Theme')
  await expect.poll(() => scroll.evaluate(el => el.scrollTop)).toBe(0)
  await expect(detail.locator('.sl-window-row')).toHaveCount(0)
  await open('Button')
  await action(detail, 'Нажатий · 0').click()
  await expect(action(detail, 'Нажатий · 1')).toBeVisible()
})

for (const width of [382, 466])
  test.describe('compact ' + width, () => {
    test.use({ ...duo, viewport: { width, height: 678 }, colorScheme: 'dark', reducedMotion: 'reduce' })
    test('right rail stays inside the available screen during push, pop and resize', async ({ page }) => {
      const { content, detail, open } = catalog(page)
      const root = page.locator('main')
      await expect(page.locator('html')).toHaveAttribute(
        'data-sl-side-bar',
        width === 466 ? 'shared' : 'reserved',
      )
      await expect(root).toHaveAttribute('data-axis', 'vertical')
      await open('Segmented')
      const back = action(detail, 'Компоненты')
      const rect = await back.boundingBox()
      expect(rect!.x).toBeGreaterThan(width - 100)
      expect(rect!.x + rect!.width).toBeLessThanOrEqual(width)
      await detail.getByRole('radio', { name: 'Месяц' }).tap()
      await back.tap()
      await expect(root).toHaveAttribute('data-current', 'content')
      await action(content, 'Разделы').tap()
      await action(page, 'К списку').tap()
      await action(content, 'Разделы').tap()
      await action(page, 'Ввод').tap()
      await open('TextEditor')
      const input = detail.getByRole('textbox')
      await input.fill('текст\nの')
      await page.setViewportSize({ width: 930, height: 678 })
      await expect(root).toHaveAttribute('data-layout', 'split')
      await expect(input).toHaveValue('текст\nの')
      await page.setViewportSize({ width, height: 678 })
      // A wide touch display and a single panel can both use a vertical bar.
      // Wait for the viewport projection before inspecting the restored column.
      await expect(root).toHaveAttribute('data-layout', 'stack')
      await expect(root).toHaveAttribute('data-axis', 'vertical')
      await expect(input).toBeFocused()
      await expect(input).toHaveValue('текст\nの')
      expect(await detail.locator('.sl-page-scroll').evaluate(el => el.scrollWidth - el.clientWidth)).toBe(
        0,
      )
    })
  })

test('live appearance changes apply to the sheet, can be cancelled and export the chosen Rust values', async ({
  page,
}) => {
  const { detail, open } = catalog(page)
  await open('Button')
  const html = page.locator('html')
  const show = action(detail, 'Оформление')
  const main = action(detail, 'Нажатий · 0')
  const button = await main.elementHandle()
  const dialog = page.getByRole('dialog')
  await expect(html).toHaveAttribute('data-sl-theme', 'hig')
  await show.click()
  await dialog.getByRole('radio', { name: 'Material 3' }).click()
  await expect(html).toHaveAttribute('data-sl-theme', 'material3')
  const sample = dialog.locator('[data-sl-style=sample-button]')
  await expect(sample).toHaveCSS('border-radius', '24px')
  await expect(dialog).toHaveCSS('background-color', 'rgb(254, 247, 255)')
  await expect(dialog.getByRole('heading', { name: 'Пример оформления' })).toHaveCSS(
    'font-family',
    /Roboto/,
  )
  await expect(sample).toHaveCSS('font-family', /Roboto/)
  await action(dialog, 'Отмена').click()
  await expect(html).toHaveAttribute('data-sl-theme', 'hig')
  await expect(main).toHaveCSS('border-radius', '16px')
  await show.click()
  await dialog.getByRole('radio', { name: 'Material 3' }).click()
  const radius = dialog.getByRole('slider', { name: 'Скругление' })
  await radius.press('ArrowRight')
  await expect(radius).toBeFocused()
  await expect(sample).toHaveCSS('border-radius', '25px')
  await dialog.getByRole('combobox', { name: 'Стиль кнопки' }).selectOption('bordered')
  await expect(sample).toHaveAttribute('data-sl-button-style', 'bordered')
  await sample.click()
  await expect(sample).toHaveText('Нажатий · 1')
  await action(dialog, 'Код для проекта').click()
  const source = dialog.locator('code')
  await expect(source).toContainText('Theme::material3()')
  await expect(source).toContainText('.radius(25)')
  await expect(source).toContainText('ButtonStyle::Bordered')
  // Capture writes in this test context only. Never use the system clipboard.
  const written = await page.evaluateHandle(() => {
    let copied = ''
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (value: string) => {
          copied = value
        },
      },
    })
    return () => copied
  })
  await action(dialog, 'Копировать').click()
  await expect(action(dialog, 'Скопировано')).toBeVisible()
  expect(await written.evaluate(get => get())).toBe(await source.textContent())
  await action(dialog, 'Готово').click()
  await expect(dialog).toHaveCount(0)
  await expect(html).toHaveAttribute('data-sl-theme', 'material3')
  await expect(main).toHaveCSS('border-radius', '25px')
  await expect(main).toHaveAttribute('data-sl-button-style', 'bordered')
  expect(await button!.evaluate(el => el.isConnected)).toBe(true)
  await main.click()
  await expect(action(detail, 'Нажатий · 1')).toBeVisible()
  await open('Theme')
  const local = detail.locator('[data-sl-style=sample-section]')
  await expect(local).toHaveAttribute('data-sl-theme', 'hig')
  await expect(local).toHaveCSS('border-radius', '16px')
  await expect(local).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await expect(html).toHaveAttribute('data-sl-theme', 'material3')
  await show.click()
  await action(dialog, 'Вернуть исходный вид').click()
  await action(dialog, 'Готово').click()
  await expect(html).toHaveAttribute('data-sl-theme', 'hig')
})

test.describe('appearance editor on a narrow display', () => {
  test.use({ ...duo, colorScheme: 'dark', reducedMotion: 'reduce' })
  test('the dark preset fits the keyboard-sized panel and allows manual copy if clipboard access fails', async ({
    page,
  }) => {
    const { content } = catalog(page)
    await action(content, 'Оформление').tap()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('radio', { name: 'Material 3' }).tap()
    // A compact modal sheet uses Surface Container Low in the dark M3 palette.
    await expect(dialog).toHaveCSS('background-color', 'rgb(29, 27, 32)')
    const sample = dialog.locator('[data-sl-style=sample-button]')
    await expect(sample).toHaveCSS('background-color', 'rgb(208, 188, 255)')
    await dialog.getByRole('slider', { name: 'Высота кнопки' }).press('End')
    await expect(sample).toHaveCSS('min-height', '64px')
    await action(dialog, 'Код для проекта').tap()
    await page.evaluate(() =>
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async () => {
            throw Error('Denied')
          },
        },
      }),
    )
    await action(dialog, 'Копировать').tap()
    await expect(action(dialog, 'Текст выделен')).toBeVisible()
    expect(await page.evaluate(() => document.getSelection()?.toString())).toContain('control_height(64)')
    expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0)
    await action(dialog, 'Готово').tap()
    await expect(dialog).toHaveCount(0)
    await expect(page.locator('main')).toHaveAttribute('data-axis', 'vertical')
  })
})

test('the theme reference edits both accents offline and preserves the live sample', async ({ page }) => {
  await page.setViewportSize({ width: 355, height: 680 })
  await page.goto('./themes.html')
  await page.context().setOffline(true)
  const hex = page.getByRole('textbox', { name: 'Цвет в HEX' })
  const mode = page.getByRole('checkbox', { name: 'Тёмная' })
  const button = action(page, 'Применить')
  const source = page.locator('code')
  await mode.uncheck()
  await expect(hex).toHaveValue('#0088ff')
  await action(page, 'Material 3').click()
  await expect(button).toHaveCSS('background-color', 'rgb(103, 80, 164)')
  await expect(button).toHaveCSS('border-radius', '24px')
  await expect(source).toContainText('Theme::material3()')
  await page.getByRole('radio', { name: 'Месяц' }).click()
  await page.getByRole('switch').uncheck()
  await action(page, 'Повторы +1').click()
  const start = await button.elementHandle()
  await hex.fill('FFFFFF')
  await expect(page.getByRole('status').filter({ hasText: 'Низкий контраст' })).toBeVisible()
  await hex.fill('#143581')
  await expect(button).toHaveCSS('background-color', 'rgb(20, 53, 129)')
  await expect(source).toContainText('0x143581, 0xd0bcff')
  await action(page, 'theme.css').click()
  await expect(source).toContainText('#143581, #d0bcff')
  // A local HTML file or embedded document can lack clipboard permissions.
  // The real source must be selected inside the shadow root, including newlines.
  await page.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined }),
  )
  await action(page, 'Копировать CSS').click()
  await expect(action(page, 'Код выделен')).toBeVisible()
  expect(await page.evaluate(() => document.getSelection()?.toString())).toBe(await source.textContent())
  await action(page, 'Material 3').click()
  await expect(hex).toHaveValue('#143581')
  await mode.check()
  await expect(hex).toHaveValue('#d0bcff')
  await expect(button).toHaveCSS('background-color', 'rgb(208, 188, 255)')
  await hex.fill('e4b8ff')
  await expect(source).toContainText('#143581, #e4b8ff')
  await expect(button).toHaveCSS('color', 'rgb(0, 0, 0)')
  await hex.fill('#xyz')
  await expect(hex).toHaveAttribute('aria-invalid', 'true')
  await hex.press('Escape')
  await expect(hex).toHaveValue('#e4b8ff')
  await mode.uncheck()
  await expect(hex).toHaveValue('#143581')
  await page.getByRole('slider', { name: 'Скругление' }).press('Home')
  await page.getByRole('slider', { name: 'Интервал' }).press('ArrowLeft')
  await page.getByRole('slider', { name: 'Высота кнопки' }).press('End')
  await expect(button).toHaveCSS('border-radius', '0px')
  await expect(button).toHaveCSS('min-height', '64px')
  await expect(source).toContainText('--sl-spacing: 19px')
  await page.getByRole('combobox', { name: 'Стиль кнопки' }).selectOption('tinted')
  await expect(source).toContainText('ButtonStyle::Tinted')
  await expect(source).toContainText('.control_height(64)')
  await expect(button).toHaveCSS('color', 'rgb(74, 68, 89)')
  expect(await start!.evaluate(el => el.isConnected)).toBe(true)
  await expect(page.getByRole('radio', { name: 'Месяц' })).toBeChecked()
  await expect(page.getByRole('switch')).not.toBeChecked()
  await expect(page.getByRole('group', { name: 'Повторы' }).locator('output')).toHaveText('3')
  await button.click()
  await expect(action(page, 'Готово ✓')).toBeVisible()
  await action(page, 'Сбросить').click()
  await expect(hex).toHaveValue('#6750a4')
  await expect(button).toHaveCSS('min-height', '48px')
  await action(page, 'HIG').click()
  await expect(button).toHaveCSS('border-radius', '16px')
  await expect(page.getByRole('heading')).toHaveCSS('font-family', /apple-system|Helvetica Neue/)
  for (const width of [320, 382, 466, 700, 728, 1200]) {
    await page.setViewportSize({ width, height: 650 })
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(0)
  }
})

test('the portable catalog loads the same Rust model from a single file without a network or sibling assets', async ({
  page,
}) => {
  const file = pathToFileURL('examples/catalog/dist/catalog.html').href
  const other: string[] = []
  page.on('request', request => {
    const url = request.url()
    if (url !== file && !url.startsWith('data:')) other.push(url.slice(0, 120))
  })
  await page.context().setOffline(true)
  await page.goto(file)
  await expect(page.locator('.sl-destination')).toHaveCount(46)
  const { detail, log, open } = catalog(page)
  await open('Button')
  await action(detail, 'Нажатий · 0').click()
  await expect(log).toContainText('Edit(Increment)')
  await action(detail, 'Оформление').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('radio', { name: 'Material 3' }).click()
  await dialog.getByRole('combobox', { name: 'Стиль кнопки' }).selectOption('plain')
  await action(dialog, 'Готово').click()
  const button = action(detail, 'Нажатий · 1')
  await expect(button).toHaveCSS('color', 'rgb(103, 80, 164)')
  await expect(button).toHaveAttribute('data-sl-button-style', 'plain')
  await open('Image')
  const poster = detail.getByRole('img', { name: 'Закат над заливом' })
  await expect(poster).toHaveAttribute('data-loaded', '')
  await expect(poster.locator('img')).toHaveAttribute('src', /^data:image\//)
  await expect(poster.locator('img')).toHaveCSS('object-fit', 'cover')
  await detail.getByRole('switch', { name: 'Заполнить рамку' }).uncheck()
  await expect(poster.locator('img')).toHaveCSS('object-fit', 'contain')
  await open('Avatar')
  const field = detail.getByRole('textbox', { name: 'Имя', exact: true })
  await field.fill('Саша Иванов')
  await expect(detail.getByRole('img', { name: 'Саша Иванов' })).toHaveText('СИ')
  await expect(field).toBeFocused()
  await open('Windowed')
  await expect(action(detail, 'Строка 1')).toBeVisible()
  await page.setViewportSize({ width: 382, height: 678 })
  await expect(page.locator('main')).toHaveAttribute('data-layout', 'stack')
  await expect(detail.locator('.sl-window')).toBeVisible()
  expect(other).toEqual([])
})

test('custom roles round trip through Rust, the standalone editor and scoped presets', async ({ page }) => {
  const { detail, open } = catalog(page)
  await open('Theme')
  await action(detail, 'Оформление').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('radio')).toHaveCount(2)
  await action(dialog, 'Свои цвета').click()
  const palette = dialog.getByRole('combobox', { name: 'Палитра' })
  const role = dialog.getByRole('combobox', { name: 'Роль' })
  await palette.selectOption({ label: 'Жёлтый' })
  const light = dialog.getByRole('textbox', { name: 'Светлый · HEX' })
  const dark = dialog.getByRole('textbox', { name: 'Тёмный · HEX' })
  await expect(light).toHaveValue('#ffcc00')
  await expect(dark).toHaveValue('#ffd600')
  await light.fill('0292')
  await expect(light).toHaveAttribute('aria-invalid', 'true')
  await light.press('Escape')
  await expect(light).toHaveValue('#ffcc00')
  await light.fill('02112c')
  const sample = dialog.locator('[data-sl-style=sample-button]')
  await expect(sample).toHaveCSS('background-color', 'rgb(2, 17, 44)')
  await expect(sample).toHaveCSS('color', 'rgb(255, 255, 255)')
  await role.selectOption('onAccent')
  await expect(light).toHaveValue('#ffffff')
  await expect(dark).toHaveValue('#000000')
  await role.selectOption('panel')
  await dark.fill('#202434')
  await dialog.getByRole('radio', { name: 'Material 3' }).click()
  await expect(dark).toHaveValue('#202434')
  await action(dialog, 'Код для проекта').click()
  const source = await dialog.locator('code').textContent()
  expect(source).toContain('0x02112c, 0xffd600')
  expect(source).toContain('ColorRole::Panel')
  await action(dialog, 'Готово').click()
  await expect(page.locator('html')).toHaveAttribute('data-sl-theme', 'material3')
  await expect(detail.getByRole('switch')).toHaveCSS('width', '54px')
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(detail.locator('[data-sl-style=sample-section]')).toHaveCSS(
    'background-color',
    'rgb(28, 28, 30)',
  )
  await open('Switch')
  await expect(detail.getByRole('switch')).toHaveCSS('width', '52px')
  await expect(detail.getByRole('switch')).toHaveCSS('background-color', 'rgb(255, 214, 0)')
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('./themes.html')
  const hex = page.getByRole('textbox', { name: 'Цвет в HEX' })
  await page.getByRole('combobox', { name: 'Палитра' }).selectOption({ label: 'Жёлтый' })
  await hex.fill('02112c')
  await page.getByRole('combobox', { name: 'Роль' }).selectOption('panel')
  await page.getByRole('checkbox', { name: 'Тёмная' }).check()
  await hex.fill('202434')
  await action(page, 'Material 3').click()
  expect(await page.locator('code').textContent()).toBe(source)
  await action(page, 'Сбросить цвет').click()
  await expect(hex).toHaveValue('#211f26')
  await expect(page.locator('code')).not.toContainText('ColorRole')
  await expect(page.locator('code')).toContainText('0x02112c')
})

test('layout aliases find real Rust components and porting references keep the same state', async ({
  page,
}) => {
  const { content, detail, source, open } = catalog(page)
  const search = content.getByRole('searchbox')
  for (const [alias, entry] of [
    ['HStack', 'Row'],
    ['VStack', 'Column'],
    ['Box', 'ZStack'],
    ['Expanded', 'Flex'],
    ['LazyVGrid', 'Grid'],
    ['Modifier', 'Padding'],
    ['Flutter', 'Card'],
  ]) {
    await search.fill(alias)
    await expect(content.locator('.sl-destination')).toHaveCount(1)
    await open(entry)
  }
  const plus = action(detail, '+1')
  const chip = await plus.elementHandle()
  await plus.click()
  const language = detail.getByRole('combobox', { name: 'Язык' })
  for (const [key, sample] of [
    ['swift', 'HStack(spacing: 12)'],
    ['compose', '@Composable'],
    ['flutter', 'extends StatelessWidget'],
    ['rust', 'pub fn card<M>'],
  ]) {
    await language.selectOption(key)
    await expect(source).toContainText(sample)
    await expect(detail.getByText('Идей · 1')).toBeVisible()
  }
  expect(await chip!.evaluate(el => el.isConnected)).toBe(true)
  await plus.click()
  await expect(detail.getByText('Идей · 2')).toBeVisible()
  await search.fill('hex')
  await open('ColorPicker')
  const input = detail.getByRole('textbox', { name: 'Цвет · HEX' })
  await input.fill('#FF300A')
  await expect(detail.locator('input[type=color]')).toHaveValue('#ff300a')
  await expect(detail.locator('code').last()).toContainText('#ff300a')
  await expect(input).toBeFocused()
})

test('normal copyable text wraps on narrow screens and preserves the exact clipboard value', async ({
  page,
}) => {
  const { open, detail, source } = catalog(page)
  await open('CopyableText')
  await expect(source).toContainText('View::copyable_text')
  const sample = detail.locator('.sl-copyable-text')
  const body = sample.locator('p')
  const original = 'Прогулка по набережной\nВстречаемся в субботу в 11:00 у фонтана.'
  await expect(body).toHaveText(original)
  await page.setViewportSize({ width: 320, height: 568 })
  // The viewport observer applies the new column layout on the next frame.
  await expect(page.locator('main')).toHaveAttribute('data-layout', 'stack')
  const fits = await body.evaluate(
    el =>
      el.scrollWidth <= el.clientWidth &&
      el.getBoundingClientRect().height > 2 * parseFloat(getComputedStyle(el).lineHeight),
  )
  expect(fits).toBe(true)
  const get = await page.evaluateHandle(() => {
    let copied = ''
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text: string) => {
          copied = text
        },
      },
      configurable: true,
    })
    return () => copied
  })
  await action(sample, 'Скопировать').click()
  await expect(action(sample, 'Скопировано')).toBeVisible()
  expect(await get.evaluate(read => read())).toBe(original)
  await page.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }),
  )
  await sample.getByRole('button').click()
  await expect(action(sample, 'Текст выделен')).toBeVisible()
  expect(await page.evaluate(() => document.getSelection()?.toString())).toBe(original)
  await get.dispose()
})

test('measured Rust rows expand, wrap and stay aligned across a distant jump', async ({ page }) => {
  const { open, detail, log, source } = catalog(page)
  await open('MeasuredList')
  await expect(source).toContainText('RowHeight::estimated')
  const rows = detail.locator('.sl-measured > .sl-window-row')
  const first = action(detail, 'Запись 1'),
    second = action(detail, 'Запись 2')
  await expect(first).toHaveAttribute('aria-expanded', 'true')
  const aligned = async () =>
    rows.evaluateAll(elements =>
      elements.every((el, i) => {
        const next = elements[i + 1]
        if (
          !next ||
          Number(next.getAttribute('aria-posinset')) !== Number(el.getAttribute('aria-posinset')) + 1
        )
          return true
        return Math.abs(el.getBoundingClientRect().bottom - next.getBoundingClientRect().top) < 1
      }),
    )
  await expect.poll(aligned).toBe(true)
  const firstHeight = await rows.first().evaluate(el => el.clientHeight)
  await second.click()
  await expect(second).toHaveAttribute('aria-expanded', 'true')
  await expect(first).toHaveAttribute('aria-expanded', 'false')
  await expect(log).toContainText('ExpandRow(2)')
  await expect.poll(() => rows.first().evaluate(el => el.clientHeight)).toBeLessThan(firstHeight)
  await expect.poll(aligned).toBe(true)
  const scroll = detail.locator('.sl-page-scroll')
  await scroll.evaluate(el => (el.scrollTop = el.scrollHeight))
  await expect(rows.last()).toHaveAttribute('aria-posinset', '10000')
  await expect(rows.last()).toHaveAttribute('aria-setsize', '10000')
  await expect.poll(aligned).toBe(true)
  expect(await rows.count()).toBeLessThan(45)
  await scroll.evaluate(el => (el.scrollTop = 0))
  await expect(second).toHaveAttribute('aria-expanded', 'true')
  await expect.poll(aligned).toBe(true)
})

test('lazy rendering crosses a 100,000 item list without creating the gap or losing focus', async ({
  page,
}) => {
  const { open, detail, log } = catalog(page)
  await open('LazyList')
  const first = action(detail, 'Строка 1')
  const scroll = detail.locator('.sl-page-scroll')
  const rows = detail.locator('.sl-window-row')
  await first.focus()
  const old = await first.elementHandle()
  const last = action(detail, 'Строка 100000')
  await scroll.evaluate(el => (el.scrollTop = el.scrollHeight))
  await expect(last).toBeVisible()
  await expect(first).toBeFocused()
  expect(await old!.evaluate(el => el.isConnected)).toBe(true)
  await expect(rows.last()).toHaveAttribute('aria-setsize', '100000')
  await expect(rows.last()).toHaveAttribute('aria-posinset', '100000')
  expect(await rows.count()).toBeLessThan(40)
  await last.click()
  await expect(log).toContainText('Choose(100000)')
  await scroll.evaluate(el => (el.scrollTop = 56 * 50000))
  await expect(action(detail, 'Строка 50002')).toBeVisible()
  await scroll.evaluate(el => (el.scrollTop = 0))
  await expect(first).toBeVisible()
  await open('Button')
  await expect(rows).toHaveCount(0)
})

test('DocumentEditor is a live Rust example with commands, event feedback and reset', async ({ page }) => {
  const { detail, open, source, log } = catalog(page)
  await open('DocumentEditor')
  await expect(source).toContainText('View::document_editor')
  const text = detail.getByRole('textbox', { name: 'Документ' })
  const item = detail.getByRole('checkbox', { name: 'Собрать отзывы' })
  await expect(item).not.toBeChecked()
  await item.click()
  await expect(item).toBeChecked()
  await expect(log).toContainText('Абзац 3')
  const root = await text.elementHandle()
  await text.locator('[data-text]').last().click()
  await expect(action(detail, 'Готово')).toBeVisible()
  await page.keyboard.insertText('Итог')
  await expect(text).toContainText('Итог')
  expect(await root.evaluate(el => el.isConnected)).toBe(true)
  await action(detail, 'Готово').click()
  await expect(text).not.toBeFocused()
  await action(detail, 'Сбросить').click()
  await expect(item).not.toBeChecked()
  await expect(log).toHaveText('—')
  await expect(text).not.toContainText('Итог')
})

for (const theme of ['HIG', 'Material 3'] as const)
  test(
    theme + ' · the new controls deliver Rust events and return from the full-screen example',
    async ({ page }) => {
      const { detail, open, log } = catalog(page)
      await open('DatePicker')
      await action(detail, 'Оформление').click()
      const dialog = page.getByRole('dialog')
      await dialog.getByRole('radio', { name: theme, exact: true }).click()
      await action(dialog, 'Готово').click()
      await expect(page.locator('html')).toHaveAttribute(
        'data-sl-theme',
        theme === 'HIG' ? 'hig' : 'material3',
      )
      const date = detail.getByLabel('Дата встречи')
      await expect(date).toHaveAttribute('min', '2026-01-01')
      await expect(date).toHaveAttribute('max', '2030-12-31')
      await date.fill('2028-02-29')
      await expect(log).toContainText('Edit(Date)')
      await expect(log).toContainText('2028-02-29')
      await open('TimePicker')
      const time = detail.getByLabel('Начало')
      await time.fill('14:25')
      await expect(time).toHaveValue('14:25')
      await expect(log).toContainText('Edit(Time)')
      await open('MeshGradient')
      const mesh = detail.locator('sloy-mesh')
      await expect(mesh).toHaveCSS('height', '208px')
      await expect(mesh).toHaveAttribute('aria-hidden', 'true')
      await detail.getByRole('switch', { name: 'Движение' }).uncheck()
      await expect(mesh).not.toHaveAttribute('data-animated')
      await expect(mesh.locator('canvas')).toHaveCount(0)
      await detail.getByLabel('Оттенок · HEX', { exact: true }).fill('#42c0f1')
      await expect(mesh).toHaveAttribute('data-colors', /#42c0f1/)
      await expect(log).toContainText('Edit(Color)')
      await open('FilterChips')
      const filters = detail.getByRole('group', { name: 'Темы' })
      const design = action(filters, 'Дизайн')
      const coding = action(filters, 'Код')
      await expect(design).toHaveAttribute('aria-pressed', 'true')
      await expect(coding).toHaveCSS('height', theme === 'HIG' ? '44px' : '48px')
      await expect(coding.locator('span')).toHaveCSS('height', '32px')
      await expect(action(filters, 'Архив')).toBeDisabled()
      // Chromium switches offsetParent when the preview's fade finishes.
      // Use the same viewport coordinates before and after each interaction.
      const positions = () =>
        filters.evaluate(group =>
          Array.from(group.querySelectorAll('button'), node => {
            const { x, y, width, height } = node.getBoundingClientRect()
            return [x, y, width, height]
          }),
        )
      const before = await positions()
      // In Material a selected chip adds an 18px check and a 4px gap,
      // and its leading padding shrinks by 8px. HIG reserves the slot.
      const check = theme === 'Material 3' ? 14 : 0
      const expectedPositions = (designSelected: boolean) => {
        let offset = 0
        return before.map(([x, y, width, height], index) => {
          const delta = index === 1 ? check : index === 0 && !designSelected ? -check : 0
          const next = [x + offset, y, width + delta, height]
          offset += delta
          return next
        })
      }
      await coding.press('Space')
      await expect(coding).toBeFocused()
      await expect(coding).toHaveAttribute('aria-pressed', 'true')
      await expect(design).toHaveAttribute('aria-pressed', 'true')
      await expect(log).toContainText('Tag(1)')
      expect(await positions()).toEqual(expectedPositions(true))
      await design.click()
      await expect(design).toHaveAttribute('aria-pressed', 'false')
      expect(await positions()).toEqual(expectedPositions(false))
      await expect(coding).toHaveAttribute('aria-pressed', 'true')
      await open('Notice')
      await action(detail, 'Повторить').click()
      await expect(detail.getByRole('status')).toHaveText('Данные обновлены')
      await expect(action(detail, 'Повторить')).toHaveCount(0)
      await open('EmptyState')
      await expect(detail.getByRole('heading', { name: 'План пока пуст' })).toBeVisible()
      await action(detail, 'Открыть программу').click()
      await expect(page.getByRole('tablist')).toBeVisible()
      await action(page, 'Вернуться в каталог').click()
      await open('ActivityIndicator')
      const busy = detail.getByRole('progressbar', { name: 'Загрузка…' })
      await expect(busy).toBeVisible()
      await expect(busy).not.toHaveAttribute('aria-valuenow', /.+/)
      await expect(busy.locator('.sl-spinner')).toHaveCSS('width', theme === 'HIG' ? '20px' : '40px')
      await open('Label')
      await expect(detail.locator('.sl-label')).toHaveText('Избранное')
      await open('Badge')
      await expect(detail.locator('.sl-badge')).toHaveText('8')
      await open('Menu')
      const trigger = action(detail, 'Сортировка')
      await trigger.press('ArrowDown')
      const menu = page.getByRole('menu', { name: 'Сортировка' })
      await expect(menu.getByRole('menuitem', { name: 'По рейтингу' })).toBeDisabled()
      await expect(menu.getByRole('menuitemcheckbox', { name: 'По дате' })).toBeFocused()
      await page.keyboard.press('End')
      await page.keyboard.press('Enter')
      await expect(menu).toHaveCount(0)
      await expect(trigger).toHaveAttribute('aria-expanded', 'false')
      await expect(log).toContainText('Edit(Sort(true))')
      await trigger.click()
      await expect(menu.getByRole('menuitemcheckbox', { name: 'По названию' })).toBeChecked()
      await page.keyboard.press('Escape')
      await open('Alert')
      const prompt = page.getByRole('alertdialog', { name: 'Удалить черновик?' })
      const ask = action(detail, 'Показать предупреждение')
      await ask.click()
      await expect(action(prompt, 'Отмена')).toBeFocused()
      await expect(prompt).toHaveAccessibleDescription('Действие нельзя отменить.')
      await expect(prompt).toHaveCSS('width', theme === 'HIG' ? '300px' : '312px')
      await page.keyboard.press('Escape')
      await expect(prompt).toHaveCount(0)
      await expect(log).toHaveText('Action(Cancel)')
      await ask.click()
      await action(prompt, 'Удалить').click()
      await expect(prompt).toHaveCount(0)
      await expect(log).toHaveText('Action(Confirm)')
      await open('Tabs')
      await action(detail, 'Открыть вкладки').click()
      const saved = page.getByRole('tab', { name: 'Избранное, 2' })
      await saved.click()
      await expect(saved).toHaveAttribute('aria-selected', 'true')
      await expect(page.getByRole('tabpanel')).toContainText('Два сохранённых элемента')
      await action(page, 'Вернуться в каталог').click()
      await expect(page.getByRole('tablist')).toHaveCount(0)
      await expect(action(detail, 'Открыть вкладки')).toBeVisible()
    },
  )

import { test, expect, action, duo, openRuntime } from './ui-fixtures'
import type { View, UiEvent } from '@sloy/ui'

type UI = typeof import('@sloy/ui')
test.use({ ...duo, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)

test('scroll regions own their windows, keys and focus across updates', async ({ page }) => {
  const model = await page.evaluateHandle(async entry => {
    const { createView }: UI = await import(entry)
    const root = document.querySelector('main')!
    const events: UiEvent<string>[] = []
    const host = createView<string>(root, event => events.push(event))
    const render = (revision: string) => {
      const messages = (name: string): View<string> => ({
        kind: 'keyed',
        key: name,
        body: {
          kind: 'styled',
          style: { layout: { height: 140 } },
          body: {
            kind: 'scroll',
            label: name,
            axis: 'vertical',
            children: [
              {
                kind: 'section',
                title: '',
                rowHeight: 52,
                children: Array.from({ length: 60 }, (_, i) => ({
                  kind: 'keyed',
                  key: String(i),
                  body: {
                    kind: 'button',
                    text: name + ' ' + i,
                    on: revision + i,
                  },
                })),
              },
            ],
          },
        },
      })
      host.update({
        kind: 'card',
        children: [
          messages('Входящие'),
          { kind: 'divider', axis: 'horizontal' },
          messages('Архив'),
          {
            kind: 'scroll',
            axis: 'horizontal',
            label: 'Действия',
            children: [
              { kind: 'button', text: 'Показать все', on: 'start' },
              { kind: 'divider', axis: 'vertical' },
              ...Array.from({ length: 5 }, (_, i) => ({
                kind: 'button' as const,
                text: 'Следующая ' + i,
                on: String(i),
              })),
            ],
          },
        ],
      })
    }
    render('old')
    return { render, events, dispose: host.dispose }
  }, './index.js')
  const inbox = page.getByRole('region', { name: 'Входящие' })
  const archive = page.getByRole('region', { name: 'Архив' })
  const commands = page.getByRole('region', { name: 'Действия' })
  await expect(page.getByRole('separator')).toHaveCount(2)
  await expect(page.getByRole('separator').first()).toHaveCSS('height', '1px')
  await expect(page.getByRole('separator').last()).toHaveCSS('width', '1px')
  await expect(action(inbox, 'Входящие 0')).toBeInViewport()
  await expect(action(archive, 'Архив 0')).toBeInViewport()
  await inbox.evaluate(el => (el.scrollTop = el.scrollHeight))
  const end = action(inbox, 'Входящие 59')
  await expect(end).toBeInViewport()
  await end.focus()
  await model.evaluate(m => m.render('new'))
  await expect(end).toBeFocused()
  await expect(end).toBeInViewport()
  await expect(action(archive, 'Архив 0')).toBeInViewport()
  await end.press('Enter')
  expect(await model.evaluate(m => m.events)).toEqual([{ action: 'new59' }])
  await commands.focus()
  await expect(commands).toBeFocused()
  const last = action(commands, 'Следующая 4')
  await expect(last).not.toBeInViewport()
  await last.focus()
  await expect(last).toBeInViewport()
  expect(await commands.evaluate(el => el.scrollLeft)).toBeGreaterThan(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await model.evaluate(m => m.dispose())
  await expect(inbox).toHaveCount(0)
})

test('a conditional style restores authored declarations and never truncates text content', async ({
  page,
}) => {
  const model = await page.evaluateHandle(async entry => {
    const { createView }: UI = await import(entry)
    const root = document.querySelector('main')!
    root.dir = 'rtl'
    root.style.width = '230px'
    const host = createView<string>(root, () => {})
    const body = { kind: 'text', text: 'Полный текст описания. '.repeat(16) } as const
    host.update(body)
    const element = root.firstElementChild as HTMLElement
    element.style.cssText =
      'border-bottom: 3px dashed blue; text-align: left !important; overflow-x: auto; line-height: 20px'
    const expandedHeight = element.offsetHeight
    const styled: View<string> = {
      kind: 'styled',
      style: {
        theme: { colors: { muted: [0x146655, 0x99eeff], accent: [0x8844bb, 0xccbbff] } },
        layout: {
          border: { width: 1, color: 'accent' },
          foreground: 'muted',
          lineLimit: 2,
          textAlign: 'end',
          textStyle: 'caption',
          fontWeight: 'semibold',
          opacity: 0.8,
          shadow: 'medium',
          minWidth: 500,
          maxHeight: 100,
          clipped: true,
        },
      },
      body,
    }
    host.update(styled)
    return { element, expandedHeight, body, styled, host }
  }, './index.js')
  const text = page.locator('main p')
  await expect(text).toHaveCSS('color', 'rgb(20, 102, 85)')
  await expect(text).toHaveCSS('border-bottom-color', 'rgb(136, 68, 187)')
  await expect(text).toHaveCSS('font-weight', '600')
  await expect(text).toHaveCSS('text-align', 'end')
  await expect(text).toHaveCSS('opacity', '0.8')
  await expect(text).not.toHaveCSS('box-shadow', 'none')
  expect(
    await model.evaluate(m => ({
      height: m.element.offsetHeight,
      width: m.element.offsetWidth,
      complete: m.element.textContent === m.body.text,
    })),
  ).toEqual({ height: 42, width: 230, complete: true })
  await model.evaluate(m => {
    m.styled.style.layout!.lineLimit = 1
    m.styled.style.layout!.opacity = 2
    m.host.update(m.styled)
  })
  await expect(text).toHaveCSS('opacity', '1')
  expect(await text.evaluate(el => el.getBoundingClientRect().height)).toBe(22)
  await model.evaluate(m => m.host.update(m.body))
  await expect(text).toHaveCSS('border-bottom', '3px dashed rgb(0, 0, 255)')
  await expect(text).toHaveCSS('text-align', 'left')
  await expect(text).toHaveCSS('overflow-x', 'auto')
  await expect(text).toHaveCSS('box-shadow', 'none')
  expect(
    await model.evaluate(m => ({
      restored: m.element.isConnected && m.element.offsetHeight === m.expandedHeight,
      priority: m.element.style.getPropertyPriority('text-align'),
      markers: [...m.element.attributes].filter(a => a.name.startsWith('data-sl-')).map(a => a.name),
    })),
  ).toEqual({ restored: true, priority: 'important', markers: [] })
  await model.evaluate(m => m.host.dispose())
})

test('single choice tracks stable values, disabled options, keyboard focus and active theme', async ({
  page,
}) => {
  await page.addStyleTag({ url: './themes.css' })
  const model = await page.evaluateHandle(async entry => {
    const { createView }: UI = await import(entry)
    const root = document.querySelector('main')!
    root.style.width = '250px'
    const events: UiEvent<string>[] = []
    const host = createView<string>(root, event => {
      events.push(event)
      if ('input' in event) {
        value = event.input[1]
        render()
      }
    })
    const options = [
      { value: 'pickup', label: 'Самовывоз', detail: 'Сегодня', disabled: false },
      { value: 'mail', label: 'Почта', detail: 'Временно недоступно', disabled: true },
      { value: 'courier', label: 'Курьер', detail: 'Очень длинное описание '.repeat(6), disabled: false },
    ]
    let value = 'pickup',
      material = false
    const render = () =>
      host.update({
        kind: 'styled',
        style: { theme: { name: material ? 'material3' : 'hig' } },
        body: {
          kind: 'card',
          children: [
            {
              kind: 'radioGroup',
              label: 'Доставка',
              value,
              options,
              on: material ? 'next' : 'initial',
            },
          ],
        },
      })
    render()
    return {
      events,
      options,
      render,
      change: () => {
        material = true
        options.reverse()
        render()
      },
      dispose: host.dispose,
    }
  }, './index.js')
  const group = page.getByRole('radiogroup', { name: 'Доставка' })
  const pickup = group.getByRole('radio', { name: 'Самовывоз', exact: true })
  const mail = group.getByRole('radio', { name: 'Почта' })
  const courier = group.getByRole('radio', { name: 'Курьер' })
  await expect(pickup).toBeChecked()
  await expect(pickup).toHaveAccessibleDescription('Сегодня')
  await expect(mail).toBeDisabled()
  expect(await pickup.evaluate(el => getComputedStyle(el).gridTemplateAreas)).toContain('label mark')
  await pickup.focus()
  await pickup.press('ArrowDown')
  await expect(courier).toBeChecked()
  await expect(courier).toBeFocused()
  const original = await courier.elementHandle()
  await model.evaluate(m => m.change())
  expect(await original!.evaluate(el => el.isConnected)).toBe(true)
  await expect(courier).toBeFocused()
  expect(await courier.evaluate(el => getComputedStyle(el).gridTemplateAreas)).toContain('mark label')
  await courier.press('Home')
  await courier.press('End')
  await expect(pickup).toBeFocused()
  await expect(pickup).toBeChecked()
  await model.evaluate(m => {
    m.options[2].disabled = true
    m.options[0].detail = ''
    m.render()
  })
  await expect(pickup).toBeDisabled()
  await expect(courier).toBeFocused()
  await expect(courier).not.toHaveAttribute('aria-describedby', /.+/)
  await courier.locator('span').first().click()
  await expect(courier).toBeChecked()
  await courier.press('Space')
  expect(await model.evaluate(m => m.events)).toEqual([
    { input: ['initial', 'courier'] },
    { input: ['next', 'pickup'] },
    { input: ['next', 'courier'] },
  ])
  expect(await group.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  expect(
    await model.evaluate(m => {
      m.options.push(m.options[0])
      try {
        m.render()
      } catch (error) {
        return String(error)
      }
    }),
  ).toContain('Duplicate radio value: courier')
  await model.evaluate(m => {
    m.options.length = 0
    m.render()
  })
  await expect(group.getByRole('radio')).toHaveCount(0)
  await model.evaluate(m => m.dispose())
})

test('icon buttons keep names, bindings and focus when the glyph and pressed state change', async ({
  page,
}) => {
  const model = await page.evaluateHandle(async entry => {
    const { createView }: UI = await import(entry)
    const events: UiEvent<string>[] = []
    const host = createView<string>(document.querySelector('main')!, event => events.push(event))
    const show = (selected?: boolean) =>
      host.update({
        kind: 'row',
        children: [
          { kind: 'icon', symbol: '<b>★</b>' },
          {
            kind: 'keyed',
            key: 'favorite',
            body: {
              kind: 'iconButton',
              label: 'Избранное',
              symbol: selected ? { icon: 'heart' } : { icon: 'star' },
              pressed: selected,
              on: selected ? 'remove' : 'add',
            },
          },
        ],
      })
    show(false)
    return { show, events, dispose: host.dispose }
  }, './index.js')
  const favorite = action(page, 'Избранное')
  await expect(favorite).toHaveAttribute('aria-pressed', 'false')
  await expect(favorite.locator('svg')).toHaveAttribute('aria-hidden', 'true')
  await expect(page.locator('main b')).toHaveCount(0)
  expect(await favorite.evaluate(el => Math.min(el.clientHeight, el.clientWidth))).toBeGreaterThanOrEqual(
    44,
  )
  await favorite.focus()
  await favorite.press('Enter')
  await model.evaluate(m => m.show(true))
  await expect(favorite).toBeFocused()
  await expect(favorite).toHaveAttribute('aria-pressed', 'true')
  await expect(favorite.locator('[data-sl-icon]')).toHaveAttribute('data-sl-icon', 'heart')
  await favorite.locator('svg').click()
  await model.evaluate(m => m.show())
  await expect(favorite).not.toHaveAttribute('aria-pressed', /.+/)
  expect(await model.evaluate(m => m.events)).toEqual([{ action: 'add' }, { action: 'remove' }])
  await model.evaluate(m => m.dispose())
})

test('disabling a group covers current and future controls but preserves local restrictions', async ({
  page,
}) => {
  const model = await page.evaluateHandle(async entry => {
    const ui: UI = await import(entry)
    const { wireParts }: typeof import('../packages/sloy/src/retained') = await import(
      './retained.js' as string
    )
    const events: UiEvent<string>[] = []
    const host = ui.createView<string>(document.querySelector('main')!, e => events.push(e), {
      recycleRowButtons: true,
    })
    const body: View<string> = {
      kind: 'column',
      children: [
        {
          kind: 'styled',
          style: { disabled: false },
          body: { kind: 'button', text: 'Сохранить', on: 'save' },
        },
        {
          kind: 'styled',
          style: { disabled: true },
          body: { kind: 'button', text: 'Удалить', on: 'delete' },
        },
        { kind: 'formField', label: 'Пароль', value: '', purpose: 'password', on: 'pwd', disabled: true },
        { kind: 'field', label: 'Имя', value: 'Ирина', on: 'name' },
        { kind: 'toggle', label: 'Запомнить', checked: true, on: 'remember' },
        { kind: 'iconButton', label: 'Обновить', symbol: { icon: 'refresh' }, on: 'refresh' },
        {
          kind: 'filterChips',
          label: 'Дни',
          items: [{ id: 'tu', label: 'Вт', on: 'tuesday', selected: false }],
        },
        { kind: 'picker', label: 'Период', value: 'today', options: [['today', 'Сегодня']], on: 'period' },
        {
          kind: 'radioGroup',
          label: 'Тема',
          value: 'day',
          options: [
            { value: 'day', label: 'День' },
            { value: 'night', label: 'Ночь', disabled: true },
          ],
          on: 'theme',
        },
        {
          kind: 'segmented',
          label: 'Вид',
          value: 'list',
          options: [
            ['list', 'Список'],
            ['grid', 'Сетка'],
          ],
          on: 'display',
        },
        { kind: 'stepper', label: 'Шаг', value: 1, min: 1, max: 3, on: 'n' },
        { kind: 'slider', label: 'Скорость', value: 2, min: 2, max: 2, on: 'speed' },
        { kind: 'datePicker', label: 'Дата', mode: 'date', value: '2027-01-01', on: 'date' },
        { kind: 'colorPicker', label: 'Цвет', value: 0x112233, on: 'color' },
        { kind: 'copyableText', text: 'Текст', copy: ['Копировать', 'Готово', 'Выделено'] },
        { kind: 'notice', text: 'Ошибка', symbol: '!', action: ['Ещё раз', 'retry'] },
        { kind: 'menu', label: 'Меню', items: [{ label: 'Вставить', on: 'paste' }] },
        {
          kind: 'disclosure',
          label: 'Детали',
          expanded: true,
          on: 'more',
          children: [{ kind: 'switch', label: 'Показывать', checked: false, on: 'show' }],
        },
        {
          kind: 'styled',
          style: { layout: { height: 160 } },
          body: {
            kind: 'scroll',
            axis: 'vertical',
            label: 'Строки',
            children: [
              {
                kind: 'section',
                rowHeight: 52,
                title: '',
                children: Array.from({ length: 50 }, (_, i) => ({
                  kind: 'keyed',
                  key: String(i),
                  body: { kind: 'button', text: 'Пункт ' + i, on: 'row' },
                })),
              },
            ],
          },
        },
      ],
    }
    wireParts.add(body)
    const update = (disabled: boolean) =>
      host.update({
        kind: 'card',
        children: [
          { kind: 'styled', style: { disabled }, body },
          { kind: 'button', text: 'Назад', on: 'back' },
        ],
      })
    update(false)
    return { update, events, dispose: host.dispose }
  }, './index.js')
  const save = action(page, 'Сохранить')
  const name = page.getByRole('textbox', { name: 'Имя' })
  await expect(save).toBeEnabled()
  const original = await name.elementHandle()
  await action(page, 'Меню').click()
  await expect(page.getByRole('menu')).toBeVisible()
  await model.evaluate(m => m.update(true))
  await expect(page.getByRole('menu')).toHaveCount(0)
  const group = page.locator('main > .sl-card > .sl-column')
  await expect(group.locator('button:enabled,input:enabled,textarea:enabled,select:enabled')).toHaveCount(0)
  await expect(action(page, 'Назад')).toBeEnabled()
  await save.evaluate(el => (el as HTMLButtonElement).click())
  const region = group.getByRole('region', { name: 'Строки' })
  await expect(region).toBeVisible()
  await region.evaluate(el => (el.scrollTop = el.scrollHeight))
  const end = action(group, 'Пункт 49')
  await expect(end).toBeDisabled()
  await expect(name).toBeDisabled()
  expect(await model.evaluate(m => m.events)).toEqual([])
  await model.evaluate(m => m.update(false))
  expect(await original!.evaluate(el => el.isConnected)).toBe(true)
  await expect(name).toHaveValue('Ирина')
  await expect(name).toBeEnabled()
  await expect(group.locator(':disabled')).toHaveCount(5)
  await expect(page.getByLabel('Пароль')).toBeDisabled()
  await expect(action(page, 'Удалить')).toBeDisabled()
  await expect(page.getByRole('radio', { name: 'Ночь' })).toBeDisabled()
  await expect(page.getByRole('slider')).toBeDisabled()
  await expect(action(page, 'Шаг −1')).toBeDisabled()
  await expect(end).toBeEnabled()
  await save.click()
  expect(await model.evaluate(m => m.events)).toEqual([{ action: 'save' }])
  await model.evaluate(m => m.dispose())
})

test('a reused window button follows the new key, action and availability together', async ({ page }) => {
  const result = await page.evaluate(async entry => {
    const { createView }: UI = await import(entry)
    const root = document.querySelector('main')!
    const events: UiEvent<string>[] = []
    const host = createView<string>(root, e => events.push(e), { recycleRowButtons: true })
    const show = (filter: string, disabled: boolean) =>
      host.update({
        kind: 'styled',
        style: { disabled, layout: { height: 140 } },
        body: {
          kind: 'scroll',
          axis: 'vertical',
          label: 'Фильтр',
          children: [
            {
              kind: 'section',
              title: '',
              rowHeight: 52,
              children: Array.from({ length: 80 }, (_, i) => ({
                kind: 'keyed',
                key: filter + i,
                body: { kind: 'button', text: filter + i, on: filter + i },
              })),
            },
          ],
        },
      })
    show('a', false)
    const first = root.querySelector('button')!
    show('b', true)
    const blocked = first.disabled && first.dataset.key === 'b0'
    first.click()
    show('c', false)
    const enabled = !first.disabled && first.dataset.key === 'c0'
    first.click()
    const same = root.querySelector('button') === first
    host.dispose()
    return { same, blocked, enabled, events }
  }, './index.js')
  expect(result).toEqual({ same: true, blocked: true, enabled: true, events: [{ action: 'c0' }] })
})

test('a local overlay keeps the base mounted, mirrors anchors and routes taps to the right action', async ({
  page,
}) => {
  const model = await page.evaluateHandle(async entry => {
    const { createView }: UI = await import(entry)
    const root = document.querySelector('main')!
    const events: UiEvent<string>[] = []
    const host = createView<string>(root, e => events.push(e))
    const show = (layer: 'badge' | 'button' | 'none', rtl = false) => {
      root.dir = rtl ? 'rtl' : 'ltr'
      host.update({
        kind: 'keyed',
        key: 'tile',
        body: {
          kind: 'overlay',
          anchor: layer === 'button' ? 'bottomStart' : 'topEnd',
          body: {
            kind: 'styled',
            style: {
              theme: { colors: { panel: [0xabcdee, 0x456789] } },
              layout: { width: 220, aspectRatio: [2, 1], background: 'panel' },
            },
            body: { kind: 'button', text: 'Открыть', on: 'open' },
          },
          layer:
            layer === 'badge'
              ? { kind: 'padding', insets: [8, 8, 8, 8], body: { kind: 'badge', text: '42' } }
              : layer === 'button'
                ? { kind: 'button', text: 'Скрыть', on: 'hide' }
                : undefined,
        },
      })
    }
    show('none')
    return { show, events, dispose: host.dispose }
  }, './index.js')
  const base = action(page, 'Открыть')
  const container = page.locator('[data-key=tile]')
  const before = await container.boundingBox()
  expect(before).toMatchObject({ width: 220, height: 110 })
  await expect(base).toHaveCSS('background-color', 'rgb(171, 205, 238)')
  await base.focus()
  const original = await base.elementHandle()
  await model.evaluate(m => m.show('badge'))
  await expect(base).toBeFocused()
  const label = page.getByText('42', { exact: true })
  const tag = await label.boundingBox()
  expect(tag!.x + tag!.width).toBeCloseTo(before!.x + before!.width - 8, 0)
  expect(tag!.y).toBeCloseTo(before!.y + 8, 0)
  await page.mouse.click(tag!.x + tag!.width / 2, tag!.y + tag!.height / 2)
  await model.evaluate(m => m.show('badge', true))
  const rtl = await container.boundingBox()
  expect((await label.boundingBox())!.x).toBeCloseTo(rtl!.x + 8, 0)
  await model.evaluate(m => m.show('button', true))
  const hide = action(page, 'Скрыть')
  const box = await hide.boundingBox()
  expect(box!.x + box!.width).toBeCloseTo(rtl!.x + rtl!.width, 0)
  expect(box!.y + box!.height).toBeCloseTo(before!.y + before!.height, 0)
  await hide.click()
  await base.focus()
  await model.evaluate(m => m.show('none'))
  expect(await container.boundingBox()).toEqual(before)
  expect(await original!.evaluate(el => el === document.activeElement)).toBe(true)
  await expect(hide).toHaveCount(0)
  expect(await model.evaluate(m => m.events)).toEqual([{ action: 'open' }, { action: 'hide' }])
  await model.evaluate(m => m.dispose())
})

test('keyboard selection reveals the active radio in a nested scroll region', async ({ page }) => {
  const model = await page.evaluateHandle(async entry => {
    const { createView }: UI = await import(entry)
    const options = Array.from({ length: 24 }, (_, i) => ({
      label: 'Время ' + i,
      value: String(i),
      disabled: i === 23,
    }))
    const host = createView<string>(document.querySelector('main')!, event => {
      if ('input' in event) render(event.input[1])
    })
    const render = (value: string) =>
      host.update({
        kind: 'styled',
        style: { layout: { maxHeight: 144 } },
        body: {
          kind: 'scroll',
          label: 'Время',
          axis: 'vertical',
          children: [{ kind: 'radioGroup', label: 'Выбор времени', value, options, on: 'time' }],
        },
      })
    render('0')
    return { dispose: host.dispose }
  }, './index.js')
  const first = page.getByRole('radio', { name: 'Время 0', exact: true })
  const last = page.getByRole('radio', { name: 'Время 22', exact: true })
  await first.focus()
  await expect(last).not.toBeInViewport()
  await page.keyboard.press('End')
  await expect(last).toBeChecked()
  await expect(last).toBeFocused()
  await expect(last).toBeInViewport({ ratio: 0.98 })
  await page.keyboard.press('Home')
  await expect(first).toBeChecked()
  await expect(first).toBeFocused()
  await expect(first).toBeInViewport({ ratio: 0.98 })
  await model.evaluate(m => m.dispose())
})

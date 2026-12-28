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

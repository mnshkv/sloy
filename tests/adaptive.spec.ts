import { test, expect, openRuntime } from './ui-fixtures'
import type { View, UiEvent } from '@sloy/ui'

type UI = typeof import('@sloy/ui')
test.beforeEach(openRuntime)

test('the pane alone chooses the axis, including the exact threshold, weights and RTL', async ({
  page,
}) => {
  const model = await page.evaluateHandle(async entry => {
    const { createView }: UI = await import(entry)
    const root = document.querySelector('main')!
    const events: UiEvent<string>[] = []
    const host = createView<string>(root, event => events.push(event))
    const render = (at: number, gap?: number, wrap?: boolean) => {
      const stack: View<string> = {
        kind: 'adaptiveStack',
        breakpoint: at,
        children: [
          {
            kind: 'keyed',
            key: 'first',
            body: {
              kind: 'styled',
              style: { layout: { weight: 2 } },
              body: { kind: 'field', label: 'Имя', value: 'Мария', on: 'edit' },
            },
          },
          { kind: 'button', text: 'Подтвердить', on: 'save' },
        ],
      }
      host.update(
        gap === undefined ? stack : { kind: 'styled', style: { layout: { gap, wrap } }, body: stack },
      )
    }
    render(460, 10)
    const input = root.querySelector('input')!
    input.focus()
    input.setSelectionRange(1, 4)
    const size = (width: number, rtl = false) => {
      root.style.width = width + 'px'
      root.dir = rtl ? 'rtl' : 'ltr'
      const button = root.querySelector('button')!
      const first = input.getBoundingClientRect()
      const last = button.getBoundingClientRect()
      // Flex distributes the available content space after native control
      // padding and borders. Those insets differ for a field and a button.
      const inset = (el: HTMLElement) => {
        const css = getComputedStyle(el)
        return [css.paddingLeft, css.paddingRight, css.borderLeftWidth, css.borderRightWidth].reduce(
          (sum, part) => sum + Number.parseFloat(part),
          0,
        )
      }
      return {
        x: first.x,
        other: last.x,
        width: first.width,
        second: last.width,
        availableRatio: (first.width - inset(input)) / (last.width - inset(button)),
        combined: first.width + last.width,
        y: last.top - first.top,
        gap: last.top - first.bottom,
        overflow: root.scrollWidth > root.clientWidth,
        preserved:
          input === root.querySelector('input') &&
          input === document.activeElement &&
          input.selectionStart === 1 &&
          input.selectionEnd === 4,
      }
    }
    return { size, render, events }
  }, './index.js')
  const at = (width: number) => model.evaluate((m, width) => m.size(width), width)
  const wide = await at(460)
  expect(wide).toMatchObject({ y: 0, combined: 450, overflow: false, preserved: true })
  expect(wide.availableRatio).toBeCloseTo(2, 2)
  expect(await at(459)).toMatchObject({
    width: 459,
    second: 459,
    gap: 10,
    overflow: false,
    preserved: true,
  })
  expect((await at(459.75)).gap).toBe(10)
  await model.evaluate(m => m.render(460, 10, false))
  expect(await at(320)).toMatchObject({ gap: 10, overflow: false, preserved: true })
  const rtl = await model.evaluate(m => m.size(460, true))
  expect(rtl.x).toBeGreaterThan(rtl.other)
  expect(rtl.preserved).toBe(true)
  await model.evaluate(m => m.render(620, 16))
  expect(await at(460)).toMatchObject({ width: 460, second: 460, gap: 16, preserved: true })
  await model.evaluate(m => m.render(240, 0))
  const compact = await at(240)
  expect(compact).toMatchObject({ y: 0, combined: 240, preserved: true, overflow: false })
  expect(compact.availableRatio).toBeCloseTo(2, 2)
  await model.evaluate(m => m.render(500))
  expect((await at(320)).gap).toBeGreaterThan(0)
  await page.keyboard.type('A')
  expect(await model.evaluate(m => m.events)).toEqual([{ input: ['edit', 'МAя'] }])
})

test('a short field only grows to the height of its neighbor with explicit stretch', async ({ page }) => {
  const model = await page.evaluateHandle(async entry => {
    const { createView }: UI = await import(entry)
    const root = document.querySelector('main')!
    root.style.width = '580px'
    const host = createView<string>(root, () => {})
    const show = (stretch: boolean) => {
      host.update({
        kind: 'styled',
        style: { layout: { align: stretch ? 'stretch' : undefined } },
        body: {
          kind: 'adaptiveStack',
          breakpoint: 500,
          children: [
            { kind: 'formField', label: 'Имя', value: '', on: 'name' },
            {
              kind: 'styled',
              style: { layout: { height: 200 } },
              body: { kind: 'text', text: 'Описание' },
            },
          ],
        },
      })
      const [first, second] = Array.from(root.querySelector('.sl-adaptive')!.children, el =>
        el.getBoundingClientRect(),
      )
      return { height: first.height, aligned: first.top === second.top }
    }
    return { show }
  }, './index.js')
  const initial = await model.evaluate(m => m.show(false))
  expect(initial.aligned).toBe(true)
  expect(initial.height).toBeLessThan(200)
  expect(await model.evaluate(m => m.show(true))).toEqual({ height: 200, aligned: true })
  expect(await model.evaluate(m => m.show(false))).toEqual(initial)
})

test('nested stacks and independent type modifiers update without stale declarations', async ({ page }) => {
  const model = await page.evaluateHandle(async entry => {
    const { createView }: UI = await import(entry)
    const root = document.querySelector('main')!
    root.style.width = '580px'
    const host = createView<string>(root, () => {})
    const render = (decorated: boolean) => {
      const text: View<string> = { kind: 'text', text: '9 000' }
      const price: View<string> = decorated
        ? {
            kind: 'styled',
            style: {
              layout: {
                italic: true,
                monospacedDigits: true,
                strikethrough: true,
                underline: true,
                alignSelf: 'end',
              },
            },
            body: text,
          }
        : text
      host.update({
        kind: 'styled',
        style: { layout: { gap: 20 } },
        body: {
          kind: 'adaptiveStack',
          breakpoint: 560,
          children: [
            { kind: 'adaptiveStack', breakpoint: 300, children: [price, { kind: 'text', text: 'Скидка' }] },
            { kind: 'text', text: 'Описание'.repeat(30) },
          ],
        },
      })
    }
    render(true)
    return { render }
  }, './index.js')
  const price = page.getByText('9 000')
  await expect(price).toHaveCSS('font-style', 'italic')
  await expect(price).toHaveCSS('align-self', 'flex-end')
  await expect(price).toHaveCSS('font-variant-numeric', 'tabular-nums')
  await expect(price).toHaveCSS('text-decoration-line', /underline.*line-through|line-through.*underline/)
  const geometry = () =>
    page.locator('main').evaluate(root => {
      const [first, second, last] = Array.from(root.querySelectorAll('p'), el => el.getBoundingClientRect())
      return [first.top === second.top, first.top === last.top, root.scrollWidth <= root.clientWidth]
    })
  expect(await geometry()).toEqual([false, true, true])
  await page.locator('main').evaluate(root => (root.style.width = '520px'))
  expect(await geometry()).toEqual([true, false, true])
  await model.evaluate(m => m.render(false))
  await expect(price).toHaveCSS('font-style', 'normal')
  await expect(price).toHaveCSS('font-variant-numeric', 'normal')
  await expect(price).toHaveCSS('text-decoration-line', 'none')
  expect(await price.evaluate(el => (el as HTMLElement).style.alignSelf)).toBe('')
})

test('test IDs are independent of visible text, keys, actions and focus', async ({ page }) => {
  const model = await page.evaluateHandle(async entry => {
    const { createView }: UI = await import(entry)
    const root = document.querySelector('main')!
    const events: UiEvent<string>[] = []
    const host = createView<string>(root, e => events.push(e))
    const render = (text: string, id?: string, reverse = false) => {
      const items: View<string>[] = ['save', 'cancel'].map(key => ({
        kind: 'keyed',
        key,
        body: {
          kind: 'styled',
          style: { testId: key === 'save' ? id : 'profile.cancel', name: 'row' },
          body: { kind: 'button', text, on: text + '-' + key },
        },
      }))
      host.update({ kind: 'adaptiveStack', breakpoint: 500, children: reverse ? items.reverse() : items })
    }
    render('Готово', 'profile.save')
    return { events, render }
  }, './index.js')
  const save = page.getByTestId('profile.save')
  await expect(save).toHaveAccessibleName('Готово')
  await expect(save).toHaveAttribute('data-key', 'save')
  await save.focus()
  await model.evaluate(m => m.render('Done', 'profile.save', true))
  await expect(save).toHaveAccessibleName('Done')
  await expect(save).toBeFocused()
  await save.press('Enter')
  expect(await model.evaluate(m => m.events)).toEqual([{ action: 'Done-save' }])
  const newId = 'form/save.]#42'
  await model.evaluate((m, id) => m.render('完成', id, true), newId)
  await expect(save).toHaveCount(0)
  await expect(page.getByTestId(newId)).toBeFocused()
  await model.evaluate(m => m.render('Done', '   ', true))
  await expect(page.getByTestId(newId)).toHaveCount(0)
  await expect(page.locator('main [data-testid]')).toHaveCount(1)
  await expect(page.locator('[data-key=save]')).toHaveAttribute('data-sl-style', 'row')
  await expect(page.locator('[data-key=save]')).toBeFocused()
})

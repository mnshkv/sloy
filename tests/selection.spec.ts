import { test, expect, duo, openRuntime, gesture } from './ui-fixtures'
import type { CheckState, UiEvent, View } from '@sloy/ui'

type UI = typeof import('@sloy/ui')
test.use({ ...duo, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)

for (const theme of ['hig', 'material3'] as const) {
  test(
    theme + ' · check rows expose a mixed state and preserve the model on rejection, reorder and filtering',
    async ({ page }) => {
      await page.addStyleTag({ url: 'themes.css' })
      const model = await page.evaluateHandle(async theme => {
        const entry = './index.js'
        const { createView }: UI = await import(entry)
        const root = document.querySelector('main')!
        root.dataset.slTheme = theme
        root.style.width = '275px'
        const events: UiEvent<string>[] = []
        let state: CheckState = 'mixed',
          deny = false
        const host = createView<string>(root, event => {
          events.push(event)
          if ('toggle' in event && !deny) state = event.toggle[1] ? 'checked' : 'unchecked'
          render()
        })
        const render = (disabled = false, flip = false, long = false) => {
          const check: View<string> = {
            kind: 'keyed',
            key: 'all',
            body: {
              kind: 'styled',
              style: { testId: 'select.all', disabled },
              body: {
                kind: 'checkRow',
                state,
                title: 'Выбрать все',
                on: flip ? 'select.hidden' : 'select.visible',
                ...(flip
                  ? {}
                  : {
                      subtitle: long ? 'Строка'.repeat(12) : 'В этой папке',
                      value: '1 из 3',
                      symbol: { icon: 'folder' as const },
                    }),
              },
            },
          }
          const extra: View<string> = {
            kind: 'keyed',
            key: 'option',
            body: { kind: 'checkRow', title: 'Выбрать одну', state: 'unchecked', on: 'one' },
          }
          host.update({ kind: 'list', children: flip ? [extra, check] : [check, extra] })
        }
        render()
        return {
          root,
          events,
          render,
          reject: (flag: boolean) => {
            deny = flag
          },
          mixed: () => {
            state = 'mixed'
            render()
          },
        }
      }, theme)
      const all = page.getByRole('checkbox', { name: 'Выбрать все', exact: true })
      const label = page.getByTestId('select.all')
      await expect(page.getByRole('checkbox')).toHaveCount(2)
      await expect(all).toHaveAccessibleDescription('В этой папке 1 из 3')
      await expect(all).toBeChecked({ indeterminate: true })
      await expect(all).toHaveJSProperty('checked', false)
      const check = await all.elementHandle()
      const before = await label.boundingBox()
      expect(before!.height).toBeGreaterThanOrEqual(44)
      const layout = await label.evaluate(row => {
        const input = row.querySelector('input')!
        const dash = getComputedStyle(input, '::after')
        return {
          leading:
            input.getBoundingClientRect().left <
            row.querySelector('.sl-row-title')!.getBoundingClientRect().left,
          dash: dash.height,
        }
      })
      expect(layout).toEqual({ leading: true, dash: '2px' })
      await model.evaluate(m => m.reject(true))
      await label.getByText('В этой папке').tap()
      await expect(all).toBeChecked({ indeterminate: true })
      await expect(all).toHaveJSProperty('checked', false)
      await model.evaluate(m => m.reject(false))
      await all.press('Space')
      await expect(all).toBeChecked()
      await expect(all).toHaveJSProperty('indeterminate', false)
      await expect(all).toBeFocused()
      await model.evaluate(m => m.render(false, true))
      await expect(all).toHaveAccessibleDescription('')
      await expect(all).toBeChecked()
      expect(await check!.evaluate(el => el.isConnected)).toBe(true)
      await all.press('Space')
      await expect(all).not.toBeChecked()
      await model.evaluate(m => m.mixed())
      await model.evaluate(m => m.render(true))
      await expect(all).toBeDisabled()
      // A real touch can land on a disabled label even when automation refuses to activate it.
      await label.getByText('Выбрать все').tap({ force: true })
      await expect(all).toBeChecked({ indeterminate: true })
      await model.evaluate(m => {
        m.root.dir = 'rtl'
        m.root.style.width = '204px'
        m.render(false, false, true)
      })
      expect(
        await label.evaluate(row => ({
          fits: row.scrollWidth <= row.clientWidth + 1,
          rtl:
            row.querySelector('input')!.getBoundingClientRect().right >
            row.querySelector('.sl-row-title')!.getBoundingClientRect().right,
        })),
      ).toEqual({ fits: true, rtl: true })
      await label.getByText('1 из 3').tap()
      await expect(all).toBeChecked()
      expect(await model.evaluate(m => m.events)).toEqual([
        { toggle: ['select.visible', true] },
        { toggle: ['select.visible', true] },
        { toggle: ['select.hidden', false] },
        { toggle: ['select.visible', true] },
      ])
    },
  )
}

test('a swipe action on a check row never toggles the checkbox implicitly', async ({ page }) => {
  const m = await page.evaluateHandle(async () => {
    const entry = './index.js'
    const { createView }: UI = await import(entry)
    const events: UiEvent<string>[] = []
    const host = createView<string>(document.querySelector('main')!, event => {
      events.push(event)
    })
    host.update({
      kind: 'actions',
      label: 'Сообщение',
      items: [{ id: 'archive', on: 'archive', label: 'В архив', swipe: 'trailing' }],
      body: { kind: 'checkRow', state: 'unchecked', title: 'Письмо', on: 'check' },
    })
    return events
  })
  const title = page.getByText('Письмо', { exact: true })
  const row = page.getByRole('checkbox', { name: 'Письмо' })
  await gesture(title, -116, 2, 'touchend', 154)
  await title.dispatchEvent('click', { detail: 1 })
  await page.getByRole('button', { name: 'В архив', exact: true }).tap()
  await expect(row).not.toBeChecked()
  await title.tap()
  await expect(row).toBeChecked()
  expect(await m.jsonValue()).toEqual([{ action: 'archive' }, { toggle: ['check', true] }])
})

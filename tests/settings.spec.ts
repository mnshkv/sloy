import { test, expect, action, duo, openRuntime } from './ui-fixtures'
import type { View, UiEvent } from '@sloy/ui'

type UI = typeof import('@sloy/ui')
test.use({ ...duo, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)

for (const theme of ['hig', 'material3'] as const) {
  test(
    theme + ' rows have one target each and keep identity through updates, disabling and RTL',
    async ({ page }) => {
      const model = await page.evaluateHandle(
        async ({ entry, theme }) => {
          const { createView }: UI = await import(entry)
          const root = document.querySelector('main')!
          const styles = document.createElement('link')
          styles.rel = 'stylesheet'
          styles.href = 'themes.css'
          const ready = new Promise<void>((resolve, reject) => {
            styles.onload = () => resolve()
            styles.onerror = reject
          })
          document.head.append(styles)
          await ready
          root.dataset.slTheme = theme
          root.style.width = '320px'
          const events: UiEvent<string>[] = []
          let checked = false
          const host = createView<string>(root, event => {
            events.push(event)
            if ('toggle' in event) {
              checked = event.toggle[1]
              render()
            }
          })
          const render = (disabled = false, changed = false, long = false) => {
            const rows: View<string>[] = [
              { kind: 'infoRow', title: 'Версия', value: '0.2' },
              {
                kind: 'keyed',
                key: 'color',
                body: {
                  kind: 'styled',
                  style: { testId: 'appearance' },
                  body: {
                    kind: 'actionRow',
                    title: 'Оформление',
                    ...(changed
                      ? {}
                      : {
                          symbol: { icon: 'palette' as const },
                          subtitle: 'Цвет и контраст',
                          value: long ? 'Оченьдлинноезначение'.repeat(6) : 'Авто',
                          navigation: true,
                        }),
                    on: changed ? 'refresh' : 'open',
                  },
                },
              },
              { kind: 'actionRow', title: 'Экспорт', symbol: '⇧', on: 'export' },
              {
                kind: 'switchRow',
                title: 'Синхронизация',
                symbol: { icon: 'refresh' },
                checked,
                subtitle: 'Только по Wi-Fi',
                on: 'sync',
              },
            ]
            host.update({ kind: 'styled', style: { disabled }, body: { kind: 'list', children: rows } })
          }
          render()
          return { root, render, events }
        },
        { theme, entry: './index.js' },
      )
      const open = action(page, 'Оформление')
      const sync = page.getByRole('switch', { name: 'Синхронизация', exact: true })
      await expect(page.getByRole('group', { name: 'Версия' })).toHaveAccessibleDescription('0.2')
      await expect(page.getByRole('button')).toHaveCount(2)
      await expect(open).toHaveAccessibleDescription('Цвет и контраст Авто')
      await expect(sync).toHaveAccessibleDescription('Только по Wi-Fi')
      await expect(sync).not.toBeChecked()
      await expect(open.locator('svg')).toHaveCount(1)
      // Material 3 List / Standard, Multi-line=True. Longer labels can still grow.
      expect(await open.evaluate(el => el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(
        theme === 'material3' ? 64 : 44,
      )
      await open.getByText('Авто').click()
      await page.getByText('Только по Wi-Fi').click()
      await expect(sync).toBeChecked()
      await sync.press('Space')
      await expect(sync).not.toBeChecked()
      expect(await model.evaluate(m => m.events)).toEqual([
        { action: 'open' },
        { toggle: ['sync', true] },
        { toggle: ['sync', false] },
      ])
      await model.evaluate(m => m.render(true))
      await expect(sync).toBeDisabled()
      await expect(open).toBeDisabled()
      await page.getByText('Синхронизация').dispatchEvent('click')
      await open.dispatchEvent('click')
      expect(await model.evaluate(m => m.events.length)).toBe(3)
      await model.evaluate(m => m.render())
      await open.focus()
      const arrow = () => open.evaluate(el => getComputedStyle(el, '::after').transform)
      const ltr = await arrow()
      await model.evaluate(m => {
        m.root.style.width = '234px'
        m.root.dir = 'rtl'
        m.render(false, false, true)
      })
      await page.emulateMedia({ colorScheme: 'dark' })
      expect(await arrow()).not.toBe(ltr)
      await expect(open).toBeFocused()
      expect(await model.evaluate(m => m.root.scrollWidth <= m.root.clientWidth)).toBe(true)
      await model.evaluate(m => m.render(false, true))
      await expect(open).toBeFocused()
      await expect(open).not.toHaveAttribute('aria-describedby')
      await expect(open).not.toHaveAttribute('data-sl-navigation')
      await expect(open.locator('svg')).toHaveCount(0)
      await expect(open).toHaveText('Оформление')
      await open.press('Enter')
      expect(await model.evaluate(m => m.events.slice(3))).toEqual([{ action: 'refresh' }])
    },
  )
}

test('field keyboard hints reset in place and read-only preserves focus and submission', async ({
  page,
}) => {
  const model = await page.evaluateHandle(async entry => {
    const { createView }: UI = await import(entry)
    const events: UiEvent<string>[] = []
    const host = createView<string>(document.querySelector('main')!, event => events.push(event))
    const render = (props: Partial<import('@sloy/ui').FormField<string>> = {}) =>
      host.update({ kind: 'formField', label: 'Код', value: '', on: 'edit', ...props })
    render({
      capitalization: 'characters',
      autocorrect: false,
      submitLabel: 'next',
      maxLength: 3,
      submit: 'old',
    })
    const input = document.querySelector('input')!
    return { render, input, events }
  }, './index.js')
  const field = page.getByLabel('Код')
  await expect(field).toHaveAttribute('enterkeyhint', 'next')
  await expect(field).toHaveAttribute('autocapitalize', 'characters')
  await expect(field).toHaveAttribute('autocorrect', 'off')
  await expect(field).toHaveAttribute('maxlength', '3')
  await field.fill('A😀')
  await page.keyboard.type('B')
  await expect(field).toHaveValue('A😀')
  await model.evaluate(({ input, render }) => {
    input.dispatchEvent(new CompositionEvent('compositionstart'))
    input.value = 'pending'
    render({ value: 'longer than the limit', maxLength: 0, readOnly: true, submit: 'go' })
    input.dispatchEvent(new CompositionEvent('compositionend'))
    input.dispatchEvent(new InputEvent('input'))
  })
  await expect(field).toBeEnabled()
  await expect(field).not.toBeEditable()
  await expect(field).toBeFocused()
  await expect(field).toHaveValue('longer than the limit')
  await expect(field).toHaveAttribute('maxlength', '0')
  await expect(field).toHaveAttribute('enterkeyhint', 'done')
  await expect(field).not.toHaveAttribute('autocapitalize', /.*/)
  await expect(field).not.toHaveAttribute('autocorrect', /.*/)
  await field.press('Enter')
  await model.evaluate(m => m.render({ purpose: 'name', autocorrect: true, submitLabel: 'search' }))
  await expect(field).toBeEditable()
  await expect(field).toHaveAttribute('autocapitalize', 'words')
  await expect(field).toHaveAttribute('autocorrect', 'on')
  await expect(field).not.toHaveAttribute('maxlength', /.*/)
  await field.press('Enter')
  expect(await model.evaluate(m => m.events)).toEqual([{ input: ['edit', 'A😀'] }, { action: 'go' }])
  expect(
    await model.evaluate(m => {
      const result = []
      for (const purpose of [
        'password',
        'newPassword',
        'oneTimeCode',
        'email',
        'username',
        'decimal',
      ] as const) {
        m.render({ purpose, autocorrect: true, capitalization: 'words' })
        const field = document.querySelector('input')!
        result.push([
          field === m.input,
          field.getAttribute('autocorrect'),
          field.getAttribute('autocapitalize'),
          field.getAttribute('spellcheck'),
          field.getAttribute('enterkeyhint'),
        ])
      }
      return result
    }),
  ).toEqual(Array(6).fill([true, 'off', 'none', 'false', null]))
})

test('Return moves focus inside the sheet once and superseded requests cannot reclaim the keyboard', async ({
  page,
}) => {
  const model = await page.evaluateHandle(async entry => {
    const { createScene }: UI = await import(entry)
    const root = document.querySelector('main')!
    const events: UiEvent<string>[] = []
    const host = createScene<string>(root, event => {
      events.push(event)
      if ('action' in event && event.action === 'next') show('2')
    })
    const show = (requestFocus?: string, disabled = false) =>
      host.update({
        kind: 'presented',
        base: {
          kind: 'page',
          title: 'Форма',
          body: {
            kind: 'styled',
            style: { requestFocus: 'base' + requestFocus },
            body: { kind: 'field', label: 'Вне окна', value: '', on: 'other' },
          },
        },
        sheet: {
          id: 'recipient',
          title: 'Получатель',
          confirm: 'save',
          cancel: 'cancel',
          body: {
            kind: 'column',
            children: [
              {
                kind: 'formField',
                label: 'Имя',
                value: 'Иван',
                on: 'name',
                submitLabel: 'next',
                submit: 'next',
              },
              {
                kind: 'keyed',
                key: 'recipient',
                body: {
                  kind: 'styled',
                  style: { requestFocus, disabled },
                  body: {
                    kind: 'padding',
                    insets: [4, 4, 4, 4],
                    body: { kind: 'searchField', label: 'Город', value: 'Казань', on: 'city' },
                  },
                },
              },
            ],
          },
        },
      })
    show('1')
    return { show, events }
  }, './index.js')
  const name = page.getByRole('textbox', { name: 'Имя' })
  const city = page.getByRole('searchbox', { name: 'Город' })
  await expect(city).toBeFocused()
  await name.focus()
  await name.evaluate(el => (el as HTMLInputElement).setSelectionRange(1, 3))
  await model.evaluate(m => m.show('1'))
  await expect(name).toBeFocused()
  expect(await name.evaluate(el => (el as HTMLInputElement).selectionStart)).toBe(1)
  await name.press('Enter')
  await expect(city).toBeFocused()
  await name.focus()
  await model.evaluate(m => {
    m.show('3')
    m.show()
  })
  await expect(name).toBeFocused()
  await model.evaluate(m => m.show('4', true))
  await expect(city).toBeDisabled()
  await expect(name).toBeFocused()
  await model.evaluate(m => m.show('4'))
  await expect(city).toBeEnabled()
  await expect(name).toBeFocused()
  await model.evaluate(m => m.show('5'))
  await expect(city).toBeFocused()
  expect(await model.evaluate(m => m.events)).toEqual([{ action: 'next' }])
})

test('compact focus request ignores hidden destinations, canceled renders and detached fields', async ({
  page,
}) => {
  const result = await page.evaluate(async entry => {
    const { createView }: typeof import('@sloy/ui/page') = await import(entry)
    const root = document.querySelector('main')!
    const host = createView<string>(root, () => {})
    const show = (requestFocus?: string) =>
      host.update({
        kind: 'styled',
        style: { requestFocus },
        body: { kind: 'field', label: 'Имя', on: 'edit', value: '' },
      })
    const focused: string[] = []
    root.addEventListener('focusin', () => focused.push('field'))
    root.inert = true
    show('1')
    await Promise.resolve()
    root.inert = false
    show('1')
    await Promise.resolve()
    show('2')
    show(' ')
    await Promise.resolve()
    const before = focused.length
    show('3')
    await Promise.resolve()
    const field = root.querySelector('input')!
    const moved = field === document.activeElement
    field.blur()
    show('4')
    host.dispose()
    await Promise.resolve()
    return { before, moved, total: focused.length }
  }, './page.js')
  expect(result).toEqual({ before: 0, moved: true, total: 1 })
})

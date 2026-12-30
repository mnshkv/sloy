import { action, expect, openRuntime, test } from './ui-fixtures'
import type { Page } from '@playwright/test'

type UI = typeof import('@sloy/ui')

test.use({ reducedMotion: 'reduce' })
test.beforeEach(openRuntime)

test('retry and undo keep the right context when reused without re-announcing unchanged text', async ({
  page,
}) => {
  const model = await page.evaluateHandle(async entry => {
    const { createView }: UI = await import(entry)
    const view = createView<string>(document.querySelector('main')!, () => {})
    const draw = (error: string, event: string) =>
      view.update({
        kind: 'column',
        children: [
          { kind: 'notice', text: error, symbol: 'refresh', action: ['Повторить', event] },
          {
            kind: 'snackbar',
            message: 'Файл перемещён',
            item: { id: 'undo', label: 'Отменить', on: event },
          },
        ],
      })
    draw('Ошибка загрузки', 'one')
    const messages = document.querySelectorAll('[role=status]')
    const observer = new MutationObserver(() => {})
    for (const status of messages)
      observer.observe(status, { subtree: true, childList: true, characterData: true, attributes: true })
    return {
      draw,
      unchanged() {
        draw('Ошибка загрузки', 'two')
        return observer.takeRecords().length
      },
    }
  }, './index.js')
  const retry = action(page, 'Повторить')
  await expect(retry).toHaveAccessibleDescription('Ошибка загрузки')
  await expect(action(page, 'Отменить')).toHaveAccessibleDescription('Файл перемещён')
  await retry.focus()
  expect(await model.evaluate(app => app.unchanged())).toBe(0)
  await model.evaluate(app => app.draw('Не удалось сохранить', 'three'))
  await expect(retry).toHaveAccessibleDescription('Не удалось сохранить')
  await expect(retry).toBeFocused()
  await expect(page.getByRole('status').first()).toHaveAttribute('aria-atomic', 'true')
})

async function setup(page: Page) {
  return page.evaluateHandle(async entry => {
    const { toast }: UI = await import(entry)
    const abort = new AbortController()
    const button = (name: string) => {
      const el = document.createElement('button')
      el.textContent = name
      document.querySelector('main')!.append(el)
      return el
    }
    const source = button('Редактировать')
    const next = button('Продолжить')
    source.focus()
    function show(move = false) {
      toast('Ошибка записи', { label: 'Повторить', run: () => move && next.focus() }, 30000, abort.signal)
    }
    return { show, replace: () => toast('Готово'), cancel: () => abort.abort() }
  }, './index.js')
}

test('an interactive toast gives its action context and returns keyboard focus on activation', async ({
  page,
}) => {
  const model = await setup(page)
  await model.evaluate(m => m.show())
  const retry = action(page, 'Повторить')
  await retry.press('Enter')
  await expect(action(page, 'Редактировать')).toBeFocused()
  await model.evaluate(m => m.show(true))
  await expect(retry).toHaveAccessibleDescription('Ошибка записи')
  await retry.press('Enter')
  await expect(action(page, 'Продолжить')).toBeFocused()
})

test('replacing a focused toast returns focus, disposing a background one leaves other controls alone', async ({
  page,
}) => {
  const model = await setup(page)
  await model.evaluate(m => m.show())
  await action(page, 'Повторить').focus()
  await model.evaluate(m => m.replace())
  await expect(action(page, 'Редактировать')).toBeFocused()
  await expect(page.getByRole('status')).toHaveText('Готово')
  await model.evaluate(m => m.show())
  await action(page, 'Повторить').focus()
  await action(page, 'Продолжить').focus()
  await model.evaluate(m => m.cancel())
  await expect(action(page, 'Продолжить')).toBeFocused()
  await expect(page.getByRole('status')).toHaveCount(0)
})

test('disposing a notification never reactivates a hidden page', async ({ page }) => {
  const model = await setup(page)
  await model.evaluate(m => m.show())
  await action(page, 'Повторить').focus()
  await action(page, 'Редактировать').evaluate(el => el.setAttribute('aria-hidden', 'true'))
  await model.evaluate(m => m.cancel())
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true)
})

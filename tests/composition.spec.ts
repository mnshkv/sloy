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

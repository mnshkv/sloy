import { test, expect, phone, openRuntime } from './ui-fixtures'
import type { Page } from '@playwright/test'
import type { Alert, Scene, UiEvent } from '@sloy/ui'

type UI = typeof import('@sloy/ui')
const size = { width: 402, height: 874 }
test.use({ ...phone, viewport: size, screen: size, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)

async function prompt(page: Page) {
  await page.addStyleTag({ url: './themes.css' })
  return page.evaluateHandle(async entry => {
    const { createScene }: UI = await import(entry)
    const events: UiEvent<string>[] = []
    const main = document.querySelector('main')!
    const host = createScene<string>(main, event => {
      events.push(event)
      if ('input' in event) {
        const [name, value] = event.input
        if (name === 'edit') title = value
        else note = value
        render()
      } else if ('action' in event && event.action === 'close') render('off')
    })
    let title = 'Value',
      note = ''
    type Mode = 'edit' | 'choices' | 'off'
    let mode: Mode = 'off'
    const render = (next: Mode = mode, theme: 'hig' | 'material3' = 'hig', warning = '', id = 'a') => {
      mode = next
      const base: Scene<string> = {
        kind: 'page',
        title: 'Folder',
        body: { kind: 'button', text: 'Open', on: 'open' },
      }
      const alert: Alert<string> = {
        id,
        title: 'A Short Title Is Best',
        message: 'A message should be a short, complete sentence.',
        dismiss: 'close',
        dismissLabel: 'Cancel',
        ...(mode === 'edit'
          ? {
              fields: [
                { label: 'Name', value: title, on: 'edit', clearButton: 'Clear name', error: warning },
                { label: 'Private', value: note, on: 'secret', purpose: 'password', submit: 'explicit' },
              ],
              action: { label: 'Default', on: 'save', disabled: !title },
            }
          : {}),
        actions: [
          { label: 'Destructive', on: 'delete', destructive: true },
          ...(mode === 'choices'
            ? [{ label: warning || 'Action 2', on: warning ? 'renamed' : 'other', disabled: !!warning }]
            : []),
        ],
      }
      host.update({
        kind: 'themed',
        theme: { name: theme },
        base: mode === 'off' ? base : { kind: 'alert', base, alert },
      })
    }
    render()
    return { render, events: () => events }
  }, './index.js')
}

test('Alert keeps two native fields alive, guards submit during IME and leaves Escape to clear before dismissal', async ({
  page,
}) => {
  const state = await prompt(page)
  const opener = page.getByRole('button', { name: 'Open' })
  await opener.focus()
  await state.evaluate(s => s.render('edit'))
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toHaveCSS('width', '300px')
  await expect(dialog).toHaveCSS('height', '419px')
  const inputs = dialog.locator('input')
  expect(await inputs.evaluateAll(ns => ns.map(n => [n.clientWidth, n.clientHeight]))).toEqual([
    [272, 52],
    [272, 52],
  ])
  const name = dialog.getByRole('textbox', { name: 'Name' })
  const secret = dialog.getByLabel('Private')
  await expect(name).toBeFocused()
  await expect(secret).toHaveAttribute('type', 'password')
  const buttons = dialog.locator('.sl-confirm-actions button:visible')
  expect(await buttons.allTextContents()).toEqual(['Default', 'Destructive', 'Cancel'])
  expect(await buttons.evaluateAll(ns => ns.map(n => [n.clientWidth, n.clientHeight]))).toEqual([
    [272, 48],
    [272, 48],
    [272, 48],
  ])
  await name.press('Enter')
  const original = await name.evaluateHandle((input: HTMLInputElement) => {
    input.setSelectionRange(1, 4)
    return input
  })
  await state.evaluate(s => s.render('edit', 'hig', 'Введите имя'))
  await expect(name).toHaveAccessibleDescription('Введите имя')
  expect(
    await original.evaluate(n => [n === document.activeElement, n.selectionStart, n.selectionEnd]),
  ).toEqual([true, 1, 4])
  await name.press('Escape')
  await expect(name).toHaveValue('')
  await expect(buttons.first()).toBeDisabled()
  await name.fill('Проект')
  await expect(buttons.first()).toBeEnabled()
  await secret.focus()
  await secret.evaluate(el => {
    el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }))
    el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
  })
  await secret.press('Enter')
  await secret.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(opener).toBeFocused()
  expect(await state.evaluate(s => s.events())).toEqual([
    { input: ['edit', ''] },
    { input: ['edit', 'Проект'] },
    { action: 'explicit' },
    { action: 'close' },
  ])
})

test('Action Sheet stacks alternatives in model order, keeps safe dismissal and drops stale bindings', async ({
  page,
}) => {
  const state = await prompt(page)
  await state.evaluate(s => s.render('choices'))
  const dialog = page.getByRole('alertdialog')
  const buttons = dialog.getByRole('button')
  await expect(dialog).toHaveCSS('height', '296px')
  expect(await buttons.allTextContents()).toEqual(['Destructive', 'Action 2', 'Cancel'])
  await expect(buttons.last()).toBeFocused()
  const removed = await buttons.nth(1).elementHandle()
  await buttons.nth(1).focus()
  await state.evaluate(s => s.render('choices', 'hig', 'a'.repeat(140)))
  await removed!.evaluate(el => (el as HTMLButtonElement).click())
  await expect(buttons.nth(1)).toBeDisabled()
  await expect(buttons.last()).toBeFocused()
  expect(await dialog.evaluate(n => n.scrollWidth === n.clientWidth)).toBe(true)
  await state.evaluate(s => s.render('choices', 'material3'))
  await expect(dialog).toHaveCSS('width', '312px')
  await buttons.nth(1).tap()
  await state.evaluate(s => s.render('edit', 'hig', '', 'b'))
  await expect(dialog.getByRole('textbox', { name: 'Name' })).toBeFocused()
  await state.evaluate(s => s.render('choices', 'hig', '', 'b'))
  await expect(dialog.locator('input')).toHaveCount(0)
  await expect(buttons.last()).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  expect(await state.evaluate(s => s.events())).toEqual([{ action: 'other' }, { action: 'close' }])
})

test('a short viewport and larger type keep every action reachable without scrolling the underlying page', async ({
  page,
}) => {
  const state = await prompt(page)
  await page.setViewportSize({ width: 320, height: 320 })
  await page.evaluate(() => {
    const html = document.documentElement
    html.style.fontSize = '22px'
    html.dir = 'rtl'
    html.dataset.theme = 'dark'
  })
  await state.evaluate(s => s.render('edit'))
  const dialog = page.getByRole('alertdialog')
  const cancel = dialog.getByRole('button', { name: 'Cancel' })
  await expect(dialog).toBeVisible()
  await expect
    .poll(() => dialog.evaluate(n => n.scrollHeight > n.clientHeight && n.scrollWidth === n.clientWidth))
    .toBe(true)
  await cancel.scrollIntoViewIfNeeded()
  await expect(cancel).toBeInViewport()
  await cancel.tap()
  await expect(dialog).toHaveCount(0)
  expect(await state.evaluate(s => s.events())).toEqual([{ action: 'close' }])
})

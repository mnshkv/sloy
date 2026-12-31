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

async function anchoredPrompt(page: Page) {
  await page.addStyleTag({ url: './themes.css' })
  return page.evaluateHandle(async entry => {
    const { createScene }: UI = await import(entry)
    const events: UiEvent<string>[] = []
    const host = createScene<string>(document.querySelector('main')!, e => events.push(e))
    type Side = 'left' | 'right' | 'full'
    const render = ({
      side,
      parent,
      duplicate = false,
      edit = false,
      rtl = false,
      hide = false,
    }: {
      side?: Side
      parent?: Side
      duplicate?: boolean
      edit?: boolean
      rtl?: boolean
      hide?: boolean
    } = {}) => {
      document.documentElement.dir = rtl ? 'rtl' : 'ltr'
      const anchor = {
        kind: 'styled' as const,
        style: { popoverAnchor: 'document' },
        body: { kind: 'button' as const, text: 'Edit', on: 'open' },
      }
      const body = duplicate ? { kind: 'column' as const, children: [anchor, anchor] } : anchor
      const base: Scene<string> = { kind: 'page', body, title: '' }
      const source: Scene<string> = parent
        ? {
            kind: 'presented',
            base,
            sheet: {
              id: 'sheet',
              title: 'Details',
              body,
              detent: 'medium',
              presentationSide: parent,
              cancel: 'back',
              confirm: 'save',
            },
          }
        : base
      const alert: Alert<string> = {
        id: 'prompt',
        title: 'Title',
        message: 'A message should be a short, complete sentence.',
        dismissLabel: 'Cancel',
        dismiss: 'cancel',
        actionAnchor: 'document',
        presentationSide: side,
        ...(edit
          ? {
              fields: [
                { label: 'Title', value: 'Value', on: 'edit' },
                { label: 'Note', value: '', on: 'note' },
              ],
              action: { label: 'Default', on: 'confirm' },
            }
          : {
              actions: [
                { label: 'Move', on: 'move' },
                { label: 'Remove', on: 'delete', destructive: true },
              ],
            }),
      }
      host.update({
        kind: 'themed',
        theme: { name: 'hig' },
        base: hide ? source : { kind: 'alert', base: source, alert },
      })
    }
    return { render, events, dispose: host.dispose, swap: () => host.swapSide() }
  }, './index.js')
}

test.describe('iPad prompts', () => {
  const tablet = { width: 1210, height: 834 }
  test.use({ viewport: tablet, screen: tablet })
  test('keyboard changes keep the dialog aligned and preserve the selected text', async ({ page }) => {
    await page.evaluate(() => document.documentElement.style.setProperty('--sl-safe', '32px'))
    const api = await anchoredPrompt(page)
    await api.evaluate(h => h.render({ edit: true }))
    const dialog = page.getByRole('alertdialog')
    const input = dialog.locator('input').first()
    await input.evaluate((el: HTMLInputElement) => el.setSelectionRange(1, 4))
    for (const [height, y] of [
      [834, 264],
      [406, 88],
      [834, 264],
    ]) {
      await page.evaluate(height => {
        Object.defineProperty(visualViewport, 'height', { configurable: true, value: height })
        visualViewport!.dispatchEvent(new Event('resize'))
      }, height)
      await expect.poll(() => dialog.boundingBox()).toEqual({ x: 455, y, width: 300, height: 307 })
      await expect(input).toBeFocused()
      expect(await input.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([
        1, 4,
      ])
    }
    await api.evaluate(h => h.dispose())
  })
})

test.describe('folded inner display', () => {
  const inner = { width: 951, height: 669 }
  test.use({ viewport: inner, screen: inner })
  test('alert inherits the sheet half, follows explicit side changes and retains selection', async ({
    page,
  }) => {
    const api = await anchoredPrompt(page)
    await api.evaluate(h => h.render({ parent: 'left', edit: true }))
    const dialog = page.getByRole('alertdialog')
    await expect(dialog).toHaveCSS('width', '320px')
    await expect(dialog).toHaveCSS('height', '307px')
    expect(await dialog.boundingBox()).toMatchObject({ x: 77, y: 181 })
    expect(await dialog.evaluate(el => getComputedStyle(el, '::backdrop').backgroundColor)).toBe(
      'rgba(41, 41, 58, 0.23)',
    )
    const input = dialog.locator('input').first()
    await input.evaluate((input: HTMLInputElement) => input.setSelectionRange(1, 3))
    for (const [side, x] of [
      ['right', 554],
      ['full', 316],
      ['left', 77],
    ] as const) {
      await api.evaluate((h, side) => h.render({ parent: 'left', side, edit: true, rtl: true }), side)
      expect(await dialog.boundingBox()).toMatchObject({ x, y: 181 })
      await expect(input).toBeFocused()
      expect(
        await input.evaluate((e: HTMLInputElement) => [e.selectionStart, e.selectionEnd, e.value]),
      ).toEqual([1, 3, 'Value'])
    }
    await api.evaluate(h => h.render({ parent: 'left', hide: true }))
    await expect(dialog).toHaveCount(0)
    expect(await api.evaluate(h => h.events)).toEqual([])
    await api.evaluate(h => h.dispose())
  })
})

for (const width of [466, 382])
  test.describe('outer display ' + width, () => {
    test.use({ viewport: { width, height: 678 }, screen: { width: 466, height: 678 } })
    test('alert reserves the system strip exactly once', async ({ page }) => {
      const api = await anchoredPrompt(page)
      await api.evaluate(h => h.render({ edit: true }))
      const dialog = page.getByRole('alertdialog')
      await expect(dialog).toHaveCSS('width', '320px')
      expect(await dialog.boundingBox()).toMatchObject({ x: 31, y: 186 })
      await expect(dialog).not.toHaveAttribute('data-sl-popover')
      await api.evaluate(h => h.dispose())
    })
  })

test('an action sheet follows its current unique trigger, stays modal and falls back safely', async ({
  page,
}) => {
  const api = await anchoredPrompt(page)
  await api.evaluate(h => h.render())
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toHaveAttribute('data-sl-popover', 'actions')
  await expect(dialog).toHaveCSS('height', '296px')
  const trigger = page.locator('[data-sl-popover-anchor]')
  expect((await dialog.boundingBox())!.y).toBe((await trigger.boundingBox())!.y)
  await api.evaluate(h => h.render({ duplicate: true }))
  await expect(dialog).not.toHaveAttribute('data-sl-popover')
  await page.setViewportSize({ width: 1210, height: 834 })
  await api.evaluate(h => h.render())
  await expect(dialog).toHaveAttribute('data-sl-popover', 'actions')
  const b = (await trigger.boundingBox())!
  expect((await dialog.boundingBox())!.y).toBe(b.y + b.height + 8)
  expect(await dialog.evaluate(el => getComputedStyle(el, '::backdrop').backgroundColor)).toBe(
    'rgba(0, 0, 0, 0)',
  )
  await api.evaluate(h => h.render({ parent: 'full' }))
  await expect(dialog).toHaveAttribute('data-sl-popover', 'actions')
  await dialog.getByRole('button', { name: 'Move', exact: true }).tap()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  expect(await api.evaluate(h => h.events)).toEqual([{ action: 'move' }, { action: 'cancel' }])
  await api.evaluate(h => h.dispose())
})

test('phone alert centers across frame widths and keeps typed text above the keyboard', async ({
  page,
}) => {
  const api = await anchoredPrompt(page)
  await api.evaluate(h => h.render({ edit: true }))
  const dialog = page.getByRole('alertdialog')
  const resize = async (width: number, height: number) => {
    await page.setViewportSize({ width, height })
    await page.evaluate(
      async ({ width, height }) => {
        for (const [key, value] of Object.entries({ width, height }))
          Object.defineProperty(screen, key, { configurable: true, value })
        dispatchEvent(new Event('resize'))
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
      },
      { width, height },
    )
  }
  // The Figma Examples/Alert asset places the dialog at x=61 on 402pt; the
  // component centers in the frame: (402 - 300) / 2 = 51.
  for (const [width, height, x, alertWidth] of [
    [402, 874, 51, 300],
    [430, 932, 65, 300],
    [320, 568, 18, 284],
  ] as const) {
    await resize(width, height)
    await expect.poll(async () => (await dialog.boundingBox())?.x).toBe(x)
    expect(await dialog.boundingBox()).toMatchObject({ x, width: alertWidth })
  }
  await resize(402, 874)
  const input = dialog.locator('input').first()
  await input.fill('Typed value')
  await input.evaluate(el => (el as HTMLInputElement).setSelectionRange(2, 6))
  const rest = (await dialog.boundingBox())!
  await page.evaluate(async () => {
    Object.defineProperty(visualViewport, 'height', { configurable: true, value: 406 })
    visualViewport!.dispatchEvent(new Event('resize'))
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
  })
  await expect.poll(async () => (await dialog.boundingBox())!.y).toBeLessThan(rest.y)
  expect(await dialog.boundingBox()).toMatchObject({ x: 51, width: 300 })
  await expect(input).toBeFocused()
  expect(await input.inputValue()).toBe('Typed value')
  expect(
    await input.evaluate(el => [
      (el as HTMLInputElement).selectionStart,
      (el as HTMLInputElement).selectionEnd,
    ]),
  ).toEqual([2, 6])
  await api.evaluate(h => h.dispose())
})

test.describe('paired Duo alert', () => {
  test.use({
    viewport: { width: 469, height: 669 },
    screen: { width: 951, height: 669 },
    hasTouch: true,
    isMobile: true,
  })
  test('follows the available half without remounting or losing typed text', async ({ page }) => {
    await page.evaluate(() => Object.defineProperty(window, 'screenX', { value: 0, configurable: true }))
    const api = await anchoredPrompt(page)
    await api.evaluate(h => h.render({ edit: true }))
    const dialog = page.getByRole('alertdialog')
    const input = dialog.locator('input').first()
    expect(await dialog.boundingBox()).toMatchObject({ x: 117, width: 320 })
    await input.fill('Typed value')
    await input.evaluate(el => (el as HTMLInputElement).setSelectionRange(2, 6))
    const kept = async (x: number, side: string) => {
      await expect.poll(() => page.locator('html').getAttribute('data-sl-window-side')).toBe(side)
      await expect.poll(async () => (await dialog.boundingBox())?.x).toBe(x)
      await expect(input).toBeFocused()
      expect(await input.inputValue()).toBe('Typed value')
      expect(
        await input.evaluate(el => [
          (el as HTMLInputElement).selectionStart,
          (el as HTMLInputElement).selectionEnd,
        ]),
      ).toEqual([2, 6])
    }
    await api.evaluate(h => h.swap())
    await kept(33, 'right')
    await api.evaluate(h => h.swap())
    await kept(117, 'left')
    const resize = async (width: number, height: number, x: number) => {
      await page.setViewportSize({ width, height })
      await page.evaluate(
        async ({ width, height }) => {
          for (const [key, value] of Object.entries({ width, height }))
            Object.defineProperty(screen, key, { configurable: true, value })
          dispatchEvent(new Event('resize'))
          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
        },
        { width, height },
      )
      await expect.poll(async () => (await dialog.boundingBox())?.x).toBe(x)
      await expect(input).toBeFocused()
      expect(await input.inputValue()).toBe('Typed value')
    }
    await resize(466, 678, 31)
    await resize(951, 669, 316)
    await resize(678, 466, 179)
    await api.evaluate(h => h.dispose())
  })
})

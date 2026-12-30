import type { Page } from '@playwright/test'
import { expect, openRuntime, test } from './ui-fixtures'

test.use({ reducedMotion: 'reduce' })
test.beforeEach(openRuntime)

async function mount(page: Page, mode: 'native' | 'missing' | 'throws' = 'missing') {
  return page.evaluateHandle(async mode => {
    const entry = './effects.js'
    const { effects }: typeof import('../packages/sloy/src/effects') = await import(entry)
    const root = document.querySelector('main')!
    root.lang = 'ru'
    const field = document.createElement('input')
    root.append(field)
    field.focus()
    const calls: [string, string][] = []
    const notify = (message: string, options: { priority: string }) => {
      if (mode === 'throws') throw new Error('Not allowed in this host')
      calls.push([message, options.priority])
    }
    Object.defineProperty(root, 'ariaNotify', { value: mode === 'missing' ? undefined : notify })
    const host = effects(() => {}, undefined, root)
    host.initial({ rows: [], revision: 0 })
    return {
      root,
      calls,
      announce(text: string, urgent = false) {
        host.run!([{ announce: urgent ? { assertive: text } : { polite: text } }])
      },
      suspend: host.setSuspended!,
      dispose: host.dispose!,
    }
  }, mode)
}

test('native announcements keep focus and never queue speech from a suspended or inactive app', async ({
  page,
}) => {
  const app = await mount(page, 'native')
  const calls = await app.evaluate(a => {
    a.announce('Готово')
    a.announce('Готово')
    a.announce('Осталась минута', true)
    a.announce('   ')
    a.suspend(true)
    a.announce('Suspended')
    a.suspend(false)
    a.root.inert = true
    a.announce('Inert')
    a.root.inert = false
    a.root.querySelector('input')!.focus()
    window.dispatchEvent(new Event('pagehide'))
    a.announce('Hidden')
    window.dispatchEvent(new Event('pageshow'))
    a.announce('Возобновлено')
    a.dispose()
    a.announce('Disposed')
    return a.calls
  })
  expect(calls).toEqual([
    ['Готово', 'normal'],
    ['Готово', 'normal'],
    ['Осталась минута', 'high'],
    ['Возобновлено', 'normal'],
  ])
  await expect(page.locator('input')).toBeFocused()
  await expect(page.locator('[aria-live], .sl-toast')).toHaveCount(0)
})

test('the live region starts empty, coalesces a batch, and can repeat an identical message', async ({
  page,
}) => {
  const app = await mount(page)
  const polite = page.locator('[aria-live=polite]')
  const urgent = page.locator('[aria-live=assertive]')
  const initial = await app.evaluate(a => {
    a.announce('Начало')
    a.announce('<b>Конец</b>')
    a.announce('Важно', true)
    return Array.from(document.querySelectorAll('[aria-live]'), el => el.textContent)
  })
  expect(initial).toEqual(['', ''])
  await expect(polite).toHaveText('Начало <b>Конец</b>')
  await expect(polite).toHaveAttribute('aria-atomic', 'true')
  await expect(polite).toHaveAttribute('lang', 'ru')
  await expect(urgent).toHaveText('Важно')
  await expect(page.locator('main [aria-live], .sl-toast, b')).toHaveCount(0)
  expect(
    await app.evaluate(a => {
      a.announce('Важно', true)
      return document.querySelector('[aria-live=assertive]')!.textContent
    }),
  ).toBe('')
  await expect(urgent).toHaveText('Важно')
  await expect(page.locator('input')).toBeFocused()
  await app.evaluate(a => a.dispose())
  await expect(page.locator('[aria-live]')).toHaveCount(0)
})

test('a blocked native call falls back and stale speech is discarded on hide, suspend or disposal', async ({
  page,
}) => {
  const app = await mount(page, 'throws')
  const regions = page.locator('[aria-live]')
  await app.evaluate(a => a.announce('Сохранено'))
  await expect(regions).toHaveText('Сохранено')
  await app.evaluate(a => {
    a.announce('Old', true)
    a.suspend(true)
    a.suspend(false)
  })
  await expect(regions).toHaveCount(0)
  await app.evaluate(a => {
    a.announce('Background')
    window.dispatchEvent(new Event('pagehide'))
    window.dispatchEvent(new Event('pageshow'))
    a.announce('Last')
    a.dispose()
  })
  await expect(regions).toHaveCount(0)
})

test('a modal receives its own messages and isolates the previous screen and other apps', async ({
  page,
}) => {
  const app = await mount(page)
  const scene = await app.evaluateHandle(async a => {
    const entry = './index.js'
    const { createScene }: typeof import('@sloy/ui') = await import(entry)
    const base = { kind: 'page', title: 'Test', body: { kind: 'text', text: 'Text' } } as const
    const scene = createScene<string>(a.root, () => {})
    scene.update(base)
    a.announce('Old screen')
    scene.update({
      kind: 'alert',
      base,
      alert: { id: 'question', title: 'Finish?', message: 'Confirm', dismiss: 'close' },
    })
    const dialog = document.querySelector('dialog')!
    Object.defineProperty(dialog, 'ariaNotify', { value: undefined })
    a.announce('В диалоге')
    return scene
  })
  await expect(page.locator('dialog [aria-live]')).toHaveText('В диалоге')
  await expect(page.locator('body > [aria-live]')).toHaveCount(0)
  await app.evaluate(a => {
    const foreign = document.createElement('dialog')
    document.body.append(foreign)
    foreign.showModal()
    a.announce('Wrong app', true)
    foreign.close()
    foreign.remove()
  })
  await expect(page.locator('[aria-live=assertive]')).toHaveCount(0)
  await scene.evaluate(s => s.dispose())
  await app.evaluate(a => a.dispose())
  await expect(page.locator('[aria-live]')).toHaveCount(0)
})

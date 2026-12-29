import { test, expect, openRuntime, phone } from './ui-fixtures'
import type { View, UiEvent } from '@sloy/ui'
type UI = typeof import('@sloy/ui')
test.use({ ...phone, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)

test('a 44px row has one name and hit target for its avatar, status and badge', async ({ page }) => {
  await page.addStyleTag({ url: './themes.css' })
  const model = await page.evaluateHandle(async entry => {
    const { createView }: UI = await import(entry)
    const root = document.querySelector('main')!
    root.classList.add('sl-page-body')
    root.style.cssText = 'height:260px;overflow:auto;width:320px'
    const events: UiEvent<string>[] = []
    const url =
      'data:image/svg+xml,' +
      encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="M0 0h16v16H0z"/></svg>',
      )
    const host = createView<string>(root, event => events.push(event), { icons: { mute: url } })
    const line = (text: string): View<string> => ({
      kind: 'styled',
      style: { layout: { lineLimit: 1, textStyle: 'label' } },
      body: { kind: 'text', text },
    })
    const render = (
      theme: string,
      dir: string,
      on: string,
      row = true,
      selected = true,
      disabled = false,
    ) => {
      root.dir = dir
      document.documentElement.dataset.slTheme = theme
      const cell: View<string> = {
        kind: 'keyed',
        key: 'room',
        body: {
          kind: 'styled',
          style: { disabled },
          body: {
            kind: 'contentButton',
            row,
            selected,
            on,
            label: 'Команда, без звука, более 99 непрочитанных',
            leading: { kind: 'avatar', name: 'Команда', size: 34 },
            body: {
              kind: 'styled',
              style: { layout: { gap: 0, align: 'stretch' } },
              body: {
                kind: 'column',
                children: [line('Очень длинное название команды разработки'), line('В сети · черновик')],
              },
            },
            trailing: {
              kind: 'styled',
              style: { layout: { gap: 3, wrap: false } },
              body: {
                kind: 'row',
                children: [
                  { kind: 'icon', symbol: { asset: 'mute' } },
                  { kind: 'badge', text: '99+' },
                ],
              },
            },
          },
        },
      }
      host.update(
        row
          ? {
              kind: 'lazyList',
              title: '',
              rowHeight: 44,
              start: 0,
              count: 1,
              on: 'range',
              children: [cell],
            }
          : cell,
      )
    }
    render('hig', 'ltr', 'go')
    const first = root.querySelector('button')!
    const geometry = () => {
      const button = root.querySelector('button')!
      const rect = button.getBoundingClientRect()
      const symbol = root.querySelector<HTMLElement>('.sl-local-icon')!
      const mask = getComputedStyle(symbol)
      const slot = (name: string) =>
        button.querySelector('[data-slot=' + name + ']')!.getBoundingClientRect()
      const hit = Array.from(button.querySelectorAll('[data-slot]')).every(slot => {
        const box = slot.getBoundingClientRect()
        return document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2) === button
      })
      return {
        height: rect.height,
        one: root.querySelectorAll('button').length,
        overflow: root.scrollWidth - root.clientWidth,
        symbol: mask.maskImage.includes('data:image/svg+xml') && mask.backgroundColor === mask.color,
        hit,
        order:
          root.dir === 'rtl'
            ? slot('leading').right > slot('trailing').right
            : slot('leading').left < slot('trailing').left,
        fits:
          slot('body').height <= rect.height + 1 &&
          slot('trailing').width >= 48 &&
          slot('leading').width >= 33,
        focused: document.activeElement === first,
      }
    }
    return { host, render, events, geometry, first }
  }, './index.js')
  const button = page.getByRole('button', {
    name: 'Команда, без звука, более 99 непрочитанных',
    exact: true,
  })
  await expect(button).toHaveAttribute('aria-current', 'page')
  await expect(button.getByRole('img')).toHaveCount(0)
  await button.focus()
  for (const theme of ['hig', 'material3'])
    for (const dir of ['ltr', 'rtl']) {
      const geometry = await model.evaluate(
        (m, { theme, dir }) => {
          m.render(theme, dir, 'latest')
          return m.geometry()
        },
        { theme, dir },
      )
      expect(geometry).toEqual({
        height: 44,
        one: 1,
        overflow: 0,
        hit: true,
        symbol: true,
        order: true,
        fits: true,
        focused: true,
      })
    }
  await button.press('Enter')
  await model.evaluate(m => m.render('hig', 'ltr', 'button', false, true))
  await expect(button).toHaveAttribute('aria-pressed', 'true')
  await expect(button).not.toHaveAttribute('aria-current', 'page')
  await button.tap()
  await model.evaluate(m => m.render('hig', 'ltr', 'disabled', false, false, true))
  await expect(button).toBeDisabled()
  expect(
    await model.evaluate(m => {
      m.host.dispose()
      return m.events
    }),
  ).toEqual([{ action: 'latest' }, { action: 'button' }])
})

test('icon keys are scoped to the host, work in a menu, and cannot fetch an unregistered resource', async ({
  page,
}) => {
  const result = await page.evaluate(async entry => {
    const { createView, setSymbol }: UI = await import(entry)
    const root = document.querySelector('main')!
    const button = document.createElement('button')
    const rejected: string[] = []
    for (const [asset, icons] of [
      ['constructor', {}],
      ['test', { test: 'https://not-local.example/icon.svg' }],
      ['test', { test: 'javascript:bad' }],
    ] as const) {
      try {
        setSymbol(button, { asset }, icons)
      } catch {
        rejected.push(asset)
      }
    }
    const icon = { asset: 'project' }
    const assets = { project: './one.svg' }
    setSymbol(button, icon, assets)
    const old = button.firstChild
    setSymbol(button, icon, assets)
    const same = old === button.firstChild
    setSymbol(button, { icon: 'done' })
    const switched = button.firstElementChild?.tagName === 'svg'
    setSymbol(button, '*')
    const plain = button.textContent
    const host = createView<string>(root, () => {}, { icons: { project: './two.svg' } })
    host.update({ kind: 'menu', label: 'Действия', items: [{ label: 'Ответить', on: 'ok', symbol: icon }] })
    root.querySelector('button')!.click()
    const own = (document.querySelector('.sl-menu-symbol .sl-local-icon') as HTMLElement)?.style.maskImage
    host.dispose()
    return { same, switched, plain, rejected, own }
  }, './index.js')
  expect(result).toEqual({
    same: true,
    switched: true,
    plain: '*',
    rejected: ['constructor', 'test', 'test'],
    own: expect.stringContaining('/runtime/two.svg'),
  })
})

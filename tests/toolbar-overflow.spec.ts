import { action, expect, openRuntime, test } from './ui-fixtures'

type UI = typeof import('@sloy/ui')
test.beforeEach(openRuntime)

test('a public popup with sheet styling still owns its drag and closes once', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const result = await page.evaluateHandle(async entry => {
    const { popup, h }: UI = await import(entry)
    const log: string[] = []
    const handle = h('div', 'sl-sheet-head', h('h2', '', 'Details'))
    const panel = popup({ x: 90, y: 75 }, handle, 'Drag me', 'sl-sheet', () => log.push('closed'))
    return { panel, log }
  }, './index.js')
  const heading = page.getByRole('heading', { name: 'Details' })
  const dialog = page.getByRole('dialog', { name: 'Drag me' })
  await expect(heading).toBeVisible()
  const rect = (await heading.boundingBox())!
  const x = rect.x + rect.width / 2,
    y = rect.y + rect.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x, y + 140, { steps: 5 })
  await expect(dialog).toHaveAttribute('data-pulling', '')
  await page.mouse.up()
  await expect(dialog).toHaveCount(0)
  expect(
    await result.evaluate(({ panel, log }) => {
      panel.dismiss()
      panel.close()
      return log
    }),
  ).toEqual(['closed'])
})

test('toolbar overflow counts shared groups at exact gap boundaries in RTL', async ({ page }) => {
  const panel = await page.evaluateHandle(async entry => {
    const { Toolbar, button }: UI = await import(entry)
    const log: string[] = []
    const bar = new Toolbar({
      label: 'Editing',
      axis: 'horizontal',
      menu: () => [{ text: 'Custom', action: () => log.push('custom') }],
    })
    bar.el.dir = 'rtl'
    bar.el.style.cssText = '--sl-button-size:40px;--sl-button-gap:3px;gap:12px;width:334px'
    document.querySelector('main')!.append(bar.el)
    const add = (name: string) => button(name, name, () => log.push(name))
    const disabled = add('Disabled')
    disabled.disabled = true
    const back = add('Back')
    const items: import('@sloy/ui').ToolbarItem[] = [
      { button: back, placement: 'navigation' },
      {
        button: add('A'),
        placement: 'primary',
        group: 'actions',
        priority: 60,
        overflow: anchor => log.push(anchor.title),
      },
      { button: add('B'), placement: 'secondary', group: 'actions', priority: 60 },
      { button: disabled, placement: 'secondary', group: 'extra' },
      { button: add('Hidden'), placement: 'secondary', group: 'extra', menuOnly: true },
      { button: add('New'), placement: 'compose', group: 'actions' },
      { button: add('Done'), placement: 'confirmation' },
    ]
    bar.set(items)
    const nav = back.parentElement
    const at = (width: number) => {
      bar.el.style.width = width + 'px'
      bar.set(items)
      return Array.from(bar.el.querySelectorAll<HTMLButtonElement>('button:not([hidden])'), b => b.title)
    }
    const snapshots = [334, 333, 282, 281, 239, 238, 91, 281].map(at)
    return { bar, log, snapshots, reused: nav === back.parentElement }
  }, './index.js')

  const { snapshots, reused } = await panel.evaluate(p => ({ snapshots: p.snapshots, reused: p.reused }))
  const all = ['Back', 'A', 'B', 'More', 'New', 'Done']
  const one = ['Back', 'B', 'More', 'New', 'Done']
  expect(reused).toBe(true)
  expect(snapshots).toEqual([
    ['Back', 'A', 'B', 'More', 'Disabled', 'New', 'Done'],
    all,
    all,
    one,
    one,
    ['Back', 'More', 'New', 'Done'],
    ['More'],
    one,
  ])
  await expect(page.locator('[data-group=start-extra]')).toBeHidden()
  await action(page, 'More').click()
  const menu = page.getByRole('menuitem')
  expect(await menu.evaluateAll(nodes => nodes.map(n => n.getAttribute('aria-label')))).toEqual([
    'A',
    'Disabled',
    'Hidden',
    'Custom',
  ])
  await expect(menu.nth(1)).toBeDisabled()
  await menu.first().click()
  expect(await panel.evaluate(p => p.log)).toEqual(['More'])
  await panel.evaluate(p => p.bar.dispose())
})

test('toolbar overflow introduces More once and restores the focused command', async ({ page }) => {
  const panel = await page.evaluateHandle(async entry => {
    const { Toolbar, button }: UI = await import(entry)
    const bar = new Toolbar({ label: 'Commands' })
    bar.el.style.cssText = '--sl-button-size:40px;--sl-button-gap:3px;gap:12px;height:178px;width:40px'
    document.querySelector('main')!.append(bar.el)
    bar.set(
      ['One', 'Two', 'Three', 'Four'].map((name, i) => ({
        button: button(name, name, () => {}),
        placement: 'primary',
        group: i ? 'actions' : 'nav',
        priority: i ? i : 100,
      })),
    )
    return bar
  }, './index.js')
  const two = action(page, 'Two')
  const more = action(page, 'More')
  await two.focus()
  await panel.evaluate(bar => (bar.el.style.height = '177px'))
  await expect(more).toBeFocused()
  await expect(action(page, 'Three')).toHaveCount(0)
  await expect(action(page, 'Four')).toBeVisible()
  await panel.evaluate(bar => (bar.el.style.height = '178px'))
  await expect(two).toBeFocused()
  await expect(more).toHaveCount(0)
  await panel.evaluate(bar => bar.dispose())
})

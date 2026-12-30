import { expect, openRuntime, test } from './ui-fixtures'

type UI = typeof import('@sloy/ui')

test.beforeEach(openRuntime)

test('ARIA booleans are explicit while HTML booleans depend on presence', async ({ page }) => {
  await page.evaluate(async entry => {
    const { h }: UI = await import(entry)
    const button = h(
      'button',
      { 'aria-pressed': false, 'aria-expanded': undefined, 'aria-label': null, disabled: false },
      h('span', { 'aria-hidden': true }, '✓'),
      'Сохранить',
    )
    document.querySelector('main')!.append(button, h('div', { hidden: true }))
  }, './index.js')
  const button = page.getByRole('button')
  await expect(button.locator('span')).toHaveAttribute('aria-hidden', 'true')
  await expect(button).toHaveAccessibleName('Сохранить')
  await expect(button).toHaveAttribute('aria-pressed', 'false')
  await expect(button).not.toHaveAttribute('aria-expanded')
  await expect(button).not.toHaveAttribute('aria-label')
  await expect(button).toBeEnabled()
  await expect(page.locator('main > div[hidden]')).toHaveAttribute('hidden', '')
})

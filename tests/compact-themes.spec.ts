import { action, duo, expect, openRuntime, test } from './ui-fixtures'

test.use({ ...duo, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)

test('HIG headline uses the semibold text style at the selected text size', async ({ page }) => {
  await page.addStyleTag({ url: './page-themes.css' })
  await page.evaluate(async entry => {
    const { createView }: typeof import('@sloy/ui/page') = await import(entry)
    createView<string>(document.querySelector('main')!, () => {}).update({
      kind: 'styled',
      style: { theme: { name: 'hig' }, layout: { textStyle: 'headline' } },
      body: { kind: 'text', text: 'Настройки' },
    })
  }, './page.js')
  const title = page.getByText('Настройки')
  await expect(title).toHaveCSS('font-size', '17px')
  await page.locator('html').evaluate(el => el.style.setProperty('--sl-font-size', '24px'))
  await expect(title).toHaveCSS('font-size', '25.5px')
  await expect(title).toHaveCSS('font-weight', '590')
})

for (const profile of ['page', 'stack']) {
  test(profile + ' theme entry matches the full host including nested palettes', async ({ page }) => {
    const styles = []
    for (const compact of [false, true]) {
      if (compact) {
        await page.reload()
        await page.locator('link[rel=stylesheet]').evaluate(link => link.remove())
        await page.addStyleTag({ url: './' + profile + '.css' })
      }
      await page.addStyleTag({ url: compact ? './' + profile + '-themes.css' : './themes.css' })
      const frames = await page.evaluate(
        async ({ entry, toolbar }) => {
          const { createScene }: typeof import('@sloy/ui/stack') = await import(entry)
          const root = document.querySelector('main')!
          const host = createScene<string>(root, () => {})
          const results = []
          for (const name of ['hig', 'material3']) {
            host.update({
              kind: 'themed',
              theme: { name },
              base: {
                kind: 'page',
                title: 'Настройки',
                search: { label: 'Поиск', value: '', on: 'find' },
                toolbar: toolbar
                  ? [
                      { placement: 'navigation', label: 'Назад', symbol: { icon: 'back' }, on: 'back' },
                      {
                        placement: 'secondary',
                        label: 'Архив',
                        symbol: { icon: 'bookmark' },
                        on: 'save',
                        menuOnly: true,
                      },
                    ]
                  : undefined,
                body: {
                  kind: 'column',
                  children: [
                    { kind: 'switch', label: 'Включён', checked: true, on: 'toggle' },
                    {
                      kind: 'styled',
                      style: { theme: { name: name === 'hig' ? 'material3' : 'hig' } },
                      body: { kind: 'switch', label: 'Звук', checked: true, on: 'sound' },
                    },
                    { kind: 'progress', label: 'Готово', value: 1, total: 2 },
                    { kind: 'slider', label: 'Громкость', value: 6, min: 0, max: 10, on: 'volume' },
                  ],
                },
              },
            })
            await new Promise(resolve => requestAnimationFrame(resolve))
            results.push(
              Array.from(
                root.querySelectorAll('.sl-page-title,.sl-search-field,input,.sl-track,.sl-bar-group'),
                el => {
                  const { width, height, color, backgroundColor, borderRadius, fontSize } =
                    getComputedStyle(el)
                  return { width, height, color, backgroundColor, borderRadius, fontSize }
                },
              ),
            )
          }
          return results
        },
        { entry: compact ? './' + profile + '.js' : './index.js', toolbar: profile === 'stack' },
      )
      expect(frames[0]).not.toEqual(frames[1])
      styles.push(frames)
      if (profile !== 'stack') continue
      const back = action(page, 'Назад')
      const icon = back.locator('svg')
      await expect(icon).toHaveCSS('width', '24px')
      await expect(icon).toHaveCSS('height', '24px')
      await back.evaluate(button => button.setAttribute('dir', 'rtl'))
      await expect(icon).toHaveCSS('transform', 'matrix(-1, 0, 0, 1, 0, 0)')
      await action(page, 'Ещё').tap()
      const item = page.getByRole('menuitem', { name: 'Архив' })
      await expect(item.locator('svg')).toHaveCSS('width', '20px')
      await expect(item.locator('svg')).toHaveCSS('height', '20px')
      await item.tap()
    }
    expect(styles[1]).toEqual(styles[0])
  })
}

test('scenes.css preserves the base cascade except for documentEditor and toolSurface', async ({
  page,
}) => {
  await page.addStyleTag({ url: './scenes.css' })
  const { expected, actual, skipped } = await page.evaluate(() => {
    const skipped: string[] = []
    function rules(sheet: CSSStyleSheet, trim: boolean): string[] {
      return Array.from(sheet.cssRules).flatMap(rule => {
        if (!(rule instanceof CSSImportRule)) return [rule.cssText]
        const file = new URL(rule.href, document.baseURI).pathname.split('/').pop()!
        if (trim && (file === 'editor.css' || file === 'tool-surface.css')) {
          skipped.push(file)
          return []
        }
        return rules(rule.styleSheet!, trim)
      })
    }
    const [base, scenes] = document.styleSheets
    return { expected: rules(base, true), actual: rules(scenes, false), skipped }
  })
  expect(skipped.sort()).toEqual(['editor.css', 'tool-surface.css'])
  expect(actual).toEqual(expected)
})

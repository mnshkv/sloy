import { expect, test, phone, openRuntime } from './ui-fixtures'
import type { TabBar, Split, View } from '@sloy/ui'

test.use({ ...phone, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)

for (const name of ['hig', 'material3'] as const) {
  test(
    name + ' • measured tabs reserve the real height and expose the selected indicator',
    async ({ page }) => {
      await page.addStyleTag({ url: './themes.css' })
      const model = await page.evaluateHandle(async name => {
        const entry = './index.js'
        const { createScene }: typeof import('@sloy/ui') = await import(entry)
        const root = document.querySelector('main')!
        const host = createScene<string>(root, e => {
          if ('action' in e) {
            selected = e.action
            render()
          }
        })
        let selected = '2',
          count = 2,
          size = 64
        const render = () => {
          host.update({
            kind: 'themed',
            theme: { name },
            base: {
              kind: 'tabs',
              selected,
              items: Array.from({ length: count }, (_, i) => ({
                id: String(i + 1),
                label: 'Раздел ' + (i + 1),
                symbol: { icon: 'home' as const },
                on: String(i + 1),
                ...(i === 1 ? { dot: true, badge: 'Есть новые записи' } : {}),
              })),
              bottomBar: {
                buttonSize: size,
                iconSize: 24,
                gap: 12,
                padding: 12,
                selected: 'danger',
                inactive: 'text',
                blur: true,
              },
              content: {
                kind: 'page',
                title: 'Экран ' + selected,
                body: {
                  kind: 'column',
                  children: Array.from({ length: 60 }, (_, i) => ({ kind: 'text', text: 'Запись ' + i })),
                },
              },
            },
          })
        }
        render()
        return {
          host,
          resize: (n: number, px: number) => {
            count = n
            size = px
            render()
          },
        }
      }, name)
      const bar = page.getByRole('tablist')
      const current = page.getByRole('tab', { selected: true })
      const panel = page.getByRole('tabpanel')
      await expect(current).toHaveAccessibleName('Раздел 2, Есть новые записи')
      await expect(current.locator('[data-dot]')).toHaveCSS('width', '8px')
      await expect(current.locator('.sl-tab-label')).toBeHidden()
      await expect(current.locator('.sl-icon')).toHaveCSS('width', '24px')
      await expect(bar).toHaveCSS('gap', '12px')
      for (const [count, px] of [
        [2, 64],
        [3, 72],
        [4, 64],
      ]) {
        await model.evaluate((m, [n, w]) => m.resize(n, w), [count, px])
        await expect(page.getByRole('tab')).toHaveCount(count)
        await expect(current).toHaveCSS('width', px + 'px')
        await expect(current).toHaveCSS('height', px + 'px')
        await expect
          .poll(() =>
            bar.evaluate(el => {
              const height = el.getBoundingClientRect().height
              const inset = parseFloat(
                getComputedStyle(el.parentElement!).getPropertyValue('--sl-tab-inset'),
              )
              return [height, inset]
            }),
          )
          .toEqual([px + 24, px + 24])
        const scroll = panel.locator('.sl-page-scroll')
        await scroll.evaluate(el => (el.scrollTop = el.scrollHeight))
        const last = (await panel.getByText('Запись 59').boundingBox())!
        expect(last.y + last.height).toBeLessThanOrEqual((await bar.boundingBox())!.y)
      }
      await page.setViewportSize({ width: 690, height: 380 })
      await expect(current).toHaveCSS('height', '44px')
      await expect(bar).toHaveAttribute('aria-orientation', 'horizontal')
      await current.press('ArrowRight')
      await expect(current).toBeFocused()
      await expect(panel).toHaveAccessibleName('Раздел 3')
      await page.setViewportSize({ width: 393, height: 800 })
      await expect(current).toHaveCSS('height', '64px')
      await expect(panel).toHaveAccessibleName('Раздел 3')
      await model.evaluate(m => m.host.dispose())
      await expect(page.locator('main')).not.toHaveAttribute('data-sl-custom-tabs', '')
    },
  )
}

test('tab-owned split retains columns, inner scroll and draft when hidden and after folding', async ({
  page,
}) => {
  await page.addStyleTag({ url: './themes.css' })
  const model = await page.evaluateHandle(async entry => {
    const { createScene }: typeof import('@sloy/ui') = await import(entry)
    const root = document.querySelector('main')!
    const actions: string[] = []
    let selected = 'a',
      value = 'черновик',
      bottomBar: TabBar | undefined = { buttonSize: 64, gap: 12, padding: 12 }
    const host = createScene<string>(
      root,
      e => {
        if ('input' in e) value = e.input[1]
        if ('action' in e) {
          actions.push(e.action)
          if (['a', 'b'].includes(e.action)) selected = e.action
        }
        render()
      },
      { splitAt: 690 },
    )
    function render() {
      const body: View<string> = {
        kind: 'column',
        children: Array.from({ length: 100 }, (_, i) => ({ kind: 'text', text: 'Письмо ' + i })),
      }
      const split: Split<string> = {
        kind: 'split',
        current: 'detail',
        showSidebar: false,
        back: 'pop',
        dismiss: 'close',
        sidebar: { title: 'Метки', body: { kind: 'text', text: 'Работа' } },
        content: { title: 'Лента', body },
        detail: {
          title: 'Обсуждение',
          body,
          bottomBar: {
            kind: 'growingEditor',
            label: 'Черновик',
            value,
            on: 'draft',
            minHeight: 24,
            maxHeight: 128,
          },
        },
      }
      host.update({
        kind: 'themed',
        theme: { name: 'hig' },
        base: {
          kind: 'tabs',
          selected,
          bottomBar,
          items: [
            { id: 'a', label: 'Почта', symbol: 'A', on: 'a' },
            { id: 'b', label: 'Настройки', symbol: 'B', on: 'b' },
          ],
          content:
            selected === 'a'
              ? split
              : { kind: 'page', title: 'Настройки', body: { kind: 'text', text: 'Второй раздел' } },
        },
      })
    }
    render()
    const draft = root.querySelector('textarea')!
    const list = root.querySelector<HTMLElement>('[data-column="detail"] .sl-page-scroll')!
    return {
      host,
      draft,
      list,
      actions,
      configured: (bar?: TabBar) => {
        bottomBar = bar
        render()
      },
      keyboard: (height?: number) => {
        if (height) Object.defineProperty(visualViewport!, 'height', { configurable: true, value: height })
        else Reflect.deleteProperty(visualViewport!, 'height')
        visualViewport!.dispatchEvent(new Event('resize'))
      },
    }
  }, './index.js')
  const panel = page.getByRole('tabpanel'),
    bar = page.getByRole('tablist')
  const draft = page.getByRole('textbox')
  await expect(panel).toHaveAttribute('data-layout', 'stack')
  await draft.fill('Новый текст')
  await model.evaluate(m => {
    m.list.scrollTop = 480
    m.draft.setSelectionRange(2, 4)
  })
  await model.evaluate(m => m.keyboard(480))
  await expect(bar).toBeHidden()
  await expect
    .poll(() => model.evaluate(m => m.draft.closest('.sl-page-bottom')!.getBoundingClientRect().bottom))
    .toBe(480)
  await model.evaluate(m => m.keyboard())
  await expect(bar).toBeVisible()
  await page.getByRole('tab', { name: 'Настройки' }).click()
  expect(await model.evaluate(m => m.host.handleBack())).toBe('unhandled')
  await page.setViewportSize({ width: 750, height: 760 })
  await page.getByRole('tab', { name: 'Почта' }).click()
  await expect(panel).toHaveAttribute('data-layout', 'split')
  await expect(panel.locator('[data-column="content"]')).not.toHaveAttribute('inert', '')
  expect(await model.evaluate(m => m.list.scrollTop)).toBe(480)
  await expect(draft).toHaveValue('Новый текст')
  expect(await model.evaluate(m => m.draft === document.querySelector('textarea'))).toBe(true)
  await model.evaluate(m => m.configured())
  await expect(page.locator('main')).toHaveAttribute('data-dock', 'leading')
  await expect(panel).toHaveAttribute('data-layout', 'stack')
  await model.evaluate(m => m.configured({ labels: true }))
  await expect(panel).toHaveAttribute('data-layout', 'split')
  await expect(bar.locator('.sl-tab-label').first()).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(panel).toHaveAttribute('data-layout', 'stack')
  await expect(draft).toHaveValue('Новый текст')
  expect(await model.evaluate(m => m.host.handleBack())).toBe('handled')
  expect(await model.evaluate(m => m.actions)).toEqual(['b', 'a', 'pop'])
  await model.evaluate(m => m.host.dispose())
})

import type { Page } from '@playwright/test'
import { test, expect, action, duo, installed, row, editor, menuItem } from './fixtures'

const trip = 'Доломитовые Альпы'
const half = { width: 469, height: 669 }
const unfolded = { width: 951, height: 669 }
const edge = (page: Page) => page.locator('.pane:not([inert]) > .sl-toolbar')
const note = (page: Page) => page.locator('.writer')
const at = async (page: Page, x: number) => {
  await page.evaluate(x => {
    Object.defineProperty(window, 'screenX', { value: x, configurable: true })
    window.dispatchEvent(new Event('focus'))
  }, x)
}

async function centers(page: Page) {
  return edge(page)
    .locator('button:visible')
    .evaluateAll(keys =>
      keys.map(key => {
        const box = key.getBoundingClientRect()
        const x = box.x + box.width / 2,
          y = box.y + box.height / 2
        return [x, y, document.elementFromPoint(x, y)?.closest('button') === key]
      }),
    )
}

async function settle(page: Page) {
  await page.evaluate(async () => {
    await new Promise(resolve => requestAnimationFrame(resolve))
    const animations = document.getAnimations().filter(a => a.effect?.getTiming().iterations !== Infinity)
    await Promise.allSettled(animations.map(a => a.finished))
  })
}

// Real compositor transitions and an unfinished gesture are both important.
// A screenshot of the resting screen cannot detect a toolbar moving with it.
async function record(page: Page) {
  return page.evaluateHandle(() => {
    const samples: {
      page: string
      bars: number
      xs: number[]
      ys: number[]
      offset: number
      clipRight: number
      empty: boolean
    }[] = []
    let frame = 0
    const sample = () => {
      const panes = Array.from(document.querySelectorAll<HTMLElement>('.sl-pane > .sl-toolbar')).filter(
        el => el.clientWidth && getComputedStyle(el).visibility === 'visible',
      )
      const keys = panes.flatMap(bar =>
        Array.from(bar.querySelectorAll<HTMLButtonElement>('button')).filter(b => b.offsetWidth),
      )
      const rects = keys.map(b => b.getBoundingClientRect())
      const body = document.querySelector<HTMLElement>('.writer .sl-motion-body')!
      const box = body.getBoundingClientRect()
      const clip = body.parentElement!.getBoundingClientRect()
      const placeholder = body.querySelector<HTMLElement>('.empty-state:not(.private-state)')
      samples.push({
        page: document.getElementById('app')!.dataset.screen!,
        bars: panes.length,
        xs: rects.map(r => Math.round(r.left + r.width / 2)),
        ys: rects.map(r => Math.round(r.top + r.height / 2)),
        offset: box.left - clip.left,
        clipRight: clip.right,
        empty: !!placeholder && getComputedStyle(placeholder).visibility === 'visible',
      })
      frame = requestAnimationFrame(sample)
    }
    sample()
    return {
      finish: () => {
        cancelAnimationFrame(frame)
        return samples
      },
    }
  })
}

async function drag(page: Page, dx: number) {
  await note(page).evaluate((target, distance) => {
    for (const [type, x] of [
      ['touchstart', 5],
      ['touchmove', 5 + distance],
    ] as const) {
      const event = new Event(type, { bubbles: true, cancelable: true })
      Object.defineProperty(event, 'touches', { value: [{ target, clientX: x, clientY: 355 }] })
      target.dispatchEvent(event)
    }
  }, dx)
  await expect(note(page)).toHaveAttribute('data-dragging', '')
}

test.describe('Duo navigation', () => {
  test.use({ ...duo, viewport: duo.screen, reducedMotion: 'no-preference' })
  test('the sheet of an abandoned draft cannot paint over the list controls', async ({ notes: page }) => {
    await action(edge(page), 'Новая заметка').tap()
    await expect(editor(page)).toBeFocused()
    await settle(page)
    const log = await record(page)
    await action(edge(page), 'Назад к заметкам').tap()
    await expect(row(page, trip)).toBeVisible()
    await settle(page)
    const exit = (await log.evaluate(r => r.finish())).filter(
      f => f.page === 'list' && f.offset > 1 && f.offset < 380,
    )
    await log.dispose()
    expect(exit.length).toBeGreaterThan(0)
    expect(exit.filter(f => f.empty || f.clipRight > 382 || f.bars !== 1 || f.xs[0] !== 418)).toEqual([])
    await expect(row(page, 'Новая заметка')).toHaveCount(0)
  })
  test('push, pop, a cancelled drag and a completed drag slide content only', async ({ notes: page }) => {
    await settle(page)
    const log = await record(page)
    await row(page, trip).tap()
    await expect(editor(page)).toBeVisible()
    await settle(page)
    const buttons = [198, 258, 310, 466, 518, 570, 630].map(y => [418, y, true])
    await drag(page, 90)
    const rewritten = await note(page).evaluate(target => {
      const observer = new MutationObserver(() => {})
      observer.observe(target.parentElement!, {
        subtree: true,
        attributeFilter: ['data-dragging', 'data-underlay'],
      })
      for (let dx = 91; dx <= 175; dx++) {
        const event = new Event('touchmove', { bubbles: true, cancelable: true })
        Object.defineProperty(event, 'touches', { value: [{ clientX: dx + 5, clientY: 348 }] })
        target.dispatchEvent(event)
      }
      const writes = observer.takeRecords().length
      observer.disconnect()
      return writes
    })
    expect(rewritten).toBe(0)
    await expect(page.locator('.list')).toHaveAttribute('data-underlay', '')
    await expect(page.locator('.list > .sl-toolbar')).toBeHidden()
    expect(await centers(page)).toEqual(buttons)
    expect((await page.locator('.writer-scroll').boundingBox())!.x).toBe(175)
    await note(page).dispatchEvent('touchcancel', { touches: [] })
    await settle(page)
    expect((await page.locator('.writer-scroll').boundingBox())!.x).toBe(0)
    await action(edge(page), 'Назад к заметкам').tap()
    await expect(row(page, trip)).toBeVisible()
    await settle(page)
    await row(page, trip).tap()
    await expect(editor(page)).toBeVisible()
    await settle(page)
    await drag(page, 218)
    expect(await centers(page)).toEqual(buttons)
    await note(page).dispatchEvent('touchend', { touches: [] })
    await expect(row(page, trip)).toBeVisible()
    await settle(page)
    const frames = await log.evaluate(report => report.finish())
    await log.dispose()
    expect(frames.some(f => f.page === 'editor' && f.offset > 2 && f.offset < 160)).toBe(true)
    expect(frames.some(f => f.page === 'list' && f.offset > 2 && f.offset < 380)).toBe(true)
    expect(
      frames.filter(
        f => f.bars !== 1 || f.xs.some(x => x !== 418) || f.ys[0] !== 198 || f.ys.at(-1) !== 630,
      ),
    ).toEqual([])
    await expect(page.locator('[data-dragging],[data-underlay]')).toHaveCount(0)
  })
})

test.describe('Duo Split View', () => {
  test.use({ ...duo, viewport: half, screen: unfolded, reducedMotion: 'reduce' })
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() =>
      Object.defineProperty(window, 'screenX', { value: 0, configurable: true }),
    )
    await installed(page)
  })
  test('the toolbar and menu switch outside edges without resizing, remounting or moving the caret', async ({
    page,
  }) => {
    const html = page.locator('html')
    await expect(html).toHaveAttribute('data-sl-window-side', 'left')
    expect((await centers(page))[0]).toEqual([48, 48, true])
    await page.touchscreen.tap(48, 48)
    await expect(page.locator('.folders')).toBeVisible()
    expect((await centers(page)).every(([x, , hit]) => x === 48 && hit)).toBe(true)
    await page.locator('[data-folder=all] .folder-name').tap()
    await row(page, trip).tap()
    const node = await editor(page).elementHandle()
    const left = [48, 108, 160, 457, 509, 561, 621].map(y => [48, y, true])
    const right = [148, 208, 260, 457, 509, 561, 621].map(y => [421, y, true])
    await expect.poll(() => centers(page)).toEqual(left)
    const text = (await editor(page).boundingBox())!
    expect(text.x).toBe(89)
    expect(text.x + text.width).toBe(444)
    await drag(page, 156)
    expect(await centers(page)).toEqual(left)
    await note(page).dispatchEvent('touchcancel', { touches: [] })
    await page.touchscreen.tap(48, 160)
    const menu = page.getByRole('menu')
    await expect(menu).toBeVisible()
    expect((await menu.boundingBox())!.x).toBeGreaterThan(72)
    // Moving the app across the divider need not fire focus or resize.
    await page.evaluate(() => {
      Object.defineProperty(window, 'screenX', { value: 482, configurable: true })
    })
    await expect(html).toHaveAttribute('data-sl-window-side', 'right')
    await expect
      .poll(async () => {
        const r = (await menu.boundingBox())!
        return r.x + r.width
      })
      .toBeLessThan(397)
    await page.keyboard.press('Escape')
    await expect.poll(() => centers(page)).toEqual(right)
    expect((await editor(page).boundingBox())!.x).toBe(25)
    await editor(page).locator('h1').tap()
    await page.keyboard.insertText('✈')
    const selection = () =>
      page.evaluate(() => [getSelection()?.anchorNode?.textContent, getSelection()?.anchorOffset])
    const caret = await selection()
    await at(page, 0)
    await expect(html).toHaveAttribute('data-sl-window-side', 'left')
    expect(await node!.evaluate(el => el === document.activeElement)).toBe(true)
    expect(await selection()).toEqual(caret)
    await page.keyboard.insertText('!')
    await expect(editor(page)).toContainText('✈!')
  })
  test('a form and a drawing stay live across side changes', async ({ page }) => {
    await action(edge(page), 'Действия с папкой').tap()
    await menuItem(page, 'Фильтры').tap()
    const form = page.getByRole('dialog')
    await action(form, 'Рисунки').tap()
    for (const [origin, x] of [
      [0, 48],
      [482, 421],
      [0, 48],
    ] as const) {
      await at(page, origin)
      await expect.poll(async () => (await action(form, 'Готово').boundingBox())!.x + 22).toBe(x)
      const cancel = (await action(form, 'Отмена').boundingBox())!
      expect(cancel.x + 22).toBe(x)
      expect((await action(form, 'Готово').boundingBox())!.y - cancel.y).toBeGreaterThanOrEqual(44)
      await expect(action(form, 'Рисунки')).toHaveAttribute('aria-pressed', 'true')
    }
    await action(form, 'Отмена').tap()
    await row(page, trip).tap()
    await page.touchscreen.tap(48, 561)
    const canvas = form.locator('canvas').first()
    await expect(canvas).toBeVisible()
    const surface = await canvas.elementHandle()
    expect((await action(form, 'Отмена').boundingBox())!.x).toBe(24)
    await at(page, 482)
    await expect.poll(async () => (await action(form, 'Отмена').boundingBox())!.x).toBe(397)
    expect(await surface!.evaluate(el => el.isConnected)).toBe(true)
    await action(form, 'Отмена').tap()
    await expect(editor(page)).toBeVisible()
  })
  test('a manual side correction lasts for this paired window only', async ({ page }) => {
    await action(edge(page), 'Действия с папкой').tap()
    await menuItem(page, 'Сменить сторону панели').tap()
    await expect.poll(async () => (await centers(page))[0]).toEqual([421, 148, true])
    await row(page, trip).tap()
    await action(edge(page), 'Ещё').tap()
    await menuItem(page, 'Сменить сторону панели').tap()
    await expect.poll(async () => (await centers(page))[0]).toEqual([48, 48, true])
    await page.setViewportSize(duo.screen)
    await expect(page.locator('html')).not.toHaveAttribute('data-sl-window-side', 'left')
    await expect.poll(async () => (await centers(page))[0]).toEqual([418, 198, true])
    await action(edge(page), 'Ещё').tap()
    await expect(menuItem(page, 'Сменить сторону панели')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await page.setViewportSize(half)
    await expect.poll(async () => (await centers(page))[0]).toEqual([48, 48, true])
  })
})

test.describe('Duo • masked window coordinates', () => {
  test.use({ ...duo, viewport: half, screen: half, reducedMotion: 'reduce' })
  test('physical touch positions can identify the right side while the origin remains zero', async ({
    page,
  }) => {
    await page.addInitScript(() =>
      Object.defineProperty(window, 'screenX', { value: 0, configurable: true }),
    )
    await installed(page)
    const input = async (x: number) =>
      page.evaluate(x => {
        window.dispatchEvent(
          new PointerEvent('pointerup', { pointerType: 'touch', screenX: x + 100, clientX: 100 }),
        )
      }, x)
    const html = page.locator('html')
    await expect(html).toHaveAttribute('data-sl-window-side', 'left')
    await input(482)
    await expect(html).toHaveAttribute('data-sl-window-side', 'right')
    await input(0)
    await expect(html).toHaveAttribute('data-sl-window-side', 'left')
    await page.setViewportSize(duo.screen)
    await expect(html).not.toHaveAttribute('data-sl-window-side', 'left')
    await input(482)
    await expect.poll(async () => (await centers(page))[0]).toEqual([418, 198, true])
  })
})

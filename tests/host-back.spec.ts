import { action, expect, openRuntime, phone, test } from './ui-fixtures'
import type { Page, Scene, Stack } from '@sloy/ui'

type UI = typeof import('@sloy/ui')
test.use({ ...phone, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)

test('a web session routes Back through the real Rust draft before returning from the list to its root', async ({
  page,
}) => {
  await page.route('**/packing.wasm', route =>
    route.fulfill({ path: 'examples/packing/dist/packing.wasm', contentType: 'application/wasm' }),
  )
  const session = await page.evaluateHandle(
    async ([ui, host]) => {
      const { mountLocal }: UI = await import(ui)
      const { startWeb }: typeof import('@sloy/ui/host') = await import(host)
      const app = startWeb(mountLocal<string>, {
        root: document.querySelector('main')!,
        source: '/packing.wasm',
        key: 'back-test',
        initial: 'Start',
      })
      await app.ready
      return app
    },
    ['./index.js', './host.js'],
  )
  await action(page, 'Новый список').tap()
  const title = page.getByRole('textbox', { name: 'Название', exact: true })
  await title.fill('Список в поездку')
  expect(await session.evaluate(app => app.close())).toBe('blocked')
  expect(await session.evaluate(app => app.handleBack())).toBe('handled')
  await expect(page.getByRole('dialog', { name: 'Закрыть без сохранения?' })).toBeVisible()
  await session.evaluate(app => app.suspend())
  expect(await session.evaluate(app => app.handleBack())).toBe('blocked')
  await session.evaluate(app => app.resume())
  expect(await session.evaluate(app => app.handleBack())).toBe('handled')
  await expect(title).toHaveValue('Список в поездку')
  expect(await session.evaluate(app => app.handleBack())).toBe('handled')
  await action(page, 'Не сохранять').tap()
  await expect(page.locator('dialog')).toHaveCount(0)
  await expect(action(page, 'Новый список')).toBeVisible()
  expect(await session.evaluate(app => app.handleBack())).toBe('handled')
  await expect(page.locator('main')).toHaveAttribute('data-current', 'sidebar')
  expect(await session.evaluate(app => [app.canGoBack, app.handleBack()])).toEqual([false, 'unhandled'])
  expect(await session.evaluate(app => app.close())).toBe('closed')
  await expect(page.locator('main')).toBeEmpty()
})

test('a plain page with a nonmodal overlay leaves Back to the container', async ({ page }) => {
  for (const entry of ['./page.js', './stack.js', './index.js']) {
    expect(
      await page.evaluate(async entry => {
        const { createScene }: UI = await import(entry)
        const events: unknown[] = []
        const host = createScene(document.querySelector('main')!, event => events.push(event))
        host.update({
          kind: 'page',
          title: 'List',
          body: { kind: 'text', text: 'Rows' },
          overlay: { kind: 'button', text: 'Add', on: 9 },
        })
        const state = [host.canGoBack, host.handleBack(), events]
        host.dispose()
        return state
      }, entry),
    ).toEqual([false, 'unhandled', []])
  }
})

test('a context menu opened at pointer coordinates belongs to its parent sheet', async ({ page }) => {
  const api = await page.evaluateHandle(async entry => {
    const { createScene, contextActions, h, menu, sheet }: UI = await import(entry)
    const root = document.querySelector('main')!
    const host = createScene(root, () => {}, { externalBack: true })
    host.update({ kind: 'page', title: 'List', body: { kind: 'text', text: 'Home' } })
    const row = h('button', { type: 'button' }, 'Row')
    const detach = contextActions(row, anchor => {
      menu(anchor, [{ text: 'Choose', action: () => {} }])
    })
    sheet('Form', [row], { owner: root, onClose: detach })
    return host
  }, './index.js')
  await action(page, 'Row').click({ button: 'right' })
  await expect(page.getByRole('menu')).toBeVisible()
  expect(await api.evaluate(h => h.handleBack())).toBe('handled')
  await expect(page.getByRole('menu')).toHaveCount(0)
  await expect(page.getByRole('dialog', { name: 'Form' })).toBeVisible()
  expect(await api.evaluate(h => [h.handleBack(), h.canGoBack])).toEqual(['handled', false])
  await api.evaluate(h => h.dispose())
})

test('editor commands attach their imperative sheets to the scene', async ({ page }) => {
  const host = await page.evaluateHandle(async entry => {
    const { createScene, documentEditor }: UI = await import(entry)
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true })
    const host = createScene<string>(
      document.querySelector('main')!,
      () => {
        throw new Error('Unexpected fallback')
      },
      { editor: documentEditor(), externalBack: true },
    )
    host.update({
      kind: 'page',
      title: '',
      body: {
        kind: 'documentEditor',
        collection: 'd',
        label: 'Draft',
        on: 'change',
        blocks: [{ id: 'title', style: 'title', text: 'One' }],
      },
      toolbar: [
        { label: 'Share', placement: 'primary', on: 'fallback', symbol: 'S', editorCommand: 'share' },
        { label: 'Find', placement: 'primary', on: 'fallback', symbol: 'F', editorCommand: 'find' },
      ],
    })
    return host
  }, './index.js')
  await action(page, 'Share').tap()
  await expect(page.getByRole('dialog', { name: 'Поделиться' })).toBeVisible()
  expect(await host.evaluate(h => [h.canGoBack, h.handleBack(), h.canGoBack])).toEqual([
    true,
    'handled',
    false,
  ])
  await action(page, 'Find').tap()
  await expect(page.getByRole('dialog', { name: 'Найти' })).toBeVisible()
  await host.evaluate(h => h.dispose())
  await expect(page.locator('dialog')).toHaveCount(0)
})

for (const entry of ['./stack.js', './index.js']) {
  test(
    entry + ' shares one operation between the platform and external Back and uses the latest route action',
    async ({ page }) => {
      const api = await page.evaluateHandle(async entry => {
        const { createScene }: UI = await import(entry)
        const watchers = new Set<EventTarget>()
        let retired: EventTarget | undefined
        Object.defineProperty(window, 'CloseWatcher', {
          configurable: true,
          value: class extends EventTarget {
            constructor() {
              super()
              watchers.add(this)
            }
            destroy() {
              watchers.delete(this)
              retired = this
            }
          },
        })
        type Action = { returnTo: number }
        const events: Action[] = []
        const reentrant: string[] = []
        const root = document.querySelector('main')!
        const create = (externalBack: boolean) =>
          createScene<Action>(
            root,
            event => {
              if ('action' in event) {
                events.push(event.action)
                reentrant.push(host.handleBack())
                show(false)
              }
            },
            { externalBack },
          )
        let host = create(true)
        function show(detail: boolean, id = 0) {
          const home: Page<Action> = { title: 'Home', body: { kind: 'text', text: 'Home' } }
          const card: Page<Action> = {
            ...home,
            title: 'Card',
            toolbar: [
              { placement: 'secondary', symbol: '!', label: 'More', on: { returnTo: -1 }, menuOnly: true },
            ],
          }
          host.update({
            kind: 'stack',
            pages: [{ id: 'list', page: home }, ...(detail ? [{ id: 'card', page: card }] : [])],
            back: { returnTo: id },
          })
        }
        show(true, 1)
        show(true, 8)
        return {
          state: () => [host.canGoBack, watchers.size, events, reentrant],
          back: () => host.handleBack(),
          lateClose: () => retired?.dispatchEvent(new Event('close')),
          platform: () => {
            host.dispose()
            host = create(false)
            show(true, 12)
          },
          remount: () => {
            host.dispose()
            show(true, 13)
          },
          close: () => {
            const [active] = watchers
            watchers.delete(active)
            active.dispatchEvent(new Event('close'))
          },
          dispose: () => host.dispose(),
        }
      }, entry)
      expect(await api.evaluate(a => a.state())).toEqual([true, 0, [], []])
      await action(page, 'Ещё').tap()
      await expect(page.getByRole('menu')).toBeVisible()
      expect(await api.evaluate(a => a.back())).toBe('handled')
      await expect(page.getByRole('menu')).toHaveCount(0)
      expect(await api.evaluate(a => a.state())).toEqual([true, 0, [], []])
      expect(await api.evaluate(a => a.back())).toBe('handled')
      expect(await api.evaluate(a => a.state())).toEqual([false, 0, [{ returnTo: 8 }], ['blocked']])
      expect(await api.evaluate(a => a.back())).toBe('unhandled')
      await api.evaluate(a => a.platform())
      expect(await api.evaluate(a => a.state().slice(0, 2))).toEqual([true, 1])
      await action(page, 'Ещё').tap()
      expect(await api.evaluate(a => a.state().slice(0, 2))).toEqual([true, 0])
      await api.evaluate(a => a.lateClose())
      await expect(page.getByRole('menu')).toBeVisible()
      await page.keyboard.press('Escape')
      expect(await api.evaluate(a => a.state().slice(0, 2))).toEqual([true, 1])
      await api.evaluate(a => a.close())
      expect(await api.evaluate(a => a.state())).toEqual([
        false,
        0,
        [{ returnTo: 8 }, { returnTo: 12 }],
        ['blocked', 'blocked'],
      ])
      await api.evaluate(a => a.remount())
      expect(await api.evaluate(a => a.state().slice(0, 2))).toEqual([true, 1])
      await action(page, 'Ещё').tap()
      await api.evaluate(a => a.dispose())
      await expect(page.locator('dialog')).toHaveCount(0)
      expect(await api.evaluate(a => a.state().slice(0, 2))).toEqual([false, 0])
    },
  )
}

test('only the selected tab can pop its stack and Split follows the actual viewport', async ({ page }) => {
  const api = await page.evaluateHandle(async entry => {
    const { createScene }: UI = await import(entry)
    const events: number[] = []
    const host = createScene<number>(
      document.querySelector('main')!,
      e => {
        if ('action' in e) events.push(e.action)
      },
      { externalBack: true },
    )
    const list: Page<number> = { title: 'List', body: { kind: 'text', text: 'Items' } }
    const stack: Stack<number> = {
      kind: 'stack',
      pages: [
        { id: 'a', page: list },
        {
          id: 'b',
          page: {
            title: 'B',
            body: { kind: 'menu', label: 'Options', items: [{ label: 'Delete', on: 44 }] },
          },
        },
      ],
      back: 41,
    }
    const tab = (selected: string) =>
      host.update({
        kind: 'tabs',
        selected,
        items: [
          { id: 'one', label: 'One', symbol: '1', on: 1 },
          { id: 'two', label: 'Two', symbol: '2', on: 2 },
        ],
        content: selected === 'one' ? stack : { kind: 'page', ...list },
      })
    const split = (current: 'sidebar' | 'content' | 'detail') =>
      host.update({
        kind: 'split',
        sidebar: list,
        content: list,
        detail: list,
        current,
        showSidebar: true,
        back: 101,
        dismiss: 102,
      })
    const back = () => [host.canGoBack, host.handleBack(), events.splice(0)]
    return { host, tab, split, back }
  }, './index.js')
  await api.evaluate(a => a.tab('one'))
  await action(page, 'Options').tap()
  await expect(page.getByRole('menu')).toBeVisible()
  expect(
    await api.evaluate(a => {
      a.tab('two')
      return a.back()
    }),
  ).toEqual([false, 'unhandled', []])
  await expect(page.locator('dialog')).toHaveCount(0)
  await api.evaluate(a => a.tab('one'))
  expect(await api.evaluate(a => a.back())).toEqual([true, 'handled', [41]])
  await api.evaluate(a => a.split('sidebar'))
  expect(await api.evaluate(a => a.back())).toEqual([false, 'unhandled', []])
  await api.evaluate(a => a.split('detail'))
  expect(await api.evaluate(a => a.back())).toEqual([true, 'handled', [101]])
  await page.setViewportSize({ width: 860, height: 880 })
  await expect(page.locator('main')).toHaveAttribute('data-layout', 'split')
  expect(await api.evaluate(a => a.back())).toEqual([false, 'unhandled', []])
  await api.evaluate(a => a.split('sidebar'))
  expect(await api.evaluate(a => a.back())).toEqual([true, 'handled', [102]])
  await api.evaluate(a => a.split('content'))
  expect(await api.evaluate(a => a.back())).toEqual([false, 'unhandled', []])
  await api.evaluate(a => a.host.dispose())
})

test('the focused detail in a wide split owns Back until its async route change settles', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1200, height: 900 })
  const api = await page.evaluateHandle(async entry => {
    const { NavigationSplitView, h }: UI = await import(entry)
    let resolve: (() => void) | undefined
    const events: string[] = []
    const split = new NavigationSplitView({
      root: document.querySelector('main')!,
      panes: { sidebar: h('div'), content: h('div'), detail: h('div') },
      current: 'detail',
      externalBack: true,
      onDismissSidebar: () => events.push('sidebar'),
      onBack: async () => {
        events.push('detail')
        await new Promise<void>(done => {
          resolve = done
        })
        split.setDetailOnly(false)
      },
    })
    split.setDetailOnly(true)
    return { split, events, finish: () => resolve?.() }
  }, './index.js')
  expect(
    await api.evaluate(a => [a.split.canGoBack, a.split.handleBack(), a.split.handleBack(), a.events]),
  ).toEqual([true, 'handled', 'blocked', ['detail']])
  await api.evaluate(a => a.finish())
  expect(await api.evaluate(a => [a.split.canGoBack, a.split.handleBack()])).toEqual([false, 'unhandled'])
  await api.evaluate(a => a.split.dispose())
})

test('Back follows presentation order, keeps a rejected draft and respects interactive dismissal', async ({
  page,
}) => {
  const api = await page.evaluateHandle(async entry => {
    const { createScene }: UI = await import(entry)
    const events: number[] = []
    const updates: boolean[] = []
    const nested: string[] = []
    const host = createScene<number>(
      document.querySelector('main')!,
      e => {
        if ('action' in e) {
          events.push(e.action)
          if (e.action === 45) nested.push(host.handleBack())
        }
      },
      { externalBack: true, onNavigationChange: () => updates.push(host.canGoBack) },
    )
    const show = (locked = false, alert = false, dismiss = 45) => {
      const base: Scene<number> = {
        kind: 'presented',
        base: { kind: 'page', title: 'List', body: { kind: 'text', text: 'Home' } },
        sheet: {
          id: 'edit',
          title: 'Edit',
          cancel: 41,
          confirm: 42,
          interactiveDismissDisabled: locked,
          discardMessage: 'Discard changes?',
          body: {
            kind: 'column',
            children: [
              { kind: 'field', label: 'Draft', value: 'old', on: 43 },
              { kind: 'menu', label: 'Options', items: [{ label: 'Delete', on: 44 }] },
            ],
          },
        },
      }
      host.update(
        alert
          ? {
              kind: 'alert',
              base,
              alert: { id: 'error', title: 'Error', message: 'Try again', dismiss },
            }
          : base,
      )
    }
    show(true)
    return { show, events, updates, nested, host }
  }, './index.js')
  expect(await api.evaluate(a => [a.host.canGoBack, a.host.handleBack()])).toEqual([true, 'blocked'])
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Edit' })).toBeVisible()
  await api.evaluate(a => a.show())
  await action(page, 'Options').tap()
  await expect(page.getByRole('menu')).toBeVisible()
  await api.evaluate(a => a.show(false, true))
  await expect(page.getByRole('alertdialog')).toBeVisible()
  await page.keyboard.press('Escape')
  expect(await api.evaluate(a => a.nested)).toEqual(['blocked'])
  await expect(page.getByRole('menu')).toBeVisible()
  expect(await api.evaluate(a => a.events)).toEqual([45])
  expect(await api.evaluate(a => a.host.handleBack())).toBe('handled')
  await expect(page.getByRole('menu')).toHaveCount(0)
  expect(
    await api.evaluate(a => {
      a.show(false, true)
      a.show(false, true, 46)
      return a.host.handleBack()
    }),
  ).toBe('handled')
  const draft = page.getByRole('textbox', { name: 'Draft' })
  await draft.fill('keep this edit')
  expect(await api.evaluate(a => a.host.handleBack())).toBe('handled')
  await expect(page.getByText('Discard changes?')).toBeVisible()
  expect(await api.evaluate(a => a.host.handleBack())).toBe('handled')
  await expect(draft).toHaveValue('keep this edit')
  expect(await api.evaluate(a => a.events)).toEqual([45, 46])
  expect(await api.evaluate(a => a.host.handleBack())).toBe('handled')
  await action(page, 'Не сохранять').tap()
  await expect(page.locator('dialog')).toHaveCount(0)
  expect(await api.evaluate(a => [a.events, a.host.canGoBack, a.updates])).toEqual([
    [45, 46, 41],
    false,
    [true, false],
  ])
  await api.evaluate(a => {
    a.show()
    a.host.handleBack()
    a.host.dispose()
  })
  await expect(page.locator('dialog')).toHaveCount(0)
  expect(await api.evaluate(a => a.events)).toEqual([45, 46, 41])
})

test('a busy form blocks Back, and a pending guard runs only once and is aborted on disposal', async ({
  page,
}) => {
  const api = await page.evaluateHandle(async entry => {
    const { createScene, sheet, h }: UI = await import(entry)
    const root = document.querySelector('main')!
    const host = createScene(root, () => {}, { externalBack: true })
    host.update({ kind: 'page', title: 'List', body: { kind: 'text', text: 'Home' } })
    let finish: ((saved: boolean) => void) | undefined
    let allow: ((accepted: boolean) => void) | undefined
    let aborted = false
    const reasons: string[] = []
    const dialog = sheet('Task', [h('input', { value: 'draft' })], {
      owner: root,
      label: 'Save',
      submit: () =>
        new Promise<boolean>(resolve => {
          finish = resolve
        }),
      beforeDismiss(reason, signal) {
        signal.addEventListener('abort', () => {
          aborted = true
        })
        reasons.push(reason)
        return new Promise<boolean>(resolve => {
          allow = resolve
        })
      },
    })
    return {
      host,
      dialog,
      reasons,
      finish: () => finish?.(false),
      allow: () => allow?.(true),
      aborted: () => aborted,
    }
  }, './index.js')
  await action(page, 'Save').tap()
  expect(await api.evaluate(a => [a.host.canGoBack, a.host.handleBack(), a.reasons])).toEqual([
    true,
    'blocked',
    [],
  ])
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeVisible()
  await api.evaluate(a => a.finish())
  expect(await api.evaluate(a => [a.host.handleBack(), a.host.handleBack(), a.reasons])).toEqual([
    'handled',
    'blocked',
    ['escape'],
  ])
  await api.evaluate(a => {
    a.host.dispose()
    a.allow()
  })
  await expect(page.locator('dialog')).toHaveCount(0)
  expect(
    await api.evaluate(a => [a.aborted(), a.dialog.el.isConnected, a.host.canGoBack, a.host.handleBack()]),
  ).toEqual([true, false, false, 'blocked'])
})

test('suspension retains owned layers, abort cleans them up without model actions or removing unrelated dialogs', async ({
  page,
}) => {
  const api = await page.evaluateHandle(async entry => {
    const { createScene, sheet, toast }: UI = await import(entry)
    const root = document.querySelector('main')!
    const controller = new AbortController()
    const events: unknown[] = []
    const host = createScene(root, e => events.push(e), { externalBack: true, signal: controller.signal })
    const foreign = sheet('Other', [])
    host.update({
      kind: 'presented',
      base: { kind: 'page', title: 'Home', body: { kind: 'text', text: 'Home' } },
      sheet: {
        id: 'sheet',
        title: 'Form',
        confirm: 'save',
        cancel: 'cancel',
        body: { kind: 'menu', label: 'Options', items: [{ label: 'Choose', on: 'choose' }] },
      },
    })
    const input = (enabled: boolean) => {
      root.inert = !enabled
      host.setInputEnabled(enabled)
    }
    return {
      host,
      input,
      events,
      foreign,
      toast: () => toast('Saving', undefined, 30000, controller.signal),
      abort: () => controller.abort(),
    }
  }, './index.js')
  await action(page, 'Options').tap()
  await api.evaluate(a => a.input(false))
  await page.keyboard.press('Escape')
  await page.locator('[role=menuitem]').evaluate(el => (el as HTMLButtonElement).click())
  await page.locator('dialog[aria-label=Form] form').evaluate(el => (el as HTMLFormElement).requestSubmit())
  expect(await api.evaluate(a => [a.host.canGoBack, a.host.handleBack()])).toEqual([true, 'blocked'])
  await expect(page.locator('dialog')).toHaveCount(3)
  await api.evaluate(a => a.input(true))
  await expect(page.getByRole('menu')).toBeVisible()
  expect(await api.evaluate(a => a.host.handleBack())).toBe('handled')
  await api.evaluate(a => a.toast())
  await expect(page.getByRole('status')).toHaveText('Saving')
  await api.evaluate(a => {
    a.abort()
    a.host.dispose()
    a.toast()
  })
  await expect(page.locator('[role=status]')).toHaveCount(0)
  await expect(page.locator('dialog')).toHaveCount(1)
  await expect(page.getByRole('dialog', { name: 'Other' })).toBeVisible()
  expect(await api.evaluate(a => a.events)).toEqual([])
  await api.evaluate(a => a.foreign.close())
})

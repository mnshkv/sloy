import { action, expect, openRuntime, test } from './ui-fixtures'
import type { Page } from '@playwright/test'

type UI = typeof import('@sloy/ui')

test.use({ reducedMotion: 'reduce' })
test.beforeEach(openRuntime)

test('retry and undo keep the right context when reused without re-announcing unchanged text', async ({
  page,
}) => {
  const model = await page.evaluateHandle(async entry => {
    const { createView }: UI = await import(entry)
    const view = createView<string>(document.querySelector('main')!, () => {})
    const draw = (error: string, event: string) =>
      view.update({
        kind: 'column',
        children: [
          { kind: 'notice', text: error, symbol: 'refresh', action: ['Повторить', event] },
          {
            kind: 'snackbar',
            message: 'Файл перемещён',
            item: { id: 'undo', label: 'Отменить', on: event },
          },
        ],
      })
    draw('Ошибка загрузки', 'one')
    const messages = document.querySelectorAll('[role=status]')
    const observer = new MutationObserver(() => {})
    for (const status of messages)
      observer.observe(status, { subtree: true, childList: true, characterData: true, attributes: true })
    return {
      draw,
      unchanged() {
        draw('Ошибка загрузки', 'two')
        return observer.takeRecords().length
      },
    }
  }, './index.js')
  const retry = action(page, 'Повторить')
  await expect(retry).toHaveAccessibleDescription('Ошибка загрузки')
  await expect(action(page, 'Отменить')).toHaveAccessibleDescription('Файл перемещён')
  await retry.focus()
  expect(await model.evaluate(app => app.unchanged())).toBe(0)
  await model.evaluate(app => app.draw('Не удалось сохранить', 'three'))
  await expect(retry).toHaveAccessibleDescription('Не удалось сохранить')
  await expect(retry).toBeFocused()
  await expect(page.getByRole('status').first()).toHaveAttribute('aria-atomic', 'true')
})

async function setup(page: Page) {
  return page.evaluateHandle(async entry => {
    const { toast }: UI = await import(entry)
    const abort = new AbortController()
    const button = (name: string) => {
      const el = document.createElement('button')
      el.textContent = name
      document.querySelector('main')!.append(el)
      return el
    }
    const source = button('Редактировать')
    const next = button('Продолжить')
    source.focus()
    function show(move = false) {
      toast('Ошибка записи', { label: 'Повторить', run: () => move && next.focus() }, 30000, abort.signal)
    }
    return { show, replace: () => toast('Готово'), cancel: () => abort.abort() }
  }, './index.js')
}

test('an interactive toast gives its action context and returns keyboard focus on activation', async ({
  page,
}) => {
  const model = await setup(page)
  await model.evaluate(m => m.show())
  const retry = action(page, 'Повторить')
  await retry.press('Enter')
  await expect(action(page, 'Редактировать')).toBeFocused()
  await model.evaluate(m => m.show(true))
  await expect(retry).toHaveAccessibleDescription('Ошибка записи')
  await retry.press('Enter')
  await expect(action(page, 'Продолжить')).toBeFocused()
})

test('replacing a focused toast returns focus, disposing a background one leaves other controls alone', async ({
  page,
}) => {
  const model = await setup(page)
  await model.evaluate(m => m.show())
  await action(page, 'Повторить').focus()
  await model.evaluate(m => m.replace())
  await expect(action(page, 'Редактировать')).toBeFocused()
  await expect(page.getByRole('status')).toHaveText('Готово')
  await model.evaluate(m => m.show())
  await action(page, 'Повторить').focus()
  await action(page, 'Продолжить').focus()
  await model.evaluate(m => m.cancel())
  await expect(action(page, 'Продолжить')).toBeFocused()
  await expect(page.getByRole('status')).toHaveCount(0)
})

test('disposing a notification never reactivates a hidden page', async ({ page }) => {
  const model = await setup(page)
  await model.evaluate(m => m.show())
  await action(page, 'Повторить').focus()
  await action(page, 'Редактировать').evaluate(el => el.setAttribute('aria-hidden', 'true'))
  await model.evaluate(m => m.cancel())
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true)
})

test('PWA · failed release update respects storage warning and reports safe retryable error', async ({
  page,
}) => {
  const model = await page.evaluateHandle(async entry => {
    const { launchApp }: UI = await import(entry)
    const root = document.querySelector('main')!
    const meta = document.createElement('meta')
    meta.name = 'sloy-build'
    meta.content = 'build-1'
    document.head.append(meta)
    Object.defineProperty(navigator, 'standalone', { value: true, configurable: true })

    const unhandled: string[] = []
    const onUnhandled = (event: PromiseRejectionEvent) => {
      event.preventDefault()
      unhandled.push(String((event.reason as Error | undefined)?.message ?? event.reason))
    }
    window.addEventListener('unhandledrejection', onUnhandled)

    const flushError = new Error('raw quota detail with private draft')
    const postError = new Error('raw postMessage failure')
    const messages: string[] = []
    const attempts: string[] = []
    let failFlush = true
    let failPost = false
    let flushCalls = 0
    let retryCalls = 0
    const waitingWorker = Object.assign(new EventTarget(), {
      state: 'installed',
      postMessage(message: string) {
        attempts.push(message)
        if (failPost) throw postError
        messages.push(message)
      },
    })
    const activeWorker = new EventTarget()
    const registration = Object.assign(new EventTarget(), {
      active: activeWorker,
      waiting: waitingWorker,
      installing: null,
      update: async () => {},
    })
    const service = Object.assign(new EventTarget(), {
      controller: activeWorker,
      register: async () => registration,
      ready: Promise.resolve(registration),
    })
    Object.defineProperty(navigator, 'serviceWorker', { value: service, configurable: true })

    const app = await launchApp(
      async (_root, _source, _initial, options) => {
        options.onStorageError(new Error('disk full'), 'write')
        return {
          dispose() {},
          async flush() {
            flushCalls++
            if (failFlush) throw flushError
          },
          async retry() {
            retryCalls++
            failFlush = false
          },
        }
      },
      { root, key: 'update-save-guard' },
    )
    const storageEl = document.querySelector<HTMLElement>('[data-sl-storage]')
    const realNow = Date.now.bind(Date)
    let clockOffset = 0
    Date.now = () => realNow() + clockOffset
    return {
      snapshot() {
        const notice = document.querySelector<HTMLElement>('[data-sl-storage]')
        const bodyText = document.body.textContent ?? ''
        return {
          unhandled: [...unhandled],
          messages: [...messages],
          attempts: [...attempts],
          flushCalls,
          retryCalls,
          storageSame: notice !== null && notice === storageEl,
          hasStorageNotice: notice !== null,
          hasUpdateError: Array.from(document.querySelectorAll('.sl-toast')).some(el =>
            el.textContent?.includes('Не удалось обновить приложение'),
          ),
          hasRaw: bodyText.includes(flushError.message) || bodyText.includes(postError.message),
        }
      },
      nextTask: () => new Promise<void>(resolve => setTimeout(resolve, 0)),
      breakPost() {
        failPost = true
      },
      allowPost() {
        failPost = false
      },
      requestAgain() {
        clockOffset += 61_000
        window.dispatchEvent(new Event('online'))
      },
      async dispose() {
        Date.now = realNow
        await app?.dispose()
        window.removeEventListener('unhandledrejection', onUnhandled)
        meta.remove()
      },
    }
  }, './index.js')

  await expect(action(page, 'Обновить')).toBeVisible()
  await action(page, 'Обновить').click()
  await expect(page.locator('[data-sl-storage]')).toBeVisible()
  await expect.poll(() => model.evaluate(m => m.snapshot().flushCalls)).toBe(1)
  await model.evaluate(m => m.nextTask())
  const failedSave = await model.evaluate(m => m.snapshot())
  expect(failedSave.unhandled).toEqual([])
  expect(failedSave.attempts).toEqual([])
  expect(failedSave.messages).toEqual([])
  expect(failedSave.storageSame).toBe(true)
  expect(failedSave.hasUpdateError).toBe(false)
  expect(failedSave.hasRaw).toBe(false)
  await expect(action(page, 'Повторить')).toBeVisible()

  await action(page, 'Повторить').click()
  await expect(page.locator('[data-sl-storage]')).toHaveCount(0)
  expect(await model.evaluate(m => m.snapshot().retryCalls)).toBe(1)

  await model.evaluate(m => m.breakPost())
  await model.evaluate(m => m.requestAgain())
  await expect(action(page, 'Обновить')).toBeVisible()
  await action(page, 'Обновить').click()
  await expect.poll(() => model.evaluate(m => m.snapshot().flushCalls)).toBe(2)
  await expect.poll(() => model.evaluate(m => m.snapshot().hasUpdateError)).toBe(true)
  await model.evaluate(m => m.nextTask())
  const failedPost = await model.evaluate(m => m.snapshot())
  expect(failedPost.unhandled).toEqual([])
  expect(failedPost.attempts).toEqual(['activate'])
  expect(failedPost.messages).toEqual([])
  expect(failedPost.hasStorageNotice).toBe(false)
  expect(failedPost.hasUpdateError).toBe(true)
  expect(failedPost.hasRaw).toBe(false)

  await model.evaluate(m => m.allowPost())
  await model.evaluate(m => m.requestAgain())
  await expect(action(page, 'Обновить')).toBeVisible()
  await action(page, 'Обновить').click()
  await expect.poll(() => model.evaluate(m => m.snapshot().messages)).toEqual(['activate'])
  await model.evaluate(m => m.nextTask())
  const recovered = await model.evaluate(m => m.snapshot())
  expect(recovered.unhandled).toEqual([])
  expect(recovered.attempts).toEqual(['activate', 'activate'])
  expect(recovered.hasRaw).toBe(false)
  await model.evaluate(m => m.dispose())
})

const routePacking = (page: Page) =>
  page.route('**/packing.wasm', route => route.fulfill({ path: 'examples/packing/dist/packing.wasm' }))

const routeRecordWrites = (page: Page) =>
  page.route('**/runtime/retained.js', route =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `export async function sceneBridge() {
        return {clear(){},update(event){
          if (event.load) return {unchanged:true,changes:{load:event.load}}
          if (event.search) return {unchanged:true,changes:{search:event.search}}
          return {unchanged:true,changes:{writes:event.write ? [{put:event.write}] : undefined}}
        }}
      }`,
    }),
  )

test('a blocked write keeps its warning across read failures and cancels only its own success toast', async ({
  page,
}) => {
  await routeRecordWrites(page)
  const model = await page.evaluateHandle(async () => {
    const { toast } = await import('./' + 'surfaces.js')
    const { mountRecordHost } = await import('./' + 'record-host.js')
    const { storageNotice } = await import('./' + 'storage-notice.js')
    let retry = () => Promise.resolve()
    const notice = storageNotice(() => retry())
    const key = 'notice-write-read-retry'
    const host = await mountRecordHost(
      document.querySelector('main')!,
      'unused',
      { key, onStorageError: notice.report },
      () => ({ initial: () => ({ start: true }) }),
      () => ({ update() {}, dispose() {} }),
    )
    retry = () => host.retry()
    const put = IDBObjectStore.prototype.put
    let fail = true
    IDBObjectStore.prototype.put = function (
      this: IDBObjectStore,
      value: unknown,
      key?: IDBValidKey,
    ): IDBRequest<IDBValidKey> {
      if (fail && this.name === 'rows') throw new DOMException('private quota detail', 'QuotaExceededError')
      return put.call(this, value, key)
    }
    let foreign: AbortController | undefined
    const snapshot = () => {
      const warning = document.querySelector<HTMLElement>('.sl-toast[data-sl-storage]')
      const toasts = Array.from(document.querySelectorAll<HTMLElement>('.sl-toast'))
      const texts = toasts.map(el => el.textContent ?? '')
      return {
        visible:
          warning !== null &&
          warning.getClientRects().length > 0 &&
          getComputedStyle(warning).display !== 'none',
        warningText: warning?.textContent ?? '',
        buttons: warning
          ? Array.from(warning.querySelectorAll('button')).map(button => button.textContent)
          : [],
        saved: texts.includes('Сохранено'),
        foreign: texts.some(text => text.includes('Постороннее уведомление')),
        transient: toasts.filter(el => !el.hasAttribute('data-sl-storage')).map(el => el.textContent),
      }
    }
    return {
      snapshot,
      async failWrite() {
        host.dispatch({ start: false, write: ['', 'draft', 'Сохранённый черновик'] })
        await host.flush().catch(() => {})
      },
      async failRead() {
        host.dispatch({ load: 'notes' })
        host.dispatch({ search: { text: 'имя', prefix: 'notes', fields: ['title'] } })
        await new Promise<void>(resolve => setTimeout(resolve, 150))
      },
      allow() {
        fail = false
      },
      async failNextWrite() {
        fail = true
        host.dispatch({ start: false, write: ['', 'draft', 'Новый ввод'] })
        await host.flush().catch(() => {})
        return snapshot()
      },
      foreign() {
        foreign = new AbortController()
        toast('Постороннее уведомление', undefined, 30000, foreign.signal)
      },
      dismissForeign() {
        foreign?.abort()
      },
      async dispose() {
        IDBObjectStore.prototype.put = put
        await host.dispose().catch(() => {})
        notice.dispose()
      },
    }
  })
  const warning = page.locator('.sl-toast[data-sl-storage]')
  const saved = page.getByText('Сохранено', { exact: true })
  const retry = action(warning, 'Повторить')

  await model.evaluate(m => m.failWrite())
  await expect(warning).toBeVisible()
  await expect(retry).toBeVisible()

  await model.evaluate(m => m.failRead())
  await expect(page.locator('.sl-toast')).toHaveCount(1)
  await expect(warning).toBeVisible()
  await expect(warning).toContainText('Не удалось сохранить данные на устройстве.')
  await expect(warning).not.toContainText('private quota detail')
  await expect(warning.getByRole('button')).toHaveCount(1)
  await expect(retry).toBeVisible()
  expect(await model.evaluate(m => m.snapshot())).toMatchObject({
    transient: [],
    buttons: ['Повторить'],
  })

  await model.evaluate(m => m.allow())
  await retry.click()
  await expect(saved).toBeVisible()
  await expect(warning).toHaveCount(0)

  const failedAgain = await model.evaluate(m => m.failNextWrite())
  expect(failedAgain).toMatchObject({
    visible: true,
    saved: false,
    buttons: ['Повторить'],
  })
  expect(failedAgain.warningText).toContain('Не удалось сохранить данные на устройстве.')

  await model.evaluate(m => m.allow())
  await retry.click()
  await expect(saved).toBeVisible()
  await expect(warning).toHaveCount(0)
  await model.evaluate(m => m.foreign())
  await expect(page.getByText('Постороннее уведомление')).toBeVisible()
  const whileForeign = await model.evaluate(m => m.failNextWrite())
  expect(whileForeign).toMatchObject({ saved: false, foreign: true })
  await model.evaluate(m => m.dismissForeign())
  await expect(page.getByText('Постороннее уведомление')).toHaveCount(0)
  await expect(warning).toBeVisible()
  await expect(retry).toBeVisible()

  await model.evaluate(m => m.dispose())
  await expect(page.locator('.sl-toast')).toHaveCount(0)
  await model.dispose()
})

test('two local sources keep their own warnings, conflict priority and retry gating', async ({ page }) => {
  await routePacking(page)
  const model = await page.evaluateHandle(
    async ([entry, host]) => {
      const { mountLocal }: typeof import('@sloy/ui') = await import(entry)
      const { startWeb }: typeof import('@sloy/ui/host') = await import(host)
      type Pack = string | { Pack: number }
      function makeStorage() {
        let stored: string | null = null
        let fail = false
        return {
          io: {
            getItem: () => stored,
            setItem: (_key: string, value: string) => {
              if (fail) throw new DOMException('quota', 'QuotaExceededError')
              stored = value
            },
          },
          raw(value: string | null) {
            stored = value
          },
          fail(value: boolean) {
            fail = value
          },
          value: () => stored,
        }
      }
      const a = makeStorage()
      const b = makeStorage()
      let baseline = ''
      let left: { dispatch(event: unknown): void; dispose(): void } | undefined
      let right: { dispatch(event: unknown): void; dispose(): void } | undefined
      let retryMode: 'left' | 'right' | 'both' = 'right'
      let gate: Promise<void> | undefined
      let releaseGate: (() => void) | undefined
      let reached: Promise<void> | undefined
      let markGate: (() => void) | undefined
      let leftRetry: Promise<void> | undefined
      let markLeft: (() => void) | undefined
      const toggle = (app: typeof left, pack: number, value: boolean) =>
        app?.dispatch({ toggle: [{ Pack: pack }, value] })
      const session = startWeb(
        async (root, source, initial, options) => {
          const leftRoot = document.createElement('div')
          const rightRoot = document.createElement('div')
          leftRoot.id = 'left-root'
          rightRoot.id = 'right-root'
          root.append(leftRoot, rightRoot)
          const mountedLeft = await mountLocal<Pack>(leftRoot, source, initial, {
            key: 'notice-two-left',
            storage: a.io,
            onStorageError: options.onStorageError,
          })
          const mountedRight = await mountLocal<Pack>(rightRoot, source, initial, {
            key: 'notice-two-right',
            storage: b.io,
            onStorageError: options.onStorageError,
          })
          left = mountedLeft
          right = mountedRight
          baseline = a.value() ?? ''
          return {
            dispatch(event: unknown) {
              mountedLeft.dispatch(event as never)
            },
            refresh() {
              mountedLeft.refresh()
              mountedRight.refresh()
            },
            get dirty() {
              return !!(mountedLeft.dirty || mountedRight.dirty)
            },
            async flush() {
              await mountedLeft.flush()
              await mountedRight.flush()
            },
            async retry() {
              if (retryMode !== 'right') {
                await mountedLeft.retry()
                markLeft?.()
                markLeft = undefined
              }
              if (retryMode !== 'left') await mountedRight.retry()
              if (gate) {
                markGate?.()
                await gate
              }
            },
            dispose() {
              mountedLeft.dispose()
              mountedRight.dispose()
            },
          }
        },
        {
          root: document.querySelector('main')!,
          source: './packing.wasm',
          initial: 'Start',
          key: 'notice-two-sources',
        },
      )
      await session.ready
      return {
        failB() {
          b.fail(true)
          toggle(right, 2, true)
        },
        conflictA() {
          a.raw('["external"]')
          toggle(left, 0, true)
        },
        revertA() {
          toggle(left, 0, false)
        },
        failA() {
          a.raw(baseline)
          a.fail(true)
          toggle(left, 1, false)
        },
        allowA() {
          a.fail(false)
        },
        allowB() {
          b.fail(false)
        },
        mode(value: 'left' | 'right' | 'both') {
          retryMode = value
        },
        hold() {
          gate = new Promise<void>(resolve => {
            releaseGate = resolve
          })
          reached = new Promise<void>(resolve => {
            markGate = resolve
          })
        },
        waitGate() {
          return reached
        },
        armLeft() {
          leftRetry = new Promise<void>(resolve => {
            markLeft = resolve
          })
        },
        waitLeft() {
          return leftRetry
        },
        release() {
          releaseGate?.()
          releaseGate = undefined
          gate = undefined
        },
        async dispose() {
          await session.dispose()
        },
      }
    },
    ['./index.js', './host.js'] as const,
  )
  const warning = page.locator('.sl-toast[data-sl-storage]')
  const saved = page.getByText('Сохранено', { exact: true })
  const conflict = 'Данные изменены в другом окне. Скопируйте свои изменения и откройте приложение заново.'
  const write = 'Не удалось сохранить данные на устройстве.'

  await model.evaluate(m => m.failB())
  await expect(warning).toBeVisible()
  await expect(warning).toContainText(write)
  await expect(action(warning, 'Повторить')).toBeVisible()

  await model.evaluate(m => m.conflictA())
  await expect(warning).toContainText(conflict)
  await expect(warning.getByRole('button')).toHaveCount(0)

  await model.evaluate(m => m.revertA())
  await expect(warning).toContainText(write)
  await expect(warning).not.toContainText(conflict)
  const retry = action(warning, 'Повторить')
  await expect(retry).toBeVisible()
  await retry.focus()
  await retry.press('Enter')
  await expect(warning).toBeVisible()
  await expect(retry).toBeFocused()
  await expect(saved).toHaveCount(0)

  await model.evaluate(m => m.failA())
  await expect(warning.getByRole('button')).toHaveCount(1)
  await model.evaluate(m => {
    m.allowA()
    m.mode('left')
    m.armLeft()
  })
  await retry.click()
  await model.evaluate(m => m.waitLeft())
  await expect(warning).toBeVisible()
  await expect(retry).toBeVisible()
  await expect(saved).toHaveCount(0)

  await model.evaluate(m => {
    m.allowB()
    m.mode('both')
    m.hold()
  })
  await retry.click()
  await model.evaluate(m => m.waitGate())
  await expect(warning).toHaveCount(0)
  await expect(saved).toHaveCount(0)
  await model.evaluate(m => m.release())
  await expect(saved).toBeVisible()
  await expect(warning).toHaveCount(0)

  await model.evaluate(m => m.dispose())
  await expect(page.locator('.sl-toast')).toHaveCount(0)
  await model.dispose()
})

test('an ambiguous reload recovery reports a transient read notice without a write failure', async ({
  page,
}) => {
  await routeRecordWrites(page)
  const result = await page.evaluate(
    async ([entry, host]) => {
      const { mountRecordHost } = await import('./' + 'record-host.js')
      const { startWeb }: typeof import('@sloy/ui/host') = await import(host)
      const key = 'notice-recovery-conflict'
      sessionStorage.setItem('sloy.reload.' + key, 'not-json')
      const session = startWeb(
        (root, _source, _initial, options) =>
          mountRecordHost(
            root,
            'unused',
            { key: options.key, onStorageError: options.onStorageError },
            () => ({ initial: () => ({ start: true }) }),
            () => ({ update() {}, dispose() {} }),
          ),
        {
          root: document.querySelector('main')!,
          source: entry,
          initial: 'Start',
          key,
        },
      )
      await session.ready
      const before = new Event('beforeunload', { cancelable: true })
      dispatchEvent(before)
      const notice = document.querySelector<HTMLElement>('.sl-toast')
      const snapshot = {
        message: notice?.textContent ?? '',
        buttons: notice ? notice.querySelectorAll('button').length : -1,
        writeWarning: document.querySelectorAll('[data-sl-storage]').length,
        guard: before.defaultPrevented,
        state: session.state,
        flush: await session.flush().then(
          () => 'ok',
          (error: Error) => error.name,
        ),
      }
      await session.dispose()
      sessionStorage.removeItem('sloy.reload.' + key)
      return snapshot
    },
    ['./index.js', './host.js'] as const,
  )
  expect(result).toEqual({
    message:
      'Не удалось автоматически восстановить изменения после перезагрузки. Открыта последняя сохранённая версия.',
    buttons: 0,
    writeWarning: 0,
    guard: false,
    state: 'active',
    flush: 'ok',
  })
  await expect(page.locator('.sl-toast')).toHaveCount(0)
})

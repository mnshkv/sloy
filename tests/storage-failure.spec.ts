import type { Page } from '@playwright/test'
import { test, expect, action, duo, openRuntime } from './ui-fixtures'

test.beforeEach(openRuntime)

const packingWasm = { path: 'examples/packing/dist/packing.wasm' }
const conflictMessage =
  'Данные изменены в другом окне. Скопируйте свои изменения и откройте приложение заново.'
const routePacking = (page: Page) => page.route('**/packing.wasm', route => route.fulfill(packingWasm))

function openPacking(page: Page, key: string, options: { writeLock?: boolean } = {}) {
  return page.evaluateHandle(
    async ([entry, key, options]) => {
      const { mountLocal }: typeof import('@sloy/ui') = await import(entry)
      const errors: Error[] = []
      const app = await mountLocal<string | { Pack: number }>(
        document.querySelector('main')!,
        './packing.wasm',
        'Start',
        { key, ...options, onStorageError: error => errors.push(error as Error) },
      )
      return { app, errors }
    },
    ['./index.js', key, options] as const,
  )
}

test('A08 · a stale second page cannot overwrite another page snapshot', async ({ context, page }) => {
  await routePacking(page)
  const second = await context.newPage()
  try {
    await openRuntime({ page: second })
    await routePacking(second)
    const a = await openPacking(page, 'shared-conflict')
    const b = await openPacking(second, 'shared-conflict')
    await a.evaluate(({ app }) => app.dispatch({ toggle: [{ Pack: 0 }, true] }))
    const stored = await page.evaluate(() => localStorage.getItem('shared-conflict'))
    await b.evaluate(({ app }) => app.dispatch({ toggle: [{ Pack: 2 }, true] }))
    const result = await b.evaluate(async ({ app, errors }) => {
      const flush = await app.flush().then(
        () => 'ok',
        (error: Error) => error.name,
      )
      const retry = await app.retry().then(
        () => 'ok',
        (error: Error) => error.name,
      )
      const event = new Event('beforeunload', { cancelable: true })
      dispatchEvent(event)
      return {
        errors: errors.map(error => [error.name, error.message]),
        dirty: app.dirty,
        guard: event.defaultPrevented,
        flush,
        retry,
      }
    })
    expect(await page.evaluate(() => localStorage.getItem('shared-conflict'))).toBe(stored)
    expect(JSON.parse(stored!)[0].items[0].packed).toBe(true)
    const standard = ['SloyConflictError', conflictMessage]
    expect(result).toEqual({
      errors: [standard, standard],
      dirty: true,
      guard: true,
      flush: 'SloyConflictError',
      retry: 'SloyConflictError',
    })
    await expect(second.getByRole('checkbox', { name: 'Страховка', exact: true })).toBeChecked()
    await b.evaluate(({ app }) => app.dispose())
    expect(
      await second.evaluate(() => {
        const event = new Event('beforeunload', { cancelable: true })
        dispatchEvent(event)
        return event.defaultPrevented
      }),
    ).toBe(false)
    await a.evaluate(({ app }) => app.dispose())
  } finally {
    await second.close()
  }
})

test('A08 · an identical snapshot from another page is acknowledged without rewriting storage', async ({
  context,
  page,
}) => {
  const key = 'shared-identical'
  await routePacking(page)
  const second = await context.newPage()
  try {
    await openRuntime({ page: second })
    await routePacking(second)
    await second.evaluate(key => {
      const original = Storage.prototype.setItem
      let writes = 0
      Storage.prototype.setItem = function (this: Storage, name: string, value: string) {
        if (name === key) writes++
        return original.call(this, name, value)
      }
      ;(window as unknown as { writes: () => number }).writes = () => writes
    }, key)
    const a = await openPacking(page, key)
    const b = await openPacking(second, key)
    await a.evaluate(({ app }) => app.dispatch({ toggle: [{ Pack: 0 }, true] }))
    await b.evaluate(({ app }) => app.dispatch({ toggle: [{ Pack: 0 }, true] }))
    const matched = await b.evaluate(async ({ app, errors }) => ({
      dirty: app.dirty,
      errors: errors.length,
      flush: await app.flush().then(
        () => 'ok',
        () => 'failed',
      ),
    }))
    const writes = () => second.evaluate(() => (window as unknown as { writes: () => number }).writes())
    const before = await writes()
    await b.evaluate(({ app }) => app.dispatch({ toggle: [{ Pack: 2 }, true] }))
    const after = await writes()
    const stored = await page.evaluate(key => JSON.parse(localStorage.getItem(key)!)[0].items, key)
    await b.evaluate(({ app }) => app.dispose())
    await a.evaluate(({ app }) => app.dispose())
    expect(matched).toEqual({ dirty: false, errors: 0, flush: 'ok' })
    expect(before).toBe(0)
    expect(after).toBe(1)
    expect(stored.map((item: { packed: boolean }) => item.packed)).toEqual([true, true, true])
  } finally {
    await second.close()
  }
})

test('A08 · a failed read blocks saving until storage can be checked', async ({ page }) => {
  await routePacking(page)
  const result = await page.evaluate(async entry => {
    const { mountLocal }: typeof import('@sloy/ui') = await import(entry)
    const guarded = () => {
      const event = new Event('beforeunload', { cancelable: true })
      dispatchEvent(event)
      return event.defaultPrevented
    }
    let stored: string | null = null
    let writes = 0
    let failRead: unknown
    const errors: string[] = []
    const app = await mountLocal<string | { Pack: number }>(
      document.querySelector('main')!,
      './packing.wasm',
      'Start',
      {
        key: 'read-failure',
        storage: {
          getItem: () => {
            if (failRead) throw failRead
            return stored
          },
          setItem: (_key, value) => {
            writes++
            stored = value
          },
        },
        onStorageError: error => errors.push(error instanceof Error ? error.message : String(error)),
      },
    )
    const baseline = stored
    failRead = new Error('read failed')
    app.dispatch({ toggle: [{ Pack: 0 }, true] })
    const flush = await app.flush().then(
      () => 'ok',
      (error: Error) => error.message,
    )
    const retry = await app.retry().then(
      () => 'ok',
      (error: Error) => error.message,
    )
    const failed = {
      stored: stored === baseline,
      writes,
      errors: [...errors],
      dirty: app.dirty,
      guard: guarded(),
      flush,
      retry,
    }
    failRead = undefined
    await app.retry()
    const recovered = {
      dirty: app.dirty,
      saved: stored !== baseline,
      writes,
      guard: guarded(),
      errors: errors.length,
    }
    app.dispose()
    let deniedWrites = 0
    const denial = new Error('denied')
    const refused = await mountLocal<string>(document.querySelector('main')!, './packing.wasm', 'Start', {
      key: 'denied',
      storage: {
        getItem: () => {
          throw denial
        },
        setItem: () => deniedWrites++,
      },
    }).then(
      () => 'mounted',
      (error: unknown) => (error === denial ? 'denied' : String(error)),
    )
    return { failed, recovered, disposedGuard: guarded(), refused, deniedWrites }
  }, './index.js')
  expect(result).toEqual({
    failed: {
      stored: true,
      writes: 1,
      errors: ['read failed', 'read failed'],
      dirty: true,
      guard: true,
      flush: 'read failed',
      retry: 'read failed',
    },
    recovered: { dirty: false, saved: true, writes: 2, guard: false, errors: 2 },
    disposedGuard: false,
    refused: 'denied',
    deniedWrites: 0,
  })
})

test('A08 · retry and cancellation keep another writer snapshot and clear pending', async ({ page }) => {
  await routePacking(page)
  const result = await page.evaluate(async entry => {
    const { mountLocal }: typeof import('@sloy/ui') = await import(entry)
    const guarded = () => {
      const event = new Event('beforeunload', { cancelable: true })
      dispatchEvent(event)
      return event.defaultPrevented
    }
    let stored: string | null = null
    let writes = 0
    let failWrite = false
    const errors: Error[] = []
    const app = await mountLocal<string | { Pack: number }>(
      document.querySelector('main')!,
      './packing.wasm',
      'Start',
      {
        key: 'retry-conflict',
        storage: {
          getItem: () => stored,
          setItem: (_key, value) => {
            writes++
            if (failWrite) throw new Error('quota')
            stored = value
          },
        },
        onStorageError: error => errors.push(error as Error),
      },
    )
    const baseline = stored
    failWrite = true
    app.dispatch({ toggle: [{ Pack: 0 }, true] })
    const failed = { stored: stored === baseline, writes, dirty: app.dirty, guard: guarded() }
    stored = '["external"]'
    failWrite = false
    const conflict = await app.retry().then(
      () => 'ok',
      (error: Error) => [error.name, error.message],
    )
    const blocked = {
      conflict,
      stored,
      writes,
      dirty: app.dirty,
      guard: guarded(),
      flush: await app.flush().then(
        () => 'ok',
        (error: Error) => error.name,
      ),
    }
    app.dispatch({ toggle: [{ Pack: 0 }, false] })
    const cancelled = {
      stored,
      writes,
      dirty: app.dirty,
      guard: guarded(),
      flush: await app.flush().then(
        () => 'ok',
        () => 'failed',
      ),
    }
    stored = null
    app.dispatch({ toggle: [{ Pack: 0 }, true] })
    const corrupted = {
      stored,
      writes,
      dirty: app.dirty,
      guard: guarded(),
      error: errors.at(-1)?.name,
    }
    app.dispose()
    return { failed, blocked, cancelled, corrupted, disposed: { guard: guarded(), writes } }
  }, './index.js')
  expect(result).toEqual({
    failed: { stored: true, writes: 2, dirty: true, guard: true },
    blocked: {
      conflict: ['SloyConflictError', conflictMessage],
      stored: '["external"]',
      writes: 2,
      dirty: true,
      guard: true,
      flush: 'SloyConflictError',
    },
    cancelled: { stored: '["external"]', writes: 2, dirty: false, guard: false, flush: 'ok' },
    corrupted: { stored: null, writes: 2, dirty: true, guard: true, error: 'SloyConflictError' },
    disposed: { guard: false, writes: 2 },
  })
})

test('A08 · standard notice retries, cancels and cleans up through startWeb', async ({ page }) => {
  await routePacking(page)
  const key = 'notice-integration'
  const stored = () => page.evaluate(key => localStorage.getItem(key), key)
  const flags = (text: string | null) =>
    JSON.parse(text!)[0].items.map((item: { packed: boolean }) => item.packed)
  const session = await page.evaluateHandle(
    async ([entry, host, key]) => {
      const { mountLocal }: typeof import('@sloy/ui') = await import(entry)
      const { startWeb }: typeof import('@sloy/ui/host') = await import(host)
      const instance = startWeb(mountLocal, {
        root: document.querySelector('main')!,
        source: './packing.wasm',
        initial: 'Start',
        key,
      })
      await instance.ready
      return instance
    },
    ['./index.js', './host.js', key] as const,
  )
  const baseline = await stored()
  expect(flags(baseline)).toEqual([false, true, false])
  await page.evaluate(key => {
    const original = Storage.prototype.setItem
    const state = window as unknown as { failWrites: boolean; restoreStorage: () => void }
    state.failWrites = true
    state.restoreStorage = () => {
      state.failWrites = false
      Storage.prototype.setItem = original
    }
    Storage.prototype.setItem = function (this: Storage, name: string, value: string) {
      if (state.failWrites && name === key) throw new DOMException('quota', 'QuotaExceededError')
      return original.call(this, name, value)
    }
  }, key)
  const passport = page.getByRole('checkbox', { name: 'Паспорт', exact: true })
  await passport.check()
  const warning = page.locator('.sl-toast[data-sl-storage]')
  await expect(warning).toContainText('Не удалось сохранить данные на устройстве.')
  await expect(warning.getByRole('button', { name: 'Повторить', exact: true })).toBeVisible()
  expect(await stored()).toBe(baseline)
  expect(flags(await stored())).toEqual([false, true, false])
  await passport.uncheck()
  await expect(warning).toHaveCount(0)
  await expect(page.getByText('Сохранено', { exact: true })).toHaveCount(0)
  expect(await stored()).toBe(baseline)
  const foreign = await page.evaluate(key => {
    ;(window as unknown as { restoreStorage: () => void }).restoreStorage()
    const data = JSON.parse(localStorage.getItem(key)!)
    data[0].items[1].packed = false
    const text = JSON.stringify(data)
    localStorage.setItem(key, text)
    return text
  }, key)
  expect(flags(foreign)).toEqual([false, false, false])
  const insurance = page.getByRole('checkbox', { name: 'Страховка', exact: true })
  await insurance.check()
  await expect(warning).toContainText(conflictMessage)
  await expect(warning.getByRole('button')).toHaveCount(0)
  expect(await stored()).toBe(foreign)
  expect(flags(await stored())).toEqual([false, false, false])
  const closed = await session.evaluate(async instance => {
    const result = await instance.close().then(
      value => ({ value }),
      (error: unknown) => ({
        name: error instanceof Error ? error.name : '',
        message: error instanceof Error ? error.message : String(error),
      }),
    )
    return { result, state: instance.state }
  })
  expect(closed).toEqual({
    result: { name: 'SloyConflictError', message: conflictMessage },
    state: 'active',
  })
  await expect(insurance).toBeChecked()
  await expect(warning).toContainText(conflictMessage)
  expect(await stored()).toBe(foreign)
  await session.evaluate(instance => instance.dispose())
  await expect(warning).toHaveCount(0)
  await expect(page.locator('.sl-toast')).toHaveCount(0)
  expect(await session.evaluate(instance => instance.state)).toBe('disposed')
  expect(await stored()).toBe(foreign)
})

type LockState = {
  original: (
    name: string,
    options: { mode?: string; signal?: AbortSignal },
    callback: (lock: unknown) => unknown,
  ) => Promise<unknown>
  requests: { name: string; mode: string }[]
  hold: (name: string) => Promise<void>
  release: () => void
  gateNext: () => void
  releaseGate: () => void
  gate: boolean
  heldDone?: () => void
  gated?: Promise<void>
  openGate?: () => void
  markGated?: () => void
}
type LockWindow = Window & {
  __locks: LockState
  __writes: number
  __result: string | null
}
const packed = (text: string | null) =>
  JSON.parse(text!)[0].items.map((item: { packed: boolean }) => item.packed)

async function installLocks(page: Page) {
  await page.evaluate(() => {
    const manager = navigator.locks as unknown as {
      request: (
        name: string,
        options: { mode?: string; signal?: AbortSignal },
        callback: (lock: unknown) => unknown,
      ) => Promise<unknown>
    }
    const original = manager.request.bind(manager)
    const state: LockState = {
      original,
      requests: [],
      gate: false,
      hold: name =>
        new Promise<void>((resolve, reject) => {
          void original(
            name,
            { mode: 'exclusive' },
            () =>
              new Promise<void>(done => {
                state.heldDone = done
                resolve()
              }),
          ).catch(reject)
        }),
      release() {
        const done = state.heldDone
        state.heldDone = undefined
        done?.()
      },
      gateNext() {
        state.gate = true
        state.gated = new Promise<void>(resolve => {
          state.markGated = resolve
        })
      },
      releaseGate() {
        const open = state.openGate
        state.openGate = undefined
        open?.()
      },
    }
    manager.request = (name, options, callback) => {
      state.requests.push({ name, mode: options?.mode ?? 'default' })
      if (!state.gate) return original(name, options, callback)
      state.gate = false
      const open = new Promise<void>(resolve => {
        state.openGate = resolve
      })
      return original(name, options, async lock => {
        state.markGated?.()
        await open
        return callback(lock)
      })
    }
    ;(window as unknown as LockWindow).__locks = state
  })
}

async function countWrites(page: Page, key: string) {
  await page.evaluate(key => {
    const original = Storage.prototype.setItem
    const w = window as unknown as { __writes: number; __restoreWrites: () => void }
    w.__writes = 0
    Storage.prototype.setItem = function (this: Storage, name: string, value: string) {
      if (name === key) w.__writes++
      return original.call(this, name, value)
    }
    w.__restoreWrites = () => {
      Storage.prototype.setItem = original
    }
  }, key)
}

const lockBarrier = (page: Page, name: string) =>
  page.evaluate(name => navigator.locks.request(name, { mode: 'exclusive' }, () => undefined), name)

const routeBridge = (page: Page) =>
  page.route('**/runtime/bridge.js', route =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `export const compileModule = () => { throw Error('unexpected compile') }
export const connect = () => { throw Error('unexpected connect') }
export const openBridge = () => ({
  retained: true,
  send: (event, ack) => window.__bridgeReply(event, ack),
})`,
    }),
  )

test('A08 · writeLock serializes overlapping saves from two pages and keeps the winner', async ({
  context,
  page,
}) => {
  const key = 'locked-overlap'
  await routePacking(page)
  await installLocks(page)
  await countWrites(page, key)
  const a = await openPacking(page, key, { writeLock: true })
  const second = await context.newPage()
  try {
    await openRuntime({ page: second })
    await routePacking(second)
    const b = await openPacking(second, key, { writeLock: true })
    await installLocks(second)
    await countWrites(second, key)
    await page.evaluate(() => (window as unknown as LockWindow).__locks.gateNext())
    await a.evaluate(({ app }) => app.dispatch({ toggle: [{ Pack: 0 }, true] }))
    await page.evaluate(() => (window as unknown as LockWindow).__locks.gated)
    const initial = await page.evaluate(key => localStorage.getItem(key), key)
    expect(packed(initial)).toEqual([false, true, false])
    const pending = await b.evaluate(({ app }) => {
      app.dispatch({ toggle: [{ Pack: 2 }, true] })
      const event = new Event('beforeunload', { cancelable: true })
      dispatchEvent(event)
      const w = window as unknown as LockWindow
      w.__result = null
      void app
        .flush()
        .then(
          () => 'ok',
          (error: Error) => error.name,
        )
        .then(result => (w.__result = result))
      return { dirty: app.dirty, guard: event.defaultPrevented }
    })
    expect(pending).toEqual({ dirty: true, guard: true })
    await expect(second.getByRole('checkbox', { name: 'Страховка', exact: true })).toBeChecked()
    const bRequests = await second.evaluate(() => (window as unknown as LockWindow).__locks.requests)
    const aRequests = await page.evaluate(() => (window as unknown as LockWindow).__locks.requests)
    expect(bRequests).toHaveLength(1)
    expect(bRequests[0]).toEqual({ name: aRequests[0].name, mode: 'exclusive' })
    expect(await second.evaluate(() => (window as unknown as LockWindow).__result)).toBeNull()
    expect(await second.evaluate(() => (window as unknown as LockWindow).__writes)).toBe(0)
    expect(await page.evaluate(key => localStorage.getItem(key), key)).toBe(initial)
    const first = await a.evaluate(async ({ app }) => {
      const w = window as unknown as LockWindow
      const flushing = app.flush().then(
        () => 'ok',
        (error: Error) => error.name,
      )
      w.__locks.releaseGate()
      return await flushing
    })
    expect(first).toBe('ok')
    await second.waitForFunction(() => (window as unknown as LockWindow).__result !== null)
    expect(await second.evaluate(() => (window as unknown as LockWindow).__result)).toBe(
      'SloyConflictError',
    )
    const stored = await page.evaluate(key => localStorage.getItem(key), key)
    expect(packed(stored)).toEqual([true, true, false])
    expect(await second.evaluate(() => (window as unknown as LockWindow).__writes)).toBe(0)
    const loser = await b.evaluate(({ app, errors }) => {
      const event = new Event('beforeunload', { cancelable: true })
      dispatchEvent(event)
      return {
        errors: errors.map(error => [error.name, error.message]),
        dirty: app.dirty,
        guard: event.defaultPrevented,
      }
    })
    expect(loser).toEqual({
      errors: [['SloyConflictError', conflictMessage]],
      dirty: true,
      guard: true,
    })
    await expect(second.getByRole('checkbox', { name: 'Страховка', exact: true })).toBeChecked()
    const held = await page.evaluate(async () => (await navigator.locks.query()).held?.length)
    expect(held).toBe(0)
    await a.evaluate(({ app }) => app.dispatch({ toggle: [{ Pack: 1 }, false] }))
    await a.evaluate(({ app }) => app.flush())
    expect(packed(await page.evaluate(key => localStorage.getItem(key), key))).toEqual([true, false, false])
    await b.evaluate(({ app }) => app.dispose())
    await a.evaluate(({ app }) => app.dispose())
  } finally {
    await second.close()
  }
})

test('A08 · writeLock coalesces fast edits and cancels a deferred revert without writing', async ({
  page,
}) => {
  const key = 'locked-burst'
  await routePacking(page)
  await installLocks(page)
  await countWrites(page, key)
  const app = await openPacking(page, key, { writeLock: true })
  expect(await page.evaluate(() => (window as unknown as LockWindow).__writes)).toBe(1)
  const mountedRequests = await page.evaluate(
    () => (window as unknown as LockWindow).__locks.requests.length,
  )
  const name = await page.evaluate(() => (window as unknown as LockWindow).__locks.requests[0].name)
  await page.evaluate(name => (window as unknown as LockWindow).__locks.hold(name), name)
  await app.evaluate(({ app }) => {
    app.dispatch({ toggle: [{ Pack: 0 }, true] })
    app.dispatch({ toggle: [{ Pack: 2 }, true] })
  })
  await expect(page.getByRole('checkbox', { name: 'Паспорт', exact: true })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: 'Страховка', exact: true })).toBeChecked()
  const queued = await app.evaluate(({ app }) => {
    const event = new Event('beforeunload', { cancelable: true })
    dispatchEvent(event)
    const w = window as unknown as LockWindow
    w.__result = null
    void app
      .flush()
      .then(
        () => 'ok',
        (error: Error) => error.name,
      )
      .then(result => (w.__result = result))
    return { dirty: app.dirty, guard: event.defaultPrevented }
  })
  expect(queued).toEqual({ dirty: true, guard: true })
  expect(await page.evaluate(() => (window as unknown as LockWindow).__locks.requests.length)).toBe(
    mountedRequests + 1,
  )
  expect(await page.evaluate(() => (window as unknown as LockWindow).__writes)).toBe(1)
  expect(await page.evaluate(() => (window as unknown as LockWindow).__result)).toBeNull()
  await page.evaluate(() => (window as unknown as LockWindow).__locks.release())
  await page.waitForFunction(() => (window as unknown as LockWindow).__result !== null)
  expect(await page.evaluate(() => (window as unknown as LockWindow).__result)).toBe('ok')
  expect(await page.evaluate(() => (window as unknown as LockWindow).__writes)).toBe(2)
  const saved = await page.evaluate(key => localStorage.getItem(key), key)
  expect(packed(saved)).toEqual([true, true, true])
  const settled = await app.evaluate(({ app }) => {
    const event = new Event('beforeunload', { cancelable: true })
    dispatchEvent(event)
    return { dirty: app.dirty, guard: event.defaultPrevented }
  })
  expect(settled).toEqual({ dirty: false, guard: false })
  await page.evaluate(name => (window as unknown as LockWindow).__locks.hold(name), name)
  await app.evaluate(({ app }) => {
    app.dispatch({ toggle: [{ Pack: 0 }, false] })
    const event = new Event('beforeunload', { cancelable: true })
    dispatchEvent(event)
    ;(window as unknown as { __pending: boolean }).__pending = event.defaultPrevented
  })
  expect(await app.evaluate(({ app }) => ({ dirty: app.dirty }))).toEqual({ dirty: true })
  expect(await page.evaluate(() => (window as unknown as { __pending: boolean }).__pending)).toBe(true)
  const reverted = await app.evaluate(async ({ app }) => {
    const flushing = app.flush().then(
      () => 'ok',
      (error: Error) => error.name,
    )
    app.dispatch({ toggle: [{ Pack: 0 }, true] })
    const result = await flushing
    const event = new Event('beforeunload', { cancelable: true })
    dispatchEvent(event)
    return { result, dirty: app.dirty, guard: event.defaultPrevented }
  })
  expect(reverted).toEqual({ result: 'ok', dirty: false, guard: false })
  expect(await page.evaluate(() => (window as unknown as LockWindow).__writes)).toBe(2)
  expect(await page.evaluate(key => localStorage.getItem(key), key)).toBe(saved)
  await page.evaluate(() => (window as unknown as LockWindow).__locks.release())
  await lockBarrier(page, name)
  expect(await page.evaluate(() => (window as unknown as LockWindow).__writes)).toBe(2)
  expect(await page.evaluate(key => localStorage.getItem(key), key)).toBe(saved)
  await app.evaluate(({ app }) => app.dispatch({ toggle: [{ Pack: 1 }, false] }))
  await app.evaluate(({ app }) => app.flush())
  expect(await page.evaluate(() => (window as unknown as LockWindow).__writes)).toBe(3)
  expect(packed(await page.evaluate(key => localStorage.getItem(key), key))).toEqual([true, false, true])
  await app.evaluate(({ app }) => app.dispose())
})

test('A08 · writeLock reports failures without a handler through dirty, guard and flush or retry', async ({
  page,
}) => {
  await routePacking(page)
  const pageErrors: string[] = []
  page.on('pageerror', error => pageErrors.push(error.message))
  const result = await page.evaluate(async entry => {
    const { mountLocal }: typeof import('@sloy/ui') = await import(entry)
    const root = document.querySelector('main')!
    let stored: string | null = null
    let writes = 0
    let failRead: Error | undefined
    let failWrite: Error | undefined
    const guarded = () => {
      const event = new Event('beforeunload', { cancelable: true })
      dispatchEvent(event)
      return event.defaultPrevented
    }
    const app = await mountLocal<string | { Pack: number }>(root, './packing.wasm', 'Start', {
      key: 'locked-no-handler',
      writeLock: true,
      storage: {
        getItem: () => {
          if (failRead) throw failRead
          return stored
        },
        setItem: (_key, value) => {
          if (failWrite) throw failWrite
          writes++
          stored = value
        },
      },
    })
    const baseline = stored
    failRead = new Error('read failed')
    app.dispatch({ toggle: [{ Pack: 0 }, true] })
    const failedRead = await app.flush().then(
      () => 'ok',
      (error: Error) => error.message,
    )
    const readState = { failedRead, dirty: app.dirty, guard: guarded(), stored: stored === baseline }
    const retryRead = await app.retry().then(
      () => 'ok',
      (error: Error) => error.message,
    )
    failRead = undefined
    failWrite = new Error('quota')
    const retryWrite = await app.retry().then(
      () => 'ok',
      (error: Error) => error.message,
    )
    const writeState = {
      retryRead,
      retryWrite,
      dirty: app.dirty,
      guard: guarded(),
      stored: stored === baseline,
      writes,
    }
    failWrite = undefined
    await app.retry()
    const recovered = {
      dirty: app.dirty,
      guard: guarded(),
      stored: stored !== baseline,
      writes,
      flush: await app.flush().then(
        () => 'ok',
        () => 'failed',
      ),
    }
    app.dispose()
    const disposed = guarded()
    const initialFailure = new Error('initial quota')
    const refused = await mountLocal<string>(root, './packing.wasm', 'Start', {
      key: 'locked-initial-failure',
      writeLock: true,
      storage: {
        getItem: () => null,
        setItem: () => {
          throw initialFailure
        },
      },
    }).then(
      () => 'mounted',
      (error: unknown) => (error === initialFailure ? 'rejected' : String(error)),
    )
    return { readState, writeState, recovered, disposed, refused, afterRefusal: guarded() }
  }, './index.js')
  expect(result).toEqual({
    readState: { failedRead: 'read failed', dirty: true, guard: true, stored: true },
    writeState: {
      retryRead: 'read failed',
      retryWrite: 'quota',
      dirty: true,
      guard: true,
      stored: true,
      writes: 1,
    },
    recovered: { dirty: false, guard: false, stored: true, writes: 2, flush: 'ok' },
    disposed: false,
    refused: 'rejected',
    afterRefusal: false,
  })
  expect(pageErrors).toEqual([])
})

test('A08 · writeLock cancellation after a conflict keeps foreign storage and clears pending', async ({
  page,
}) => {
  await routePacking(page)
  const result = await page.evaluate(async entry => {
    const { mountLocal }: typeof import('@sloy/ui') = await import(entry)
    let stored: string | null = null
    let writes = 0
    const errors: Error[] = []
    const guarded = () => {
      const event = new Event('beforeunload', { cancelable: true })
      dispatchEvent(event)
      return event.defaultPrevented
    }
    const app = await mountLocal<string | { Pack: number }>(
      document.querySelector('main')!,
      './packing.wasm',
      'Start',
      {
        key: 'locked-conflict-cancel',
        writeLock: true,
        storage: {
          getItem: () => stored,
          setItem: (_key, value) => {
            writes++
            stored = value
          },
        },
        onStorageError: error => errors.push(error as Error),
      },
    )
    const baseline = stored
    const writesAtMount = writes
    stored = '["foreign"]'
    app.dispatch({ toggle: [{ Pack: 2 }, true] })
    const conflict = await app.flush().then(
      () => 'ok',
      (error: Error) => [error.name, error.message],
    )
    const blocked = {
      conflict,
      stored,
      writes,
      dirty: app.dirty,
      guard: guarded(),
      errors: errors.map(error => error.name),
    }
    app.dispatch({ toggle: [{ Pack: 2 }, false] })
    const cancelled = {
      stored,
      writes,
      dirty: app.dirty,
      guard: guarded(),
      flush: await app.flush().then(
        () => 'ok',
        () => 'failed',
      ),
      errors: errors.length,
    }
    app.dispatch({ toggle: [{ Pack: 1 }, false] })
    const again = await app.flush().then(
      () => 'ok',
      (error: Error) => error.name,
    )
    const blockedAgain = {
      stored,
      writes,
      dirty: app.dirty,
      guard: guarded(),
      again,
      error: errors.at(-1)?.name,
    }
    app.dispose()
    return { baseline, writesAtMount, blocked, cancelled, blockedAgain, disposed: guarded() }
  }, './index.js')
  expect(result).toEqual({
    baseline: expect.any(String),
    writesAtMount: 1,
    blocked: {
      conflict: ['SloyConflictError', conflictMessage],
      stored: '["foreign"]',
      writes: 1,
      dirty: true,
      guard: true,
      errors: ['SloyConflictError'],
    },
    cancelled: { stored: '["foreign"]', writes: 1, dirty: false, guard: false, flush: 'ok', errors: 1 },
    blockedAgain: {
      stored: '["foreign"]',
      writes: 1,
      dirty: true,
      guard: true,
      again: 'SloyConflictError',
      error: 'SloyConflictError',
    },
    disposed: false,
  })
})

test('A08 · writeLock acknowledges an identical snapshot from another page without rewriting', async ({
  context,
  page,
}) => {
  const key = 'locked-identical'
  await routePacking(page)
  const a = await openPacking(page, key, { writeLock: true })
  const second = await context.newPage()
  try {
    await openRuntime({ page: second })
    await routePacking(second)
    const b = await openPacking(second, key, { writeLock: true })
    await countWrites(second, key)
    await a.evaluate(({ app }) => app.dispatch({ toggle: [{ Pack: 0 }, true] }))
    await a.evaluate(({ app }) => app.flush())
    await b.evaluate(({ app }) => app.dispatch({ toggle: [{ Pack: 0 }, true] }))
    const result = await b.evaluate(async ({ app, errors }) => {
      const flush = await app.flush().then(
        () => 'ok',
        (error: Error) => error.name,
      )
      const event = new Event('beforeunload', { cancelable: true })
      dispatchEvent(event)
      return {
        flush,
        writes: (window as unknown as LockWindow).__writes,
        errors: errors.length,
        dirty: app.dirty,
        guard: event.defaultPrevented,
      }
    })
    expect(result).toEqual({ flush: 'ok', writes: 0, errors: 0, dirty: false, guard: false })
    expect(packed(await page.evaluate(key => localStorage.getItem(key), key))).toEqual([true, true, false])
    await expect(second.getByRole('checkbox', { name: 'Паспорт', exact: true })).toBeChecked()
    await b.evaluate(({ app }) => app.dispose())
    await a.evaluate(({ app }) => app.dispose())
  } finally {
    await second.close()
  }
})

test('A08 · writeLock refuses a stale cached read after another page saved', async ({ context, page }) => {
  const key = 'locked-stale-cache'
  await routePacking(page)
  const second = await context.newPage()
  try {
    await openRuntime({ page: second })
    await routePacking(second)
    const a = await openPacking(page, key, { writeLock: true })
    const b = await openPacking(second, key, { writeLock: true })
    const baseline = await page.evaluate(key => localStorage.getItem(key), key)
    await a.evaluate(({ app }) => app.dispatch({ toggle: [{ Pack: 0 }, true] }))
    await a.evaluate(({ app }) => app.flush())
    const foreign = await page.evaluate(key => localStorage.getItem(key), key)
    expect(packed(foreign)).toEqual([true, true, false])
    const result = await b.evaluate(async ({ app, errors }, baseline) => {
      const get = Storage.prototype.getItem
      const set = Storage.prototype.setItem
      let attemptedWrites = 0
      Storage.prototype.getItem = function (this: Storage, name: string) {
        return name === 'locked-stale-cache' ? baseline : get.call(this, name)
      }
      Storage.prototype.setItem = function (this: Storage, name: string, value: string) {
        if (name === 'locked-stale-cache') attemptedWrites++
        return set.call(this, name, value)
      }
      try {
        app.dispatch({ toggle: [{ Pack: 2 }, true] })
        const flush = await app.flush().then(
          () => 'ok',
          (error: Error) => [error.name, error.message],
        )
        const event = new Event('beforeunload', { cancelable: true })
        dispatchEvent(event)
        return {
          flush,
          dirty: app.dirty,
          guard: event.defaultPrevented,
          attemptedWrites,
          errors: errors.map(error => error.name),
          stored: get.call(localStorage, 'locked-stale-cache'),
        }
      } finally {
        Storage.prototype.getItem = get
        Storage.prototype.setItem = set
      }
    }, baseline)
    expect(result).toEqual({
      flush: ['SloyConflictError', conflictMessage],
      dirty: true,
      guard: true,
      attemptedWrites: 0,
      errors: ['SloyConflictError'],
      stored: foreign,
    })
    expect(await page.evaluate(key => localStorage.getItem(key), key)).toBe(foreign)
    await expect(second.getByRole('checkbox', { name: 'Страховка', exact: true })).toBeChecked()
    await b.evaluate(({ app }) => app.dispose())
    await a.evaluate(({ app }) => app.dispose())
  } finally {
    await second.close()
  }
})

test('A08 · writeLock does not acknowledge a stale cached match before a write', async ({
  context,
  page,
}) => {
  const key = 'locked-stale-match'
  await routePacking(page)
  const second = await context.newPage()
  try {
    await openRuntime({ page: second })
    await routePacking(second)
    const a = await openPacking(page, key, { writeLock: true })
    const b = await openPacking(second, key, { writeLock: true })
    const baseline = await page.evaluate(key => localStorage.getItem(key), key)
    const desired = (() => {
      const data = JSON.parse(baseline!)
      data[0].items[0].packed = true
      return JSON.stringify(data)
    })()
    await a.evaluate(({ app }) => app.dispatch({ toggle: [{ Pack: 2 }, true] }))
    await a.evaluate(({ app }) => app.flush())
    const foreign = await page.evaluate(key => localStorage.getItem(key), key)
    expect(packed(foreign)).toEqual([false, true, true])
    const result = await b.evaluate(async ({ app, errors }, desired) => {
      const get = Storage.prototype.getItem
      const set = Storage.prototype.setItem
      let attemptedWrites = 0
      Storage.prototype.getItem = function (this: Storage, name: string) {
        return name === 'locked-stale-match' ? desired : get.call(this, name)
      }
      Storage.prototype.setItem = function (this: Storage, name: string, value: string) {
        if (name === 'locked-stale-match') attemptedWrites++
        return set.call(this, name, value)
      }
      try {
        app.dispatch({ toggle: [{ Pack: 0 }, true] })
        const flush = await app.flush().then(
          () => 'ok',
          (error: Error) => error.name,
        )
        const event = new Event('beforeunload', { cancelable: true })
        dispatchEvent(event)
        return {
          flush,
          dirty: app.dirty,
          guard: event.defaultPrevented,
          attemptedWrites,
          errors: errors.map(error => error.name),
          stored: get.call(localStorage, 'locked-stale-match'),
        }
      } finally {
        Storage.prototype.getItem = get
        Storage.prototype.setItem = set
      }
    }, desired)
    expect(result).toEqual({
      flush: 'SloyConflictError',
      dirty: true,
      guard: true,
      attemptedWrites: 0,
      errors: ['SloyConflictError'],
      stored: foreign,
    })
    await b.evaluate(({ app }) => app.dispose())
    await a.evaluate(({ app }) => app.dispose())
  } finally {
    await second.close()
  }
})

test('A08 · writeLock refuses writes after a stale read at mount', async ({ context, page }) => {
  const key = 'locked-stale-mount'
  await routePacking(page)
  const a = await openPacking(page, key, { writeLock: true })
  const baseline = await page.evaluate(key => localStorage.getItem(key), key)
  await a.evaluate(({ app }) => app.dispatch({ toggle: [{ Pack: 0 }, true] }))
  await a.evaluate(({ app }) => app.flush())
  const foreign = await page.evaluate(key => localStorage.getItem(key), key)
  expect(packed(foreign)).toEqual([true, true, false])
  const second = await context.newPage()
  try {
    await openRuntime({ page: second })
    await routePacking(second)
    await second.evaluate(baseline => {
      const get = Storage.prototype.getItem
      Storage.prototype.getItem = function (this: Storage, name: string) {
        return name === 'locked-stale-mount' ? baseline : get.call(this, name)
      }
    }, baseline)
    const b = await openPacking(second, key, { writeLock: true })
    await countWrites(second, key)
    const result = await b.evaluate(async ({ app, errors }) => {
      app.dispatch({ toggle: [{ Pack: 2 }, true] })
      const flush = await app.flush().then(
        () => 'ok',
        (error: Error) => error.name,
      )
      const event = new Event('beforeunload', { cancelable: true })
      dispatchEvent(event)
      return {
        flush,
        dirty: app.dirty,
        guard: event.defaultPrevented,
        errors: errors.map(error => error.name),
        writes: (window as unknown as LockWindow).__writes,
      }
    })
    expect(result).toEqual({
      flush: 'SloyConflictError',
      dirty: true,
      guard: true,
      errors: ['SloyConflictError'],
      writes: 0,
    })
    expect(await page.evaluate(key => localStorage.getItem(key), key)).toBe(foreign)
    await b.evaluate(({ app }) => app.dispose())
    await a.evaluate(({ app }) => app.dispose())
  } finally {
    await second.close()
  }
})

test('A08 · writeLock keeps a failed marker rollback ambiguous for other pages', async ({
  context,
  page,
}) => {
  const key = 'locked-rollback-failed'
  await routePacking(page)
  const second = await context.newPage()
  try {
    await openRuntime({ page: second })
    await routePacking(second)
    const a = await openPacking(page, key, { writeLock: true })
    const b = await openPacking(second, key, { writeLock: true })
    const baseline = await page.evaluate(key => localStorage.getItem(key), key)
    const failed = await a.evaluate(async ({ app, errors }, key) => {
      const set = Storage.prototype.setItem
      const open = indexedDB.open
      Storage.prototype.setItem = function (this: Storage, name: string, value: string) {
        if (name === key) {
          indexedDB.open = function () {
            throw new Error('rollback failed')
          }
          throw new DOMException('quota', 'QuotaExceededError')
        }
        return set.call(this, name, value)
      }
      try {
        app.dispatch({ toggle: [{ Pack: 0 }, true] })
        const flush = await app.flush().then(
          () => 'ok',
          (error: Error) => [error.name, error.message],
        )
        const event = new Event('beforeunload', { cancelable: true })
        dispatchEvent(event)
        return {
          flush,
          dirty: app.dirty,
          guard: event.defaultPrevented,
          errors: errors.map(error => error.name),
          stored: localStorage.getItem(key),
        }
      } finally {
        Storage.prototype.setItem = set
        indexedDB.open = open
      }
    }, key)
    expect(failed).toEqual({
      flush: ['QuotaExceededError', 'quota'],
      dirty: true,
      guard: true,
      errors: ['QuotaExceededError'],
      stored: baseline,
    })
    await countWrites(second, key)
    const result = await b.evaluate(async ({ app, errors }) => {
      app.dispatch({ toggle: [{ Pack: 0 }, true] })
      const flush = await app.flush().then(
        () => 'ok',
        (error: Error) => error.name,
      )
      const event = new Event('beforeunload', { cancelable: true })
      dispatchEvent(event)
      return {
        flush,
        dirty: app.dirty,
        guard: event.defaultPrevented,
        errors: errors.map(error => error.name),
        writes: (window as unknown as LockWindow).__writes,
        stored: localStorage.getItem('locked-rollback-failed'),
      }
    })
    expect(result).toEqual({
      flush: 'SloyConflictError',
      dirty: true,
      guard: true,
      errors: ['SloyConflictError'],
      writes: 0,
      stored: baseline,
    })
    expect(await page.evaluate(key => localStorage.getItem(key), key)).toBe(baseline)
    await expect(second.getByRole('checkbox', { name: 'Паспорт', exact: true })).toBeChecked()
    await b.evaluate(({ app }) => app.dispose())
    await a.evaluate(({ app }) => app.dispose())
  } finally {
    await second.close()
  }
})

test('A08 · writeLock refuses a write when the revision marker fails', async ({ page }) => {
  const key = 'locked-marker-failure'
  await routePacking(page)
  await countWrites(page, key)
  const app = await openPacking(page, key, { writeLock: true })
  const baseline = await page.evaluate(key => localStorage.getItem(key), key)
  const result = await app.evaluate(async ({ app, errors }, key) => {
    const open = indexedDB.open
    indexedDB.open = function () {
      throw new Error('marker failed')
    }
    try {
      app.dispatch({ toggle: [{ Pack: 0 }, true] })
      const flush = await app.flush().then(
        () => 'ok',
        (error: Error) => error.message,
      )
      const event = new Event('beforeunload', { cancelable: true })
      dispatchEvent(event)
      return {
        flush,
        dirty: app.dirty,
        guard: event.defaultPrevented,
        errors: errors.map(error => error.message),
        stored: localStorage.getItem(key),
        writes: (window as unknown as LockWindow).__writes,
      }
    } finally {
      indexedDB.open = open
    }
  }, key)
  expect(result).toEqual({
    flush: 'marker failed',
    dirty: true,
    guard: true,
    errors: ['marker failed'],
    stored: baseline,
    writes: 1,
  })
  await app.evaluate(({ app }) => app.dispose())
})

test('A08 · writeLock refuses unavailable crypto.subtle without a fallback', async ({ page }) => {
  const key = 'locked-no-crypto'
  await routePacking(page)
  const result = await page.evaluate(
    async ([entry, key]) => {
      const { mountLocal }: typeof import('@sloy/ui') = await import(entry)
      const proto = Object.getPrototypeOf(globalThis.crypto)
      const original = Object.getOwnPropertyDescriptor(proto, 'subtle')
      Object.defineProperty(proto, 'subtle', { value: undefined, configurable: true })
      const get = Storage.prototype.getItem
      const set = Storage.prototype.setItem
      let reads = 0
      let writes = 0
      Storage.prototype.getItem = function (this: Storage, name: string) {
        if (name === key) reads++
        return get.call(this, name)
      }
      Storage.prototype.setItem = function (this: Storage, name: string, value: string) {
        if (name === key) writes++
        return set.call(this, name, value)
      }
      try {
        const refusal = await mountLocal<string>(
          document.querySelector('main')!,
          './packing.wasm',
          'Start',
          { key, writeLock: true },
        ).then(
          () => 'mounted',
          (error: Error) => [error.name, error.message],
        )
        return { refusal, reads, writes, stored: localStorage.getItem(key) }
      } finally {
        Storage.prototype.getItem = get
        Storage.prototype.setItem = set
        if (original) Object.defineProperty(proto, 'subtle', original)
        else delete (proto as { subtle?: unknown }).subtle
      }
    },
    ['./index.js', key] as const,
  )
  expect(result).toEqual({
    refusal: [
      'SloyLockError',
      'Для writeLock нужны Web Locks, IndexedDB и Web Crypto SHA-256: механизм ревизий недоступен.',
    ],
    reads: 0,
    writes: 0,
    stored: null,
  })
})

test('A08 · writeLock rolls back the marker when setItem fails and retry succeeds', async ({ page }) => {
  const key = 'locked-rollback'
  await routePacking(page)
  const app = await openPacking(page, key, { writeLock: true })
  const baseline = await page.evaluate(key => localStorage.getItem(key), key)
  const result = await app.evaluate(async ({ app, errors }, key) => {
    const set = Storage.prototype.setItem
    let attempts = 0
    let fail = true
    Storage.prototype.setItem = function (this: Storage, name: string, value: string) {
      if (name === key) {
        attempts++
        if (fail) throw new Error('quota')
      }
      return set.call(this, name, value)
    }
    const guarded = () => {
      const event = new Event('beforeunload', { cancelable: true })
      dispatchEvent(event)
      return event.defaultPrevented
    }
    try {
      app.dispatch({ toggle: [{ Pack: 0 }, true] })
      const flush = await app.flush().then(
        () => 'ok',
        (error: Error) => error.message,
      )
      const failed = {
        flush,
        dirty: app.dirty,
        guard: guarded(),
        attempts,
        stored: localStorage.getItem(key),
        errors: errors.map(error => error.message),
      }
      fail = false
      await app.retry()
      const retried = {
        dirty: app.dirty,
        guard: guarded(),
        attempts,
        errors: errors.length,
        stored: localStorage.getItem(key),
      }
      return { failed, retried }
    } finally {
      Storage.prototype.setItem = set
    }
  }, key)
  expect(result.failed).toEqual({
    flush: 'quota',
    dirty: true,
    guard: true,
    attempts: 1,
    stored: baseline,
    errors: ['quota'],
  })
  expect(result.retried).toEqual({
    dirty: false,
    guard: false,
    attempts: 2,
    errors: 1,
    stored: expect.any(String),
  })
  expect(packed(result.retried.stored)).toEqual([true, true, false])
  await app.evaluate(({ app }) => app.dispose())
})

test('A08 · writeLock saves a revert dispatched after setItem while finalizing', async ({ page }) => {
  const key = 'locked-finalizing-revert'
  await routePacking(page)
  const app = await openPacking(page, key, { writeLock: true })
  const result = await app.evaluate(async ({ app, errors }, key) => {
    const set = Storage.prototype.setItem
    let writes = 0
    let scheduled = false
    let dispatched = false
    let guardDuring = false
    let dirtyDuring = false
    Storage.prototype.setItem = function (this: Storage, name: string, value: string) {
      if (name !== key) return set.call(this, name, value)
      writes++
      const written = set.call(this, name, value)
      if (!scheduled) {
        scheduled = true
        queueMicrotask(() => {
          app.dispatch({ toggle: [{ Pack: 0 }, false] })
          const event = new Event('beforeunload', { cancelable: true })
          dispatchEvent(event)
          guardDuring = event.defaultPrevented
          dirtyDuring = app.dirty
          dispatched = true
        })
      }
      return written
    }
    try {
      app.dispatch({ toggle: [{ Pack: 0 }, true] })
      const flush = await app.flush().then(
        () => 'ok',
        (error: Error) => [error.name, error.message],
      )
      const event = new Event('beforeunload', { cancelable: true })
      dispatchEvent(event)
      return {
        flush,
        dispatched,
        guardDuring,
        dirtyDuring,
        dirty: app.dirty,
        guard: event.defaultPrevented,
        writes,
        stored: localStorage.getItem(key),
        errors: errors.map(error => error.name),
      }
    } finally {
      Storage.prototype.setItem = set
    }
  }, key)
  expect(result).toEqual({
    flush: 'ok',
    dispatched: true,
    guardDuring: true,
    dirtyDuring: true,
    dirty: false,
    guard: false,
    writes: 2,
    stored: expect.any(String),
    errors: [],
  })
  expect(packed(result.stored)).toEqual([false, true, false])
  await expect(page.getByRole('checkbox', { name: 'Паспорт', exact: true })).not.toBeChecked()
  await app.evaluate(({ app }) => app.dispose())
})

test('A08 · writeLock refuses safely when marker finalization fails after setItem', async ({ page }) => {
  const key = 'locked-finalizing-failure'
  await routePacking(page)
  const app = await openPacking(page, key, { writeLock: true })
  const baseline = await page.evaluate(key => localStorage.getItem(key), key)
  const result = await app.evaluate(async ({ app, errors }, key) => {
    const set = Storage.prototype.setItem
    const open = indexedDB.open
    let writes = 0
    let patched = false
    Storage.prototype.setItem = function (this: Storage, name: string, value: string) {
      if (name !== key) return set.call(this, name, value)
      writes++
      const written = set.call(this, name, value)
      if (!patched) {
        patched = true
        indexedDB.open = function () {
          throw new Error('finalize failed')
        }
        queueMicrotask(() => app.dispatch({ toggle: [{ Pack: 0 }, false] }))
      }
      return written
    }
    try {
      app.dispatch({ toggle: [{ Pack: 0 }, true] })
      const flush = await app.flush().then(
        () => 'ok',
        (error: Error) => error.name,
      )
      const event = new Event('beforeunload', { cancelable: true })
      dispatchEvent(event)
      const failed = {
        flush,
        dirty: app.dirty,
        guard: event.defaultPrevented,
        writes,
        errors: errors.map(error => error.name),
        stored: localStorage.getItem(key),
      }
      Storage.prototype.setItem = set
      indexedDB.open = open
      const retry = await app.retry().then(
        () => 'ok',
        (error: Error) => error.name,
      )
      const later = new Event('beforeunload', { cancelable: true })
      dispatchEvent(later)
      return {
        failed,
        retry,
        after: {
          dirty: app.dirty,
          guard: later.defaultPrevented,
          writes,
          stored: localStorage.getItem(key),
        },
      }
    } finally {
      Storage.prototype.setItem = set
      indexedDB.open = open
    }
  }, key)
  expect(result.failed).toEqual({
    flush: 'SloyConflictError',
    dirty: true,
    guard: true,
    writes: 2,
    errors: ['SloyConflictError'],
    stored: baseline,
  })
  expect(result.retry).toBe('SloyConflictError')
  expect(result.after).toEqual({
    dirty: true,
    guard: true,
    writes: 2,
    stored: baseline,
  })
  expect(await page.evaluate(key => localStorage.getItem(key), key)).toBe(baseline)
  await app.evaluate(({ app }) => app.dispose())
})

test('A08 · writeLock acknowledges a restored version only after a locked storage check', async ({
  page,
}) => {
  await routeBridge(page)
  const result = await page.evaluate(async entry => {
    const { mountLocal }: typeof import('@sloy/ui') = await import(entry)
    const state = {
      model: 'saved',
      version: '2',
      acks: [] as (string | undefined)[],
      stored: '"saved"' as string | null,
    }
    const w = window as unknown as {
      __bridge: typeof state
      __bridgeReply: (event: unknown, ack: { snapshot?: string }) => unknown
    }
    w.__bridge = state
    w.__bridgeReply = (_event, ack) => {
      state.acks.push(ack.snapshot)
      const scene = { kind: 'page', title: '', body: { kind: 'text', text: state.model } }
      return ack.snapshot === state.version
        ? { scene, snapshotVersion: state.version }
        : { scene, snapshot: state.model, snapshotVersion: state.version }
    }
    let writes = 0
    const errors: Error[] = []
    const app = await mountLocal<string, string>(document.querySelector('main')!, 'mock', 'Start', {
      key: 'locked-restore-ack',
      writeLock: true,
      storage: {
        getItem: () => state.stored,
        setItem: (_key, value) => {
          writes++
          state.stored = value
        },
      },
      onStorageError: error => errors.push(error as Error),
    })
    const guarded = () => {
      const event = new Event('beforeunload', { cancelable: true })
      dispatchEvent(event)
      return event.defaultPrevented
    }
    const mounted = {
      acks: [...state.acks],
      writes,
      stored: state.stored,
      dirty: app.dirty,
      guard: guarded(),
    }
    app.dispatch({ action: 'next' })
    const after = { acks: [...state.acks], writes, stored: state.stored, dirty: app.dirty }
    app.dispose()
    return { mounted, after, errors: errors.length }
  }, './index.js')
  expect(result).toEqual({
    mounted: { acks: [undefined], writes: 0, stored: '"saved"', dirty: false, guard: false },
    after: { acks: [undefined, '2'], writes: 0, stored: '"saved"', dirty: false },
    errors: 0,
  })
})

test('A08 · writeLock keeps acknowledgements honest across a busy lock and foreign storage', async ({
  page,
}) => {
  await routeBridge(page)
  await installLocks(page)
  const model = await page.evaluateHandle(async entry => {
    const { mountLocal }: typeof import('@sloy/ui') = await import(entry)
    const state = {
      model: 'one',
      version: '1',
      acks: [] as (string | undefined)[],
      stored: null as string | null,
      writes: 0,
    }
    const w = window as unknown as {
      __bridge: typeof state
      __bridgeReply: (event: { action?: { set?: [string, string] } }, ack: { snapshot?: string }) => unknown
    }
    w.__bridge = state
    w.__bridgeReply = (event, ack) => {
      state.acks.push(ack.snapshot)
      const set = event.action?.set
      if (set) {
        state.model = set[0]
        state.version = set[1]
      }
      const scene = { kind: 'page', title: '', body: { kind: 'text', text: state.model } }
      return ack.snapshot === state.version
        ? { scene, snapshotVersion: state.version }
        : { scene, snapshot: state.model, snapshotVersion: state.version }
    }
    const errors: Error[] = []
    let writes = 0
    const app = await mountLocal<string | { set: [string, string] }, string>(
      document.querySelector('main')!,
      'mock',
      'Start',
      {
        key: 'locked-ack',
        writeLock: true,
        storage: {
          getItem: () => state.stored,
          setItem: (_key, value) => {
            writes++
            state.writes = writes
            state.stored = value
          },
        },
        onStorageError: error => errors.push(error as Error),
      },
    )
    return { app, errors }
  }, './index.js')
  const state = () =>
    page.evaluate(() => {
      const s = (
        window as unknown as {
          __bridge: { acks: (string | undefined)[]; stored: string | null; writes: number }
        }
      ).__bridge
      return { acks: [...s.acks], stored: s.stored, writes: s.writes }
    })
  const guardAndDirty = () =>
    model.evaluate(({ app }) => {
      const event = new Event('beforeunload', { cancelable: true })
      dispatchEvent(event)
      return { dirty: app.dirty, guard: event.defaultPrevented }
    })
  const name = await page.evaluate(() => (window as unknown as LockWindow).__locks.requests[0].name)
  expect(await state()).toEqual({ acks: [undefined], stored: '"one"', writes: 1 })
  await page.evaluate(name => (window as unknown as LockWindow).__locks.hold(name), name)
  await model.evaluate(({ app }) => app.dispatch({ action: { set: ['two', '2'] } }))
  expect(await state()).toEqual({ acks: [undefined, '1'], stored: '"one"', writes: 1 })
  expect(await guardAndDirty()).toEqual({ dirty: true, guard: true })
  await model.evaluate(({ app }) => app.dispatch({ action: { set: ['two', '2'] } }))
  expect(await state()).toEqual({ acks: [undefined, '1', '1'], stored: '"one"', writes: 1 })
  const flushing = model.evaluate(({ app }) =>
    app.flush().then(
      () => 'ok',
      (error: Error) => error.name,
    ),
  )
  await page.evaluate(() => (window as unknown as LockWindow).__locks.release())
  expect(await flushing).toBe('ok')
  expect(await state()).toEqual({ acks: [undefined, '1', '1'], stored: '"two"', writes: 2 })
  expect(await guardAndDirty()).toEqual({ dirty: false, guard: false })
  await page.evaluate(() => {
    const s = (window as unknown as { __bridge: { stored: string | null } }).__bridge
    s.stored = '"foreign"'
  })
  await model.evaluate(({ app }) => app.dispatch({ action: { set: ['two', '3'] } }))
  await model.evaluate(({ app }) => app.flush())
  expect(await state()).toEqual({ acks: [undefined, '1', '1', '2'], stored: '"foreign"', writes: 2 })
  expect(await guardAndDirty()).toEqual({ dirty: false, guard: false })
  await model.evaluate(({ app }) => app.dispatch({ action: { set: ['two', '3'] } }))
  await model.evaluate(({ app }) => app.flush())
  expect(await state()).toEqual({
    acks: [undefined, '1', '1', '2', '2'],
    stored: '"foreign"',
    writes: 2,
  })
  expect(await model.evaluate(({ errors }) => errors.length)).toBe(0)
  await page.evaluate(() => {
    const s = (window as unknown as { __bridge: { stored: string | null } }).__bridge
    s.stored = '"two"'
  })
  await page.evaluate(name => (window as unknown as LockWindow).__locks.hold(name), name)
  await model.evaluate(({ app }) => app.dispatch({ action: { set: ['three', '4'] } }))
  expect(await guardAndDirty()).toEqual({ dirty: true, guard: true })
  expect((await state()).stored).toBe('"two"')
  await model.evaluate(({ app }) => app.dispatch({ action: { set: ['two', '2'] } }))
  expect(await guardAndDirty()).toEqual({ dirty: false, guard: false })
  await model.evaluate(({ app }) => app.flush())
  await page.evaluate(() => (window as unknown as LockWindow).__locks.release())
  await lockBarrier(page, name)
  expect(await state()).toEqual({
    acks: [undefined, '1', '1', '2', '2', '2', '2'],
    stored: '"two"',
    writes: 2,
  })
  await model.evaluate(({ app }) => app.dispatch({ action: { set: ['four', '5'] } }))
  await model.evaluate(({ app }) => app.flush())
  expect(await state()).toEqual({
    acks: [undefined, '1', '1', '2', '2', '2', '2', '2'],
    stored: '"four"',
    writes: 3,
  })
  await model.evaluate(({ app }) => app.dispatch({ action: { set: ['four', '5'] } }))
  await model.evaluate(({ app }) => app.flush())
  expect(await state()).toEqual({
    acks: [undefined, '1', '1', '2', '2', '2', '2', '2', '5'],
    stored: '"four"',
    writes: 3,
  })
  await model.evaluate(({ app }) => app.dispose())
})

test('A08 · writeLock discards a stale read failure after a newer edit supersedes it', async ({ page }) => {
  await routePacking(page)
  const result = await page.evaluate(async entry => {
    const { mountLocal }: typeof import('@sloy/ui') = await import(entry)
    let stored: string | null = null
    let writes = 0
    const errors: Error[] = []
    let inject = false
    let app: Awaited<ReturnType<typeof mountLocal<string | { Pack: number }, unknown>>>
    const storage = {
      getItem: () => {
        if (inject) {
          inject = false
          app.dispatch({ toggle: [{ Pack: 2 }, true] })
          throw new Error('stale read')
        }
        return stored
      },
      setItem: (_key: string, value: string) => {
        writes++
        stored = value
      },
    }
    app = await mountLocal<string | { Pack: number }>(
      document.querySelector('main')!,
      './packing.wasm',
      'Start',
      {
        key: 'locked-stale-failure',
        writeLock: true,
        storage,
        onStorageError: error => errors.push(error as Error),
      },
    )
    const baseline = stored
    inject = true
    app.dispatch({ toggle: [{ Pack: 0 }, true] })
    const flushed = await app.flush().then(
      () => 'ok',
      (error: Error) => error.message,
    )
    const event = new Event('beforeunload', { cancelable: true })
    dispatchEvent(event)
    const state = {
      flushed,
      baseline,
      stored,
      writes,
      dirty: app.dirty,
      guard: event.defaultPrevented,
      errors: errors.map(error => error.message),
    }
    app.dispose()
    return state
  }, './index.js')
  expect(result).toEqual({
    flushed: 'ok',
    baseline: expect.any(String),
    stored: expect.any(String),
    writes: 2,
    dirty: false,
    guard: false,
    errors: [],
  })
  expect(packed(result.stored)).toEqual([true, true, true])
})

test('A08 · writeLock refuses missing Web Locks while the default path stays synchronous', async ({
  page,
}) => {
  await routePacking(page)
  const result = await page.evaluate(async entry => {
    const { mountLocal }: typeof import('@sloy/ui') = await import(entry)
    const root = document.querySelector('main')!
    const locks = navigator.locks
    Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true })
    try {
      let reads = 0
      let writes = 0
      const refusal = await mountLocal<string>(root, './packing.wasm', 'Start', {
        key: 'no-locks-required',
        writeLock: true,
        storage: {
          getItem: () => {
            reads++
            return null
          },
          setItem: () => writes++,
        },
      }).then(
        () => 'mounted',
        (error: Error) => [error.name, error.message],
      )
      let stored: string | null = null
      let oldWrites = 0
      const app = await mountLocal<string | { Pack: number }>(root, './packing.wasm', 'Start', {
        key: 'no-locks-default',
        storage: {
          getItem: () => stored,
          setItem: (_key, value) => {
            oldWrites++
            stored = value
          },
        },
      })
      const atMount = oldWrites
      app.dispatch({ toggle: [{ Pack: 0 }, true] })
      const afterEdit = oldWrites
      const event = new Event('beforeunload', { cancelable: true })
      dispatchEvent(event)
      const sync = { dirty: app.dirty, guard: event.defaultPrevented, saved: stored !== null }
      await app.flush()
      app.dispose()
      return { refusal, reads, writes, atMount, afterEdit, sync }
    } finally {
      Object.defineProperty(navigator, 'locks', { value: locks, configurable: true })
    }
  }, './index.js')
  expect(result).toEqual({
    refusal: ['SloyLockError', 'Для writeLock нужны Web Locks: navigator.locks.request недоступен.'],
    reads: 0,
    writes: 0,
    atMount: 1,
    afterEdit: 2,
    sync: { dirty: false, guard: false, saved: true },
  })
})

test('A08 · writeLock dispose cancels a queued save and a late signal abort keeps future saves', async ({
  page,
}) => {
  const key = 'locked-dispose'
  await routePacking(page)
  await installLocks(page)
  await countWrites(page, key)
  const first = await page.evaluateHandle(
    async ([entry, key]) => {
      const { mountLocal }: typeof import('@sloy/ui') = await import(entry)
      const errors: Error[] = []
      const app = await mountLocal<string | { Pack: number }>(
        document.querySelector('main')!,
        './packing.wasm',
        'Start',
        { key, writeLock: true, onStorageError: error => errors.push(error as Error) },
      )
      return { app, errors }
    },
    ['./index.js', key] as const,
  )
  const name = await page.evaluate(() => (window as unknown as LockWindow).__locks.requests[0].name)
  await page.evaluate(name => (window as unknown as LockWindow).__locks.hold(name), name)
  await first.evaluate(({ app }) => app.dispatch({ toggle: [{ Pack: 0 }, true] }))
  expect(await first.evaluate(({ app }) => app.dirty)).toBe(true)
  const disposed = await first.evaluate(async ({ app, errors }) => {
    const flushing = app.flush().then(
      () => 'ok',
      (error: Error) => error.name,
    )
    app.dispose()
    const event = new Event('beforeunload', { cancelable: true })
    dispatchEvent(event)
    return {
      flush: await flushing,
      retry: await app.retry().then(
        () => 'ok',
        () => 'failed',
      ),
      dirty: app.dirty,
      guard: event.defaultPrevented,
      errors: errors.length,
    }
  })
  expect(disposed).toEqual({ flush: 'ok', retry: 'ok', dirty: false, guard: false, errors: 0 })
  await page.evaluate(() => (window as unknown as LockWindow).__locks.release())
  await lockBarrier(page, name)
  expect(await page.evaluate(() => (window as unknown as LockWindow).__writes)).toBe(1)
  expect(packed(await page.evaluate(key => localStorage.getItem(key), key))).toEqual([false, true, false])
  const late = await page.evaluate(async entry => {
    const { mountLocal }: typeof import('@sloy/ui') = await import(entry)
    const controller = new AbortController()
    const app = await mountLocal<string | { Pack: number }>(
      document.querySelector('main')!,
      './packing.wasm',
      'Start',
      { key: 'locked-late-abort', writeLock: true, signal: controller.signal },
    )
    controller.abort()
    app.dispatch({ toggle: [{ Pack: 1 }, false] })
    await app.flush()
    const event = new Event('beforeunload', { cancelable: true })
    dispatchEvent(event)
    const state = {
      dirty: app.dirty,
      guard: event.defaultPrevented,
      stored: localStorage.getItem('locked-late-abort'),
    }
    app.dispose()
    return state
  }, './index.js')
  expect(late.dirty).toBe(false)
  expect(late.guard).toBe(false)
  expect(packed(late.stored)).toEqual([false, false, false])
})

test('A08 · writeLock signal abort cancels a mount waiting for a held lock without writing', async ({
  page,
}) => {
  const key = 'locked-abort-mount'
  await routePacking(page)
  await installLocks(page)
  const seed = await openPacking(page, key, { writeLock: true })
  const name = await page.evaluate(() => (window as unknown as LockWindow).__locks.requests[0].name)
  await seed.evaluate(({ app }) => app.dispose())
  await page.evaluate(name => (window as unknown as LockWindow).__locks.hold(name), name)
  const beforeMountRequest = await page.evaluate(
    () => (window as unknown as LockWindow).__locks.requests.length,
  )
  const control = await page.evaluateHandle(
    async ([entry, key]) => {
      const { mountLocal }: typeof import('@sloy/ui') = await import(entry)
      const controller = new AbortController()
      const reason = new Error('stop waiting')
      const errors: Error[] = []
      let writes = 0
      const mounting = mountLocal<string | { Pack: number }>(
        document.querySelector('main')!,
        './packing.wasm',
        'Start',
        {
          key,
          writeLock: true,
          signal: controller.signal,
          storage: {
            getItem: () => null,
            setItem: () => {
              writes++
            },
          },
          onStorageError: error => errors.push(error as Error),
        },
      ).then(
        () => 'mounted',
        (error: Error) => error.message,
      )
      return { controller, reason, errors, mounting, writes: () => writes }
    },
    ['./index.js', key] as const,
  )
  await page.waitForFunction(
    length => (window as unknown as LockWindow).__locks.requests.length === length + 1,
    beforeMountRequest,
  )
  const aborted = await control.evaluate(async c => {
    c.controller.abort(c.reason)
    const mounting = await c.mounting
    const event = new Event('beforeunload', { cancelable: true })
    dispatchEvent(event)
    return {
      mounting,
      guard: event.defaultPrevented,
      errors: c.errors.length,
      writes: c.writes(),
    }
  })
  expect(aborted).toEqual({ mounting: 'stop waiting', guard: false, errors: 0, writes: 0 })
  await page.evaluate(() => (window as unknown as LockWindow).__locks.release())
  await lockBarrier(page, name)
  expect(await control.evaluate(c => c.writes())).toBe(0)
  await control.dispose()
})

const routeRecordWrites = (page: Page) =>
  page.route('**/runtime/retained.js', route =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `export async function sceneBridge() {
        return {clear(){},update(event){
          return {unchanged:true,changes:{writes:event.write ? [{put:event.write}] : undefined}}
        }}
      }`,
    }),
  )

test.describe('IndexedDB record storage', () => {
  test.use({ ...duo, reducedMotion: 'reduce' })

  test('a write warning survives time, more input and other toasts until a real retry saves everything', async ({
    page,
  }) => {
    await page.clock.install()
    await routeRecordWrites(page)
    const model = await page.evaluateHandle(async () => {
      const { toast } = await import('./' + 'surfaces.js')
      const { mountRecordHost } = await import('./' + 'record-host.js')
      const { storageNotice } = await import('./' + 'storage-notice.js')
      let retry = () => Promise.resolve()
      const notice = storageNotice(() => retry())
      const key = 'persistent-write-retry'
      let initial: { revision: number; rows: [string, string][] } = { revision: 0, rows: [] }
      const makeHost = () =>
        mountRecordHost(
          document.querySelector('main')!,
          'unused',
          { key, onStorageError: notice.report },
          () => ({
            initial: (data: { revision: number; rows: [string, string][] }) => {
              initial = { revision: data.revision, rows: [...data.rows] }
              return { start: true }
            },
          }),
          () => ({ update() {}, dispose() {} }),
        )
      let host = await makeHost()
      retry = () => host.retry()
      const put = IDBObjectStore.prototype.put
      let fail = true
      let foreign = 0
      const listener = () => foreign++
      window.addEventListener('beforeunload', listener)
      IDBObjectStore.prototype.put = function (
        this: IDBObjectStore,
        value: unknown,
        key?: IDBValidKey,
      ): IDBRequest<IDBValidKey> {
        if (fail && this.name === 'rows')
          throw new DOMException('private quota detail', 'QuotaExceededError')
        return put.call(this, value, key)
      }
      host.dispatch({ start: false, write: ['', 'draft', 'Первый ввод'] })
      const failed = await host.flush().then(
        () => false,
        () => true,
      )
      host.dispatch({ start: false, write: ['', 'later', 'Ввод после ошибки'] })
      const guard = () => {
        const event = new Event('beforeunload', { cancelable: true })
        window.dispatchEvent(event)
        return { prevented: event.defaultPrevented, foreign }
      }
      return {
        failed,
        guard,
        failAgain: () => host.retry().catch(() => {}),
        allow: () => {
          fail = false
        },
        other: () => toast('Постороннее уведомление', undefined, 1200),
        async restart() {
          await host.dispose()
          host = await makeHost()
          return initial
        },
        async dispose() {
          IDBObjectStore.prototype.put = put
          await host.dispose().catch(() => {})
          notice.dispose()
          window.removeEventListener('beforeunload', listener)
        },
      }
    })
    expect(await model.evaluate(m => m.failed)).toBe(true)
    const warning = page
      .getByRole('status')
      .filter({ hasText: 'Не удалось сохранить данные на устройстве.' })
    const retry = action(warning, 'Повторить')
    await expect(warning).toBeVisible()
    await expect(warning).not.toContainText('private quota detail')
    expect(await model.evaluate(m => m.guard().prevented)).toBe(true)
    await page.clock.fastForward(10000)
    await expect(retry).toBeVisible()
    await retry.focus()
    await model.evaluate(m => m.failAgain())
    await expect(warning).toBeVisible()
    await expect(retry).toBeFocused()
    await model.evaluate(m => m.other())
    await expect(warning).toBeHidden()
    await expect(page.getByRole('status')).toHaveText('Постороннее уведомление')
    await page.clock.fastForward(1201)
    await expect(warning).toBeVisible()
    await expect(retry).toBeFocused()
    await model.evaluate(m => m.allow())
    await retry.click()
    await expect(page.getByRole('status')).toHaveText('Сохранено')
    await expect(warning).toHaveCount(0)
    expect(await model.evaluate(m => m.guard())).toEqual({ prevented: false, foreign: 2 })
    expect(await model.evaluate(m => m.restart())).toEqual({
      revision: 1,
      rows: [
        ['draft', 'Первый ввод'],
        ['later', 'Ввод после ошибки'],
      ],
    })
    await model.evaluate(m => m.dispose())
    await expect(page.locator('.sl-toast')).toHaveCount(0)
    expect(await model.evaluate(m => m.guard())).toEqual({ prevented: false, foreign: 2 })
    await model.dispose()
  })

  test('a revision conflict keeps local input, offers no doomed retry and never overwrites the other client', async ({
    page,
  }) => {
    await routeRecordWrites(page)
    const model = await page.evaluateHandle(async () => {
      const { openRecordStore } = await import('./' + 'record-db.js')
      const { mountRecordHost } = await import('./' + 'record-host.js')
      const { storageNotice } = await import('./' + 'storage-notice.js')
      type Report = (reason: unknown, operation: 'write' | 'load' | 'search') => void
      const key = 'persistent-write-conflict'
      const makeHost = (onStorageError: Report) =>
        mountRecordHost(
          document.querySelector('main')!,
          'unused',
          { key, onStorageError },
          () => ({ initial: () => ({ start: true }) }),
          () => ({ update() {}, dispose() {} }),
        )
      const winner = await makeHost(() => {})
      winner.dispatch({ start: false, write: ['', 'shared', 'Исходная версия'] })
      await winner.flush()
      let retry = () => Promise.resolve()
      const notice = storageNotice(() => retry())
      const stale = await makeHost(notice.report)
      retry = () => stale.retry()
      winner.dispatch({ start: false, write: ['', 'shared', 'Изменение из другого окна'] })
      await winner.flush()
      const put = IDBObjectStore.prototype.put
      let rowPuts = 0
      IDBObjectStore.prototype.put = function (
        this: IDBObjectStore,
        value: unknown,
        key?: IDBValidKey,
      ): IDBRequest<IDBValidKey> {
        if (this.name === 'rows') rowPuts++
        return put.call(this, value, key)
      }
      stale.dispatch({ start: false, write: ['', 'shared', 'Мой несохранённый ввод'] })
      await stale.flush().catch(() => {})
      stale.dispatch({ start: false, write: ['', 'draft', 'Черновик остаётся в памяти'] })
      const guard = () => {
        const event = new Event('beforeunload', { cancelable: true })
        window.dispatchEvent(event)
        return event.defaultPrevented
      }
      return {
        guard,
        async externalRetry() {
          const before = rowPuts
          const error = await stale.retry().then(
            () => undefined,
            (reason: unknown) => (reason as Error).name,
          )
          return { error, writes: rowPuts - before }
        },
        async snapshot() {
          const reader = await openRecordStore(key)
          const initial = reader.initial
          await reader.close()
          return initial
        },
        narrow() {
          document.documentElement.style.fontSize = '32px'
          const tabs = document.createElement('div')
          tabs.className = 'sl-tabs'
          tabs.dataset.dock = 'bottom'
          tabs.style.cssText =
            '--sl-top:0px;--sl-height:600px;--sl-width:320px;--sl-bottom:0px;--sl-tab-inset:120px'
          const panel = document.createElement('div')
          panel.className = 'sl-tab-panel'
          const bar = document.createElement('div')
          bar.className = 'sl-tab-bar'
          tabs.append(panel, bar)
          document.querySelector('main')!.append(tabs)
        },
        async dispose() {
          await stale.dispose().catch(() => {})
          notice.dispose()
          IDBObjectStore.prototype.put = put
          await winner.dispose()
        },
      }
    })
    const warning = page.getByRole('status')
    await expect(warning).toHaveText(
      'Данные изменены в другом окне. Скопируйте свои изменения и откройте приложение заново.',
    )
    await expect(action(warning, 'Повторить')).toHaveCount(0)
    expect(await model.evaluate(m => m.guard())).toBe(true)
    expect(await model.evaluate(m => m.externalRetry())).toEqual({ error: 'SloyConflictError', writes: 0 })
    expect(await model.evaluate(m => m.snapshot())).toEqual({
      revision: 2,
      rows: [['shared', 'Изменение из другого окна']],
    })
    await page.setViewportSize({ width: 320, height: 600 })
    await model.evaluate(m => m.narrow())
    const message = warning.locator('span')
    await expect(message).toHaveAttribute('tabindex', '0')
    expect(
      await message.evaluate(
        el => el.scrollHeight > el.clientHeight && getComputedStyle(el).overflowY === 'auto',
      ),
    ).toBe(true)
    await message.focus()
    await expect(message).toBeFocused()
    await expect(warning).toBeInViewport({ ratio: 1 })
    await model.evaluate(m => m.dispose())
    await expect(page.locator('.sl-toast')).toHaveCount(0)
    expect(await model.evaluate(m => m.guard())).toBe(false)
    await model.dispose()
  })

  test('dispose stays final when a pending retry fails during database close', async ({ page }) => {
    await routeRecordWrites(page)
    const result = await page.evaluate(async () => {
      const { mountRecordHost } = await import('./' + 'record-host.js')
      const errors: string[] = []
      const host = await mountRecordHost(
        document.querySelector('main'),
        'unused',
        { key: 'dispose-pending-write', onStorageError: (error: DOMException) => errors.push(error.name) },
        () => ({ initial: () => ({ start: true }) }),
        () => ({ update() {}, dispose() {} }),
      )
      const put = IDBObjectStore.prototype.put
      IDBObjectStore.prototype.put = function (
        this: IDBObjectStore,
        value: unknown,
        key?: IDBValidKey,
      ): IDBRequest<IDBValidKey> {
        if (this.name === 'rows') throw new DOMException('late quota failure', 'QuotaExceededError')
        return put.call(this, value, key)
      }
      const guard = () => {
        const event = new Event('beforeunload', { cancelable: true })
        window.dispatchEvent(event)
        return event.defaultPrevented
      }
      try {
        host.dispatch({ start: false, write: ['', 'first', 'Ошибка'] })
        await host.flush().catch(() => {})
        const active = guard()
        const retrying = host.retry().then(
          () => undefined,
          (error: DOMException) => error.name,
        )
        const closing = host.dispose().then(
          () => undefined,
          (error: DOMException) => error.name,
        )
        const [retried, closed] = await Promise.all([retrying, closing])
        return { active, retried, closed, errors, disposed: guard() }
      } finally {
        IDBObjectStore.prototype.put = put
      }
    })
    expect(result).toEqual({
      active: true,
      retried: 'QuotaExceededError',
      closed: 'QuotaExceededError',
      errors: ['QuotaExceededError', 'QuotaExceededError'],
      disposed: false,
    })
  })

  test('startWeb custom mount confirms only the current successful storage retry', async ({ page }) => {
    await page.clock.install()
    const model = await page.evaluateHandle(async path => {
      const { startWeb }: typeof import('@sloy/ui/host') = await import(path)
      let report: ((error: unknown) => void) | undefined
      let finishRetry: (() => void) | undefined
      let retries = 0
      let empty = false
      let finishMount: (() => void) | undefined
      const mounted = new Promise<void>(resolve => {
        finishMount = resolve
      })
      const customRetry = () => {
        retries++
        return new Promise<void>(resolve => {
          finishRetry = resolve
        })
      }
      const app = startWeb(
        async (_root, _source, _initial, options) => {
          report = options.onStorageError
          options.onStorageError?.(new Error('early quota'))
          await mounted
          return {
            dispatch() {},
            refresh() {},
            dispose() {},
            get retry() {
              return empty ? undefined : customRetry
            },
          }
        },
        {
          root: document.querySelector('main')!,
          source: '',
          initial: 'Start',
          key: 'custom-mount-retry',
        },
      )
      return {
        release: () => finishMount?.(),
        ready: () => app.ready,
        retries: () => retries,
        fail: () => report?.(new Error('quota')),
        empty: (value: boolean) => {
          empty = value
        },
        finish() {
          const finish = finishRetry
          finishRetry = undefined
          finish?.()
        },
        dispose: () => app.dispose(),
      }
    }, './host.js')
    const warning = page
      .getByRole('status')
      .filter({ hasText: 'Не удалось сохранить данные на устройстве.' })
    const retry = action(warning, 'Повторить')
    const saved = page.getByText('Сохранено', { exact: true })
    await expect(warning).toBeVisible()
    await expect(retry).toHaveCount(0)
    await model.evaluate(async m => {
      m.release()
      await m.ready()
    })
    await expect(retry).toBeVisible()
    await retry.click()
    await model.evaluate(m => m.finish())
    await expect(saved).toBeVisible()
    await expect(warning).toHaveCount(0)
    expect(await model.evaluate(m => m.retries())).toBe(1)
    await page.clock.fastForward(3401)

    await model.evaluate(m => m.fail())
    await retry.click()
    await model.evaluate(m => m.fail())
    await model.evaluate(m => m.finish())
    await expect(warning).toBeVisible()
    await expect(saved).toHaveCount(0)
    expect(await model.evaluate(m => m.retries())).toBe(2)
    await retry.click()
    await model.evaluate(m => m.finish())
    await expect(saved).toBeVisible()
    expect(await model.evaluate(m => m.retries())).toBe(3)
    await page.clock.fastForward(3401)

    await model.evaluate(m => {
      m.empty(true)
      m.fail()
    })
    await expect(warning).toBeVisible()
    await expect(retry).toHaveCount(0)
    await expect(saved).toHaveCount(0)
    expect(await model.evaluate(m => m.retries())).toBe(3)

    await model.evaluate(m => {
      m.empty(false)
      m.fail()
    })
    await expect(retry).toBeVisible()
    await retry.click()
    await model.evaluate(m => m.finish())
    await expect(saved).toBeVisible()
    expect(await model.evaluate(m => m.retries())).toBe(4)
    await page.clock.fastForward(3401)

    await model.evaluate(m => m.fail())
    await retry.click()
    await model.evaluate(async m => {
      const disposing = m.dispose()
      m.finish()
      await disposing
    })
    await expect(page.locator('.sl-toast')).toHaveCount(0)
    await expect(saved).toHaveCount(0)
    expect(await model.evaluate(m => m.retries())).toBe(5)
    await model.dispose()
  })
})

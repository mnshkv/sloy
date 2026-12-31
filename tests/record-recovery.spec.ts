import { test, expect, duo, openRuntime } from './ui-fixtures'
import type { Page } from '@playwright/test'
type UI = typeof import('@sloy/ui')

test.use({ ...duo, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)

const recoveryMessage =
  'Не удалось автоматически восстановить изменения после перезагрузки. Открыта последняя сохранённая версия.'

test('a late recovery cannot replay or delete a newer marker in the same session slot', async ({
  page,
}: {
  page: Page
}) => {
  const result = await page.evaluate(async entry => {
    const ui: UI = await import(entry)
    const key = 'recover-race',
      slot = 'sloy.reload.' + key
    const oldRaw = JSON.stringify({
      writer: 'old',
      revision: 0,
      current: [{ put: ['', 'old', 'stale'] }],
      queued: [],
    })
    const newRaw = JSON.stringify({
      writer: 'fresh',
      revision: 0,
      current: [{ put: ['', 'new', 'current'] }],
      queued: [{ put: ['', 'tail', 'queued'] }],
    })
    sessionStorage.setItem(slot, oldRaw)
    const originalGet = IDBObjectStore.prototype.get
    let release = () => {}
    const gate = new Promise<void>(resolve => {
      release = resolve
    })
    let mark = () => {}
    const started = new Promise<void>(resolve => {
      mark = resolve
    })
    let delayed = false
    IDBObjectStore.prototype.get = function (this: IDBObjectStore, query: IDBValidKey | IDBKeyRange) {
      const request = originalGet.call(this, query)
      if (!delayed && this.name === 'meta' && query === 'revision') {
        delayed = true
        mark()
        let handler: (() => void) | undefined
        return new Proxy(request, {
          set(target, prop, value) {
            if (prop === 'onsuccess') {
              handler = value as () => void
              target.onsuccess = () => {
                void gate.then(() => handler?.call(target))
              }
              return true
            }
            return Reflect.set(target, prop, value)
          },
          get(target, prop) {
            const value = Reflect.get(target, prop, target)
            return typeof value === 'function' ? value.bind(target) : value
          },
        })
      }
      return request
    }
    try {
      const opening = ui.openRecordStore<string>(key, undefined, { recoverOnReload: true })
      await started
      sessionStorage.setItem(slot, newRaw)
      release()
      const store = await opening
      const first = store.initial
      await store.close()
      const untouched = sessionStorage.getItem(slot) === newRaw
      const next = await ui.openRecordStore<string>(key, undefined, { recoverOnReload: true })
      const second = next.initial
      await next.close()
      return { first, second, untouched, left: sessionStorage.getItem(slot) }
    } finally {
      IDBObjectStore.prototype.get = originalGet
    }
  }, './index.js')
  expect(result).toEqual({
    first: { revision: 0, rows: [] },
    second: {
      revision: 1,
      rows: [
        ['new', 'current'],
        ['tail', 'queued'],
      ],
    },
    untouched: true,
    left: null,
  })
})

test('an ambiguous reload keeps the original handoff for explicit recovery and opens the newest state', async ({
  page,
}: {
  page: Page
}) => {
  const result = await page.evaluate(async entry => {
    const ui: UI = await import(entry)
    const key = 'recover-conflict',
      slot = 'sloy.reload.' + key
    const seed = await ui.openRecordStore<string>(key)
    seed.enqueue([{ put: ['', 'base', 'original'] }])
    await seed.flush()
    await seed.close()
    const other = await ui.openRecordStore<string>(key)
    other.enqueue([{ put: ['', 'other', 'foreign'] }])
    await other.flush()
    await other.close()
    const raw = JSON.stringify({
      writer: 'old-page',
      revision: 1,
      current: [{ put: ['', 'mine', 'pending'] }],
      queued: [{ put: ['', 'later', 'queued'] }],
    })
    sessionStorage.setItem(slot, raw)
    const errors: unknown[] = []
    const store = await ui.openRecordStore<string>(key, error => errors.push(error), {
      recoverOnReload: true,
    })
    const initial = store.initial
    const slotRemoved = sessionStorage.getItem(slot) === null
    const stored = JSON.parse(sessionStorage.getItem('sloy.unconfirmed.' + key)!)
    const storedKeys = Object.keys(stored).sort()
    const saved = ui.unconfirmedRecords<string>(key)
    store.enqueue([{ put: ['', 'new', 'after'] }])
    await store.flush()
    const rows = await store.load('')
    await store.close()
    const discarded = ui.discardUnconfirmedRecords(key, saved!.token)
    const gone = ui.unconfirmedRecords(key) === undefined
    const again = await ui.openRecordStore<string>(key)
    const final = again.initial
    await again.close()
    return {
      initial,
      slotRemoved,
      saved: saved && {
        revision: saved.revision,
        writer: saved.writer,
        current: saved.current,
        queued: saved.queued,
        hasToken: typeof saved.token === 'string' && saved.token.length > 0,
        hasText: 'text' in saved,
      },
      storedKeys,
      rows,
      discarded,
      gone,
      final,
      errors: errors.map(error => {
        const value = error as Error
        return [value.name, value.message, 'payload' in value, 'key' in value]
      }),
      leaks: errors.some(error => {
        const message = String((error as Error).message)
        return message.includes('pending') || message.includes('queued') || message.includes(key)
      }),
    }
  }, './index.js')
  expect(result.initial).toEqual({
    revision: 2,
    rows: [
      ['base', 'original'],
      ['other', 'foreign'],
    ],
  })
  expect(result.slotRemoved).toBe(true)
  expect(result.saved).toEqual({
    revision: 1,
    writer: 'old-page',
    current: [{ put: ['', 'mine', 'pending'] }],
    queued: [{ put: ['', 'later', 'queued'] }],
    hasToken: true,
    hasText: false,
  })
  expect(result.storedKeys).toEqual(['current', 'queued', 'revision', 'token', 'writer'])
  expect(result.rows).toEqual([
    ['base', 'original'],
    ['new', 'after'],
    ['other', 'foreign'],
  ])
  expect(result.discarded).toBe(true)
  expect(result.gone).toBe(true)
  expect(result.final).toEqual({ revision: 3, rows: result.rows })
  expect(result.errors).toEqual([['SloyRecoveryConflictError', recoveryMessage, false, false]])
  expect(result.leaks).toBe(false)
})

test('only the retained copy identified by token is discarded and reads stay within the key', async ({
  page,
}: {
  page: Page
}) => {
  const result = await page.evaluate(async entry => {
    const ui: UI = await import(entry)
    const key = 'recover-discard',
      otherKey = 'recover-discard-other'
    for (const [name, value] of [
      [key, 'one'],
      [otherKey, 'other'],
    ]) {
      const seed = await ui.openRecordStore<string>(name)
      seed.enqueue([{ put: ['', 'base', value] }])
      await seed.flush()
      await seed.close()
    }
    const marker = (value: string) =>
      JSON.stringify({
        writer: 'old',
        revision: 0,
        current: [{ put: ['', 'mine', value] }],
        queued: [],
      })
    sessionStorage.setItem('sloy.reload.' + key, marker('first'))
    sessionStorage.setItem('sloy.reload.' + otherKey, marker('other'))
    const first = await ui.openRecordStore<string>(key, undefined, { recoverOnReload: true })
    await first.close()
    const other = await ui.openRecordStore<string>(otherKey, undefined, { recoverOnReload: true })
    await other.close()
    const older = ui.unconfirmedRecords<string>(key)!
    const otherCopy = ui.unconfirmedRecords<string>(otherKey)!
    const repeatErrors: unknown[] = []
    const repeated = await ui.openRecordStore<string>(key, error => repeatErrors.push(error), {
      recoverOnReload: true,
    })
    await repeated.close()
    const repeatedCopy = ui.unconfirmedRecords<string>(key)!
    sessionStorage.setItem('sloy.reload.' + key, marker('second'))
    const second = await ui.openRecordStore<string>(key, undefined, { recoverOnReload: true })
    await second.close()
    const newer = ui.unconfirmedRecords<string>(key)!
    const staleDiscard = ui.discardUnconfirmedRecords(key, older.token)
    const olderStillThere = ui.unconfirmedRecords(key)?.token === newer.token
    const wrongKeyDiscard = ui.discardUnconfirmedRecords(otherKey, older.token)
    const otherStillThere = ui.unconfirmedRecords(otherKey)?.token === otherCopy.token
    const wrongDiscard = ui.discardUnconfirmedRecords(key, 'wrong-token')
    const currentDiscard = ui.discardUnconfirmedRecords(key, newer.token)
    const gone = ui.unconfirmedRecords(key) === undefined
    const otherAfter = ui.unconfirmedRecords(otherKey)?.token === otherCopy.token
    return {
      olderQueued: JSON.stringify(older.current),
      newerQueued: JSON.stringify(newer.current),
      otherQueued: JSON.stringify(otherCopy.current),
      sameCopy: repeatedCopy.token === older.token,
      repeatErrors: repeatErrors.length,
      staleDiscard,
      olderStillThere,
      wrongKeyDiscard,
      otherStillThere,
      wrongDiscard,
      currentDiscard,
      gone,
      otherAfter,
    }
  }, './index.js')
  expect(result.olderQueued).toContain('first')
  expect(result.newerQueued).toContain('second')
  expect(result.otherQueued).toContain('other')
  expect(result.sameCopy).toBe(true)
  expect(result.repeatErrors).toBe(0)
  expect(result.staleDiscard).toBe(false)
  expect(result.olderStillThere).toBe(true)
  expect(result.wrongKeyDiscard).toBe(false)
  expect(result.otherStillThere).toBe(true)
  expect(result.wrongDiscard).toBe(false)
  expect(result.currentDiscard).toBe(true)
  expect(result.gone).toBe(true)
  expect(result.otherAfter).toBe(true)
})

test('own completed handoffs clear without conflicts and uncertain file batches stay recoverable', async ({
  page,
}: {
  page: Page
}) => {
  const result = await page.evaluate(async entry => {
    const ui: UI = await import(entry)
    const open = (key: string, errors?: unknown[]) =>
      ui.openRecordStore<string>(key, errors ? error => errors.push(error) : undefined, {
        recoverOnReload: true,
      })
    const captureWriter = async (key: string, writes: [string, string][]) => {
      const store = await open(key)
      store.enqueue(writes.map(([name, value]) => ({ put: ['', name, value] as [string, string, string] })))
      window.dispatchEvent(new PageTransitionEvent('pagehide'))
      const saved = JSON.parse(sessionStorage.getItem('sloy.reload.' + key)!)
      return { store, writer: saved.writer as string }
    }

    const sameErrors: unknown[] = []
    const sameKey = 'recover-null-same'
    sessionStorage.setItem(
      'sloy.reload.' + sameKey,
      JSON.stringify({
        writer: 'w',
        revision: 0,
        current: null,
        queued: [{ put: ['', 'tail', 'queued'] }],
      }),
    )
    const same = await open(sameKey, sameErrors)
    const sameInitial = same.initial
    const sameSaved = ui.unconfirmedRecords(sameKey)
    await same.close()

    const confirmedKey = 'recover-files-r1'
    const confirmed = await captureWriter(confirmedKey, [['a', 'file']])
    await confirmed.store.close()
    sessionStorage.setItem(
      'sloy.reload.' + confirmedKey,
      JSON.stringify({
        writer: confirmed.writer,
        revision: 0,
        current: null,
        queued: [{ put: ['', 'tail', 'later'] }],
      }),
    )
    const confirmedErrors: unknown[] = []
    const resumed = await open(confirmedKey, confirmedErrors)
    const resumedInitial = resumed.initial
    const confirmedSlot = sessionStorage.getItem('sloy.reload.' + confirmedKey)
    await resumed.close()

    const completedKey = 'recover-queued-r1'
    const completed = await captureWriter(completedKey, [['a', 'first']])
    await completed.store.flush()
    await completed.store.close()
    const completedErrors: unknown[] = []
    const clean = await open(completedKey, completedErrors)
    const cleanInitial = clean.initial
    const completedSlot = sessionStorage.getItem('sloy.reload.' + completedKey)
    await clean.close()

    const bothKey = 'recover-current-queued-r2'
    const both = await captureWriter(bothKey, [['a', 'first']])
    await both.store.flush()
    both.store.enqueue([{ put: ['', 'b', 'second'] }])
    await both.store.flush()
    await both.store.close()
    sessionStorage.setItem(
      'sloy.reload.' + bothKey,
      JSON.stringify({
        writer: both.writer,
        revision: 0,
        current: [{ put: ['', 'c', 'current'] }],
        queued: [{ put: ['', 'd', 'queued'] }],
      }),
    )
    const bothErrors: unknown[] = []
    const bothStore = await open(bothKey, bothErrors)
    const bothInitial = bothStore.initial
    const bothSlot = sessionStorage.getItem('sloy.reload.' + bothKey)
    await bothStore.close()

    const tailKey = 'recover-queued-after-current'
    const tail = await captureWriter(tailKey, [['a', 'first']])
    await tail.store.flush()
    await tail.store.close()
    sessionStorage.setItem(
      'sloy.reload.' + tailKey,
      JSON.stringify({
        writer: tail.writer,
        revision: 0,
        current: [{ put: ['', 'c', 'current'] }],
        queued: [{ put: ['', 't', 'tail'] }],
      }),
    )
    const tailErrors: unknown[] = []
    const tailStore = await open(tailKey, tailErrors)
    const tailInitial = tailStore.initial
    await tailStore.close()

    const oldKey = 'recover-old-marker'
    sessionStorage.setItem(
      'sloy.reload.' + oldKey,
      JSON.stringify({
        writer: 'older-client',
        revision: 0,
        queued: [{ put: ['', 'legacy', 'value'] }],
      }),
    )
    const oldErrors: unknown[] = []
    const oldStore = await open(oldKey, oldErrors)
    const oldInitial = oldStore.initial
    await oldStore.close()

    return {
      sameInitial,
      sameSaved: sameSaved && {
        revision: sameSaved.revision,
        writer: sameSaved.writer,
        current: sameSaved.current,
        queued: sameSaved.queued,
        hasToken: typeof sameSaved.token === 'string' && sameSaved.token.length > 0,
      },
      sameErrors: sameErrors.map(error => (error as Error).name),
      sameSlot: sessionStorage.getItem('sloy.reload.' + sameKey),
      resumedInitial,
      confirmedErrors: confirmedErrors.length,
      confirmedSlot,
      cleanInitial,
      completedErrors: completedErrors.length,
      completedSlot,
      bothInitial,
      bothErrors: bothErrors.length,
      bothSlot,
      tailInitial,
      tailErrors: tailErrors.length,
      oldInitial,
      oldErrors: oldErrors.length,
    }
  }, './index.js')
  expect(result.sameInitial).toEqual({ revision: 0, rows: [] })
  expect(result.sameSaved).toEqual({
    revision: 0,
    writer: 'w',
    current: null,
    queued: [{ put: ['', 'tail', 'queued'] }],
    hasToken: true,
  })
  expect(result.sameErrors).toEqual(['SloyRecoveryConflictError'])
  expect(result.sameSlot).toBeNull()
  expect(result.resumedInitial).toEqual({
    revision: 2,
    rows: [
      ['a', 'file'],
      ['tail', 'later'],
    ],
  })
  expect(result.confirmedErrors).toBe(0)
  expect(result.confirmedSlot).toBeNull()
  expect(result.cleanInitial).toEqual({ revision: 1, rows: [['a', 'first']] })
  expect(result.completedErrors).toBe(0)
  expect(result.completedSlot).toBeNull()
  expect(result.bothInitial).toEqual({
    revision: 2,
    rows: [
      ['a', 'first'],
      ['b', 'second'],
    ],
  })
  expect(result.bothErrors).toBe(0)
  expect(result.bothSlot).toBeNull()
  expect(result.tailInitial).toEqual({
    revision: 2,
    rows: [
      ['a', 'first'],
      ['t', 'tail'],
    ],
  })
  expect(result.tailErrors).toBe(0)
  expect(result.oldInitial).toEqual({ revision: 1, rows: [['legacy', 'value']] })
  expect(result.oldErrors).toBe(0)
})

test('recovery tolerates sessionStorage access failures without blocking startup or writes', async ({
  page,
}: {
  page: Page
}) => {
  const result = await page.evaluate(async entry => {
    const ui: UI = await import(entry)
    const key = 'recover-storage-read',
      ambiguousKey = 'recover-storage-write'
    const slot = 'sloy.reload.' + key,
      ambiguousSlot = 'sloy.reload.' + ambiguousKey
    for (const [name, value] of [
      [key, 'saved-read'],
      [ambiguousKey, 'saved-write'],
    ]) {
      const seed = await ui.openRecordStore<string>(name)
      seed.enqueue([{ put: ['', 'saved', value] }])
      await seed.flush()
      await seed.close()
    }
    const raw = JSON.stringify({
      writer: 'old',
      revision: 0,
      current: [{ put: ['', 'mine', 'pending'] }],
      queued: [],
    })
    sessionStorage.setItem(slot, raw)
    sessionStorage.setItem(ambiguousSlot, raw)
    const originalGetItem = Storage.prototype.getItem
    const originalSetItem = Storage.prototype.setItem
    let readStore: { initial: unknown; rows: unknown; errors: string[]; closed: boolean } | undefined
    try {
      Storage.prototype.getItem = function (this: Storage, name: string) {
        if (this === sessionStorage && name === slot) throw new DOMException('denied', 'SecurityError')
        return originalGetItem.call(this, name)
      }
      const errors: unknown[] = []
      const store = await ui.openRecordStore<string>(key, error => errors.push(error), {
        recoverOnReload: true,
      })
      const initial = store.initial
      store.enqueue([{ put: ['', 'new', 'works'] }])
      await store.flush()
      readStore = {
        initial,
        rows: await store.load(''),
        errors: errors.map(error => (error as Error).name),
        closed: false,
      }
      await store.close()
      readStore.closed = true
    } finally {
      Storage.prototype.getItem = originalGetItem
    }
    const markerAfterReadDenied = sessionStorage.getItem(slot) === raw
    let writeStore:
      | {
          initial: unknown
          rows: unknown
          errors: string[]
          helper: boolean
          discard: boolean
          markerAfterHandoff: boolean
        }
      | undefined
    try {
      Storage.prototype.setItem = function (this: Storage, name: string, value: string) {
        if (this === sessionStorage && name.startsWith('sloy.unconfirmed.'))
          throw new DOMException('quota', 'QuotaExceededError')
        return originalSetItem.call(this, name, value)
      }
      const errors: unknown[] = []
      const store = await ui.openRecordStore<string>(ambiguousKey, error => errors.push(error), {
        recoverOnReload: true,
      })
      const initial = store.initial
      const helper = ui.unconfirmedRecords(ambiguousKey) === undefined
      const discard = ui.discardUnconfirmedRecords(ambiguousKey, 'token') === false
      store.enqueue([{ put: ['', 'new', 'works'] }])
      window.dispatchEvent(new PageTransitionEvent('pagehide'))
      const markerAfterHandoff = sessionStorage.getItem(ambiguousSlot) === raw
      await store.flush()
      writeStore = {
        initial,
        rows: await store.load(''),
        errors: errors.map(error => (error as Error).name),
        helper,
        discard,
        markerAfterHandoff,
      }
      await store.close()
    } finally {
      Storage.prototype.setItem = originalSetItem
    }
    const markerKept = sessionStorage.getItem(ambiguousSlot) === raw
    return { readStore, markerAfterReadDenied, writeStore, markerKept }
  }, './index.js')
  expect(result.readStore).toEqual({
    initial: { revision: 1, rows: [['saved', 'saved-read']] },
    rows: [
      ['new', 'works'],
      ['saved', 'saved-read'],
    ],
    errors: [],
    closed: true,
  })
  expect(result.markerAfterReadDenied).toBe(true)
  expect(result.writeStore).toEqual({
    initial: { revision: 1, rows: [['saved', 'saved-write']] },
    rows: [
      ['new', 'works'],
      ['saved', 'saved-write'],
    ],
    errors: ['SloyRecoveryConflictError', 'SloyRecoveryConflictError'],
    helper: true,
    discard: true,
    markerAfterHandoff: true,
  })
  expect(result.markerKept).toBe(true)
})

test('invalid operations inside a reload marker are not executed and stay for manual inspection', async ({
  page,
}: {
  page: Page
}) => {
  const result = await page.evaluate(async entry => {
    const ui: UI = await import(entry)
    const key = 'recover-invalid-ops',
      slot = 'sloy.reload.' + key
    const seed = await ui.openRecordStore<string>(key)
    seed.enqueue([{ put: ['', 'keep', 'original'] }, { put: ['', 'victim', 'safe'] }])
    await seed.flush()
    await seed.close()
    const raw = JSON.stringify({
      writer: 'invalid',
      revision: 1,
      current: [
        { remove: ['', 'victim'] },
        { remove: ['', 'victim', 'extra'] },
        { put: ['', 'keep', 'changed'] },
      ],
      queued: [{ clear: 1 }],
    })
    sessionStorage.setItem(slot, raw)
    const errors: unknown[] = []
    const store = await ui.openRecordStore<string>(key, error => errors.push(error), {
      recoverOnReload: true,
    })
    const initial = store.initial
    const savedAfterOpen = ui.unconfirmedRecords(key) === undefined
    const slotAfterOpen = sessionStorage.getItem(slot) === raw
    store.enqueue([{ put: ['', 'added', 'yes'] }])
    window.dispatchEvent(new PageTransitionEvent('pagehide'))
    const slotAfterHandoff = sessionStorage.getItem(slot) === raw
    await store.flush()
    const rows = await store.load('')
    await store.close()
    const againErrors: unknown[] = []
    const again = await ui.openRecordStore<string>(key, error => againErrors.push(error), {
      recoverOnReload: true,
    })
    const againInitial = again.initial
    await again.close()
    sessionStorage.removeItem(slot)
    return {
      initial,
      savedAfterOpen,
      slotAfterOpen,
      slotAfterHandoff,
      rows,
      againInitial,
      errors: errors.map(error => {
        const value = error as Error
        return [value.name, value.message, 'payload' in value, 'key' in value]
      }),
      againErrors: againErrors.map(error => (error as Error).name),
      leaks: errors.some(error => {
        const message = String((error as Error).message)
        return message.includes('victim') || message.includes('changed') || message.includes(key)
      }),
    }
  }, './index.js')
  expect(result.initial).toEqual({
    revision: 1,
    rows: [
      ['keep', 'original'],
      ['victim', 'safe'],
    ],
  })
  expect(result.savedAfterOpen).toBe(true)
  expect(result.slotAfterOpen).toBe(true)
  expect(result.slotAfterHandoff).toBe(true)
  expect(result.rows).toEqual([
    ['added', 'yes'],
    ['keep', 'original'],
    ['victim', 'safe'],
  ])
  expect(result.againInitial).toEqual({ revision: 2, rows: result.rows })
  expect(result.errors).toEqual([
    ['SloyRecoveryConflictError', recoveryMessage, false, false],
    ['SloyRecoveryConflictError', recoveryMessage, false, false],
  ])
  expect(result.againErrors).toEqual(['SloyRecoveryConflictError'])
  expect(result.leaks).toBe(false)
})

test('reload recovery rejects empty writers and invalid revisions before executing operations', async ({
  page,
}: {
  page: Page
}) => {
  const result = await page.evaluate(async entry => {
    const ui: UI = await import(entry)
    const cases = [
      ['empty-writer', '', 0],
      ['negative-revision', 'w', -1],
      ['fractional-revision', 'w', 1.5],
      ['unsafe-revision', 'w', Number.MAX_SAFE_INTEGER + 1],
      ['string-revision', 'w', '1'],
    ] as const
    const outcomes: unknown[] = []
    for (const [name, writer, revision] of cases) {
      const key = 'recover-invalid-' + name,
        slot = 'sloy.reload.' + key
      const seed = await ui.openRecordStore<string>(key)
      seed.enqueue([{ put: ['', 'victim', 'safe'] }])
      await seed.flush()
      await seed.close()
      const raw = JSON.stringify({
        writer,
        revision,
        current: [{ remove: ['', 'victim'] }],
        queued: [],
      })
      sessionStorage.setItem(slot, raw)
      const errors: unknown[] = []
      const store = await ui.openRecordStore<string>(key, error => errors.push(error), {
        recoverOnReload: true,
      })
      const initial = store.initial
      const slotKept = sessionStorage.getItem(slot) === raw
      await store.close()
      sessionStorage.removeItem(slot)
      outcomes.push({
        initial,
        slotKept,
        errors: errors.map(error => (error as Error).name),
      })
    }
    return outcomes
  }, './index.js')
  expect(result).toEqual(
    Array.from({ length: 5 }, () => ({
      initial: { revision: 1, rows: [['victim', 'safe']] },
      slotKept: true,
      errors: ['SloyRecoveryConflictError'],
    })),
  )
})

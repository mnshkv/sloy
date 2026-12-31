import type { Page } from '@playwright/test'
import { expect, openRuntime, phone, test } from './ui-fixtures'

test.use({ ...phone, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)

test('a Wasm reaction after typing sends one row and leaves the adjacent menu and draft untouched', async ({
  page,
}) => {
  await page.route('**/conversation.wasm', route =>
    route.fulfill({ path: 'examples/conversation/dist/app.wasm', contentType: 'application/wasm' }),
  )
  const session = await page.evaluateHandle(async entry => {
    const { mountApplication, compileModule }: typeof import('@sloy/ui') = await import(entry)
    const module = await compileModule('./conversation.wasm')
    // Read the real Rust reply before the bridge expands its references.
    const instantiate = WebAssembly.instantiate
    const frames: { full: boolean; regions?: string[]; rows?: string[] }[] = []
    WebAssembly.instantiate = (async (source: WebAssembly.Module, imports: WebAssembly.Imports) => {
      const { exports } = await instantiate(source, imports)
      const send = exports.send_retained as () => number
      const length = exports.output_len as () => number
      const memory = exports.memory as WebAssembly.Memory
      return {
        exports: {
          ...exports,
          send_retained() {
            const ptr = send()
            const raw = JSON.parse(new TextDecoder().decode(new Uint8Array(memory.buffer, ptr, length())))
            const frame = raw.ok
            if (frame?.root) {
              type Row = { key: string; body: { body?: unknown } }
              type Region = { name: string; body?: { body?: { children?: Row[] } } }
              const regions: Region[] | undefined = frame.regions
              const group =
                frame.scene?.content?.detail?.body?.body ?? regions?.find(r => r.name === '@/6:studio')
              const rows: Row[] | undefined = group?.body?.body?.children
              frames.push({
                full: !!frame.scene,
                regions: regions?.map(r => r.name),
                rows: rows?.filter(r => r.body.body).map(r => r.key),
              })
            }
            return ptr
          },
        },
      }
    }) as unknown as typeof instantiate
    try {
      const app = await mountApplication(document.querySelector('main')!, module, 'Start', {
        key: 'test:reactive-chat',
      })
      return { app, frames }
    } finally {
      WebAssembly.instantiate = instantiate
    }
  }, './index.js')
  try {
    const draft = page.getByRole('textbox', { name: 'Сообщение' })
    await expect(page.locator('.sl-actions[data-key="10000"]')).toBeInViewport()
    await session.evaluate(({ frames }) => {
      frames.length = 0
    })
    await draft.fill('Сохранить выделение')
    const initial = await session.evaluate(({ frames }) => frames)
    expect(initial.some(frame => frame.full)).toBe(false)
    expect(
      initial.flatMap(frame => frame.regions ?? []).filter(name => name.includes(':preview-')),
    ).toEqual(['@/14:preview-studio'])
    const result = await session.evaluate(({ app, frames }) => {
      const input = document.querySelector<HTMLTextAreaElement>('textarea')!
      input.setSelectionRange(2, 7)
      const neighbor = document.querySelector('.sl-actions[data-key="9999"]')!
      const observer = new MutationObserver(() => {})
      observer.observe(neighbor, { subtree: true, childList: true, characterData: true, attributes: true })
      frames.length = 0
      app.dispatch({ input: ['Draft', input.value] })
      input.setRangeText('!', input.value.length, input.value.length, 'preserve')
      input.dispatchEvent(new Event('input', { bubbles: true }))
      app.dispatch({ action: { React: [10000, 'Heart'] } })
      app.dispatch({ action: { Bookmark: 9998 } })
      app.dispatch({ action: { Bookmark: 10000 } })
      app.dispatch({ action: { Bookmark: 9998 } })
      const mutations = observer.takeRecords().map(m => m.attributeName ?? m.type)
      observer.disconnect()
      return {
        frames: [...frames],
        mutations,
        connected: neighbor.isConnected,
        focus: document.activeElement === input,
        selection: [input.selectionStart, input.selectionEnd],
      }
    })
    expect(result).toEqual({
      frames: [
        { full: false, regions: [] },
        { full: false, regions: ['@/15:composer-studio'] },
        { full: false, regions: ['@/6:studio'], rows: ['10000'] },
        { full: true, rows: ['9998'] },
        { full: false, regions: ['@/6:studio'], rows: ['10000'] },
        { full: false, regions: ['@/6:studio'], rows: ['9998'] },
      ],
      mutations: [],
      connected: true,
      focus: true,
      selection: [2, 7],
    })
    await expect(draft).toHaveValue('Сохранить выделение!')
    await expect(page.getByRole('button', { name: 'Нравится', exact: true })).toBeVisible()
    await expect(page.getByRole('tab', { name: /Есть сохранённые записи/ })).toHaveCount(1)
    const last = await session.evaluate(({ app, frames }) => {
      frames.length = 0
      app.dispatch({ action: { Bookmark: 10000 } })
      return [...frames]
    })
    expect(last).toEqual([{ full: true, rows: ['10000'] }])
    await expect(page.getByRole('tab', { name: /Есть сохранённые записи/ })).toHaveCount(0)
  } finally {
    await session.evaluate(s => s.app.dispose())
    await session.dispose()
  }
})

test('nested row deltas preserve only acknowledged siblings and recover after a failed apply', async ({
  page,
}) => {
  // Supply wire frames directly so a rejected DOM update and a malformed
  // producer can be tested independently of the Rust serializer.
  await page.route('**/runtime/bridge.js', route =>
    route.fulfill({
      contentType: 'text/javascript',
      body: 'export const openBridge = () => ({retained:true, send:(event,ack) => event(ack.views)})',
    }),
  )
  const trace = await page.evaluate(async entry => {
    const { sceneBridge } = await import(entry)
    const bridge = await sceneBridge('mock')
    const retained = (name: string, version: string, body?: unknown) => ({
      kind: 'retained',
      name,
      version,
      body,
    })
    const frame = (version: string, body?: unknown) => ({
      kind: 'page',
      title: '',
      body: retained('group', version, body),
    })
    const text = (text: string) => ({ kind: 'text', text })
    const column = (...children: unknown[]) => ({ kind: 'column', children })
    const delta = (...changes: [number, unknown][]) => ({ kind: 'rowChanges', changes })
    type Output = { body: { children: { text: string }[] } }
    type Revisions = Record<string, string>
    const step = (wire: unknown, reject = false) => {
      let before: string[] = []
      let after: string[] = []
      let error = ''
      try {
        bridge.update(
          (views: Revisions) => {
            before = Object.keys(views)
              .sort()
              .map(k => k + '=' + views[k])
            // The real bridge decodes fresh JSON on every send, including retries.
            return JSON.parse(JSON.stringify(wire))
          },
          (scene: Output) => {
            if (reject) throw new Error('apply failed')
            after = scene.body.children.map(node => node.text)
          },
        )
      } catch (e) {
        error = String(e)
      }
      return { before, after, error }
    }
    const initial = frame(
      '1',
      column(
        retained('__proto__', 'a', retained('leaf/:🌲', 'p', text('A'))),
        retained('constructor', 'b', text('B')),
      ),
    )
    const change = frame('2', delta([1, retained('constructor', 'c', text('C'))]))
    const next = frame('3', delta([0, retained('new', 'd', text('D'))]))
    return [
      step(initial),
      step(frame('1')),
      step(change, true),
      step(frame('1')),
      step(change),
      step(frame('2')),
      step(frame('3', delta([1, retained('leaf/:🌲', 'p')]))),
      step(frame('3', delta([0, text('bad')], [0, text('other')]))),
      step(next),
      step(frame('3')),
      step(frame('4', column(retained('missing', '1')))),
      step(frame('3')),
      step(frame('5', column(retained('group', '5')))),
      step(frame('3')),
    ]
  }, './retained.js')
  const initial = ['__proto__=a', 'constructor=b', 'group=1', 'leaf/:🌲=p']
  const changed = ['__proto__=a', 'constructor=c', 'group=2', 'leaf/:🌲=p']
  const next = ['constructor=c', 'group=3', 'new=d']
  expect(trace[0]).toEqual({ before: [], after: ['A', 'B'], error: '' })
  expect(trace[1]).toEqual({ before: initial, after: ['A', 'B'], error: '' })
  expect(trace[2].error).toContain('apply failed')
  expect(trace[3]).toEqual(trace[1])
  expect(trace[4]).toEqual({ before: initial, after: ['A', 'C'], error: '' })
  expect(trace[5]).toEqual({ before: changed, after: ['A', 'C'], error: '' })
  expect(trace[6].error).toContain('Duplicate retained view')
  expect(trace[7].error).toContain('Invalid retained row')
  expect(trace[8]).toEqual({ before: changed, after: ['D', 'C'], error: '' })
  expect(trace[9]).toEqual({ before: next, after: ['D', 'C'], error: '' })
  expect(trace[10].error).toContain('Missing retained view')
  expect(trace[11]).toEqual(trace[9])
  expect(trace[12].error).toContain('Duplicate retained view')
  expect(trace[13]).toEqual(trace[9])
})

test('an empty region patch undoes native edits without disturbing the other field', async ({ page }) => {
  await page.route('**/runtime/bridge.js', route =>
    route.fulfill({
      contentType: 'text/javascript',
      body: 'export const connect=()=>{throw Error("unexpected connect")}, openBridge=()=>({retained:true,send:(reply,ack)=>reply(ack)})',
    }),
  )
  const result = await page.evaluate(async entry => {
    const { sceneBridge } = await import(entry)
    const { createScene } = await import('./' + 'scene.js')
    const bridge = await sceneBridge('mock', true)
    const root = document.querySelector('main')!
    const events: unknown[] = []
    const host = createScene(root, (msg: unknown) => {
      events.push(msg)
      bridge.update((ack: { root: string }) => ({ root: ack.root, regions: [] }), host.update)
    })
    const marker = (name: string, body: unknown) => ({ kind: 'retained', name, version: '1', body })
    const scene = {
      kind: 'page',
      title: 'Form',
      body: marker('container', {
        kind: 'column',
        children: [
          marker('name', { kind: 'field', label: 'Name', value: 'Anna', on: 'name' }),
          marker('check', { kind: 'toggle', label: 'OK', checked: false, on: 'check' }),
          marker('other', { kind: 'field', label: 'Other', value: 'Still', on: 'other' }),
        ],
      }),
    }
    try {
      bridge.update(() => ({ root: '10', scene }), host.update)
      const [name, check, other] = root.querySelectorAll('input')
      other.focus()
      other.setSelectionRange(1, 4)
      name.value = 'Rejected'
      name.dispatchEvent(new Event('input', { bubbles: true }))
      check.click()
      return {
        events,
        value: name.value,
        checked: check.checked,
        focused: document.activeElement === other,
        selection: [other.selectionStart, other.selectionEnd],
      }
    } finally {
      host.dispose()
      bridge.clear()
    }
  }, './retained.js')
  expect(result).toEqual({
    events: [{ input: ['name', 'Rejected'] }, { toggle: ['check', true] }],
    value: 'Anna',
    checked: false,
    focused: true,
    selection: [1, 4],
  })
})

const routeRetainedBridge = (page: Page) =>
  page.route('**/runtime/bridge.js', route =>
    route.fulfill({
      contentType: 'text/javascript',
      body: 'export const connect=()=>{throw Error("unexpected connect")}, openBridge=()=>({retained:true,send:(event,ack)=>event.action(ack)})',
    }),
  )

test('scene and local hosts acknowledge regions separately from snapshot writes', async ({ page }) => {
  await routeRetainedBridge(page)
  const result = await page.evaluate(async entry => {
    const { mountScene, mountLocal }: typeof import('@sloy/ui') = await import(entry)
    const root = document.querySelector('main')!
    type Ack = { root: string; views: Record<string, string>; snapshot?: string }
    type Reply = (ack: Ack) => unknown
    const acks: unknown[] = []
    const part = (version: string, text: string) => ({
      kind: 'retained',
      name: 'draft',
      version,
      body: { kind: 'text', text },
    })
    const start = (ack: Ack) => {
      acks.push([ack.root, ack.views.draft, ack.snapshot])
      return { root: 'a', scene: { kind: 'page', title: '', body: part('1', 'One') } }
    }
    const patch = (ack: Ack) => {
      acks.push([ack.root, ack.views.draft, ack.snapshot])
      return { root: 'b', regions: [part('2', 'Two')] }
    }
    const first = await mountScene<Reply>(root, 'mock', start)
    first.dispatch({ action: patch })
    const text = root.querySelector('.sl-page')!.textContent
    first.dispose()

    let stored: string | null = null
    let attempts = 0
    const local = await mountLocal<Reply, number>(
      root,
      'mock',
      ack => ({ ...start(ack), snapshotVersion: 'x', snapshot: 1 }),
      {
        key: 'test',
        storage: {
          getItem: () => stored,
          setItem: (_key, value) => {
            if (++attempts === 2) throw Error('quota')
            stored = value
          },
        },
        onStorageError: () => {},
      },
    )
    const mounted = stored
    local.dispatch({ action: ack => ({ ...patch(ack), snapshotVersion: 'y', snapshot: 2 }) })
    const dirty = local.dirty
    const rejected = stored
    for (let i = 0; i < 2; i++) {
      local.dispatch({
        action: ack => {
          acks.push([ack.root, ack.views.draft, ack.snapshot])
          return { unchanged: true, snapshotVersion: 'y', ...(i ? {} : { snapshot: 2 }) }
        },
      })
    }
    const after = local.dirty
    const committed = stored
    const saved = root.querySelector('.sl-page')!.textContent
    local.dispose()
    return { acks, text, saved, stored: [mounted, rejected, committed], dirty, after, attempts }
  }, './scene.js')
  expect(result.acks).toEqual([
    ['', undefined, undefined],
    ['a', '1', undefined],
    ['', undefined, undefined],
    ['a', '1', 'x'],
    ['b', '2', 'x'],
    ['b', '2', 'y'],
  ])
  expect(result).toMatchObject({
    stored: ['1', '1', '2'],
    dirty: true,
    after: false,
    attempts: 3,
  })
  expect(result.text).toContain('Two')
  expect(result.saved).toContain('Two')
})

test('a retained model returning to its acknowledged snapshot clears dirty and beforeunload', async ({
  page,
}) => {
  await routeRetainedBridge(page)
  const result = await page.evaluate(async entry => {
    const { mountLocal }: typeof import('@sloy/ui') = await import(entry)
    const guarded = () => {
      const event = new Event('beforeunload', { cancelable: true })
      dispatchEvent(event)
      return event.defaultPrevented
    }
    type Ack = { snapshot?: string }
    type Reply = (ack: Ack) => unknown
    let stored: string | null = null
    let attempts = 0
    let fail = false
    const acks: unknown[] = []
    const errors: string[] = []
    const app = await mountLocal<Reply, number>(
      document.querySelector('main')!,
      'mock',
      (ack: Ack) => {
        acks.push(ack.snapshot)
        return {
          root: 'a',
          scene: { kind: 'page', title: '', body: { kind: 'text', text: 'One' } },
          snapshot: 1,
          snapshotVersion: 'x',
        }
      },
      {
        key: 'return',
        storage: {
          getItem: () => stored,
          setItem: (_key, value) => {
            attempts++
            if (fail) throw Error('quota')
            stored = value
          },
        },
        onStorageError: error => errors.push(error instanceof Error ? error.message : String(error)),
      },
    )
    const mounted = stored
    fail = true
    app.dispatch({
      action: (ack: Ack) => {
        acks.push(ack.snapshot)
        return { unchanged: true, snapshot: 2, snapshotVersion: 'y' }
      },
    })
    const failed = { stored, dirty: app.dirty, guard: guarded(), attempts, errors: [...errors] }
    app.dispatch({
      action: (ack: Ack) => {
        acks.push(ack.snapshot)
        return { unchanged: true, snapshotVersion: 'x' }
      },
    })
    const returned = {
      stored,
      dirty: app.dirty,
      guard: guarded(),
      attempts,
      flush: await app.flush().then(
        () => 'ok',
        () => 'failed',
      ),
    }
    app.dispose()
    return { mounted, acks, failed, returned, afterDispose: guarded() }
  }, './scene.js')
  expect(result).toEqual({
    mounted: '1',
    acks: [undefined, 'x', 'x'],
    failed: { stored: '1', dirty: true, guard: true, attempts: 2, errors: ['quota'] },
    returned: { stored: '1', dirty: false, guard: false, attempts: 2, flush: 'ok' },
    afterDispose: false,
  })
})

test('editing across an emoji boundary never sends an older Wasm draft', async ({ page }) => {
  await page.route('**/conversation.wasm', route =>
    route.fulfill({ path: 'examples/conversation/dist/app.wasm', contentType: 'application/wasm' }),
  )
  const session = await page.evaluateHandle(async entry => {
    const { mountApplication }: typeof import('@sloy/ui') = await import(entry)
    return mountApplication(document.querySelector('main')!, './conversation.wasm', 'Start', {
      key: 'test:unicode-draft',
    })
  }, './index.js')
  try {
    const draft = page.getByRole('textbox', { name: 'Сообщение' })
    const send = page.getByRole('button', { name: 'Отправить', exact: true })
    await draft.fill('A🌱B')
    await draft.evaluate(el => (el as HTMLTextAreaElement).setSelectionRange(2, 3))
    await draft.press('Backspace')
    // WebKit can leave a single UTF-16 unit. Chromium removes the pair.
    await send.click()
    await expect(page.locator('.sl-actions[data-key="10001"]')).toContainText(/A\uFFFD?B/)
    await expect(draft).toHaveValue('')

    // Exercise both orphan halves even on engines that round DOM selections.
    await session.evaluate(app => app.dispatch({ input: ['Draft', 'а\udc00\ud83cб 🌱 \\ud800 \\\ud800'] }))
    const text = 'а��б 🌱 \\ud800 \\�'
    await expect(draft).toHaveValue(text)
    await send.click()
    await expect(page.locator('.sl-actions[data-key="10002"]')).toContainText(text)
    await expect(draft).toHaveValue('')
  } finally {
    await session.evaluate(app => app.dispose())
    await session.dispose()
  }
})

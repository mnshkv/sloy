import { test, expect, openRuntime } from './ui-fixtures'

test.beforeEach(openRuntime)

test('PWA · a failed launch releases its session and keeps diagnostics off the retry screen', async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const entry = './index.js'
    const { launchApp }: typeof import('@sloy/ui') = await import(entry)
    const root = document.querySelector('main')!
    Object.defineProperty(navigator, 'standalone', { value: true })
    const cause = new Error('Private draft at ./app.wasm?key=sensitive')
    let reported: unknown
    const failed = await launchApp(
      async () => {
        throw cause
      },
      {
        root,
        key: 'demo',
        onStartError: error => {
          reported = error
        },
      },
    )
    const result = {
      failed: failed === undefined,
      same: reported === cause,
      text: root.innerText,
      retry: root.querySelector('button')?.textContent,
    }
    const second = await launchApp(async () => ({ dispose() {} }), { root, key: 'demo' })
    await second!.dispose()
    return result
  })
  expect(result.failed).toBe(true)
  expect(result.same).toBe(true)
  expect(result.text).toContain('Не удалось открыть приложение')
  expect(result.text).not.toMatch(/Private|sensitive|app\.wasm/)
  expect(result.retry).toBe('Повторить')
})

test('web · one owner until late mount cleanup, failed start can be retried', async ({ page }) => {
  const result = await page.evaluate(async path => {
    const { startWeb }: typeof import('@sloy/ui/host') = await import(path)
    const root = document.querySelector('main')!
    const start = { root, source: 'unused', initial: 'Start', key: 'v1' }
    const calls: string[] = []
    let release!: () => void
    const late = new Promise<void>(resolve => {
      release = resolve
    })
    const mount = async () => ({
      refresh() {},
      dispatch() {},
      dispose() {
        calls.push('dispose')
      },
    })
    let nested: Promise<void> | undefined
    const owner = startWeb(async (_r, _s, _i, { signal }) => {
      signal.addEventListener('abort', () => {
        nested = owner.dispose()
      })
      calls.push('start')
      await late
      if (signal?.aborted) calls.push('abort')
      return mount()
    }, start)
    const canceled = owner.ready.catch(e => e.name)
    await Promise.resolve()
    const before = [owner.state, owner.handleBack()]
    const disposed = owner.dispose()
    const same = owner.dispose() === disposed && nested === disposed
    const busy = startWeb(mount, start)
    const blocked = await busy.ready.catch(e => e.code)
    const reason = await canceled
    release()
    await disposed
    const failed = startWeb(async () => {
      throw new Error('bad module')
    }, start)
    await failed.ready.catch(() => {})
    const next = startWeb(mount, start)
    await next.ready
    return [
      before,
      same,
      reason,
      owner.state,
      blocked,
      failed.state,
      next.handleBack(),
      await next.close(),
      calls,
    ]
  }, './host.js')
  expect(result).toEqual([
    ['starting', 'blocked'],
    true,
    'AbortError',
    'disposed',
    'already_active',
    'failed',
    'unhandled',
    'closed',
    ['start', 'abort', 'dispose', 'dispose'],
  ])
})

test('web · navigation, suspension, denied close and a new scene while saving', async ({ page }) => {
  const result = await page.evaluate(async path => {
    const { startWeb }: typeof import('@sloy/ui/host') = await import(path)
    const root = document.querySelector('main')!
    let detail = true,
      deny = true,
      fail = false,
      push = false
    const log: string[] = []
    const session = startWeb(
      async () => ({
        get canGoBack() {
          return detail
        },
        handleBack() {
          detail = false
          return 'handled' as const
        },
        dispatch() {},
        refresh() {
          log.push('refresh')
        },
        setSuspended(value: boolean) {
          log.push('' + value)
        },
        async flush() {
          log.push('flush')
          if (push) detail = true
          if (fail) throw new Error('quota')
        },
        async retry() {
          fail = false
          log.push('retry')
        },
        dispose() {
          log.push('dispose')
        },
      }),
      { root, source: '', initial: 'Start', key: 'test', beforeClose: async () => !deny },
    )
    await session.ready
    const first = [session.canGoBack, await session.close(), session.handleBack(), await session.close()]
    await session.suspend()
    await session.suspend()
    const paused = [session.handleBack(), session.state, root.inert]
    await session.resume()
    await session.resume()
    deny = false
    push = true
    const closing = session.close()
    const race = [session.close() === closing, session.handleBack(), await closing, session.handleBack()]
    push = false
    fail = true
    const error = [await session.close().catch(e => e.message), session.state, root.inert]
    await session.retry()
    return { first, paused, race, error, closed: await session.close(), log }
  }, './host.js')
  expect(result).toEqual({
    first: [true, 'blocked', 'handled', 'blocked'],
    paused: ['blocked', 'suspended', true],
    race: [true, 'blocked', 'blocked', 'handled'],
    error: ['quota', 'active', false],
    closed: 'closed',
    log: ['true', 'flush', 'false', 'refresh', 'flush', 'flush', 'retry', 'flush', 'dispose'],
  })
})

test('web · no subscriptions, toast or document changes after repeated launchApp and startWeb', async ({
  page,
}) => {
  const metrics = await page.evaluate(
    async ([entry, host]) => {
      const { launchApp }: typeof import('@sloy/ui') = await import(entry)
      const { startWeb }: typeof import('@sloy/ui/host') = await import(host)
      const meta = document.createElement('meta')
      meta.name = 'theme-color'
      meta.content = '#123456'
      document.head.append(meta)
      document.documentElement.dataset.theme = 'custom'
      const root = document.querySelector('main')!
      const query = matchMedia('(prefers-color-scheme: dark)')
      const native = window.matchMedia
      window.matchMedia = s => (s === query.media ? query : native(s))
      const style = window.getComputedStyle
      let reads = 0
      window.getComputedStyle = (el, ...rest) => {
        if (el === meta) reads++
        return style(el, ...rest)
      }
      const mount = async () => ({ dispatch() {}, refresh() {}, dispose() {} })
      const opts = { root, source: '', initial: 'Start', key: 'demo' }
      for (let i = 0; i < 20; i++) {
        const app = await launchApp(mount, { ...opts, development: true })
        await app!.dispose()
        const session = startWeb(mount, opts)
        await session.ready
        await session.dispose()
      }
      reads = 0
      query.dispatchEvent(new Event('change'))
      return [
        reads,
        document.documentElement.dataset.theme,
        meta.content,
        document.querySelectorAll('dialog,.sl-toast').length,
      ]
    },
    ['./index.js', './host.js'],
  )
  expect(metrics).toEqual([0, 'custom', '#123456', 0])
})

test('v1 · context before storage, route before ready, replay, late replies and one exit', async ({
  page,
}) => {
  const result = await page.evaluate(async path => {
    const { startEmbedded }: typeof import('@sloy/ui/host') = await import(path)
    const root = document.querySelector('main')!
    const calls: string[] = [],
      wire: string[] = []
    let receive!: (json: string) => void
    let sid = '',
      detail = false
    let unlock!: () => void
    const stored = new Promise<void>(resolve => {
      unlock = resolve
    })
    const post = (type: string, fields: object = {}) =>
      receive(JSON.stringify({ v: 1, sid, type, ...fields }))
    const init = {
      appId: 'agenda',
      scope: 'account_A',
      appearance: 'dark',
      route: { name: 'item', id: '42' },
    }
    const api = startEmbedded<string>(
      async (_root, _source, _initial, { key, onNavigationChange, externalBack }) => {
        calls.push('read ' + key + ' ' + externalBack)
        return {
          get canGoBack() {
            return detail
          },
          dispatch({ action }) {
            calls.push(action)
            detail = true
            onNavigationChange()
          },
          handleBack() {
            calls.push('back')
            if (!detail) return 'unhandled'
            detail = false
            onNavigationChange()
            return 'handled'
          },
          refresh() {},
          flush() {
            calls.push('flush')
            return stored
          },
          dispose() {
            calls.push('dispose')
          },
        }
      },
      {
        root,
        source: '',
        initial: 'Start',
        key: 'v1',
        mapRoute: r => (r.name === 'item' ? 'show' + r.id : undefined),
        transport: {
          subscribe(fn) {
            receive = fn
            calls.push('subscribe')
            return () => {
              calls.push('detach')
            }
          },
          send(json) {
            const m = JSON.parse(json)
            if (m.type === 'hello') sid = m.sid
            wire.push(
              [m.type, m.id, m.code ?? m.value ?? m.canGoBack].filter(x => x !== undefined).join(' '),
            )
            if (m.value === 'closed') calls.push('closed')
          },
        },
      },
    )
    post('init', { ...init, v: 2 })
    post('init', { ...init, sid: 'stale' })
    post('init', { ...init, scope: 'unsafe/scope' })
    post('init', { ...init, route: { name: 'url', id: 'https://bad' } })
    post('init', { ...init, credentials: 'forbidden' })
    receive('⭐'.repeat(3000))
    post('back', { id: 1 })
    const before = calls.slice()
    post('init', init)
    post('init', init)
    await api.ready
    const dark = document.documentElement.dataset.theme
    post('setAppearance', { id: 1, appearance: 'light' })
    const light = document.documentElement.dataset.theme
    post('back', { id: 2 })
    post('back', { id: 2 })
    post('close', { id: 2 })
    post('back', { id: 1 })
    post('back', { id: 3, sid: sid + '.old' })
    post('back', { id: 3 })
    post('close', { id: 4 })
    post('close', { id: 4 })
    post('resume', { id: 5 })
    await Promise.resolve()
    const state = api.state
    unlock()
    await new Promise(r => setTimeout(r, 0))
    post('back', { id: 6 })
    return { wire, calls, before, state, dark, light }
  }, './host.js')
  expect(result.before).toEqual(['subscribe'])
  expect([result.dark, result.light, result.state]).toEqual(['dark', 'light', 'closing'])
  expect(result.calls).toEqual([
    'subscribe',
    'read ["sloy",1,"agenda","account_A","v1"] true',
    'show42',
    'back',
    'back',
    'flush',
    'dispose',
    'closed',
    'detach',
  ])
  expect(result.wire).toEqual([
    'hello',
    'error unsupported_version',
    ...Array(4).fill('error invalid_message'),
    'error 1 busy',
    'error stale_command',
    'ready true',
    'result 1 ok',
    'navigation false',
    'result 2 handled',
    'result 2 handled',
    'error 2 stale_command',
    'error 1 stale_command',
    'result 3 unhandled',
    'error 5 busy',
    'result 4 closed',
  ])
})

test('v1 · timeout, wrong frame and aborted handshake never acquire storage', async ({ page }) => {
  await page.clock.install()
  const check = await page.evaluateHandle(async path => {
    const { startEmbedded, HOST_INIT_TIMEOUT }: typeof import('@sloy/ui/host') = await import(path)
    const calls: string[] = []
    const start = () =>
      startEmbedded(
        async () => {
          calls.push('read')
          throw new Error('unexpected mount')
        },
        {
          root: document.querySelector('main')!,
          source: '',
          initial: 0,
          key: 'k',
          transport: {
            send(json) {
              const m = JSON.parse(json)
              calls.push(m.code ?? m.type)
            },
            subscribe() {
              return () => {
                calls.push('detach')
              }
            },
          },
        },
      )
    const a = start()
    const timeout = a.ready.catch(e => e.code)
    return { calls, start, timeout, limit: HOST_INIT_TIMEOUT }
  }, './host.js')
  await page.clock.fastForward((await check.evaluate(x => x.limit)) + 1)
  expect(
    await check.evaluate(async x => {
      const timeout = await x.timeout
      const other = x.start()
      const aborted = other.ready.catch(e => e.name)
      await other.dispose()
      return [timeout, await aborted, x.calls]
    }),
  ).toEqual(['host_timeout', 'AbortError', ['hello', 'host_timeout', 'detach', 'hello', 'detach']])
  await page.evaluate(() => {
    const f = document.createElement('iframe')
    f.src = './'
    document.body.append(f)
  })
  const child = page.frameLocator('iframe')
  await expect(child.locator('main')).toBeAttached()
  const frame = page.frames()[1]
  expect(
    await frame.evaluate(async path => {
      const { startEmbedded }: typeof import('@sloy/ui/host') = await import(path)
      const bad = () => {
        throw new Error('unexpected access')
      }
      const api = startEmbedded(bad, {
        root: document.querySelector('main')!,
        source: '',
        initial: 0,
        key: 'k',
        transport: { send: bad, subscribe: bad },
      })
      return api.ready.catch(e => e.code)
    }, './host.js'),
  ).toBe('invalid_message')
})

test('v1 · actual Android and WebKit transport callbacks are scoped to one document session', async ({
  page,
}) => {
  const result = await page.evaluate(async path => {
    const { startEmbedded, webViewTransport }: typeof import('@sloy/ui/host') = await import(path)
    const log: string[] = []
    const w = window as Window & {
      sloyReceive?: (json: string) => void
      sloyHost?: { onmessage?: (event: MessageEvent) => void; postMessage: (json: string) => void }
      webkit?: unknown
    }
    const run = async () => {
      const launch = () =>
        startEmbedded(async () => ({ dispatch() {}, refresh() {}, dispose() {} }), {
          root: document.querySelector('main')!,
          source: '',
          initial: 0,
          key: 'k',
          transport: webViewTransport(),
        })
      const api = launch()
      await api.ready
      const done = api.dispose()
      await Promise.resolve()
      // No second owner may replace an onmessage handler which has yet to be
      // removed. Faster cleanup may also have released both resources by now.
      if (w.sloyHost?.onmessage || w.sloyReceive) {
        const next = launch()
        const code = await next.ready.then(
          () => 'active',
          err => err.code,
        )
        if (code !== 'already_active') log.push(code)
        await next.dispose()
      }
      await done
    }
    const reply = (json: string) => {
      const { sid, type } = JSON.parse(json)
      log.push(type)
      if (type !== 'hello') return
      const data = JSON.stringify({
        v: 1,
        sid,
        type: 'init',
        appearance: 'system',
        appId: 'agenda',
        scope: 'guest',
      })
      if (w.sloyHost) w.sloyHost.onmessage!(new MessageEvent('message', { data }))
      else w.sloyReceive!(data)
    }
    w.sloyHost = { postMessage: reply }
    await run()
    if (w.sloyHost.onmessage) log.push('leak')
    delete w.sloyHost
    Object.defineProperty(w, 'webkit', {
      configurable: true,
      value: { messageHandlers: { sloyHost: { postMessage: async (json: string) => reply(json) } } },
    })
    await run()
    if (w.sloyReceive) log.push('leak')
    return log
  }, './host.js')
  expect(result).toEqual(['hello', 'ready', 'hello', 'ready'])
})

test('A08 · reverting an unsaved local edit cancels its retry, including after a second failure', async ({
  page,
}) => {
  await page.route('**/packing.wasm', route =>
    route.fulfill({ path: 'examples/packing/dist/packing.wasm' }),
  )
  const result = await page.evaluate(async entry => {
    const { mountLocal }: typeof import('@sloy/ui') = await import(entry)
    let stored: string | null = null,
      fail = false,
      writes = 0,
      errors = 0
    const app = await mountLocal<string | { Pack: number }>(
      document.querySelector('main')!,
      './packing.wasm',
      'Start',
      {
        key: 'packing',
        storage: {
          getItem: () => stored,
          setItem: (_k, v) => {
            writes++
            if (fail) throw new Error('quota')
            stored = v
          },
        },
        onStorageError: () => errors++,
      },
    )
    const mark = (x: boolean) => app.dispatch({ toggle: [{ Pack: 0 }, x] })
    const before = stored
    fail = true
    mark(true)
    const statuses = [await app.flush().catch(e => e.message), await app.retry().catch(e => e.message)]
    mark(false)
    await app.flush()
    fail = false
    await app.retry()
    const reverted = [stored === before, writes, errors]
    fail = true
    mark(true)
    fail = false
    await app.retry()
    await app.flush()
    app.dispose()
    return { statuses, reverted, restored: stored !== before, writes, errors }
  }, './index.js')
  expect(result).toEqual({
    statuses: ['quota', 'quota'],
    reverted: [true, 3, 2],
    restored: true,
    writes: 5,
    errors: 3,
  })
})

test('A04 · actual failed module, scene, editor, database and aborted fetch release the next owner', async ({
  page,
}) => {
  await page.route('**/tabs.wasm', route => route.fulfill({ path: 'examples/tabs/dist/app.wasm' }))
  await page.route('**/sessions.json', route =>
    route.fulfill({ path: 'templates/tabs/public/sessions.json' }),
  )
  await page.route('**/bad.wasm', route => route.fulfill({ status: 404 }))
  const result = await page.evaluate(
    async ([entry, host]) => {
      const { mountApplication, mountLocal }: typeof import('@sloy/ui') = await import(entry)
      const { startWeb }: typeof import('@sloy/ui/host') = await import(host)
      const root = document.querySelector('main')!
      const options = { root, source: './tabs.wasm', initial: 'Start', key: 'startup' }
      const states: string[] = []
      const failed = async (api: import('@sloy/ui/host').AppSession) => {
        await api.ready.catch(() => {})
        states.push(api.state)
      }
      await failed(startWeb(mountLocal, { ...options, source: './bad.wasm' }))
      await failed(startWeb(mountLocal, options)) // Uses launch rather than LocalState.
      await failed(
        startWeb(
          (r, s, i, o) =>
            mountApplication(r, s, i, {
              ...o,
              makeEditor() {
                throw new Error('editor')
              },
            }),
          options,
        ),
      )
      const open = indexedDB.open
      indexedDB.open = () => {
        throw new Error('blocked')
      }
      await failed(startWeb(mountApplication, options))
      indexedDB.open = open
      const net = window.fetch
      let aborted = false
      window.fetch = (_input, { signal } = {}) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener('abort', () => {
            aborted = true
            reject(signal.reason)
          })
        })
      const pending = startWeb(mountApplication, options)
      const canceled = pending.ready.catch(e => e.name)
      await pending.dispose()
      window.fetch = net
      const mounted = startWeb(mountApplication, options)
      await mounted.ready
      const live = [mounted.state, root.childElementCount > 0]
      await mounted.dispose()
      return { states, aborted, canceled: await canceled, live, children: root.childElementCount }
    },
    ['./index.js', './host.js'],
  )
  expect(result).toEqual({
    states: Array(4).fill('failed'),
    aborted: true,
    canceled: 'AbortError',
    live: ['active', true],
    children: 0,
  })
})

test('A07 · native suspend and page lifecycle publish only effective visibility to Wasm', async ({
  page,
}) => {
  await page.route('**/tabs.wasm', route => route.fulfill({ path: 'examples/tabs/dist/app.wasm' }))
  await page.route('**/sessions.json', route =>
    route.fulfill({ path: 'templates/tabs/public/sessions.json' }),
  )
  const result = await page.evaluate(
    async ([entry, host]) => {
      const { mountApplication, compileModule }: typeof import('@sloy/ui') = await import(entry)
      const { startWeb }: typeof import('@sloy/ui/host') = await import(host)
      const root = document.querySelector('main')!
      const source = await compileModule('./tabs.wasm')
      const instantiate = WebAssembly.instantiate
      const visibility: boolean[] = []
      WebAssembly.instantiate = (async (module: WebAssembly.Module, imports: WebAssembly.Imports) => {
        const instance = await instantiate(module, imports)
        const exports = instance.exports
        const reserve = exports.reserve as (length: number) => number
        const send = exports.send_retained as () => number
        let ptr = 0,
          size = 0
        return {
          exports: {
            ...exports,
            reserve(n: number) {
              size = n
              return (ptr = reserve(n))
            },
            send_retained() {
              const { event } = JSON.parse(
                new TextDecoder().decode(
                  new Uint8Array((exports.memory as WebAssembly.Memory).buffer, ptr, size),
                ),
              )
              if (event.environment) visibility.push(event.environment.visible)
              return send()
            },
          },
        }
      }) as unknown as typeof instantiate
      const session = startWeb(mountApplication, { root, source, initial: 'Start', key: 'visibility' })
      await session.ready
      WebAssembly.instantiate = instantiate
      const input = root.querySelector('input')
      await session.suspend()
      dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }))
      document.dispatchEvent(new Event('visibilitychange'))
      await session.resume()
      const hidden = [root.inert, session.handleBack()]
      dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
      const interactive = !root.inert
      await session.resume()
      dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }))
      await session.suspend()
      dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
      await session.resume()
      const identity = !!input && root.contains(input)
      await session.dispose()
      dispatchEvent(new Event('pagehide'))
      return { visibility, identity, hidden, interactive }
    },
    ['./index.js', './host.js'],
  )
  expect(result).toEqual({
    visibility: [false, true, false, true],
    identity: true,
    hidden: [true, 'blocked'],
    interactive: true,
  })
})

test('A08 · a write failing between flush and close keeps the actual model available for retry', async ({
  page,
}) => {
  await page.route('**/packing.wasm', route =>
    route.fulfill({ path: 'examples/packing/dist/packing.wasm' }),
  )
  const result = await page.evaluate(
    async ([entry, path]) => {
      const { mountLocal }: typeof import('@sloy/ui') = await import(entry)
      const { startWeb }: typeof import('@sloy/ui/host') = await import(path)
      let fail = false,
        saved = '',
        mark!: () => void
      const session = startWeb<string>(
        async (root, source, initial, options) => {
          const app = await mountLocal<string | { Pack: number }>(root, source, initial, {
            ...options,
            storage: {
              getItem: () => saved || null,
              setItem: (_key, text) => {
                if (fail) throw Error('quota')
                saved = text
              },
            },
          })
          mark = () => app.dispatch({ toggle: [{ Pack: 0 }, true] })
          return app
        },
        {
          root: document.querySelector('main')!,
          source: './packing.wasm',
          initial: 'Start',
          key: 'race',
          onStorageError() {},
        },
      )
      await session.ready
      fail = true
      const before = saved
      const closing = session.close()
      queueMicrotask(mark)
      const refusal = [await closing.catch(e => e.message), session.state, saved === before]
      fail = false
      await session.retry()
      return [refusal, await session.close(), saved !== before]
    },
    ['./index.js', './host.js'],
  )
  expect(result).toEqual([['quota', 'active', true], 'closed', true])
})

test('mount · close shares its Promise even inside a synchronous input callback', async ({ page }) => {
  const result = await page.evaluate(async path => {
    const { startWeb }: typeof import('@sloy/ui/host') = await import(path)
    let nested: Promise<string> | undefined
    const app = startWeb(
      async () => ({
        dispatch() {},
        refresh() {},
        dispose() {},
        setInputEnabled(enabled) {
          if (!enabled) nested = app.close()
        },
      }),
      { root: document.querySelector('main')!, key: 'nested', initial: 'Start', source: '' },
    )
    await app.ready
    const first = app.close()
    return [nested === first, await first, await nested]
  }, './host.js')
  expect(result).toEqual([true, 'closed', 'closed'])
})

test('v1 · disposal during initial route mapping or dispatch never signals ready', async ({ page }) => {
  const results = await page.evaluate(async path => {
    const { startEmbedded }: typeof import('@sloy/ui/host') = await import(path)
    const results = []
    for (const when of ['map', 'dispatch']) {
      let receive!: (message: string) => void,
        stopped: Promise<void> | undefined,
        disposals = 0,
        dispatches = 0
      const sent: string[] = []
      const app = startEmbedded(
        async () => ({
          dispatch() {
            dispatches++
            stopped = app.dispose()
          },
          refresh() {},
          dispose() {
            disposals++
          },
        }),
        {
          root: document.querySelector('main')!,
          key: 'abort',
          initial: 'Start',
          source: '',
          mapRoute: () => {
            if (when === 'map') stopped = app.dispose()
            return 'open'
          },
          transport: {
            subscribe(fn) {
              receive = fn
              return () => {
                sent.push('unsubscribe')
              }
            },
            send(raw) {
              const msg = JSON.parse(raw)
              sent.push(msg.type)
              if (msg.type === 'hello')
                receive(
                  JSON.stringify({
                    v: 1,
                    sid: msg.sid,
                    type: 'init',
                    appId: 'agenda',
                    scope: 'account_A',
                    appearance: 'system',
                    route: { name: 'item', id: '42' },
                  }),
                )
            },
          },
        },
      )
      const outcome = await app.ready.then(
        () => 'active',
        e => e.name,
      )
      await stopped
      results.push([outcome, sent, disposals, dispatches, app.state])
    }
    return results
  }, './host.js')
  expect(results).toEqual(
    [0, 1].map(count => ['AbortError', ['hello', 'unsubscribe'], 1, count, 'disposed']),
  )
})

test('A08 · retry observes an IndexedDB failure requested by the just-loaded collection', async ({
  page,
}) => {
  // Force dependent reads without a second application model. Everything
  // below the scene bridge, including transactions and error reporting, is real.
  await page.route('**/runtime/retained.js', route =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `export async function sceneBridge() {
    return {clear(){},update(event){
      const load = event.start ? 'group' : event.loaded[0]==='group' ? 'details':undefined
      return {unchanged:true,changes:{load}}
    }}
   }`,
    }),
  )
  const result = await page.evaluate(async path => {
    const { mountRecordHost } = await import(path)
    const original = IDBObjectStore.prototype.getAll
    const calls: string[] = []
    const failures = new Set(['group', 'details'])
    IDBObjectStore.prototype.getAll = function (...args) {
      const request = original.apply(this, args)
      const range = args[0]
      if (range instanceof IDBKeyRange && range.lower[0]) {
        const name = range.lower[0]
        calls.push('read ' + name)
        if (failures.delete(name)) this.transaction.abort()
      }
      return request
    }
    const host = await mountRecordHost(
      document.querySelector('main'),
      'unused',
      {
        key: 'reader',
        onStorageError: (_: unknown, op: string) => calls.push(op + ' failed'),
      },
      () => ({ initial: () => ({ start: true }) }),
      () => ({ update() {}, dispose() {} }),
    )
    try {
      await host.flush()
      await host.retry().then(
        () => calls.push('unexpected success'),
        () => calls.push('rejected'),
      )
      await host.retry()
      return calls
    } finally {
      IDBObjectStore.prototype.getAll = original
      await host.dispose()
    }
  }, './record-host.js')
  expect(result).toEqual([
    'read group',
    'load failed',
    'read group',
    'read details',
    'load failed',
    'rejected',
    'read details',
  ])
})

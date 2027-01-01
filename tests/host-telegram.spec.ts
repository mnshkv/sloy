import { test, expect, openRuntime } from './ui-fixtures'

test.beforeEach(openRuntime)

test('Telegram · launch context, theme, safe area, back and close follow WebApp events', async ({
  page,
}) => {
  const result = await page.evaluate(async entry => {
    const api: typeof import('@sloy/ui/host') = await import(entry)
    const root = document.documentElement
    const main = document.querySelector('main')!
    const events = new Map<string, Set<() => void>>()
    const fire = (name: string) => {
      for (const listener of events.get(name) ?? []) listener()
    }
    const counts = {
      ready: 0,
      expand: 0,
      close: 0,
      disableSwipes: 0,
      enableSwipes: 0,
      showBack: 0,
      hideBack: 0,
      offBack: 0,
      backClicks: 0,
      handles: 0,
      closes: 0,
      disposes: 0,
      refreshes: 0,
      flushes: 0,
      suspended: [] as (boolean | undefined)[],
      inputs: [] as (boolean | undefined)[],
    }
    let backVisible = false
    let onBackClick: (() => void) | undefined
    const webApp: import('@sloy/ui/host').TelegramWebAppLike = {
      initData: 'user=%7B%22id%22%3A42%7D&start_param=product_7&hash=abc',
      initDataUnsafe: { user: { id: 42 }, start_param: 'product_7' },
      colorScheme: 'dark',
      platform: 'ios',
      version: '7.0',
      safeAreaInset: { top: 10, bottom: 4 },
      contentSafeAreaInset: { top: 6, bottom: 2 },
      BackButton: {
        get isVisible() {
          return backVisible
        },
        show() {
          backVisible = true
          counts.showBack++
        },
        hide() {
          backVisible = false
          counts.hideBack++
        },
        onClick(handler) {
          onBackClick = handler
        },
        offClick(handler) {
          if (onBackClick === handler) onBackClick = undefined
          counts.offBack++
        },
      },
      ready() {
        counts.ready++
      },
      expand() {
        counts.expand++
      },
      close() {
        counts.close++
      },
      onEvent(name, handler) {
        if (!events.has(name)) events.set(name, new Set())
        events.get(name)!.add(handler)
      },
      offEvent(name, handler) {
        events.get(name)?.delete(handler)
      },
      disableVerticalSwipes() {
        counts.disableSwipes++
      },
      enableVerticalSwipes() {
        counts.enableSwipes++
      },
    }
    ;(window as unknown as { Telegram?: unknown }).Telegram = { WebApp: webApp }
    const helperScope = api.telegramScope('agenda', webApp)
    const launch = api.telegramLaunch()
    const direct = api.telegramWebApp() === webApp
    const mount = {
      key: '',
      dispatch: [] as unknown[],
      backAllowed: true,
      result: 'handled' as 'handled' | 'blocked' | 'unhandled',
      notify: (() => {}) as () => void,
    }
    const session = api.startTelegram(
      async (_root, _source, _initial, options) => {
        mount.key = options.key
        mount.notify = options.onNavigationChange
        return {
          get canGoBack() {
            return mount.backAllowed
          },
          dispatch(event) {
            mount.dispatch.push(event.action)
          },
          refresh() {
            counts.refreshes++
          },
          handleBack() {
            counts.handles++
            return mount.result
          },
          setSuspended(value) {
            counts.suspended.push(value)
          },
          setInputEnabled(value) {
            counts.inputs.push(value)
          },
          flush() {
            counts.flushes++
            return Promise.resolve()
          },
          dispose() {
            counts.disposes++
          },
        }
      },
      {
        root: main,
        source: 'unused',
        initial: 'Start',
        key: 'agenda.v1',
        appId: 'agenda',
        route: start => (start ? { name: 'product', id: start.replace('product_', '') } : undefined),
        mapRoute: route => `${route.name}:${route.id ?? ''}`,
        verticalSwipes: false,
      },
    )
    await session.ready
    const theme = root.dataset.theme
    const safeTop = root.style.getPropertyValue('--sl-host-safe-top')
    const safeBottom = root.style.getPropertyValue('--sl-host-safe-bottom')
    const computedSafe = getComputedStyle(root).getPropertyValue('--sl-safe').trim()
    const initial = {
      theme,
      safeTop,
      safeBottom,
      computedSafe,
      ready: counts.ready,
      expand: counts.expand,
      showBack: counts.showBack,
      backVisible,
      disableSwipes: counts.disableSwipes,
      key: mount.key,
      scope: helperScope,
      launch,
      direct,
      dispatch: [...mount.dispatch],
      listeners: [...events.values()].reduce((sum, set) => sum + set.size, 0),
    }
    // Telegram changes the colour scheme and its overlays while the app is open.
    webApp.colorScheme = 'light'
    fire('themeChanged')
    webApp.safeAreaInset = { top: 20, bottom: 1 }
    fire('safeAreaChanged')
    await new Promise(requestAnimationFrame)
    const changedTheme = root.dataset.theme
    const changedTop = root.style.getPropertyValue('--sl-host-safe-top')
    const changedBottom = root.style.getPropertyValue('--sl-host-safe-bottom')
    // Back button visibility follows Sloy navigation and its click reaches the model.
    mount.backAllowed = false
    mount.notify()
    const hidden = { visible: backVisible, hide: counts.hideBack }
    mount.backAllowed = true
    mount.notify()
    const shown = { visible: backVisible, show: counts.showBack }
    onBackClick?.()
    const handled = { handles: counts.handles, close: counts.close }
    // Telegram deactivation suspends input; activation refreshes the scene.
    fire('deactivated')
    await new Promise(resolve => setTimeout(resolve, 0))
    const suspended = { state: session.state, suspended: counts.suspended, inputs: counts.inputs }
    fire('activated')
    await new Promise(resolve => setTimeout(resolve, 0))
    const resumed = {
      state: session.state,
      suspended: counts.suspended,
      inputs: counts.inputs,
      refreshes: counts.refreshes,
    }
    // At the root an unhandled Back asks the session to close and then Telegram closes.
    mount.backAllowed = false
    mount.result = 'unhandled'
    mount.notify()
    onBackClick?.()
    await new Promise(resolve => setTimeout(resolve, 20))
    const closed = {
      state: session.state,
      close: counts.close,
      disposes: counts.disposes,
      enableSwipes: counts.enableSwipes,
      listeners: [...events.values()].reduce((sum, set) => sum + set.size, 0),
      onBackClick: onBackClick === undefined,
      top: root.style.getPropertyValue('--sl-host-safe-top'),
      bottom: root.style.getPropertyValue('--sl-host-safe-bottom'),
    }
    // A missing WebApp fails with host_timeout and invalid scopes are rejected.
    delete (window as unknown as { Telegram?: unknown }).Telegram
    const missing = api.startTelegram(async () => ({ dispatch() {}, refresh() {}, dispose() {} }), {
      root: main,
      source: 'unused',
      initial: 0,
      key: 'k',
      appId: 'agenda',
    })
    const missingCode = await missing.ready.then(
      () => 'ok',
      error => error.code,
    )
    ;(window as unknown as { Telegram?: unknown }).Telegram = { WebApp: webApp }
    const badScope = api.startTelegram(async () => ({ dispatch() {}, refresh() {}, dispose() {} }), {
      root: main,
      source: 'unused',
      initial: 0,
      key: 'k',
      appId: 'agenda',
      scope: 'bad scope!',
    })
    const badScopeCode = await badScope.ready.then(
      () => 'ok',
      error => error.code,
    )
    return {
      initial,
      changedTheme,
      changedTop,
      changedBottom,
      hidden,
      shown,
      handled,
      suspended,
      resumed,
      closed,
      missingCode,
      badScopeCode,
    }
  }, './host.js')
  expect(result.initial.scope).toMatch(/^tg-[0-9a-f]{16}$/)
  expect(result.initial.key).toBe(JSON.stringify(['sloy', 1, 'agenda', result.initial.scope, 'agenda.v1']))
  expect(result.initial.launch).toMatchObject({
    initData: 'user=%7B%22id%22%3A42%7D&start_param=product_7&hash=abc',
    user: { id: 42 },
    startParam: 'product_7',
    platform: 'ios',
    version: '7.0',
  })
  expect(result.initial).toMatchObject({
    theme: 'dark',
    safeTop: '16px',
    safeBottom: '6px',
    computedSafe: '16px',
    ready: 1,
    expand: 1,
    showBack: 1,
    backVisible: true,
    disableSwipes: 1,
    direct: true,
    dispatch: ['product:7'],
  })
  expect(result.initial.listeners).toBeGreaterThan(0)
  expect(result.changedTheme).toBe('light')
  expect(result.changedTop).toBe('26px')
  expect(result.changedBottom).toBe('3px')
  expect(result.hidden).toEqual({ visible: false, hide: 2 })
  expect(result.shown).toEqual({ visible: true, show: 2 })
  expect(result.handled).toEqual({ handles: 1, close: 0 })
  expect(result.suspended).toMatchObject({ state: 'suspended' })
  expect(result.suspended.suspended).toContain(true)
  expect(result.suspended.inputs).toContain(false)
  expect(result.resumed).toMatchObject({ state: 'active' })
  expect(result.resumed.suspended).toContain(false)
  expect(result.resumed.inputs).toContain(true)
  expect(result.resumed.refreshes).toBe(1)
  expect(result.closed).toMatchObject({
    state: 'disposed',
    close: 1,
    disposes: 1,
    enableSwipes: 1,
    listeners: 0,
    onBackClick: true,
    top: '',
    bottom: '',
  })
  expect(result.missingCode).toBe('host_timeout')
  expect(result.badScopeCode).toBe('invalid_message')
})

test('Telegram · startMiniApp picks Telegram, WebView, iframe or direct web explicitly', async ({
  page,
}) => {
  const result = await page.evaluate(async entry => {
    const api: typeof import('@sloy/ui/host') = await import(entry)
    const main = document.querySelector('main')!
    let mounted = 0
    let directKey = ''
    const mount = async (
      _root: HTMLElement,
      _source: unknown,
      _initial: unknown,
      options: { key: string },
    ) => {
      mounted++
      directKey = options.key
      return { dispatch() {}, refresh() {}, dispose() {} }
    }
    const base = { root: main, source: 'unused', initial: 0, key: 'direct.v1' } as const
    const direct = api.startMiniApp(mount, base)
    await direct.ready
    await direct.dispose()
    ;(window as unknown as { Telegram?: unknown }).Telegram = {
      WebApp: {
        initDataUnsafe: { user: { id: 7 } },
        colorScheme: 'light',
        close() {},
      },
    }
    let telegramKey = ''
    const telegram = api.startMiniApp(
      async (_root, _source, _initial, options) => {
        telegramKey = options.key
        return { dispatch() {}, refresh() {}, dispose() {} }
      },
      { ...base, appId: 'mini', key: 'mini.v1' },
    )
    await telegram.ready
    await telegram.dispose()
    delete (window as unknown as { Telegram?: unknown }).Telegram
    let webviewKey = ''
    ;(
      window as unknown as {
        sloyHost?: { postMessage: (json: string) => void; onmessage?: unknown }
      }
    ).sloyHost = {
      postMessage(json: string) {
        const m = JSON.parse(json)
        if (m.type !== 'hello') return
        queueMicrotask(() => {
          const host = (window as unknown as { sloyHost: { onmessage?: (e: MessageEvent) => void } })
            .sloyHost
          host.onmessage?.(
            new MessageEvent('message', {
              data: JSON.stringify({
                v: 1,
                sid: m.sid,
                type: 'init',
                appId: 'host',
                scope: 'A',
                appearance: 'system',
              }),
            }),
          )
        })
      },
    }
    const webview = api.startMiniApp(async (_root, _source, _initial, options) => {
      webviewKey = options.key
      return { dispatch() {}, refresh() {}, dispose() {} }
    }, base)
    await webview.ready
    await webview.dispose()
    delete (window as unknown as { sloyHost?: unknown }).sloyHost
    let missingCode = ''
    const missing = api.startMiniApp(mount, { ...base, host: 'telegram', appId: 'mini' })
    missingCode = await missing.ready.then(
      () => 'ok',
      error => error.code,
    )
    let transportCode = 'ok'
    try {
      api.iframeTransport({ parentOrigin: 'https://host.example' })
    } catch (error) {
      transportCode = (error as { code?: string }).code ?? String(error)
    }
    return {
      mounted,
      directKey,
      telegramKey,
      webviewKey,
      missingCode,
      check: [api.iframeOrigin('https://host.example/path'), transportCode],
    }
  }, './host.js')
  expect(result.mounted).toBe(1)
  expect(result.directKey).toBe('direct.v1')
  expect(result.telegramKey).toMatch(/^\["sloy",1,"mini","tg-[0-9a-f]{16}","mini\.v1"\]$/)
  expect(result.webviewKey).toBe(JSON.stringify(['sloy', 1, 'host', 'A', 'direct.v1']))
  expect(result.missingCode).toBe('host_timeout')
  expect(result.check).toEqual(['https://host.example', 'invalid_message'])
})

test('Telegram · parses initData without initDataUnsafe and keeps guest scopes separate', async ({
  page,
}) => {
  const result = await page.evaluate(async entry => {
    const api: typeof import('@sloy/ui/host') = await import(entry)
    const app: import('@sloy/ui/host').TelegramWebAppLike = {
      initData: 'user=%7B%22id%22%3A55%7D&receiver=%7B%22id%22%3A9%7D&start_param=item_3&hash=deadbeef',
      colorScheme: 'light',
    }
    ;(window as unknown as { Telegram?: unknown }).Telegram = { WebApp: app }
    const first = api.telegramLaunch()
    const scope = api.telegramScope('shop', app)
    const same = api.telegramScope('shop', app)
    const other = api.telegramScope('shop', { initDataUnsafe: { user: { id: 56 } } })
    delete (window as unknown as { Telegram?: unknown }).Telegram
    const missingLaunch = api.telegramLaunch()
    ;(window as unknown as { Telegram?: unknown }).Telegram = { WebApp: {} }
    const guest = api.telegramScope('shop', api.telegramWebApp()!)
    return { first, scope, same, other, guest, missingLaunch }
  }, './host.js')
  expect(result.first).toMatchObject({
    user: { id: 55 },
    receiver: { id: 9 },
    startParam: 'item_3',
    colorScheme: 'light',
    initData: 'user=%7B%22id%22%3A55%7D&receiver=%7B%22id%22%3A9%7D&start_param=item_3&hash=deadbeef',
  })
  expect(result.scope).toMatch(/^tg-[0-9a-f]{16}$/)
  expect(result.same).toBe(result.scope)
  expect(result.other).not.toBe(result.scope)
  expect(result.guest).toMatch(/^tg-[0-9a-f]{16}$/)
  expect(result.guest).not.toBe(result.scope)
  expect(result.missingLaunch).toBeUndefined()
})

test('Telegram · dispose hides BackButton, keeps swipe state and cancels a pending scope', async ({
  page,
}) => {
  const result = await page.evaluate(async entry => {
    const api: typeof import('@sloy/ui/host') = await import(entry)
    const root = document.documentElement
    const main = document.querySelector('main')!
    const counts = { show: 0, hide: 0, off: 0, close: 0, disable: 0, enable: 0 }
    let backVisible = false
    let onBackClick: (() => void) | undefined
    const WebApp: import('@sloy/ui/host').TelegramWebAppLike = {
      initDataUnsafe: { user: { id: 9 } },
      colorScheme: 'light',
      isVerticalSwipesEnabled: false,
      BackButton: {
        get isVisible() {
          return backVisible
        },
        show() {
          backVisible = true
          counts.show++
        },
        hide() {
          backVisible = false
          counts.hide++
        },
        onClick(handler) {
          onBackClick = handler
        },
        offClick(handler) {
          if (onBackClick === handler) {
            onBackClick = undefined
            counts.off++
          }
        },
      },
      close() {
        counts.close++
      },
      disableVerticalSwipes() {
        counts.disable++
      },
      enableVerticalSwipes() {
        counts.enable++
      },
    }
    ;(window as unknown as { Telegram?: unknown }).Telegram = { WebApp }
    root.style.setProperty('--sl-host-safe-top', '7px')
    const mount = async () => ({
      get canGoBack() {
        return true
      },
      dispatch() {},
      refresh() {},
      handleBack() {
        return 'handled' as const
      },
      flush() {
        return Promise.resolve()
      },
      dispose() {},
    })
    const first = api.startTelegram(mount, {
      root: main,
      source: 'unused',
      initial: 0,
      key: 'k',
      appId: 'app',
      verticalSwipes: false,
    })
    await first.ready
    const shown = { backVisible, show: counts.show, disable: counts.disable }
    await first.dispose()
    const afterDispose = {
      backVisible,
      onBackClick: onBackClick === undefined,
      hide: counts.hide,
      off: counts.off,
      enable: counts.enable,
      close: counts.close,
      top: root.style.getPropertyValue('--sl-host-safe-top'),
    }
    root.style.removeProperty('--sl-host-safe-top')
    let release!: (value: string) => void
    const pendingScope = new Promise<string>(resolve => {
      release = resolve
    })
    const stuck = api.startTelegram(mount, {
      root: main,
      source: 'unused',
      initial: 0,
      key: 'k',
      appId: 'app',
      scope: () => pendingScope,
    })
    const ready = stuck.ready.then(
      () => 'ok',
      error => error.name,
    )
    const disposing = stuck.dispose().then(() => 'done')
    const readyResult = await Promise.race([
      ready,
      new Promise(resolve => setTimeout(() => resolve('pending'), 200)),
    ])
    const disposeResult = await Promise.race([
      disposing,
      new Promise(resolve => setTimeout(() => resolve('timeout'), 200)),
    ])
    const next = api.startTelegram(mount, {
      root: main,
      source: 'unused',
      initial: 0,
      key: 'k',
      appId: 'app',
    })
    const nextReady = await Promise.race([
      next.ready.then(
        () => 'ready',
        error => error.code ?? error.name,
      ),
      new Promise(resolve => setTimeout(() => resolve('timeout'), 200)),
    ])
    await next.dispose()
    release('late')
    return { shown, afterDispose, readyResult, disposeResult, nextReady }
  }, './host.js')
  expect(result.shown).toEqual({ backVisible: true, show: 1, disable: 1 })
  expect(result.afterDispose).toEqual({
    backVisible: false,
    onBackClick: true,
    hide: 2,
    off: 1,
    enable: 0,
    close: 0,
    top: '7px',
  })
  expect(result.readyResult).toBe('AbortError')
  expect(result.disposeResult).toBe('done')
  expect(result.nextReady).toBe('ready')
})

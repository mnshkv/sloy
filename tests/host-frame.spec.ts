import { test, expect, openRuntime } from './ui-fixtures'

test.beforeEach(openRuntime)

test('iframe · protocol v1 runs through the parent postMessage host', async ({ page }) => {
  await page.evaluate(async entry => {
    const api: typeof import('@sloy/ui/host') = await import(entry)
    const state = { navigation: [] as boolean[], errors: [] as string[] }
    ;(window as unknown as { frameState: typeof state }).frameState = state
    const iframe = document.createElement('iframe')
    iframe.style.cssText = 'width:390px;height:844px'
    document.body.append(iframe)
    const host = api.createMiniAppHost({
      iframe,
      origin: location.origin,
      appId: 'agenda',
      scope: 'account_A',
      appearance: 'light',
      route: { name: 'product', id: '7' },
      timeout: 15000,
      onNavigation: value => state.navigation.push(value),
      onError: code => state.errors.push(code),
    })
    ;(window as unknown as { frameHost: typeof host }).frameHost = host
    iframe.src = './?child=1'
  }, './host.js')
  const child = page.frameLocator('iframe')
  await expect(child.locator('main')).toBeAttached()
  const frame = page.frames().find(item => item !== page.mainFrame())!
  const childResult = await frame.evaluate(async entry => {
    const api: typeof import('@sloy/ui/host') = await import(entry)
    const main = document.querySelector('main')!
    const log: unknown[] = []
    let allowed = true
    let outcome: 'handled' | 'blocked' | 'unhandled' = 'handled'
    let notify = () => {}
    const session = api.startMiniApp(
      async (_root, _source, initial, options) => {
        log.push(['mount', initial, options.key, options.externalBack])
        notify = options.onNavigationChange
        return {
          get canGoBack() {
            return allowed
          },
          dispatch(event) {
            log.push(['dispatch', event.action])
          },
          refresh() {
            log.push(['refresh'])
          },
          handleBack() {
            log.push(['back', outcome])
            return outcome
          },
          setSuspended(value) {
            log.push(['suspended', value])
          },
          setInputEnabled(value) {
            log.push(['input', value])
          },
          flush() {
            log.push(['flush'])
            return Promise.resolve()
          },
          dispose() {
            log.push(['dispose'])
          },
        }
      },
      {
        root: main,
        source: 'unused',
        initial: 'Start',
        key: 'agenda.v1',
        appId: 'agenda',
        parentOrigin: location.origin,
        mapRoute: route => `${route.name}:${route.id ?? ''}`,
      },
    )
    ;(window as unknown as { childSession: unknown }).childSession = session
    ;(window as unknown as { childControl: unknown }).childControl = {
      log,
      setBack(value: boolean) {
        allowed = value
      },
      setOutcome(value: 'handled' | 'blocked' | 'unhandled') {
        outcome = value
      },
      notify() {
        notify()
      },
    }
    await session.ready
    return { state: session.state, log: [...log] }
  }, './host.js')
  expect(childResult).toEqual({
    state: 'active',
    log: [
      ['mount', 'Start', JSON.stringify(['sloy', 1, 'agenda', 'account_A', 'agenda.v1']), true],
      ['dispatch', 'product:7'],
    ],
  })
  const initial = await page.evaluate(async () => {
    const host = (window as unknown as { frameHost: import('@sloy/ui/host').MiniAppHost }).frameHost
    const state = (window as unknown as { frameState: { navigation: boolean[]; errors: string[] } })
      .frameState
    await host.ready
    return { canGoBack: host.canGoBack, navigation: state.navigation, errors: state.errors }
  })
  expect(initial).toEqual({ canGoBack: true, navigation: [], errors: [] })
  await page.evaluate(async () => {
    const host = (window as unknown as { frameHost: import('@sloy/ui/host').MiniAppHost }).frameHost
    await host.setAppearance('dark')
  })
  expect(await frame.evaluate(() => document.documentElement.dataset.theme)).toBe('dark')
  expect(
    await page.evaluate(async () => {
      const host = (window as unknown as { frameHost: import('@sloy/ui/host').MiniAppHost }).frameHost
      return host.back()
    }),
  ).toBe('handled')
  await frame.evaluate(() => {
    const control = (
      window as unknown as {
        childControl: {
          setOutcome(value: 'handled' | 'blocked' | 'unhandled'): void
          setBack(value: boolean): void
          notify(): void
        }
      }
    ).childControl
    control.setOutcome('blocked')
  })
  expect(
    await page.evaluate(async () => {
      const host = (window as unknown as { frameHost: import('@sloy/ui/host').MiniAppHost }).frameHost
      return host.back()
    }),
  ).toBe('blocked')
  await frame.evaluate(() => {
    const control = (
      window as unknown as {
        childControl: {
          setBack(value: boolean): void
          setOutcome(value: 'handled' | 'blocked' | 'unhandled'): void
          notify(): void
        }
      }
    ).childControl
    control.setBack(false)
    control.setOutcome('unhandled')
    control.notify()
  })
  await page.waitForFunction(
    () =>
      (window as unknown as { frameState: { navigation: boolean[] } }).frameState.navigation.at(-1) ===
      false,
  )
  expect(
    await page.evaluate(async () => {
      const host = (window as unknown as { frameHost: import('@sloy/ui/host').MiniAppHost }).frameHost
      return host.back()
    }),
  ).toBe('unhandled')
  expect(
    await page.evaluate(async () => {
      const host = (window as unknown as { frameHost: import('@sloy/ui/host').MiniAppHost }).frameHost
      return host.close()
    }),
  ).toBe('closed')
  const childLog = await frame.evaluate(
    () => (window as unknown as { childControl: { log: unknown[] } }).childControl.log,
  )
  expect(childLog).toContainEqual(['back', 'handled'])
  expect(childLog).toContainEqual(['back', 'blocked'])
  expect(childLog).toContainEqual(['back', 'unhandled'])
  expect(childLog).toContainEqual(['dispose'])
  const final = await page.evaluate(() => {
    const state = (window as unknown as { frameState: { navigation: boolean[]; errors: string[] } })
      .frameState
    const host = (window as unknown as { frameHost: import('@sloy/ui/host').MiniAppHost }).frameHost
    host.dispose()
    return { navigation: state.navigation, errors: state.errors }
  })
  expect(final).toEqual({ navigation: [false], errors: [] })
})

test('iframe · invalid origins fail before any channel starts', async ({ page }) => {
  const result = await page.evaluate(async entry => {
    const api: typeof import('@sloy/ui/host') = await import(entry)
    const codes: string[] = []
    const capture = (operation: () => unknown) => {
      try {
        operation()
        codes.push('ok')
      } catch (error) {
        codes.push((error as { code?: string }).code ?? String(error))
      }
    }
    capture(() => api.iframeOrigin('*'))
    capture(() => api.iframeOrigin('null'))
    capture(() => api.iframeOrigin('not a URL'))
    capture(() => api.iframeOrigin('http://example.com'))
    capture(() => api.iframeOrigin('https://host.example'))
    capture(() =>
      api.createMiniAppHost({
        iframe: document.createElement('iframe'),
        origin: 'https://host.example',
        appId: 'agenda',
        scope: 'A',
        route: { name: 'product', extra: '1' } as never,
      }),
    )
    capture(() => api.iframeTransport({ parentOrigin: 'https://host.example' }))
    capture(() =>
      api.createMiniAppHost({
        iframe: document.createElement('iframe'),
        origin: 'https://host.example',
        appId: 'agenda',
        scope: 'bad scope!',
      }),
    )
    const iframeSession = api.startIframe(async () => ({ dispatch() {}, refresh() {}, dispose() {} }), {
      root: document.querySelector('main')!,
      source: 'unused',
      initial: 0,
      key: 'k',
      parentOrigin: 'https://host.example',
    })
    const iframeCode = await iframeSession.ready.then(
      () => 'ok',
      error => error.code,
    )
    return {
      codes,
      iframeCode,
      origin: api.iframeOrigin('https://host.example/path?q=1'),
      loopback: api.iframeOrigin('http://127.0.0.1:4173/path'),
    }
  }, './host.js')
  expect(result.origin).toBe('https://host.example')
  expect(result.codes).toEqual([
    'invalid_message',
    'invalid_message',
    'invalid_message',
    'invalid_message',
    'ok',
    'invalid_message',
    'invalid_message',
    'invalid_message',
  ])
  expect(result.iframeCode).toBe('invalid_message')
  expect(result.loopback).toBe('http://127.0.0.1:4173')
})

test('iframe · fatal startup error rejects ready with timeout 0 and ignores late traffic', async ({
  page,
}) => {
  await page.evaluate(async entry => {
    const api: typeof import('@sloy/ui/host') = await import(entry)
    const state = { errors: [] as string[], navigation: 0 }
    ;(window as unknown as { hostErrorState: typeof state }).hostErrorState = state
    const iframe = document.createElement('iframe')
    document.body.append(iframe)
    const host = api.createMiniAppHost({
      iframe,
      origin: location.origin,
      appId: 'agenda',
      scope: 'account_A',
      timeout: 0,
      onError: code => state.errors.push(code),
      onNavigation: () => state.navigation++,
    })
    ;(window as unknown as { hostError: typeof host }).hostError = host
    ;(window as unknown as { hostErrorReady: Promise<string> }).hostErrorReady = host.ready.then(
      () => 'ok',
      error => error.code,
    )
    iframe.src = './?child=error'
  }, './host.js')
  await expect(page.frameLocator('iframe').locator('main')).toBeAttached()
  const frame = page.frames().find(item => item !== page.mainFrame())!
  await frame.evaluate(() => {
    const sid = 'broken'
    parent.postMessage(JSON.stringify({ v: 1, sid, type: 'hello' }), '*')
    window.addEventListener('message', (event: MessageEvent) => {
      let message: { type?: string; sid?: string }
      try {
        message = JSON.parse(String(event.data))
      } catch {
        return
      }
      if (message.type !== 'init') return
      parent.postMessage(JSON.stringify({ v: 1, sid, type: 'error', code: 'mount_failed' }), '*')
      setTimeout(() => {
        parent.postMessage(JSON.stringify({ v: 1, sid, type: 'ready', canGoBack: true }), '*')
        parent.postMessage(JSON.stringify({ v: 1, sid, type: 'navigation', canGoBack: true }), '*')
      }, 30)
    })
  })
  const result = await page.evaluate(async () => {
    const host = (window as unknown as { hostError: import('@sloy/ui/host').MiniAppHost }).hostError
    const state = (window as unknown as { hostErrorState: { errors: string[]; navigation: number } })
      .hostErrorState
    const code = await Promise.race([
      (window as unknown as { hostErrorReady: Promise<string> }).hostErrorReady,
      new Promise(resolve => setTimeout(() => resolve('timeout'), 300)),
    ])
    await new Promise(resolve => setTimeout(resolve, 80))
    const command = await host.back().then(
      () => 'ok',
      error => error.code,
    )
    const snapshot = {
      code,
      errors: [...state.errors],
      navigation: state.navigation,
      canGoBack: host.canGoBack,
      command,
    }
    host.dispose()
    return snapshot
  })
  expect(result).toEqual({
    code: 'mount_failed',
    errors: ['mount_failed'],
    navigation: 0,
    canGoBack: false,
    command: 'busy',
  })
})

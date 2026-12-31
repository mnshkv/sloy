import type { ModuleSource } from './bridge.js'
import type { EditorFactory } from './editor-model.js'
import type { ImageAssets } from './picture.js'
import type { IconAssets } from './symbol.js'
import type { StorageOperation } from './record-host.js'
import type { BackResult } from './scene.js'
import { bindAppearance, type Appearance } from './style.js'
import { storageNotice } from './storage-notice.js'

export type Phase = 'starting' | 'active' | 'suspended' | 'closing' | 'disposed' | 'failed'
export type Route = { name: string; id?: string }
export interface AppSession {
  readonly ready: Promise<void>
  readonly state: Phase
  readonly canGoBack: boolean
  handleBack(): BackResult
  suspend(): Promise<void>
  resume(): Promise<void>
  flush(): Promise<void>
  retry(): Promise<void>
  close(): Promise<'closed' | 'blocked'>
  dispose(): Promise<void>
}

type Options = {
  key: string
  editor?: EditorFactory
  images?: ImageAssets
  icons?: IconAssets
  recycleRowButtons?: boolean
  onStorageError?: (reason: unknown, operation?: StorageOperation) => void
}
export type Start<M> = Options & {
  root: HTMLElement
  source: ModuleSource
  initial: M
  beforeClose?: () => boolean | Promise<boolean>
}
type Mounted<M> = {
  dispatch(event: { action: M }): void
  refresh(): void
  readonly dirty?: boolean
  readonly canGoBack?: boolean
  handleBack?(): BackResult
  setInputEnabled?(enabled: boolean): void
  setSuspended?(value: boolean): void
  flush?(): Promise<void>
  retry?(): Promise<void>
  dispose(): void | Promise<void>
}
export type Mount<M> = (
  root: HTMLElement,
  source: ModuleSource,
  initial: M,
  options: Options & {
    signal: AbortSignal
    externalBack: boolean
    onNavigationChange: () => void
  },
) => Promise<Mounted<M>>

export type Context = { appId: string; scope: string; appearance: Appearance; route?: Route }
export type Channel = {
  connect(session: AppSession, change: (mode: Appearance) => void, signal: AbortSignal): Promise<Context>
  ready(value: boolean): void
  navigation(value: boolean): void
  failure(error: unknown): void
  disconnect(outcome?: 'closed' | 'failed'): void
}

// The symbol also protects a document containing independent copies of the SDK.
// Store only a reservation, never the model, dispatch function or module.
const owner = Symbol.for('sloy.activeSession')
export function reserve(doc: Document) {
  if (Reflect.has(doc, owner)) throw failure('already_active')
  Object.defineProperty(doc, owner, { value: true, configurable: true })
  return () => {
    Reflect.deleteProperty(doc, owner)
  }
}
export function failure(code: string) {
  return Object.assign(new Error(code), { code })
}

// Publish the result before running callbacks. An abort listener can
// synchronously call dispose again, even while the mount is still pending.
function once<Args extends unknown[]>(operation: (...args: Args) => Promise<void>) {
  let pending: Promise<void> | undefined
  return (...args: Args) => {
    if (!pending) {
      let start!: (value: Promise<void>) => void
      pending = new Promise<void>(resolve => {
        start = resolve
      })
      start(operation(...args))
    }
    return pending
  }
}

export function session<M>(
  mount: Mount<M>,
  options: Start<M>,
  channel?: Channel,
  mapRoute?: (route: Route) => M | undefined,
): AppSession {
  const { root, source, initial, key, beforeClose, editor, images, icons, recycleRowButtons } = options
  const controller = new AbortController()
  const { signal } = controller
  let phase: Phase = 'starting'
  let appearance: ReturnType<typeof bindAppearance> | undefined
  let release: (() => void) | undefined
  let app: Mounted<M> | undefined
  let closing: Promise<'closed' | 'blocked'> | undefined
  let originalInert = false
  let pageHidden = false
  const visible = () => !pageHidden && !root.ownerDocument.hidden
  const notices = storageNotice(
    () => (app?.retry ? api.retry() : undefined),
    () => !!app?.retry,
  )
  const check = () => signal.throwIfAborted()
  const input = (enabled: boolean) => {
    const interactive = enabled && visible()
    root.inert = originalInert || !interactive
    app?.setInputEnabled?.(interactive)
  }
  const notify = () => {
    if (app && phase !== 'starting' && phase !== 'disposed') channel?.navigation(!!app.canGoBack)
  }
  // Cleaning a failed mount and explicit disposal can race. Only one path owns
  // the resources, including the database of a late, uncancellable mount.
  const clean = once(async () => {
    try {
      await app?.dispose()
    } finally {
      app = undefined
      notices.dispose()
      appearance?.dispose()
      if (release) root.inert = originalInert
    }
  })
  // The reservation also protects the native callback. Never let a new
  // session capture a previous session's onmessage while detaching it.
  function finish(outcome?: 'closed' | 'failed') {
    if (!release) return
    try {
      channel?.disconnect(outcome)
    } finally {
      release()
      release = undefined
    }
  }
  async function begin() {
    try {
      release = reserve(root.ownerDocument)
      originalInert = root.inert
      // Local models have no environment driver. Guard interaction here for
      // all mounts, including a host resume that precedes pageshow.
      const sync = () => {
        if (phase === 'active') input(true)
      }
      window.addEventListener(
        'pagehide',
        () => {
          pageHidden = true
          sync()
        },
        { signal },
      )
      window.addEventListener(
        'pageshow',
        () => {
          pageHidden = false
          sync()
        },
        { signal },
      )
      root.ownerDocument.addEventListener('visibilitychange', sync, { signal })
      const context = channel
        ? await channel.connect(api, mode => appearance?.setMode(mode), signal)
        : undefined
      check()
      appearance = bindAppearance(context?.appearance)
      const storageKey = context ? JSON.stringify(['sloy', 1, context.appId, context.scope, key]) : key
      app = await mount(root, source, initial, {
        key: storageKey,
        editor,
        images,
        icons,
        recycleRowButtons,
        signal,
        externalBack: !!channel,
        onNavigationChange: notify,
        onStorageError: options.onStorageError ?? notices.report,
      })
      notices.refresh()
      check()
      const action = context?.route ? mapRoute?.(context.route) : undefined
      check()
      if (action !== undefined) app.dispatch({ action })
      check()
      phase = 'active'
      if (!visible()) input(false)
      channel?.ready(!!app.canGoBack)
    } catch (error) {
      const canceled = signal.aborted
      phase = canceled ? 'disposed' : 'failed'
      if (!canceled) controller.abort(error)
      try {
        await clean()
      } finally {
        try {
          if (!canceled) channel?.failure(error)
        } finally {
          finish()
        }
      }
      if (canceled) check()
      throw error
    }
  }
  const active = () => {
    if (!app || phase === 'disposed' || phase === 'failed' || phase === 'starting') throw failure('busy')
    return app
  }
  async function requestClose(previous: 'active' | 'suspended'): Promise<'closed' | 'blocked'> {
    try {
      // Yield before entering user code so a reentrant close shares this promise.
      await Promise.resolve()
      check()
      if (beforeClose && !(await beforeClose())) return 'blocked'
      check()
      if (api.canGoBack) return 'blocked'
      do {
        await api.flush()
        check()
      } while (app?.dirty)
      if (api.canGoBack) return 'blocked'
      await dispose(true)
      return 'closed'
    } finally {
      closing = undefined
      if (phase === 'closing') {
        phase = previous
        input(previous === 'active')
      }
    }
  }
  let ready: Promise<void>, startingWork: Promise<void>
  const dispose = once(async (finishingClose: boolean = false) => {
    const starting = phase === 'starting'
    phase = 'disposed'
    controller.abort()
    if (starting) await startingWork.catch(() => {})
    let completed = false
    try {
      await clean()
      completed = true
    } finally {
      finish(finishingClose ? (completed ? 'closed' : 'failed') : undefined)
    }
  })
  const api: AppSession = {
    get ready() {
      return ready
    },
    get state() {
      return phase
    },
    get canGoBack() {
      return phase !== 'disposed' && !!app?.canGoBack
    },
    handleBack() {
      if (phase !== 'active' || !visible()) return 'blocked'
      const result = app?.handleBack?.() ?? 'unhandled'
      notify()
      return result
    },
    async suspend() {
      if (phase === 'suspended') return
      if (phase !== 'active') throw failure('busy')
      phase = 'suspended'
      input(false)
      app?.setSuspended?.(true)
      await api.flush()
    },
    async resume() {
      if (phase === 'active') return
      if (phase !== 'suspended') throw failure('busy')
      phase = 'active'
      app?.setSuspended?.(false)
      app?.refresh()
      input(true)
      notify()
    },
    async flush() {
      await active().flush?.()
    },
    async retry() {
      await active().retry?.()
    },
    close() {
      if (closing) return closing
      if ((phase !== 'active' && phase !== 'suspended') || api.canGoBack) return Promise.resolve('blocked')
      const previous = phase
      phase = 'closing'
      closing = requestClose(previous)
      input(false)
      return closing
    },
    dispose: () => dispose(),
  }
  // A third-party mount can ignore cancellation. Notify waiters immediately,
  // but reserve the document until that mount has returned and been disposed.
  ready = new Promise<void>((resolve, reject) => {
    const abort = () => {
      if (phase === 'disposed') reject(signal.reason)
    }
    signal.addEventListener('abort', abort, { once: true })
    startingWork = begin()
    startingWork.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
  })
  return api
}

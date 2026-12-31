import type { StorageOperation } from './record-host.js'
import { button, h, keyId } from './dom.js'
import { visibleTrigger } from './back.js'
import { toast } from './surfaces.js'
import { StorageConflictError, onStorageEvents } from './storage-failure.js'

const warning = {
  write: 'Не удалось сохранить данные на устройстве.',
  load: 'Не удалось открыть данные на устройстве.',
  search: 'Не удалось завершить поиск.',
}
const direct = Symbol('storage')

type Failure = { conflicting: boolean; message: string }
type Attempt = { write: boolean; tainted: boolean }

function noticeHost(): HTMLElement {
  const dialog = document.querySelector<HTMLElement>('dialog[open]:last-of-type')
  if (dialog) return dialog
  const tabs = '.sl-tabs[data-dock]:not([hidden], [inert], [hidden] *, [inert] *)'
  const focused = document.activeElement?.closest<HTMLElement>(tabs)
  if (focused) return focused
  const roots = document.querySelectorAll<HTMLElement>(tabs)
  return roots.length === 1 ? roots[0] : document.body
}

export function storageNotice(
  retry: () => Promise<void> | undefined,
  canRetry: () => boolean = () => true,
) {
  const owner = new AbortController()
  const { signal } = owner
  const failures = new Map<object | symbol, Failure>()
  let attempt: Attempt | undefined
  let clearWrite: (() => void) | undefined
  let updateRetry: (() => void) | undefined
  let writeEl: HTMLDivElement | undefined
  let shown: { message: string; conflicting: boolean } | undefined
  let observer: MutationObserver | undefined
  let overflow: ResizeObserver | undefined
  let checkOverflow: (() => void) | undefined
  let savedToast: AbortController | undefined
  let origin: HTMLElement | undefined
  let suspendedFocus: HTMLElement | undefined

  const retryAvailable = () => {
    try {
      return canRetry()
    } catch {
      return false
    }
  }
  const cancelSaved = () => {
    savedToast?.abort()
    savedToast = undefined
  }
  const showSaved = () => {
    if (signal.aborted) return
    cancelSaved()
    const controller = new AbortController()
    savedToast = controller
    toast('Сохранено', undefined, 3400, controller.signal)
  }
  const hasConflict = () => {
    for (const failure of failures.values()) if (failure.conflicting) return true
    return false
  }
  const topFailure = () => {
    let retryable: Failure | undefined
    for (const failure of failures.values()) {
      if (failure.conflicting) return failure
      retryable ??= failure
    }
    return retryable
  }
  const finishRetry = (current: Attempt) => {
    if (attempt === current) attempt = undefined
  }
  const runRetry = (write = false) => {
    if (attempt || signal.aborted) return
    const current: Attempt = { write, tainted: false }
    attempt = current
    let pending: Promise<void> | undefined
    try {
      pending = retry()
    } catch {
      finishRetry(current)
      return
    }
    if (!pending) {
      finishRetry(current)
      return
    }
    void pending
      .then(
        () => {
          if (!current.write || signal.aborted || attempt !== current || current.tainted || hasConflict())
            return
          // A simple custom mount has no standard host source; its resolved retry confirms it.
          failures.delete(direct)
          if (failures.size) {
            syncWrite()
            return
          }
          clearWrite?.()
          showSaved()
        },
        () => {},
      )
      .finally(() => finishRetry(current))
  }
  const sync = () => {
    const el = writeEl
    if (!el || signal.aborted) return
    const host = noticeHost()
    if (el.parentElement !== host) host.append(el)
    const transient = Array.from(document.querySelectorAll('.sl-toast:not([data-sl-storage])')).some(
      node => node.getClientRects().length > 0,
    )
    if (transient) {
      if (el.contains(document.activeElement)) suspendedFocus = document.activeElement as HTMLElement
      el.style.display = 'none'
      return
    }
    el.style.display = ''
    checkOverflow?.()
    const focus = suspendedFocus
    suspendedFocus = undefined
    if (focus && document.activeElement === document.body && visibleTrigger(focus))
      queueMicrotask(() => {
        if (document.activeElement === document.body && visibleTrigger(focus))
          focus.focus({ preventScroll: true })
      })
  }
  const showWrite = (message: string, conflicting: boolean) => {
    clearWrite?.()
    shown = { message, conflicting }
    const text = h('span', '', message)
    const el = h('div', {
      class: 'sl-toast',
      role: 'status',
      'aria-atomic': 'true',
      'data-sl-storage': '',
    })
    el.append(text)
    if (!conflicting) {
      text.id = 'sl-toast-' + keyId()
      let command: HTMLButtonElement | undefined
      updateRetry = () => {
        if (retryAvailable()) {
          if (!command) {
            command = button('Повторить', 'Повторить', () => runRetry(true))
            command.setAttribute('aria-describedby', text.id)
            el.append(command)
          }
        } else {
          command?.remove()
          command = undefined
        }
      }
      updateRetry()
    }
    el.addEventListener('focusin', event => {
      const from = event.relatedTarget
      if (!(from instanceof Node && el.contains(from)))
        origin = from instanceof HTMLElement ? from : undefined
    })
    writeEl = el
    checkOverflow = () => {
      if (writeEl !== el) return
      if (text.scrollHeight > text.clientHeight && getComputedStyle(text).overflowY === 'auto')
        text.tabIndex = 0
      else text.removeAttribute('tabindex')
    }
    overflow = new ResizeObserver(checkOverflow)
    overflow.observe(text)
    clearWrite = () => {
      if (writeEl !== el) return
      observer?.disconnect()
      observer = undefined
      overflow?.disconnect()
      overflow = undefined
      checkOverflow = undefined
      shown = undefined
      const restore = el.contains(document.activeElement) && origin
      el.remove()
      writeEl = undefined
      clearWrite = undefined
      updateRetry = undefined
      suspendedFocus = undefined
      origin = undefined
      if (restore)
        queueMicrotask(() => {
          if (
            document.activeElement === document.body &&
            visibleTrigger(restore) &&
            !restore.closest('[inert],[aria-hidden=true],[aria-disabled=true]')
          )
            restore.focus({ preventScroll: true })
        })
    }
    observer = new MutationObserver(sync)
    observer.observe(document, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['open', 'hidden', 'inert'],
    })
    sync()
  }
  const syncWrite = () => {
    if (signal.aborted) return
    const next = topFailure()
    if (!next) {
      clearWrite?.()
      return
    }
    if (shown?.conflicting === next.conflicting && shown.message === next.message) {
      if (!next.conflicting) updateRetry?.()
      return
    }
    showWrite(next.message, next.conflicting)
  }
  const saved = (source: object) => {
    if (signal.aborted) return
    if (!failures.delete(source)) return
    syncWrite()
  }
  const released = (source: object) => {
    if (signal.aborted) return
    if (!failures.delete(source)) return
    if (attempt) attempt.tainted = true
    syncWrite()
  }
  const handle = (error: unknown, operation: StorageOperation | undefined, source?: object) => {
    if (signal.aborted) return
    cancelSaved()
    if (attempt) attempt.tainted = true
    const conflicting = error instanceof StorageConflictError
    const kind = operation ?? 'write'
    if (kind !== 'write') {
      // A read waits for the blocked write queue, so the write warning is already
      // the blocking error. Keep it and don't offer a second retry for the read.
      if (failures.size) return
      toast(
        conflicting ? error.message : warning[kind],
        conflicting || !retryAvailable() ? undefined : { label: 'Повторить', run: runRetry },
        9000,
        signal,
      )
      return
    }
    const key = source ?? direct
    const previous = failures.get(key)
    if (!previous?.conflicting || conflicting)
      failures.set(key, {
        conflicting,
        message: conflicting ? error.message : warning.write,
      })
    syncWrite()
  }
  const report = (error: unknown, operation: StorageOperation = 'write') => handle(error, operation)
  const unbindEvents = onStorageEvents(report, {
    report: (reason, operation, source) => handle(reason, operation, source),
    saved,
    released,
  })
  document.addEventListener('focusin', sync, { signal })
  return {
    report,
    refresh() {
      if (!signal.aborted) updateRetry?.()
    },
    get hasWriteWarning() {
      return writeEl !== undefined
    },
    dispose() {
      cancelSaved()
      owner.abort()
      unbindEvents()
      clearWrite?.()
      failures.clear()
      attempt = undefined
    },
  }
}

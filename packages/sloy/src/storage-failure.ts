import type { StorageOperation } from './record-host.js'

type StorageHandlers = {
  report(reason: unknown, operation: StorageOperation | undefined, source: object): void
  saved(source: object): void
  released(source: object): void
}

const handlers = new WeakMap<object, StorageHandlers>()

export class StorageConflictError extends Error {
  constructor(
    message = 'Данные изменены в другом окне. Скопируйте свои изменения и откройте приложение заново.',
  ) {
    super(message)
    this.name = 'SloyConflictError'
  }
}

/** Internal: an ambiguous handoff was resolved to the latest saved version. */
export class StorageRecoveryError extends StorageConflictError {
  constructor() {
    super(
      'Не удалось автоматически восстановить изменения после перезагрузки. Открыта последняя сохранённая версия.',
    )
    this.name = 'SloyRecoveryConflictError'
  }
}

export function onStorageEvents(report: object, value: StorageHandlers): () => void {
  handlers.set(report, value)
  return () => {
    if (handlers.get(report) === value) handlers.delete(report)
  }
}

/** Bind a standard host's reports and confirmations to one source instance.
 * Arbitrary callbacks still receive only the arguments passed by the host. */
export function storageSource<Args extends [reason: unknown, ...rest: StorageOperation[]]>(
  report: ((...args: Args) => void) | undefined,
) {
  if (!report) return undefined
  const source = {}
  return {
    report(...args: Args) {
      const target = handlers.get(report)
      if (target) target.report(args[0], args[1], source)
      else report(...args)
    },
    saved() {
      handlers.get(report)?.saved(source)
    },
    released() {
      handlers.get(report)?.released(source)
    },
  }
}

export function unsavedGuard(): (active: boolean) => void {
  let active = false
  const beforeUnload = (event: BeforeUnloadEvent) => {
    event.preventDefault()
    event.returnValue = ''
  }

  return next => {
    if (next === active || typeof window === 'undefined') return
    active = next
    if (active) window.addEventListener('beforeunload', beforeUnload)
    else window.removeEventListener('beforeunload', beforeUnload)
  }
}

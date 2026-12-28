import type { StorageOperation } from './record-host.js'
import { toast } from './surfaces.js'

const warning = {
  write: 'Не удалось сохранить данные на устройстве.',
  load: 'Не удалось открыть данные на устройстве.',
  search: 'Не удалось завершить поиск.',
}

export function storageNotice(retry: () => Promise<void> | undefined) {
  const owner = new AbortController()
  const { signal } = owner
  return {
    report(_error: unknown, operation: StorageOperation = 'write') {
      if (signal.aborted) return
      toast(
        warning[operation],
        {
          label: 'Повторить',
          run: () =>
            retry()?.then(
              () => {
                if (!signal.aborted && operation === 'write') toast('Сохранено', undefined, 3400, signal)
              },
              () => {
                /* The store reports a failed retry. */
              },
            ),
        },
        9000,
        signal,
      )
    },
    dispose: () => owner.abort(),
  }
}

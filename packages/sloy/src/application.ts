import type { ImageAssets } from './picture.js'
import type { IconAssets } from './symbol.js'
import type { EditorFactory } from './editor-model.js'
import type { StorageOperation } from './store.js'
import { h } from './dom.js'
import { bindAppearance } from './style.js'
import { reserve } from './session.js'
import { storageNotice } from './storage-notice.js'
import { toast } from './surfaces.js'
import { retryLaunch } from './pwa-retry.js'
import { buildId, requireStandalone, watchReleases } from './pwa.js'

type Host = {
  dispose(): void | Promise<void>
  flush?(): Promise<void>
  retry?(): Promise<void>
}
type Mount = (
  root: HTMLElement,
  source: string,
  initial: string,
  options: {
    key: string
    images?: ImageAssets
    icons?: IconAssets
    editor?: EditorFactory
    recycleRowButtons?: boolean
    onStorageError(error: unknown, operation?: StorageOperation): void
    signal?: AbortSignal
  },
) => Promise<Host>

/** Shared entry point for generated projects. Passing the mount function
 * explicitly keeps the records, editor and media code out of small apps. */
export async function launchApp(
  mount: Mount,
  {
    key,
    images,
    icons,
    editor,
    recycleRowButtons,
    onStartError,
    development = false,
    source = './app.wasm',
    initial = 'Start',
    root = document.getElementById('app'),
  }: {
    key: string
    images?: ImageAssets
    icons?: IconAssets
    /** Opt into document editing with mountLocal or mountScene. */
    editor?: EditorFactory
    /** Reuse untouched plain buttons removed from a fixed-height list. */
    recycleRowButtons?: boolean
    /** Receive the underlying startup failure locally. In production the
     * retry screen never prints application data or request URLs. */
    onStartError?: (error: unknown) => void
    development?: boolean
    source?: string
    initial?: string
    root?: HTMLElement | null
  },
) {
  if (!root) throw new Error('Нет корневого элемента Sloy')
  const release = reserve(root.ownerDocument)
  const appearance = bindAppearance()
  const owner = new AbortController()
  let app: Host | undefined
  const notices = storageNotice(
    () => app?.retry?.(),
    () => !!app?.retry,
  )
  let releases: Awaited<ReturnType<typeof watchReleases>> | undefined
  const clean = () => {
    owner.abort()
    releases?.dispose()
    notices.dispose()
    appearance.dispose()
    release()
  }
  const start = async () => {
    app = await mount(root, source, initial, {
      key,
      images,
      icons,
      editor,
      recycleRowButtons,
      signal: owner.signal,
      onStorageError: notices.report,
    })
    notices.refresh()
  }
  const install = async () => {
    root.replaceChildren(
      h(
        'section',
        'install sl-install',
        h('img', { src: './icon.svg', alt: '', width: 76, height: 76 }),
        h('h1', '', document.title),
        'standalone' in navigator
          ? h(
              'ol',
              '',
              h('li', '', 'В меню страницы Safari выберите «Поделиться».'),
              h(
                'li',
                '',
                'Нажмите «Добавить на экран „Домой“». Если пункта нет, нажмите «Показать больше».',
              ),
              h(
                'li',
                '',
                'Включите «Открыть как веб-приложение», если такой переключатель есть, и нажмите «Добавить».',
              ),
            )
          : h('p', '', 'Установите приложение через меню браузера.'),
        h('p', '', 'Затем откройте приложение с иконки.'),
      ),
    )
  }
  try {
    if (development) await start()
    else {
      await requireStandalone(start, install, owner.signal)
      releases = await watchReleases({
        installer: !app,
        beforeReload: () => app?.flush?.(),
        onAvailable: apply =>
          toast(
            'Есть новая версия',
            {
              label: 'Обновить',
              run: () =>
                apply().catch(() => {
                  if (!owner.signal.aborted && !notices.hasWriteWarning)
                    toast('Не удалось обновить приложение', undefined, 3400, owner.signal)
                }),
            },
            3400,
            owner.signal,
          ),
      })
    }
  } catch (error) {
    try {
      await app?.dispose()
    } finally {
      clean()
    }
    if (app) throw error
    root.replaceChildren(
      h(
        'section',
        'install sl-install',
        h('h1', { role: 'alert' }, 'Не удалось открыть приложение'),
        h(
          'p',
          '',
          development
            ? error instanceof Error
              ? error.message
              : String(error)
            : 'При повторной попытке приложение проверит, есть ли обновление.',
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'sl-button',
            onclick: (event: MouseEvent) =>
              buildId() ? retryLaunch(event.currentTarget as HTMLButtonElement) : location.reload(),
          },
          'Повторить',
        ),
      ),
    )
    onStartError?.(error)
  }
  if (app) {
    const mounted = app
    const dispose = mounted.dispose.bind(mounted)
    let done = false
    let result: void | Promise<void>
    mounted.dispose = () => {
      if (done) return result
      done = true
      try {
        const pending = dispose()
        if (pending) return (result = pending.finally(clean))
      } catch (error) {
        clean()
        throw error
      }
      clean()
    }
  }
  // The installer has no returned host. Keep its display mode and update
  // subscriptions for the document, including back-forward cache restores.
  return app
}

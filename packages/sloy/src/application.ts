import type { ImageAssets } from './picture.js'
import type { EditorFactory } from './editor-model.js'
import type { StorageOperation } from './store.js'
import { h } from './dom.js'
import { bindAppearance } from './style.js'
import { toast } from './surfaces.js'
import { requireStandalone, watchReleases } from './pwa.js'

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
    editor?: EditorFactory
    recycleRowButtons?: boolean
    onStorageError(error: unknown, operation?: StorageOperation): void
  },
) => Promise<Host>

/** Shared entry point for generated projects. Passing the mount function
 * explicitly keeps the records, editor and media code out of small apps. */
export async function launchApp(
  mount: Mount,
  {
    key,
    images,
    editor,
    recycleRowButtons,
    development = false,
    source = './app.wasm',
    initial = 'Start',
    root = document.getElementById('app'),
  }: {
    key: string
    images?: ImageAssets
    /** Opt into document editing with mountLocal or mountScene. */
    editor?: EditorFactory
    /** Reuse untouched plain buttons removed from a fixed-height list. */
    recycleRowButtons?: boolean
    development?: boolean
    source?: string
    initial?: string
    root?: HTMLElement | null
  },
) {
  if (!root) throw new Error('Нет корневого элемента Sloy')
  bindAppearance()
  let app: Host | undefined
  const start = async () => {
    app = await mount(root, source, initial, {
      key,
      images,
      editor,
      recycleRowButtons,
      onStorageError(error, operation = 'write') {
        console.error(error)
        const retry = app?.retry
        const message = {
          write: 'Не удалось сохранить данные на устройстве.',
          load: 'Не удалось открыть данные на устройстве.',
          search: 'Не удалось завершить поиск.',
        }
        toast(
          message[operation],
          retry && {
            label: 'Повторить',
            run: () =>
              retry().then(
                () => {
                  if (operation === 'write') toast('Сохранено')
                },
                () => {
                  /* already reported by the store */
                },
              ),
          },
          9000,
        )
      },
    })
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
      await requireStandalone(start, install)
      await watchReleases({
        installer: !app,
        beforeReload: () => app?.flush?.(),
        onAvailable: apply => toast('Есть новая версия', { label: 'Обновить', run: apply }),
      })
    }
  } catch (error) {
    if (app) throw error
    root.replaceChildren(
      h(
        'p',
        'install sl-install',
        'Не удалось открыть приложение. ' + (error instanceof Error ? error.message : String(error)),
      ),
    )
  }
  return app
}

import '@sloy/ui/base.css'
import './theme.css'
import {
  bindAppearance,
  h,
  mountLocal,
  requireStandalone,
  standalone,
  toast,
  watchReleases,
} from '@sloy/ui'

const root = document.querySelector<HTMLElement>('#app')!
bindAppearance()

async function boot() {
  await requireStandalone(
    async () => {
      await mountLocal(root, './packing.wasm', 'Start', {
        key: 'packing.v1',
        onStorageError: () => toast('Не удалось сохранить список. Проверьте свободное место.'),
      })
    },
    async () => {
      root.append(
        h(
          'section',
          'install',
          h('img', { src: './icon.svg', alt: '', width: 84, height: 84 }),
          h('h1', '', 'В дорогу'),
          h('p', '', 'Соберите вещи по списку и отметьте то, что уже в рюкзаке.'),
          h(
            'p',
            '',
            'В Safari выберите «Поделиться» → «На экран „Домой“». На компьютере установите приложение через меню браузера.',
          ),
          h('p', '', 'После установки откройте «В дорогу» с иконки.'),
        ),
      )
    },
  )
  if (import.meta.env.PROD) {
    await watchReleases({
      installer: !standalone(),
      onAvailable: apply => toast('Есть новая версия', { label: 'Обновить', run: apply }),
    })
  }
}

boot().catch(error =>
  root.replaceChildren(h('p', 'install', 'Не удалось открыть список. ' + error.message)),
)

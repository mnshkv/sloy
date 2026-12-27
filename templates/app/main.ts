import '@sloy/ui/base.css'
import './theme.css'
import { h, mountLocal, requireStandalone, toast, watchReleases } from '@sloy/ui'

const root = document.querySelector<HTMLElement>('#app')!
const theme = matchMedia('(prefers-color-scheme: dark)')
function appearance() {
  document.documentElement.dataset.theme = theme.matches ? 'dark' : 'light'
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', theme.matches ? '#28282c' : '#f3f3f6')
}
theme.addEventListener('change', appearance)
appearance()

async function mount() {
  await mountLocal(root, './app.wasm', 'Start', {
    key: 'sloy.example.v1',
    onStorageError: () => toast('Не удалось сохранить данные на устройстве.'),
  })
}
async function install() {
  root.replaceChildren(
    h(
      'section',
      'install',
      h('img', { src: './icon.svg', alt: '', width: 76, height: 76 }),
      h('h1', '', document.title),
      h(
        'p',
        '',
        'В Safari выберите «Поделиться» → «На экран „Домой“». На компьютере установите приложение через меню браузера.',
      ),
      h('p', '', 'Откройте приложение с иконки.'),
    ),
  )
}
async function boot() {
  // Only the Vite development server mounts inside a tab. Production has
  // no query-string bypass and never loads the model on the install page.
  if (import.meta.env.DEV) return mount()
  await requireStandalone(mount, install)
  await watchReleases({
    onAvailable: apply => toast('Есть новая версия', { label: 'Обновить', run: apply }),
  })
}
boot().catch(error =>
  root.replaceChildren(h('p', 'install', 'Не удалось открыть приложение. ' + error.message)),
)

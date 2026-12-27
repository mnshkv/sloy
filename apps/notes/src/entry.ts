import '@sloy/ui/shell.css'
import { button, compileModule, h, requireStandalone, toast, watchReleases } from '@sloy/ui'
import { problem } from './ui'

const root = document.getElementById('app')!
let pending: import('./install').PromptEvent | undefined
window.addEventListener(
  'beforeinstallprompt',
  event => {
    event.preventDefault()
    pending = event as import('./install').PromptEvent
  },
  { once: true },
)
window.addEventListener('unhandledrejection', e => problem(e.reason))
async function register(app?: import('./app').NotesApp) {
  if (!import.meta.env.PROD) return
  const releases = await watchReleases({
    installer: !app,
    beforeReload: () => app?.writer.flush(),
    allowInDialog: dialog => dialog.classList.contains('notes-settings'),
    onAvailable: apply => {
      if (app) {
        app.applyRelease = apply
        if (app.onReleaseReady) return app.onReleaseReady()
      }
      toast('Доступна новая версия', { label: 'Обновить', run: apply }, 14000)
    },
    onError: problem,
  })
  if (app) app.checkRelease = releases.check
}

async function boot() {
  try {
    await requireStandalone(
      async () => {
        const [{ run }, wasm] = await Promise.all([import('./main'), compileModule('./notes.wasm')])
        const app = await run(root, wasm)
        void register(app).catch(problem)
      },
      async () => {
        const { installPage } = await import('./install')
        installPage(root, pending)
        void register().catch(problem)
      },
    )
  } catch (e) {
    console.error(e)
    root.replaceChildren(
      h(
        'main',
        'launch',
        h(
          'div',
          'empty-state',
          h('h3', '', 'Не удалось открыть заметки'),
          h('p', 'tip', e instanceof Error ? e.message : 'Проверьте доступ к хранилищу браузера.'),
          button('Повторить', 'Повторить', () => location.reload(), 'sl-button'),
        ),
      ),
    )
  }
}
void boot()

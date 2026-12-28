import '@sloy/ui/scenes.css'
import '@sloy/ui/themes.css'
import './catalog.css'
import { mountApplication } from '@sloy/ui'
import { startWeb, startEmbedded, webViewTransport } from '@sloy/ui/host'

const root = document.getElementById('app')!
const options = { root, source: './app.wasm', initial: 'Start', key: 'mini-catalog.v1' }

// ready measures the interactive shell. Cache restoration and asynchronous
// fetches may deliver the first actual item at different points in time.
const first = new MutationObserver(() => {
  if (!root.querySelector('[data-sl-style="product"]')) return
  performance.mark('contentReady')
  first.disconnect()
})
async function launch() {
  root.replaceChildren()
  first.observe(root, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['data-sl-style'],
  })
  const session = import.meta.env.SLOY_EMBEDDED
    ? startEmbedded(mountApplication, { ...options, transport: webViewTransport() })
    : startWeb(mountApplication, options)
  try {
    await session.ready
    performance.mark('ready')
  } catch {
    first.disconnect()
    const message = document.createElement('p')
    message.setAttribute('role', 'alert')
    message.textContent = import.meta.env.SLOY_EMBEDDED
      ? 'Не удалось запустить каталог в контейнере.'
      : 'Не удалось открыть каталог. Проверьте подключение и доступ к данным сайта.'
    const retry = document.createElement('button')
    retry.type = 'button'
    retry.textContent = 'Повторить'
    retry.addEventListener('click', launch, { once: true })
    root.replaceChildren(message, retry)
    retry.focus()
  }
}
await launch()

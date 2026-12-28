import '@sloy/ui/base.css'
import '@sloy/ui/themes.css'
import './direct.css'
import './theme.css'
import { mountLocal } from '@sloy/ui'
import { startWeb } from '@sloy/ui/host'

const root = document.getElementById('app')!

async function launch() {
  root.replaceChildren()
  try {
    const session = startWeb<string>(mountLocal, {
      root,
      source: './app.wasm',
      initial: 'Start',
      key: 'sloy.example.v1',
    })
    await session.ready
  } catch {
    const panel = document.createElement('section')
    panel.className = 'sloy-launch-error'
    panel.setAttribute('role', 'alert')
    const message = document.createElement('p')
    message.textContent = 'Не удалось открыть приложение. Проверьте подключение к сети.'
    const retry = document.createElement('button')
    retry.type = 'button'
    retry.textContent = 'Повторить'
    retry.addEventListener('click', launch, { once: true })
    panel.append(message, retry)
    root.replaceChildren(panel)
    retry.focus()
    return
  }

  if (import.meta.env.SLOY_SHADERS) {
    try {
      const { enableMeshGradients } = await import('@sloy/ui/shaders')
      enableMeshGradients()
    } catch {
      // Keep the static background if the optional chunk is unavailable.
    }
  }
}

await launch()

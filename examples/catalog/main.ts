import '@sloy/ui/base.css'
import '@sloy/ui/themes.css'
import './theme.css'
import { bindAppearance, h, mountScene } from '@sloy/ui'

const root = document.querySelector<HTMLElement>('#catalog')!
bindAppearance()

try {
  await mountScene(root, './catalog.wasm', 'Start')
} catch (error) {
  root.replaceChildren(h('p', { role: 'alert' }, 'Не удалось открыть каталог. ' + String(error)))
  throw error
}

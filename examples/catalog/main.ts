import '@sloy/ui/base.css'
import './theme.css'
import { h, mountScene } from '@sloy/ui'

const root = document.querySelector<HTMLElement>('#catalog')!
const dark = matchMedia('(prefers-color-scheme: dark)')
function updateTheme() {
  document.documentElement.dataset.theme = dark.matches ? 'dark' : 'light'
}
updateTheme()
dark.addEventListener('change', updateTheme)

try {
  await mountScene(root, './catalog.wasm', 'Start')
} catch (error) {
  root.replaceChildren(h('p', { role: 'alert' }, 'Не удалось открыть каталог. ' + String(error)))
  throw error
}

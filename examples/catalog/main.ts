import '@sloy/ui/base.css'
import '@sloy/ui/themes.css'
import './theme.css'
import { bindAppearance, h, mountScene, documentEditor } from '@sloy/ui'
import coast from './coast.svg?inline'
import { enableMeshGradients } from '@sloy/ui/shaders'

const root = document.querySelector<HTMLElement>('#catalog')!
bindAppearance()
enableMeshGradients()

try {
  // The downloadable reference embeds the very same module as a data URL.
  // The served catalog keeps streaming compilation and separate caching.
  const source = import.meta.env.SLOY_CATALOG_MODULE ?? './catalog.wasm'
  await mountScene(root, source, 'Start', { editor: documentEditor(), images: { 'coast.svg': coast } })
} catch (error) {
  root.replaceChildren(h('p', { role: 'alert' }, 'Не удалось открыть каталог. ' + String(error)))
  throw error
}

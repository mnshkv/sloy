import '@sloy/ui/base.css'
import '@sloy/ui/themes.css'
import './theme.css'
import { bindAppearance, h, mountScene, documentEditor } from '@sloy/ui'

const root = document.querySelector<HTMLElement>('#catalog')!
bindAppearance()

try {
  // The downloadable reference embeds the very same module as a data URL.
  // The served catalog keeps streaming compilation and separate caching.
  const source = import.meta.env.SLOY_CATALOG_MODULE ?? './catalog.wasm'
  await mountScene(root, source, 'Start', { editor: documentEditor() })
} catch (error) {
  root.replaceChildren(h('p', { role: 'alert' }, 'Не удалось открыть каталог. ' + String(error)))
  throw error
}

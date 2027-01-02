import '@sloy/ui/core.css'
import '../shared/dom.css'
import { mountScene } from '@sloy/ui'

declare global {
  interface Window {
    atlasReport?: (text: string) => void
    atlasScroll?: (offset: number) => void
  }
}

const query = new URLSearchParams(location.search)
const mode = query.get('mode') ?? 'lazy'
const count = Number(query.get('count') ?? 1000)
const root = document.querySelector<HTMLElement>('#atlas')!
// Avoid top-level await: one initial entry chunk must finish evaluating
// before a lazily imported chunk can read its shared bindings.
void mountScene(root, './atlas.wasm', { Start: { mode, count } }, { recycleRowButtons: true }).then(() => {
  const field = root.querySelector('input')!
  field.autocapitalize = 'off'
  field.setAttribute('autocorrect', 'off')
  field.spellcheck = false
  const list = root.querySelector<HTMLElement>('.sl-page-scroll')!
  window.atlasScroll = offset => {
    list.scrollTop = offset
  }
  const status = root.querySelector<HTMLElement>('[data-sl-style="status"]')!
  const report = () => window.atlasReport?.(status.textContent ?? '')
  new MutationObserver(report).observe(status, {
    childList: true,
    subtree: true,
    characterData: true,
  })
  report()
})

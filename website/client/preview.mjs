import { one, all, appearance } from './utils.mjs'
export function connectPreview({ code, theme = 'hig', onResult, onTheme }) {
  const frame = one('.live')
  const failure = one('.preview-error')
  let ready = false,
    revision = 0
  function send(data) {
    frame.contentWindow.postMessage({ app: 'sloy', ...data }, location.origin)
  }
  function colors() {
    all('[data-theme-choice]').forEach(b =>
      b.setAttribute('aria-pressed', String(theme === b.dataset.themeChoice)),
    )
    if (ready) send({ action: 'colors', theme, mode: appearance() })
  }
  function run(nextCode) {
    code = nextCode
    ++revision
    if (ready) send({ action: 'run', code, revision })
  }
  addEventListener('message', event => {
    if (
      event.origin !== location.origin ||
      event.source !== frame.contentWindow ||
      event.data?.app !== 'sloy'
    )
      return
    const data = event.data
    if (data.action === 'ready' && !ready) {
      ready = true
      failure.hidden = true
      colors()
      run(code)
    } else if (data.action === 'failure') {
      failure.hidden = false
      failure.textContent = 'Не удалось загрузить модуль Wasm. Обновите страницу.'
      onResult?.({ error: 'Модуль не загружен' })
    } else if (data.action === 'result' && data.revision === revision) {
      frame.classList.add('loaded')
      onResult?.(data)
    } else if (data.action === 'height' && data.height > 0 && data.height <= 2000) {
      const height = Math.ceil(data.height) + 'px'
      if (frame.style.getPropertyValue('--frame-height') !== height)
        frame.style.setProperty('--frame-height', height)
    }
  })
  function choose(value) {
    theme = value
    colors()
    onTheme?.(theme)
  }
  for (const button of all('[data-theme-choice]'))
    button.addEventListener('click', () => choose(button.dataset.themeChoice))
  new MutationObserver(colors).observe(document.documentElement, { attributeFilter: ['data-scheme'] })
  colors()
  // Both sides may finish loading first, including on back/forward navigation.
  send({ action: 'hello' })
  return { run, choose }
}

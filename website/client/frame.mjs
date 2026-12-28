import { createPlayground } from '../playground/engine.mjs'
const doc = document.documentElement
const send = data => {
  if (parent !== window) parent.postMessage({ app: 'sloy', ...data }, location.origin)
}
if (new URL(location.href).searchParams.has('demo')) doc.classList.add('demo')
let state = 'loading',
  engine
addEventListener('message', event => {
  if (event.origin !== location.origin || event.source !== parent || event.data?.app !== 'sloy') return
  const { action, theme, mode, code, revision } = event.data
  if (action === 'hello' && state !== 'loading') send({ action: state })
  if (action === 'colors') {
    doc.dataset.slTheme = theme === 'material3' ? 'material3' : 'hig'
    doc.dataset.theme = mode === 'dark' ? 'dark' : 'light'
  }
  if (action === 'run' && state === 'ready') {
    try {
      engine.run(code)
      send({ action: 'result', revision })
    } catch (error) {
      send({ action: 'result', revision, error: error.message, line: error.line, column: error.column })
    }
  }
})
try {
  engine = await createPlayground(document.getElementById('app'))
  state = 'ready'
  if (doc.classList.contains('demo')) {
    const main = document.querySelector('main')
    let pending = 0,
      last = 0
    new ResizeObserver(() => {
      if (!pending)
        pending = requestAnimationFrame(() => {
          pending = 0
          const height = Math.ceil(main.getBoundingClientRect().height)
          if (height !== last) {
            last = height
            send({ action: 'height', height })
          }
        })
    }).observe(main)
  }
} catch {
  state = 'failure'
}
send({ action: state })

import hljs from 'highlight.js/lib/core'
import rust from 'highlight.js/lib/languages/rust'
import { connectPreview } from './preview.mjs'
import { one, all, copy, download, notify } from './utils.mjs'
import { agentTask } from '../agent.mjs'
import { presets, validate, exportRust } from '../playground/source.mjs'

hljs.registerLanguage('rust', rust)
const editor = one('#source'),
  select = one('#preset'),
  diagnostic = one('#diagnostic'),
  numbers = one('.line-numbers')
const highlight = one('.highlight'),
  zip = one('[data-zip]'),
  agent = one('[data-copy-agent]'),
  share = one('[data-share]'),
  full = one('[data-copy-rust]')
const cache = new Map()
const hash = location.hash.slice(1)
const shared = new URLSearchParams(hash)
let preset = presets.find(x => x.id === (shared.get('example') || hash)) || presets[0]
let theme = shared.get('theme') === 'material3' ? 'material3' : 'hig'
const limited = shared.get('code')?.length > 8192
let composing = false,
  timer
select.value = preset.id
editor.value = !limited && shared.has('code') ? shared.get('code') : preset.code
if (limited) notify('Слишком длинная ссылка. Открыт исходный пример.')
const bench = one('.workbench'),
  tabs = all('button[data-screen]')
function view(choice) {
  for (const tab of tabs) tab.setAttribute('aria-pressed', String(tab.dataset.screen === choice))
  bench.dataset.screen = choice
  requestAnimationFrame(scroll)
}
for (const tab of tabs) tab.onclick = () => view(tab.dataset.screen)
view(shared.get('view') === 'code' ? 'code' : 'preview')
function status({ error, line, column }) {
  if (error) view('code')
  diagnostic.classList.toggle('problem', !!error)
  diagnostic.textContent = error ? (line ? `${line}:${column} · ` : '') + error : 'Пример запущен'
  for (const button of [zip, share, full, agent]) button.disabled = !!error
}
const frame = connectPreview({
  theme,
  code: editor.value,
  onResult: status,
  onTheme: value => {
    theme = value
  },
})
function scroll() {
  const x = editor.scrollLeft,
    y = editor.scrollTop
  highlight.scrollTop = y
  highlight.scrollLeft = x
  numbers.scrollTop = y
}
function paint() {
  const code = editor.value
  const node = one('code', highlight)
  // Highlight.js escapes the input. No user markup is interpreted as HTML.
  node.innerHTML = hljs.highlight(code + '\n', { language: 'rust', ignoreIllegals: true }).value
  numbers.textContent = code
    .split('\n')
    .map((_, i) => i + 1)
    .join('\n')
  scroll()
}
function run() {
  clearTimeout(timer)
  try {
    validate(editor.value)
    frame.run(editor.value)
  } catch (error) {
    status({ error: error.message, line: error.line, column: error.column })
  }
}
function edit() {
  if (composing) return
  paint()
  clearTimeout(timer)
  timer = setTimeout(run, 230)
}
function switchCode(code) {
  editor.value = code
  editor.scrollTop = editor.scrollLeft = 0
  paint()
  run()
}
editor.addEventListener('input', edit)
editor.addEventListener('compositionstart', () => {
  composing = true
  clearTimeout(timer)
})
editor.addEventListener('compositionend', () => {
  composing = false
  edit()
})
editor.addEventListener('scroll', scroll)
addEventListener('resize', scroll)
editor.addEventListener('keydown', event => {
  if (event.isComposing) return
  if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
    event.preventDefault()
    run()
  }
})
select.addEventListener('change', () => {
  cache.set(preset.id, editor.value)
  preset = presets.find(item => item.id === select.value)
  history.replaceState(null, '', '#' + preset.id)
  switchCode(cache.get(preset.id) ?? preset.code)
})
one('[data-reset]').onclick = () => {
  switchCode(preset.code)
  history.replaceState(null, '', '#' + preset.id)
}
one('[data-apply]').onclick = () => {
  view('preview')
  run()
}
one('[data-copy-expression]').onclick = () => copy(editor.value)
full.onclick = () => {
  try {
    copy(exportRust(editor.value, { theme }))
  } catch (err) {
    status({ error: err.message, line: err.line, column: err.column })
  }
}
for (const button of all('[data-size]'))
  button.onclick = () => {
    one('.output-stage').dataset.mode = button.dataset.size
    for (const option of all('[data-size]')) option.setAttribute('aria-pressed', String(option === button))
  }
share.onclick = () => {
  const url = new URL(location.href)
  const params = new URLSearchParams({ example: preset.id, theme })
  if (editor.value !== preset.code) params.set('code', editor.value)
  url.hash = params.toString()
  copy(url.href)
}
const project = () => ({ name: 'SloyPlayground', template: 'minimal', compact: true, theme })
agent.onclick = () => {
  try {
    validate(editor.value)
    copy(agentTask(project(), preset.id), one('.copy-modal'))
  } catch (error) {
    status({ error: error.message, line: error.line, column: error.column })
  }
}
zip.onclick = () => {
  try {
    const code = exportRust(editor.value, { theme })
    download(zip, { ...project(), rust: code })
  } catch (error) {
    status({ error: error.message, line: error.line, column: error.column })
  }
}
paint()

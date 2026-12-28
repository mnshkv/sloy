import { one, download, copy } from './utils.mjs'
import { agentTask } from '../agent.mjs'
import { templates, optionsFor, createCommand, validName, themes, targets } from '../shared.mjs'
const form = one('.setup'),
  folder = one('#project-name'),
  button = one('[data-zip]'),
  agent = one('[data-copy-agent]')
const params = new URLSearchParams(location.search)
const field = name => form.elements.namedItem(name)
if (templates.some(item => item.id === params.get('template')))
  field('template').value = params.get('template')
if (themes.includes(params.get('theme'))) field('theme').value = params.get('theme')
if (targets.includes(params.get('target'))) field('target').value = params.get('target')
const hints = {
  pwa: 'Установка на экран «Домой», офлайн-режим и обновления.',
  web: 'Прямой запуск по ссылке или в обычном WebView без установки.',
  embedded: 'Для WKWebView и Android WebView с каналом Sloy. В разработке запускается имитатор.',
}
let options
function update() {
  const id = field('template').value,
    theme = field('theme').value,
    name = folder.value
  const target = field('target').value
  one('#target-hint').textContent = hints[target]
  const item = templates.find(x => x.id === id)
  const valid = validName(name)
  one('#project-title').textContent = valid ? name : 'Ваш проект'
  one('#project-info').textContent = item.desc
  one('#name-error').hidden = valid
  folder.setAttribute('aria-invalid', String(!valid))
  options = valid ? optionsFor(id, theme, name, target) : null
  button.disabled = !options
  agent.disabled = !options
  for (const copyButton of form.parentElement.querySelectorAll('[data-copy-code]'))
    copyButton.disabled = !options
  one('#install-cmd').textContent = options
    ? createCommand(options, document.documentElement.dataset.registry)
    : 'Укажите название папки'
  one('#launch-cmd').textContent = valid
    ? 'cd ' + name + '\nnpm ci\nnpm run ' + (target === 'embedded' ? 'dev:mock' : 'dev')
    : 'Укажите название папки'
  history.replaceState(
    null,
    '',
    '?template=' + id + '&theme=' + theme + (target === 'pwa' ? '' : '&target=' + target),
  )
}
form.addEventListener('input', update)
form.addEventListener('submit', event => {
  event.preventDefault()
  if (options) button.click()
})
button.addEventListener('click', () => {
  if (options) download(button, options)
})
agent.addEventListener('click', () => {
  if (options) copy(agentTask(options), one('.copy-modal'))
})
update()

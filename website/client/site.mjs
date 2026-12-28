import { one, all, base, appearance, media, copy } from './utils.mjs'
const root = document.documentElement
const modeButton = one('[data-appearance]')
function themeStatus() {
  const mode = appearance()
  modeButton.setAttribute('aria-label', mode === 'light' ? 'Включить тёмную тему' : 'Включить светлую тему')
  root.dataset.scheme = mode
}
modeButton.addEventListener('click', () => {
  root.dataset.appearance = appearance() === 'dark' ? 'light' : 'dark'
  try {
    localStorage.setItem('sloy.appearance', root.dataset.appearance)
  } catch {}
  themeStatus()
})
media.addEventListener('change', themeStatus)
themeStatus()
const menu = one('.nav-toggle')
const menuOpen = () => menu.getAttribute('aria-expanded') === 'true'
function openMenu(open) {
  menu.setAttribute('aria-expanded', String(open))
  one('#nav').classList.toggle('open', open)
}
menu.addEventListener('click', () => openMenu(!menuOpen()))
document.addEventListener('click', event => {
  if (menuOpen() && !menu.contains(event.target)) openMenu(false)
  const button = event.target.closest('[data-copy-code]')
  if (!button) return
  const code = one('code', button.closest('.code-block'))
  if (code.textContent) copy(code.textContent.trimEnd())
})
document.addEventListener('focusin', event => {
  if (!one('.mast').contains(event.target)) openMenu(false)
})
const sidebar = one('.side-sections')
if (sidebar) {
  const small = matchMedia('(max-width: 840px)')
  const toggle = () => {
    sidebar.open = !small.matches
  }
  small.addEventListener('change', toggle)
  toggle()
  const links = all('.outline a')
  const sections = links.map(link => document.getElementById(decodeURIComponent(link.hash.slice(1))))
  let current = -1,
    pending = false
  function update() {
    let next = -1
    for (let i = 0; i < sections.length; ++i) {
      if (sections[i] && sections[i].getBoundingClientRect().top <= 132) next = i
    }
    if (next !== current) {
      links[current]?.removeAttribute('aria-current')
      links[next]?.setAttribute('aria-current', 'location')
      current = next
    }
    pending = false
  }
  const queue = () => {
    if (!pending) {
      pending = true
      requestAnimationFrame(update)
    }
  }
  addEventListener('scroll', queue, { passive: true })
  addEventListener('resize', queue)
  update()
}

const dialog = one('.search-modal'),
  input = one('input', dialog),
  hits = one('#hits'),
  info = one('.search-status')
const clean = s => s.toLowerCase().replaceAll('ё', 'е').replace(/\s+/g, ' ').trim()
let index,
  active = 0,
  rows = []
function select(i, scroll = false) {
  if (!rows.length) return
  rows[active]?.setAttribute('aria-selected', 'false')
  active = (i + rows.length) % rows.length
  rows[active].setAttribute('aria-selected', 'true')
  input.setAttribute('aria-activedescendant', rows[active].id)
  if (scroll) rows[active].scrollIntoView({ block: 'nearest' })
}
function line(tag, text, query) {
  const el = document.createElement(tag)
  const pos = query ? clean(text).indexOf(query) : -1
  if (pos < 0) el.textContent = text
  else {
    const mark = document.createElement('mark')
    mark.textContent = text.slice(pos, pos + query.length)
    el.append(text.slice(0, pos), mark, text.slice(pos + query.length))
  }
  return el
}
function results() {
  if (!index) return
  const query = clean(input.value),
    tokens = query.split(' ').filter(Boolean)
  const found = query
    ? index
        .map(entry => {
          let score = 0
          for (const token of tokens) {
            if (entry.heading.includes(token)) score += 10
            else if (entry.body.includes(token)) score += 1
            else return null
          }
          if (entry.heading.startsWith(query)) score += 20
          return { entry, score }
        })
        .filter(Boolean)
        .sort((a, b) => b.score - a.score)
        .map(r => r.entry)
    : index.filter(e => e.first)
  rows = found.slice(0, 20).map((entry, i) => {
    const a = document.createElement('a')
    a.setAttribute('role', 'option')
    a.id = 'hit-' + i
    a.tabIndex = -1
    a.href = new URL(entry.path, base)
    a.setAttribute('aria-selected', 'false')
    a.append(line('small', entry.guide, ''), line('strong', entry.title, query))
    const match = entry.body.indexOf(query)
    const left = Math.max(0, match - 48)
    const text =
      (left ? '…' : '') + entry.text.slice(left, left + 135) + (entry.text.length > left + 135 ? '…' : '')
    if (entry.text) a.append(line('span', text, query))
    a.onpointermove = () => select(i)
    a.onclick = () => dialog.close()
    return a
  })
  input.removeAttribute('aria-activedescendant')
  hits.replaceChildren(...rows)
  hits.scrollTop = 0
  select(0)
  info.textContent = rows.length
    ? found.length > 20
      ? 'Первые 20 результатов'
      : '↑ ↓ Выбрать    ↵ Открыть'
    : 'Совпадений нет. Попробуйте другое слово.'
}
async function search() {
  openMenu(false)
  if (dialog.open) return
  dialog.showModal()
  input.value = ''
  input.focus()
  if (!index) {
    info.textContent = 'Загрузка разделов…'
    try {
      const response = await fetch(new URL('search.json', base))
      if (!response.ok) throw Error()
      const entries = await response.json()
      const seen = new Set()
      index = entries.map(item => {
        const first = !seen.has(item.guide)
        seen.add(item.guide)
        return { ...item, first, heading: clean(item.title + ' ' + item.guide), body: clean(item.text) }
      })
    } catch {
      info.textContent = 'Не удалось загрузить поиск. Проверьте подключение и попробуйте снова.'
      return
    }
  }
  results()
}
one('[data-search] kbd').textContent = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K'
one('[data-search]').addEventListener('click', search)
one('.key-close').onclick = () => dialog.close()
dialog.addEventListener('click', event => {
  if (event.target !== dialog) return
  const r = dialog.getBoundingClientRect()
  if (
    event.clientX < r.left ||
    event.clientX > r.right ||
    event.clientY < r.top ||
    event.clientY > r.bottom
  )
    dialog.close()
})
input.addEventListener('input', results)
input.addEventListener('keydown', event => {
  if (event.isComposing) return
  if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
    event.preventDefault()
    select(active + (event.key === 'ArrowDown' ? 1 : -1), true)
  }
  if (event.key === 'Enter' && rows[active]) {
    event.preventDefault()
    rows[active].click()
  }
})
document.addEventListener('keydown', event => {
  if (event.isComposing) return
  if (event.key === 'Escape' && menuOpen()) {
    openMenu(false)
    menu.focus()
  }
  const slash = event.key === '/' && !event.target.closest('input,select,textarea,[contenteditable]')
  if (((event.metaKey || event.ctrlKey) && event.code === 'KeyK') || slash) {
    event.preventDefault()
    search()
  }
})

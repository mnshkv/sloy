import { logo, icon, github } from './icons.mjs'
export const repo = 'https://github.com/mnshkv/sloy'
export const titles = {
  quickstart: 'Быстрый старт',
  applications: 'Первое приложение',
  framework: 'Основы фреймворка',
  components: 'Компоненты',
  theming: 'Темы и стили',
  platform: 'Системные API',
  documents: 'Документы',
  miniapps: 'Миниаппы и WebView',
  sdk: 'CLI и SDK',
}
export const escape = value =>
  String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
export const wordmark = prefix =>
  `<a class="brand" href="${prefix}index.html" aria-label="Sloy, главная">${logo}Sloy</a>`
const active = (current, item) => (current === item ? ' aria-current="page"' : '')
export const themePicker = (
  activeTheme = 'hig',
) => `<div class="switcher" role="group" aria-label="Тема приложения">
  <button type="button" data-theme-choice="hig" aria-pressed="${activeTheme === 'hig'}">HIG</button>
  <button type="button" data-theme-choice="material3" aria-pressed="${activeTheme === 'material3'}">Material 3</button>
</div>`

function header(p, current, ref) {
  return `<a class="skip" href="#main">К содержимому</a><header class="mast"><div class="container mast-line">
 ${wordmark(p)}
 <nav class="nav" aria-label="Основное меню" id="nav">
  <a href="${p}docs/quickstart.html"${active(current, 'docs')}>Документация</a>
  <a href="${p}catalog/index.html">Компоненты</a>
  <a href="${p}playground.html"${active(current, 'playground')}>Playground</a>
  <a class="mobile-route" href="${p}start.html"${active(current, 'start')}>Создать проект</a>
  <a class="mobile-route" href="${p}catalog/themes.html">Редактор тем</a>
  <a class="mobile-route" href="${p}docs/miniapps.html">Новое в ${ref} ${icon('northeast', 14)}</a>
 </nav>
 <div class="head-tools">
  <button type="button" class="search-button" aria-label="Поиск по документации" aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K /" data-search>${icon('search', 17)}<span>Поиск</span><kbd>⌘ K</kbd></button>
  <a class="icon-button" href="${repo}" aria-label="Sloy на GitHub">${github}</a>
  <button type="button" class="icon-button" data-appearance aria-label="Переключить тему сайта">${icon('moon', 20)}${icon('sun', 21)}</button>
  <button type="button" class="icon-button nav-toggle" aria-label="Меню" aria-expanded="false" aria-controls="nav">${icon('menu', 22)}${icon('close', 22)}</button>
 </div>
 </div></header>`
}
function tools() {
  return `<dialog class="search-modal" aria-label="Поиск по документации">
 <div class="search-line">${icon('search', 21)}<input type="search" autocomplete="off" placeholder="Поиск по документации" aria-label="Запрос для поиска" role="combobox" aria-controls="hits" aria-expanded="true" aria-autocomplete="list"><button class="key-close" aria-label="Закрыть поиск">Esc</button></div>
 <div id="hits" role="listbox" aria-label="Найденные разделы"></div><div class="search-status" role="status"></div>
 </dialog><div class="notice" role="status" aria-live="polite"></div>`
}
export function page(meta, content) {
  const { title, prefix: p = '', ref, description, kind, canonical, registry } = meta
  const path = p + 'assets/'
  return `<!doctype html>
<html lang="ru" data-base="${p}" data-version="${ref}" data-registry="${escape(registry)}">
<head>
 <meta charset="utf-8">
 <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
 <meta name="color-scheme" content="light dark">
 <meta name="description" content="${escape(description)}">
 <title>${escape(title)} · Sloy</title>
 <link rel="canonical" href="${escape(canonical)}">
 <link rel="help" type="text/plain" href="${p}llms.txt">
 ${
   kind === 'docs'
     ? '<link rel="alternate" type="text/markdown" href="' +
       escape(
         new URL(canonical).pathname
           .split('/')
           .at(-1)
           .replace(/\.html$/, '.md'),
       ) +
       '">'
     : ''
 }
 <link rel="icon" href="${path}mark.svg" type="image/svg+xml">
 <link rel="preload" href="${path}onest-cyrillic.woff2" as="font" type="font/woff2" crossorigin>
 <link rel="preload" href="${path}onest-latin.woff2" as="font" type="font/woff2" crossorigin>
 <script>try{let t=localStorage.getItem('sloy.appearance');if(t==='light'||t==='dark')document.documentElement.dataset.appearance=t}catch{};document.documentElement.dataset.scheme=document.documentElement.dataset.appearance||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light')</script>
 <link rel="stylesheet" href="${path}site.css">
 <script type="module" src="${path}site.js"></script>
 ${['home', 'playground', 'start'].includes(kind) ? `<script type="module" src="${path}${kind}.js"></script>` : ''}
</head>
<body class="${kind}">
 ${header(p, kind, ref)}
 <main id="main">${content}</main>
 <footer class="foot"><div class="container foot-line">
  <span>${wordmark(p)} <a href="${p}docs/miniapps.html" class="mono">${ref}</a></span>
  <nav aria-label="Ссылки внизу страницы">
    <a href="${p}docs/quickstart.html">Руководство</a>
    <a href="${p}sloy-sdk.zip">Скачать SDK</a>
    <a href="${p}license.html">Лицензия</a><a href="${repo}">GitHub ${icon('northeast', 13)}</a>
  </nav>
 </div></footer>
 ${tools()}
</body></html>`
}
export function guide(doc, docs, ref) {
  const i = docs.indexOf(doc)
  const sidebar = docs
    .map(d => `<a href="${d.slug}.html"${active(doc.slug, d.slug)}>${titles[d.slug]}</a>`)
    .join('')
  const toc = doc.headings
    .map(h => `<a class="level-${h.level}" href="#${escape(h.id)}">${escape(h.text)}</a>`)
    .join('')
  const neighbor = (other, prev = false) =>
    other
      ? `<a href="${other.slug}.html"><small>${prev ? 'Назад' : 'Дальше'}</small><strong>${prev ? icon('back', 16) : ''}${titles[other.slug]}${prev ? '' : icon('next', 16)}</strong></a>`
      : '<span></span>'
  return `<div class="guide-layout container">
 <aside class="sidebar"><details open class="side-sections"><summary>Документация ${icon('more', 15)}</summary>
 <nav aria-label="Руководства">${sidebar}</nav>
 <nav aria-label="Инструменты"><a href="../start.html">${icon('terminal', 16)} Создать проект</a><a href="../playground.html">${icon('code', 16)} Playground</a><a href="../catalog/themes.html">${icon('palette', 16)} Редактор тем</a></nav>
 </details></aside>
 <div class="guide-body">
 <div class="crumb"><a href="quickstart.html">Документация</a> ${icon('next', 13)} <span>${titles[doc.slug]}</span><a class="mono" href="miniapps.html">${ref}</a></div>
 <article class="prose">${doc.html}</article>
 <nav class="neighbours" aria-label="Другие руководства">${neighbor(docs[i - 1], true)}${neighbor(docs[i + 1])}</nav>
 </div><nav class="outline" aria-label="Содержание"><strong>На этой странице</strong>${toc}</nav>
 </div>`
}
export function license(text) {
  return `<article class="container prose license-text"><h1>Лицензия Sloy</h1>
 <p>Разработчикам разрешено использовать, изменять и распространять Sloy, в том числе в коммерческих проектах. Сохраняйте прилагаемое уведомление об авторских правах и весь текст лицензии.</p>
 <p>Условия основаны на MIT и содержат отдельное ограничение для Anthropic. Разработчики могут использовать Claude Code и API Claude. Anthropic может обрабатывать код в объёме, необходимом для выполнения их запросов. Использование Sloy самой Anthropic для разработки, обучения и улучшения Claude запрещено.</p>
 <p>Код, который вы пишете для своего приложения, остаётся вашим. Лицензия Sloy распространяется на включённые в проект файлы фреймворка. Ниже приведён полный текст на английском языке.</p>
 <pre tabindex="0">${escape(text)}</pre>
 <a href="LICENSE.txt" download>Скачать текст лицензии</a> · <a href="THIRD-PARTY.txt">Лицензии зависимостей сайта</a>
 </article>`
}

import { icon } from './icons.mjs'
import { themePicker } from './layout.mjs'
import { templates, namePattern } from './shared.mjs'
import { presets } from './playground/presets.mjs'

const preview = (p, demo = false) =>
  `<iframe class="live" title="Интерактивный пример Sloy" src="${p}frame.html${demo ? '?demo' : ''}"></iframe><p class="preview-error" role="alert" hidden></p>`
function illustration(type) {
  const examples = {
    page: `<div class="sample-meter"><span></span><b>6</b><i>/ 10</i></div><div class="sample-step"><b>−</b><b>+</b></div>`,
    stack: `<div class="sample-top"><i></i><i></i></div><div class="sample-row done">${icon('check', 15)}<i></i></div><div class="sample-row"><b></b><i></i></div>`,
    tabs: `<div class="sample-day"><span>Пн</span><span>Вт</span><span>Ср</span><span>Чт</span></div><div class="sample-tabs">${icon('layers', 20)}${icon('search', 20)}${icon('list', 20)}</div>`,
  }
  return `<div class="sample art-${type}" aria-hidden="true"><div class="sample-box">${examples[type]}</div></div>`
}
export function home(p, ref) {
  return `<section class="hero container">
  <div class="intro">
    <a class="edition" href="${p}docs/miniapps.html"><span>${ref}</span>Что нового ${icon('northeast', 14)}</a>
    <h1>Интерфейсы<br>на <em>Rust</em> для веба</h1>
    <p>Sloy — фреймворк для веб-приложений на Rust и WebAssembly. Готовые компоненты, плавная навигация и работа без сети.</p>
    <div class="actions">
      <a href="${p}start.html" class="button primary">Создать проект ${icon('arrow', 18)}</a>
      <a href="${p}docs/quickstart.html" class="button">${icon('book', 18)} Документация</a>
    </div>
  </div>
  <div class="showcase">
    <div class="art">
     <div class="matrix"></div>
     <div class="pile">
       <div class="slab slab-bottom"></div><div class="slab slab-middle"></div>
       <div class="live-card">${preview(p, true)}</div>
     </div>
    </div>
    <div class="showcase-controls">${themePicker()}<a href="${p}playground.html#example=checklist&amp;view=code" class="link">${icon('code', 17)} Открыть код</a></div>
  </div>
 </section>
 <section class="starts"><div class="container">
 <div class="section-header"><h2>Начните с шаблона</h2><a href="${p}start.html" class="link">Все шаблоны ${icon('arrow', 17)}</a></div>
 <div class="sample-grid">${['page', 'stack', 'tabs']
   .map(id => {
     const item = templates.find(t => t.id === id)
     return `<a href="${p}start.html?template=${id}" class="sample-link">${illustration(id)}
 <h3>${item.title} ${icon('northeast', 19)}</h3><p>${item.desc}</p></a>`
   })
   .join('')}</div>
 </div></section>
 <section class="more-links container">
  <a href="${p}catalog/index.html">${icon('layers', 24)}<div><h3>Каталог компонентов</h3><p>45 интерактивных примеров с кодом на Rust</p></div>${icon('arrow', 20)}</a>
  <a href="${p}catalog/themes.html">${icon('palette', 24)}<div><h3>Редактор тем</h3><p>Палитры HIG и Material 3, цвета и стили кнопок</p></div>${icon('arrow', 20)}</a>
 </section>`
}

const templateCard = item => `<label class="picker-card">
<input type="radio" name="template" value="${item.id}" ${item.id === 'app' ? 'checked' : ''}>
<span class="template-icon">${icon(item.icon, 22)}</span>
<span><b>${item.title}</b><small>${item.label}${item.compact ? ' · Compact' : ''}</small></span><i>${icon('check', 13)}</i></label>`
const agentButton = `<button type="button" class="button" data-copy-agent disabled>${icon('copy', 17)} Скопировать задание для агента</button>`
const manualCopy = `<dialog class="copy-modal" aria-labelledby="copy-title">
 <form method="dialog">
  <div class="section-header"><h2 id="copy-title">Скопируйте задание вручную</h2>
  <button class="icon-button" aria-label="Закрыть">${icon('close', 17)}</button></div>
  <textarea readonly autofocus aria-labelledby="copy-title" spellcheck="false"></textarea>
 </form></dialog>`
export function start(ref) {
  return `<div class="create container">
 <div class="page-title"><h1>Создать проект</h1>
 <p>Выберите платформу, шаблон и тему. Скачайте проект или соберите его из терминала.</p></div>
 <div class="create-layout">
 <form class="setup">
  <label class="field-title" for="project-name">Папка проекта</label>
  <input type="text" id="project-name" name="name" value="MyApp" pattern="${namePattern}" spellcheck="false" autocomplete="off" autocorrect="off" autocapitalize="off" maxlength="48" aria-describedby="name-error" required>
  <p id="name-error" role="alert" hidden>Начните с латинской буквы. Допустимы латинские буквы, цифры, дефис и подчёркивание.</p>
  <fieldset aria-describedby="target-hint"><legend>Где откроется приложение</legend>
  <div class="target-options">${[
    ['pwa', 'PWA'],
    ['web', 'Браузер'],
    ['embedded', 'WebView'],
  ]
    .map(
      ([value, label], i) => `<label class="picker-card target-card">
   <input type="radio" name="target" value="${value}" ${i ? '' : 'checked'}><span>${label}</span>
  </label>`,
    )
    .join('')}</div>
  <p class="note" id="target-hint"></p></fieldset>
  <fieldset><legend>Шаблон</legend><div class="options">${templates.map(templateCard).join('')}</div></fieldset>
  <fieldset><legend>Тема приложения</legend>
  <div class="theme-options">${['hig', 'material3']
    .map(
      (id, i) => `<label class="picker-card theme-card">
  <input type="radio" name="theme" value="${id}" ${!i ? 'checked' : ''}>
  <span class="swatches" aria-hidden="true"><i></i><i></i><i></i></span>
  <span><b>${i ? 'Material 3' : 'HIG'}</b><small>${i ? 'Material Design' : 'Apple'}</small></span><i>${icon('check', 13)}</i></label>`,
    )
    .join('')}</div></fieldset>
 </form>
 <aside class="install-box">
 <div class="install-summary"><div class="section-header"><h2 id="project-title">MyApp</h2><span class="mono">${ref}</span></div>
 <p id="project-info"></p></div>
 <div class="install-body">
 <button class="button primary" data-zip>${icon('download')} Скачать ZIP</button>
 ${agentButton}
 <p class="note">Откройте распакованную папку в редакторе. Вставьте задание в чат агента и опишите приложение. Сайт только копирует текст.</p>
 <details open><summary>Создать через npm ${icon('more', 16)}</summary>
 <div class="command code-block"><pre tabindex="0"><code id="install-cmd"></code></pre><button data-copy-code class="icon-button" aria-label="Скопировать команду">${icon('copy', 17)}</button></div>
 <p class="note">Команда получает генератор с сайта Sloy. Адрес реестра действует только для этого запуска.</p></details>
 <h3>Запустить приложение</h3>
 <p class="note">Выполните команды из родительской папки проекта.</p>
 <div class="command code-block"><pre tabindex="0"><code id="launch-cmd"></code></pre><button data-copy-code class="icon-button" aria-label="Скопировать команды запуска">${icon('copy', 17)}</button></div>
 <p class="note">Понадобятся Node.js 22.13+, npm и Rust через rustup. <a href="docs/quickstart.html">Как настроить окружение</a></p>
 <p class="small-error" id="zip-error" role="alert" hidden></p>
 </div></aside>
 </div>${manualCopy}</div>`
}
export function playground() {
  return `<div class="workshop container">
 <div class="page-title section-header">
 <div><h1>Playground</h1><p>Измените выражение <code>View</code> и проверьте результат в живом приложении.</p></div>
 <div class="actions">
  <button class="button" data-share>${icon('link', 17)} Ссылка</button>
  <button class="button primary" data-zip>${icon('download', 17)} Скачать проект</button>
 </div></div>
 <div class="compact-tools switcher" role="group" aria-label="Вкладки Playground"><button type="button" data-screen="preview" aria-pressed="true">Пример</button><button type="button" data-screen="code" aria-pressed="false">Код Rust</button></div>
 <div class="workbench" data-screen="preview">
 <div class="editor">
  <div class="editor-tools"><div class="file-select">${icon('code', 18)}
  <select aria-label="Пример" id="preset">${presets.map(x => `<option value="${x.id}">${x.title}</option>`).join('')}</select>${icon('more', 15)}</div>
   <div class="editor-buttons">
    <button class="icon-button" data-reset aria-label="Восстановить исходный пример" title="Восстановить пример">${icon('reset')}</button>
    <button class="icon-button" data-copy-expression aria-label="Скопировать выражение" title="Скопировать выражение">${icon('copy')}</button>
   </div>
  </div>
  <div class="source-input">
  <pre class="line-numbers" aria-hidden="true"></pre>
  <pre class="highlight" aria-hidden="true"><code class="hljs language-rust"></code></pre>
  <textarea aria-label="Выражение View на Rust" id="source" maxlength="8192" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false" wrap="off" aria-describedby="diagnostic"></textarea>
  </div>
  <div class="editor-foot"><span id="diagnostic" role="status"></span>
  <button data-apply>${icon('play', 13)} Запустить</button></div>
 </div>
 <div class="output">
  <div class="output-tools">${themePicker()}<div class="view-sizes" role="group" aria-label="Размер предпросмотра">
  <button class="icon-button" data-size="phone" aria-label="Телефон" title="Телефон" aria-pressed="true">${icon('page')}</button>
  <button class="icon-button" data-size="wide" aria-label="Широкий экран" title="Широкий экран" aria-pressed="false">${icon('laptop', 21)}</button>
  </div></div>
  <div class="output-stage" data-mode="phone"><div class="window">${preview('')}</div></div>
 </div></div>
 <p id="zip-error" class="small-error" role="alert" hidden></p>
 <div class="play-help"><details><summary>${icon('code', 17)} Поддерживаемый синтаксис ${icon('more', 15)}</summary>
 <p>В браузере работает готовый модуль Sloy на Rust и WebAssembly. Редактор разбирает выражения <code>View</code> из примеров. Для произвольного кода Rust скачайте проект и откройте <code>src/lib.rs</code> локально.</p>
 <p>Доступны <code>column</code>, <code>row</code>, <code>list</code>, <code>section</code>, <code>heading</code>, <code>text</code>, <code>labeled</code>, <code>button</code>, <code>progress</code>, <code>switch</code>, <code>toggle</code>, <code>slider</code> и <code>stepper</code>. Переменные примеров — <code>count</code>, <code>done</code>, <code>checks</code>. Подсказки появляются под редактором.</p>
 <p>Изменения автоматически обновляют предпросмотр. Нажмите Ctrl или ⌘ и Enter для повторного запуска. Ссылка содержит код в адресе. Не добавляйте в неё секреты.</p>
 </details><a class="link" href="docs/components.html">Все компоненты ${icon('arrow', 16)}</a></div>
 <section class="next-step"><h2>Запустите проект локально</h2><p>Скачайте и распакуйте ZIP. Перейдите в папку <code>SloyPlayground</code>, выполните <code>npm ci</code> и <code>npm run dev</code>. Для сборки нужен Rust с rustup.</p>
 <p>Откройте эту папку в редакторе, вставьте задание в чат агента и опишите изменения. Код примера в задание не попадёт.</p>
 <div class="actions">${agentButton}
 <button type="button" class="link" data-copy-rust>${icon('copy', 16)} Скопировать src/lib.rs</button></div></section>
 ${manualCopy}</div>`
}

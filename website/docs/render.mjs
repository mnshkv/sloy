import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, posix } from 'node:path'
import GithubSlugger from 'github-slugger'
import core from 'highlight.js/lib/core'
import bash from 'highlight.js/lib/languages/bash'
import css from 'highlight.js/lib/languages/css'
import xml from 'highlight.js/lib/languages/xml'
import ini from 'highlight.js/lib/languages/ini'
import rust from 'highlight.js/lib/languages/rust'
import typescript from 'highlight.js/lib/languages/typescript'
import { marked, Renderer } from 'marked'

const repo = 'https://github.com/mnshkv/sloy'
const summaries = {
  quickstart: 'Соберите счётчик на Rust, измените экран и запустите приложение без сети.',
  applications:
    'Создайте проект с маршрутами и компонентами, свяжите состояние с экраном и проверьте поведение модели.',
  framework: 'От описания экрана и переходов до реактивных компонентов, больших списков и обмена с Wasm.',
  components:
    'Кнопки, изображения, формы и списки. Узнайте, как компоновать их и сохранять состояние при обновлениях.',
  theming: 'Настройте HIG или Material 3, задайте собственную палитру и примените её к сцене или группе.',
  platform:
    'Подключите системные действия, камеру, медиатеку и графические эффекты с учётом возможностей устройства.',
  documents: 'Соберите редактор с локальным хранением документов и файлов, поиском и обработкой ошибок.',
  miniapps:
    'Запускайте Sloy по ссылке и в нативном контейнере. Настройте возврат, смену аккаунта и безопасное закрытие.',
  sdk: 'Выберите шаблон и профиль, установите CLI, проверьте размер сборки и обновите проект.',
}

const highlighter = core.newInstance()
const languages = new Map([
  ['rust', ['Rust', rust]],
  ['ts', ['TypeScript', typescript]],
  ['sh', ['Терминал', bash]],
  ['css', ['CSS', css]],
  ['toml', ['TOML', ini]],
  ['html', ['HTML', xml]],
])
for (const [name, [, grammar]] of languages) highlighter.registerLanguage(name, grammar)
const escape = value =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
const destinations = new Set([
  '../start.html',
  '../playground.html',
  '../catalog/catalog.html',
  '../sloy-sdk.zip',
])

class Guide extends Renderer {
  ids = new GithubSlugger()
  headings = []
  sections = []
  references = []
  sources = new Set()
  markdownLinks = new Map()

  constructor({ slug, root, ref }) {
    super()
    this.slug = slug
    this.root = root
    this.blob = repo + '/blob/' + ref + '/'
  }

  // All guide URLs are relative so an archived version and a subpath installation
  // keep their own navigation. Source links always point at the matching revision.
  destination(href) {
    const docs = this.blob + 'docs/'
    if (href.startsWith(docs)) href = href.slice(docs.length)
    if (destinations.has(href)) return href
    if (/^https:\/\//i.test(href)) return new URL(href).href
    if (/^[^#]*[:?&\\]|^\/|[\u0000-\u001f]/.test(href))
      throw new Error('Unsupported link in ' + this.slug + ': ' + href)
    const [path, anchor] = href.split('#')
    const fragment = anchor ? '#' + anchor : ''
    const file = posix.join('docs', path)
    const slug = path ? /^docs\/([\w-]+)\.md$/i.exec(file)?.[1].toLowerCase() : this.slug
    if (slug && Object.hasOwn(summaries, slug)) {
      if (anchor) this.references.push({ slug, id: decodeURIComponent(anchor), href })
      return (path ? slug + '.html' : '') + fragment
    }
    if (file === '..' || file.startsWith('../') || !existsSync(join(this.root, file))) {
      throw new Error('Missing file in ' + this.slug + ': ' + href)
    }
    if (file === 'LICENSE') return '../license.html'
    if (file === 'examples/mini-host/README.md' || /^(?:templates|examples)\/[\w/-]+\.rs$/.test(file)) {
      this.sources.add(file)
      return '../source/' + file + '.txt' + fragment
    }
    return this.blob + file + fragment
  }

  link(token) {
    const href = this.destination(token.href)
    const portable = href
      .replace(/^([a-z]+)\.html(?=#|$)/, '$1.md')
      .replace(/^\.\.\/license\.html$/, '../LICENSE.txt')
    if (portable !== token.href)
      this.markdownLinks.set(token.raw, token.raw.replace('](' + token.href + ')', '](' + portable + ')'))
    return super.link({ ...token, href })
  }

  image({ text }) {
    // Guides are self-contained. An unreviewed image URL must not cause a remote request.
    return escape(text)
  }

  html({ text }) {
    // The long Rust example in FRAMEWORK.md uses a single native disclosure.
    const summary = /^<details>\s*<summary>([^<]+)<\/summary>\s*$/.exec(text)
    if (summary) return `<details><summary>${escape(summary[1])}</summary>\n`
    if (text.trim() === '</details>') return '</details>\n'
    return escape(text)
  }

  plain(tokens) {
    return this.parser.parseInline(tokens, this.parser.textRenderer).replace(/\s+/g, ' ').trim()
  }

  heading({ depth: level, tokens }) {
    // GitHub strips narrow no-break spaces inside numbers such as 10 000.
    // Normalizing them into spaces first would change the published anchor.
    const text = this.parser.parseInline(tokens, this.parser.textRenderer)
    const id = this.ids.slug(text)
    if (!id || (level === 1) !== (this.sections.length === 0))
      throw new Error('Invalid title in ' + this.slug)
    if (level > 1) this.headings.push({ id, text, level })
    this.sections.push({ id, title: text, text: '' })
    return `<h${level} id="${escape(id)}">${this.parser.parseInline(tokens)}</h${level}>\n`
  }

  // Index visible prose and inline API names, excluding URLs and fenced source.
  index(tokens) {
    const section = this.sections.at(-1)
    if (section) section.text += (section.text ? ' ' : '') + this.plain(tokens)
  }

  paragraph(token) {
    this.index(token.tokens)
    return super.paragraph(token)
  }

  text(token) {
    // Marked uses a text block instead of a paragraph in tight lists.
    if (token.tokens) this.index(token.tokens)
    return super.text(token)
  }

  tablecell(token) {
    this.index(token.tokens)
    return super.tablecell(token).replace(/^<th\b/, '<th scope="col"')
  }

  table(token) {
    const title = escape(this.sections.at(-1).title)
    return `<div class="table-scroll" tabindex="0" role="region" aria-label="Таблица «${title}»">
${super.table(token)}</div>\n`
  }

  code({ lang, text }) {
    const language = languages.has(lang) ? lang : 'plaintext'
    const label = languages.get(lang)?.[0] ?? 'Код'
    const code = language === 'plaintext' ? escape(text) : highlighter.highlight(text, { language }).value
    return `<div class="code-block">
<div class="code-head"><span>${label}</span><button type="button" data-copy-code aria-label="Скопировать код из блока «${label}»">Копировать</button></div>
<pre tabindex="0"><code class="hljs language-${language}">${code}</code></pre>
</div>\n`
  }
}

export async function renderDocs({ root, version, ref }) {
  const guides = []
  const references = []
  for (const [slug, summary] of Object.entries(summaries)) {
    const file =
      slug === 'quickstart'
        ? new URL('./quickstart.md', import.meta.url)
        : join(root, 'docs', slug.toUpperCase() + '.md')
    let markdown = await readFile(file, 'utf8')
    if (slug === 'quickstart')
      markdown = markdown.replaceAll('{{version}}', version).replaceAll('{{sdk}}', '../sloy-sdk.zip')
    const renderer = new Guide({ root, slug, ref })
    const blocks = marked.lexer(markdown)
    const html = marked.parser(blocks, { renderer })
    // Only convert links the guide renderer saw. Keep literal code samples unchanged.
    const portable = blocks
      .map(block => {
        if (block.type === 'code') return block.raw
        let raw = block.raw
        for (const [link, target] of renderer.markdownLinks) raw = raw.replaceAll(link, () => target)
        return raw
      })
      .join('')
    const { headings, sections } = renderer
    if (!sections.length) throw new Error('Missing title in ' + slug)
    if (!sections[0].text) sections[0].text = summary
    guides.push({
      sources: [...renderer.sources],
      slug,
      title: sections[0].title,
      markdown: portable,
      summary,
      html,
      headings,
      sections,
    })
    for (const target of renderer.references) references.push({ ...target, from: slug })
  }
  const ids = new Map(guides.map(guide => [guide.slug, new Set(guide.sections.map(section => section.id))]))
  for (const { from, slug, id, href } of references) {
    if (!ids.get(slug).has(id)) throw new Error('Missing anchor in ' + from + ': ' + href)
  }
  return guides
}

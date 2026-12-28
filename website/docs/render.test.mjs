import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { renderDocs } from './render.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const ref = 'v' + version
const guides = await renderDocs({ root, version, ref })
const bySlug = new Map(guides.map(doc => [doc.slug, doc]))
const html = guides.map(doc => doc.html).join('\n')

test('the nine guides expose one title, a linked outline and searchable text', () => {
  assert.deepEqual(
    [...bySlug.keys()],
    [
      'quickstart',
      'applications',
      'framework',
      'components',
      'theming',
      'platform',
      'documents',
      'miniapps',
      'sdk',
    ],
  )
  for (const page of guides) {
    assert.equal(page.html.match(/<h1 /g)?.length, 1, page.slug)
    assert(page.title && page.summary)
    assert.equal(page.title, page.sections[0].title)
    const ids = [...page.html.matchAll(/<h[1-6] id="([^"]+)">/g)].map(match => match[1])
    assert.equal(new Set(ids).size, ids.length)
    assert.deepEqual(
      page.headings.map(heading => heading.id),
      ids.slice(1),
    )
    assert.deepEqual(
      page.sections.map(section => section.id),
      ids,
    )
    for (const { text } of page.sections) {
      assert(text.trim())
      assert.doesNotMatch(text, /<span class=|https:\/\/github\.com\/mnshkv|<\/?summary>|```/)
    }
  }
  assert(bySlug.get('sdk').sections.some(section => section.text.includes('--template minimal')))
  assert(
    bySlug
      .get('applications')
      .sections.some(section => section.text.includes('Action::Open(Route::UserProfile)')),
  )
  assert(
    bySlug
      .get('framework')
      .headings.some(heading => heading.level === 3 && heading.id === 'приложение-на-10-000-строк'),
  )
  assert.match(html, /<details><summary>Показать весь src\/lib\.rs<\/summary>/)
  assert.match(html, /<th scope="col">/)
  assert.equal(
    html.match(/class="table-scroll" tabindex="0" role="region"/g).length,
    html.match(/<table>/g).length,
  )
})

test('all guide links and Russian fragments resolve at a versioned subpath', () => {
  const site = new URL('https://docs.example/sloy/' + ref + '/')
  const source = 'https://github.com/mnshkv/sloy/blob/' + ref + '/'
  const adjacent = new Set([
    'start.html',
    'playground.html',
    'catalog/catalog.html',
    'sloy-sdk.zip',
    'license.html',
    ...guides.flatMap(doc => doc.sources.map(file => 'source/' + file + '.txt')),
  ])
  const found = new Set()
  for (const page of guides) {
    const current = new URL('docs/' + page.slug + '.html', site)
    for (const [, href] of page.html.matchAll(/<a href="([^"]+)"/g)) {
      const target = new URL(href, current)
      assert.equal(target.protocol, 'https:', href)
      if (target.href.startsWith(source)) {
        const path = target.href.slice(source.length).split('#')[0]
        assert(!path.startsWith('docs/'), href)
        assert(existsSync(join(root, path)), path)
      }
      if (target.origin !== site.origin) continue
      assert(target.pathname.startsWith(site.pathname), href)
      const file = target.pathname.slice(site.pathname.length)
      if (adjacent.has(file)) {
        found.add(file)
        continue
      }
      const guide = bySlug.get(/^docs\/([a-z]+)\.html$/.exec(file)?.[1])
      assert(guide, href)
      if (target.hash)
        assert(
          guide.sections.some(s => s.id === decodeURIComponent(target.hash.slice(1))),
          href,
        )
    }
  }
  assert.deepEqual(found, adjacent)
  assert(bySlug.get('quickstart').html.includes('../sloy-sdk.zip'))
})

function plainCode(code) {
  return code
    .replace(/<\/?span[^>]*>/g, '')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#x27;', "'")
    .replaceAll('&#39;', "'")
    .replaceAll('&amp;', '&')
}

test('each copy button has a highlighted code block with the original source intact', () => {
  for (const page of guides) {
    const file =
      page.slug === 'quickstart'
        ? new URL('./quickstart.md', import.meta.url)
        : join(root, 'docs', page.slug.toUpperCase() + '.md')
    const markdown = readFileSync(file, 'utf8').replaceAll('\r\n', '\n')
    const fences = [...markdown.matchAll(/^```(\w+)\n([\s\S]*?)\n```$/gm)]
    const blocks = [
      ...page.html.matchAll(
        /<pre tabindex="0"><code class="hljs language-(\w+)">([\s\S]*?)<\/code><\/pre>/g,
      ),
    ]
    assert.equal(page.html.match(/ data-copy-code\b/g)?.length, fences.length, page.slug)
    assert.equal(blocks.length, fences.length, page.slug)
    assert.deepEqual(
      [...page.markdown.matchAll(/^\x60{3}(\w+)\n([\s\S]*?)\n\x60{3}$/gm)].map(match => match[0]),
      fences.map(match => match[0]),
      'Markdown examples diverged from ' + page.slug,
    )
    blocks.forEach(([, language, body], i) => {
      assert.equal(language, fences[i][1])
      assert.equal(plainCode(body), fences[i][2], page.slug + ' block ' + i)
    })
  }
  assert.match(html, /<span class="hljs-keyword">impl<\/span>/)
  assert.doesNotMatch(html, /<link rel="preload"/)
})

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'sloy-docs-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const docs = join(dir, 'docs')
  await mkdir(docs)
  const put = (name, content) => writeFile(join(docs, name.toUpperCase() + '.md'), '# Title\n\n' + content)
  for (const { slug } of guides) {
    if (slug !== 'quickstart') await put(slug, 'Text')
  }
  await put('sdk', '## Стек экранов\n\n## Sloy AI First')
  await put('applications', '## Новый проект с экранами')
  return async body => {
    await put('framework', body)
    return (await renderDocs({ root: dir, version, ref })).find(d => d.slug === 'framework')
  }
}

test('raw markup, code attributes and images cannot introduce active HTML', async t => {
  const render = await fixture(t)
  const doc = await render(
    '<script>alert(1)</script>\n\n<img onerror="x" src="y">\n\n![alt](https://example.com/pixel)\n\n```sh" onclick="test\n</code><script>boom</script>\n```',
  )
  assert.doesNotMatch(doc.html, /<script|<img| onclick=/)
  assert.match(doc.html, /&lt;script&gt;alert/)
  for (const bad of [
    'javascript:alert(1)',
    '//example.com',
    'data:text/html,abc',
    'javascript&#58;alert',
  ]) {
    await assert.rejects(render('[unsafe](' + bad + ')'), /Unsupported link/)
  }
})

test('duplicate headings are stable, dangling anchors, files and duplicate titles fail the build', async t => {
  const render = await fixture(t)
  const doc = await render('## Один раз\n\n## Один раз\n\n[ссылка](#один-раз-1)')
  assert.deepEqual(
    doc.headings.map(h => h.id),
    ['один-раз', 'один-раз-1'],
  )
  const numbers = await render('## Данные **10 000** строк')
  assert.equal(numbers.headings[0].id, 'данные-10000-строк')
  await assert.rejects(render('[bad](SDK.md#missing)'), /Missing anchor/)
  await assert.rejects(render('[bad](../nowhere.rs)'), /Missing file/)
  await assert.rejects(render('[bad](../..)'), /Missing file/)
  await assert.rejects(render('# Второй заголовок'), /Invalid title/)
})

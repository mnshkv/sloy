import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { version } from '../../scripts/new.mjs'
import { templates, optionsFor, validName, createCommand } from '../shared.mjs'

const path = resolve(import.meta.dirname, '../dist')
const ref = 'v' + version
const read = name => readFileSync(join(path, name), 'utf8')
const files = readdirSync(path, { recursive: true, withFileTypes: true }).filter(item => item.isFile())
const origin = 'https://example.net/sloy/'
test('all generated pages and local resources work under a subpath', () => {
  const pages = files.filter(entry => entry.name.endsWith('.html'))
  assert.equal(pages.length, 19)
  let links = 0
  for (const entry of pages) {
    const name = join(entry.parentPath, entry.name).slice(path.length + 1)
    if (name === '404.html' || name.includes('/catalog/')) continue
    const html = read(name)
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1])
    assert.equal(new Set(ids).size, ids.length, name)
    for (const match of html.matchAll(/\s(href|src)="([^"]+)"/g)) {
      const value = match[2].replaceAll('&amp;', '&')
      if (
        match[1] === 'href' &&
        value.startsWith('http://127.0.0.1:') &&
        html.includes('rel="canonical" href="' + value + '"')
      )
        continue
      if (/^https:\/\//.test(value)) {
        if (match[1] === 'src') assert.fail('External dependency ' + value)
        continue
      }
      assert(!value.startsWith('/') && !value.startsWith('http:'), value)
      const url = new URL(value, new URL(name, origin))
      assert(url.href.startsWith(origin), url.href)
      const target = decodeURIComponent(url.pathname.slice('/sloy/'.length))
      assert(existsSync(join(path, target)), name + ' links to ' + target)
      if (url.hash && target.endsWith('.html') && !target.endsWith('playground.html')) {
        const id = decodeURIComponent(url.hash.slice(1))
        assert(read(target).includes('id="' + id + '"'), name + ' links to ' + target + '#' + id)
      }
      links++
    }
  }
  assert(links > 200)
})
test('versioned documents, search entries, installer and license match this SDK', () => {
  const release = ref + '/'
  const entries = JSON.parse(read(release + 'search.json'))
  assert(entries.length >= 70)
  for (const entry of entries) {
    const [page, id] = entry.path.split('#')
    assert(read(release + page).includes('id="' + id + '"'))
  }
  const pkg = 'create-sloy-' + version + '.tgz'
  const integrity =
    'sha512-' +
    createHash('sha512')
      .update(readFileSync(join(path, release, pkg)))
      .digest('base64')
  for (const prefix of ['', release]) {
    const metadata = JSON.parse(read(prefix + 'create-sloy'))
    assert.equal(metadata['dist-tags'].latest, version)
    const dist = metadata.versions[version].dist
    assert.equal(dist.integrity, integrity)
    assert(dist.tarball.endsWith('/' + release + pkg))
  }
  const checksums = read(release + 'SHA256SUMS')
    .trim()
    .split('\n')
  const filesToCheck = new Set([pkg, 'sloy-sdk.zip', 'sloy-catalog.zip', 'sloy-source.zip'])
  for (const line of checksums) {
    const [digest, file] = line.split('  ')
    assert(filesToCheck.delete(file))
    assert.equal(
      createHash('sha256')
        .update(readFileSync(join(path, release, file)))
        .digest('hex'),
      digest,
    )
  }
  assert.equal(filesToCheck.size, 0)
  const notice = readFileSync('LICENSE', 'utf8')
  assert.equal(read(release + 'LICENSE.txt'), notice)
  assert.equal(read(release + 'catalog/LICENSE'), notice)
  assert(read(release + 'license.html').includes('Anthropic'))
  for (const file of files) {
    assert(!/\.env\b|\.DS_Store|\.map$|\.log$/.test(file.name), file.name)
  }
})
test('command generation only accepts known templates, themes and safe folder names', () => {
  assert.equal(templates.length, 8)
  for (const name of [
    undefined,
    null,
    '',
    '0a',
    'a b',
    'a&&echo',
    'a/../b',
    'a\n',
    '-n',
    '--',
    'a'.repeat(49),
  ]) {
    assert.equal(validName(name), false)
    assert.throws(() => optionsFor('page', 'hig', name))
  }
  for (const item of templates) {
    const options = optionsFor(item.id, 'material3', 'Test_01')
    const cmd = createCommand(options, origin)
    assert(cmd.startsWith('npm create sloy Test_01 --registry=' + origin + ' -- --yes '))
    assert.equal(cmd.includes('--compact'), !!item.compact)
    assert(cmd.endsWith('--theme material3'))
  }
  assert.throws(() => optionsFor('xyz', 'hig', 'X'))
  assert.throws(() => optionsFor('tabs', 'bad', 'X'))
})

test('agent index, Markdown and HTML refer to the same portable version', () => {
  const localFiles = new Set(
    files.map(file =>
      join(file.parentPath, file.name)
        .slice(path.length + 1)
        .replaceAll('\\', '/'),
    ),
  )
  const guides = [...localFiles].filter(file => file.startsWith(ref + '/docs/') && file.endsWith('.md'))
  assert.equal(guides.length, 9)
  const indexes = ['llms.txt', ref + '/llms.txt']
  for (const file of [...indexes, ...guides]) {
    const text = read(file)
    assert(!text.includes('{{sdk}}'))
    if (indexes.includes(file)) assert(text.includes('# Sloy ' + ref))
    const links = new Set()
    for (const [, url] of text.matchAll(/\]\(([^)]+)\)/g)) {
      const resolved = new URL(url, new URL(file, origin))
      if (resolved.origin !== new URL(origin).origin) continue
      assert(resolved.href.startsWith(origin + ref + '/'), file + ' → ' + url)
      const target = resolved.pathname.slice(new URL(origin).pathname.length)
      assert(localFiles.has(target), file + ' → ' + target)
      if (target.endsWith('.md') && resolved.hash) {
        const html = read(target.replace(/\.md$/, '.html'))
        assert(html.includes('id="' + decodeURIComponent(resolved.hash.slice(1)) + '"'), file + ' → ' + url)
      }
      links.add(target)
    }
    if (indexes.includes(file)) {
      for (const other of guides) assert(links.has(other), file + ' → ' + other)
      assert(links.has(ref + '/sloy-sdk.zip'))
    } else {
      const html = read(file.replace(/\.md$/, '.html'))
      assert(html.includes('type="text/markdown" href="' + file.split('/').at(-1) + '"'))
    }
  }
})

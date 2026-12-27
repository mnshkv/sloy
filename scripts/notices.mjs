// Generate a single offline-readable notice. Reuse identical texts verbatim
// (for example many Tiptap packages carry the same MIT license).
import { execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'

const read = file => readFileSync(file, 'utf8').replace(/\r\n/g, '\n').trim()
const index = JSON.parse(read('apps/notes/package-lock.json')).packages
const sources = new Map()
function include(directory, component, licence, author) {
  const files = readdirSync(directory, { withFileTypes: true })
    .filter(entry => entry.isFile() && /^(licen[cs]e|copying|copyright|notice)/i.test(entry.name))
    .map(entry => entry.name)
    .sort()
  const texts = files.map(file => read(join(directory, file))).filter(Boolean)
  if (!texts.length) {
    // A few packages ship only a manifest-level MIT declaration.
    if (licence !== 'MIT' || !author) throw new Error('Missing license for ' + component)
    const mit = read('apps/notes/node_modules/@tiptap/core/LICENSE.md')
    const start = mit.indexOf('Permission is hereby granted')
    if (start < 0) throw new Error('MIT license text is unavailable')
    texts.push('MIT License\n\nAuthor (package metadata): ' + author + '\n\n' + mit.slice(start))
  }
  for (const text of texts) {
    const entries = sources.get(text) ?? []
    entries.push(component + ' (' + licence + ')')
    sources.set(text, entries)
  }
}

for (const [directory, pkg] of Object.entries(index)) {
  if (!directory.startsWith('node_modules/') || pkg.link || pkg.dev || pkg.optional) continue
  const meta = JSON.parse(read(join('apps/notes', directory, 'package.json')))
  const author = typeof meta.author === 'string' ? meta.author : meta.author?.name
  include(join('apps/notes', directory), meta.name + ' ' + meta.version, pkg.license, author)
}
const cargo = JSON.parse(
  execFileSync(
    process.execPath,
    [
      'scripts/rust.mjs',
      'metadata',
      '--locked',
      '--offline',
      '--format-version',
      '1',
      '--manifest-path',
      'crates/notes/Cargo.toml',
    ],
    { encoding: 'utf8' },
  ),
)
for (const pkg of cargo.packages.filter(p => p.source)) {
  include(dirname(pkg.manifest_path), pkg.name + ' ' + pkg.version, pkg.license)
}
const heading = [
  'Заметки · Sloy',
  'Фотографии для примеров взяты с Unsplash.',
  'Озеро Брайес · Micah & Sammie Chaffin · https://unsplash.com/photos/zWTmywY3nyg',
  'Гостиная · https://images.unsplash.com/photo-1600210492486-724fe5c67fb0',
  'Кофе · https://images.unsplash.com/photo-1495474472287-4d71bcdd2085',
  'Япония · https://images.unsplash.com/photo-1493976040374-85c8e12f0c0e',
  '',
  'Сведения о библиотеках и компонентах сборки',
  'Языковые файлы для Tesseract OCR · https://github.com/tesseract-ocr/tessdata',
  'https://github.com/naptha/tessdata',
].join('\n')
const sections = [...sources].map(([text, components]) => components.sort().join('\n') + '\n\n' + text)
writeFileSync(
  'dist/third-party-notices.txt',
  [heading, ...sections].join('\n\n––––––––––––––––––––\n\n') + '\n',
)

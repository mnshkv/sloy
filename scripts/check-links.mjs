import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, relative, resolve, sep } from 'node:path'
import { sourceDocs } from './distribution.mjs'

// Locally we can check the source documentation manifest before building a
// ZIP. In CI the same check runs against the actual files in both archives.
export function checkDocument(dir, file, checkout = false) {
  const source = resolve(dir, file)
  const portable = checkout && sourceDocs.includes(file)
  for (const [, url] of readFileSync(source, 'utf8').matchAll(/\]\(([^)]+)\)/g)) {
    const path = url.split('#')[0]
    if (!path || /^https?:\/\//.test(path)) continue
    const target = resolve(dirname(source), path)
    assert(existsSync(target), file + ' links to missing file ' + path)
    if (portable) {
      const dest = relative(dir, target).split(sep).join('/')
      if (dest.startsWith('docs/') && dest.endsWith('.md'))
        assert(sourceDocs.includes(dest), file + ' links to a guide missing from the source ZIP: ' + dest)
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename)
  for (const file of process.argv.slice(2)) checkDocument('.', file, true)

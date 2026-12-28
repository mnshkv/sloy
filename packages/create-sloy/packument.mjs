import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

// Validate the actual SDK and published bytes, not just the staging directory.
export function licensedManifest(input) {
  const extract = name => {
    try {
      return execFileSync('tar', ['-xOzf', '-', 'package/' + name], { input, stdio: 'pipe' })
    } catch {
      throw new Error('Missing or unreadable package/' + name)
    }
  }
  const manifest = JSON.parse(extract('package.json').toString('utf8'))
  assert.equal(manifest.license, 'SEE LICENSE IN LICENSE', 'Missing or invalid package license')
  const license = readFileSync(new URL('../../LICENSE', import.meta.url))
  assert(license.toString('utf8').trim(), 'Empty root LICENSE')
  for (const file of ['LICENSE', 'crates/sloy/LICENSE', 'packages/sloy/lib/LICENSE']) {
    assert(extract(file).equals(license), 'Package ' + file + ' differs from the repository')
  }
  return manifest
}

// Static npm metadata for the same tarball the site offers for direct download.
export function packument(tarballPath, absoluteUrl) {
  const url = new URL(absoluteUrl)
  assert(
    url.protocol === 'https:' ||
      (url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)),
    'Expected an HTTPS tarball URL',
  )
  assert(!url.username && !url.password && !url.hash, 'Expected a public tarball URL')
  const input = readFileSync(tarballPath)
  const manifest = licensedManifest(input)
  const { name, version } = manifest
  assert.equal(name, 'create-sloy')
  assert.match(version, /^\d+\.\d+\.\d+(?:-[a-z]+\.\d+)?$/)
  assert.equal(manifest.bin?.[name], './packages/create-sloy/index.mjs')
  const dist = {
    tarball: url.href,
    integrity: 'sha512-' + createHash('sha512').update(input).digest('base64'),
  }
  return { name, 'dist-tags': { latest: version }, versions: { [version]: { ...manifest, dist } } }
}

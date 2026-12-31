import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  readdirSync,
  readFileSync,
  mkdtempSync,
  mkdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { candidateChecks, checksums, payloads, releaseMetadata, verify, verifyUpload } from './release.mjs'

const version = '0.0.1-alpha.1'
const tag = 'v' + version
const commit = 'a'.repeat(40)
const report = { series: 'current', previous: 'baseline', revision: 'b'.repeat(40) }

function fixture(t, series = report, candidate = version) {
  const root = mkdtempSync(join(tmpdir(), 'sloy-test-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const releaseTag = 'v' + candidate
  function put(name, value) {
    writeFileSync(join(root, name), typeof value === 'string' ? value : JSON.stringify(value))
  }
  for (const folder of ['docs/releases', 'packages/sloy', 'crates/sloy', 'out']) {
    mkdirSync(join(root, folder), { recursive: true })
  }
  for (const file of ['package.json', 'packages/sloy/package.json']) put(file, { version: candidate })
  for (const file of ['Cargo.toml', 'crates/sloy/Cargo.toml']) put(file, 'version = "' + candidate + '"')
  put('docs/releases/' + releaseTag + '.md', 'Release notes')
  put('docs/releases/' + releaseTag + '.json', { report: series })
  const meta = releaseMetadata(root, commit)
  const dir = join(root, 'out')
  const names = payloads(meta)
  for (const name of names) put('out/' + name, 'fixture')
  put('out/release.json', meta)
  const writeSums = () => put('out/SHA256SUMS', checksums(dir, names))
  writeSums()
  return { root, dir, put, meta, writeSums, check: () => verify(dir, meta) }
}

test('an exact inventory supports an optional Atlas report', t => {
  for (const series of [report, null]) {
    const { meta, check } = fixture(t, series)
    assert.deepEqual(meta, { version, tag, commit, report: series })
    const names = payloads(meta)
    for (const name of ['sloy-page.zip', 'sloy-stack.zip', 'sloy-sdk-' + version + '.tgz']) {
      assert(names.includes(name))
    }
    assert.equal(names.includes('sloy-runtime-performance.zip'), !!series)
    check()
  }
})
test('an RC candidate accepts rc versions, prerelease upload and functional developer kit checks', t => {
  const rc = '0.2.0-rc.1'
  const rcTag = 'v' + rc
  const { root, dir, put } = fixture(t, null, rc)
  put('docs/releases/' + rcTag + '.json', { developerKit: true, checks: 'functional' })
  const meta = releaseMetadata(root, commit)
  assert.deepEqual(meta, {
    version: rc,
    tag: rcTag,
    commit,
    report: null,
    developerKit: true,
    checks: 'functional',
  })
  assert.deepEqual(candidateChecks(meta, false), ['scripts/ci.mjs', 'all', '--functional'])
  assert.deepEqual(candidateChecks(meta, true), ['scripts/ci.mjs', 'all', '--functional', '--offline'])
  const names = payloads(meta)
  for (const name of [
    'LICENSE.txt',
    'create-sloy-' + rc + '.tgz',
    'sloy-website.zip',
    'sloy-sdk-' + rc + '.tgz',
    'sloy-ui-' + rc + '.tgz',
  ])
    assert(names.includes(name), name)
  for (const name of names) put('out/' + name, 'fixture')
  put('out/release.json', meta)
  put('out/SHA256SUMS', checksums(dir, names))
  const assets = readdirSync(dir).map(name => {
    const data = readFileSync(join(dir, name))
    return {
      name,
      state: 'uploaded',
      size: data.length,
      digest: 'sha256:' + createHash('sha256').update(data).digest('hex'),
    }
  })
  verifyUpload(
    dir,
    meta,
    {
      tag_name: rcTag,
      draft: true,
      prerelease: true,
      target_commitish: 'main',
      body: 'Release notes\n',
      assets,
    },
    'Release notes\n',
    true,
  )
})

test('functional candidates keep the full distribution and record the CI selection', t => {
  const { root, put, meta } = fixture(t, null)
  assert.deepEqual(candidateChecks(meta, false), ['scripts/ci.mjs', 'pr', 'sdk'])
  const load = checks => {
    put('docs/releases/' + tag + '.json', { developerKit: true, checks })
    return releaseMetadata(root, commit)
  }
  const full = load('all')
  const functional = load('functional')
  assert.deepEqual(functional, { ...full, checks: 'functional' })
  assert.deepEqual(payloads(functional), payloads(full))
  assert.deepEqual(candidateChecks(full, true), ['scripts/ci.mjs', 'all', '--offline'])
  assert.deepEqual(candidateChecks(functional, true), [
    'scripts/ci.mjs',
    'all',
    '--functional',
    '--offline',
  ])
  assert.throws(() => load('none'), /Unknown release checks/)
})

test('missing or unexpected files fail before reading the checksum list', t => {
  const { put, dir, check } = fixture(t)
  put('out/.DS_Store', 'junk')
  assert.throws(check, /inventory/)
  rmSync(join(dir, '.DS_Store'))
  rmSync(join(dir, 'sloy-sdk.zip'))
  assert.throws(check, /inventory/)
})
test('a truncated file, corrupted archive or untrusted path fails verification', t => {
  const { put, check } = fixture(t)
  put('out/sloy-sdk.zip', '')
  assert.throws(check, /Empty asset/)
  put('out/sloy-sdk.zip', 'different')
  assert.throws(check, /Checksum manifest/)
  put('out/sloy-sdk.zip', 'fixture')
  put('out/SHA256SUMS', '0'.repeat(64) + '  ../../missing\n')
  assert.throws(check, /Checksum manifest/)
})
test('symlinks cannot stand in for release assets', t => {
  const { dir, check } = fixture(t)
  const archive = join(dir, 'sloy-sdk.zip')
  rmSync(archive)
  symlinkSync('sloy-page.zip', archive)
  assert.throws(check, /regular file/)
})
test('a valid checksum for another commit does not match the current release', t => {
  const { put, meta, writeSums, check } = fixture(t)
  put('out/release.json', { ...meta, commit: report.revision })
  writeSums()
  assert.throws(check, /Wrong release metadata/)
})
test('unsafe paths, invalid revisions and mixed SDK versions fail before packaging', t => {
  const { root, put } = fixture(t)
  const load = () => releaseMetadata(root, commit)
  for (const patch of [{ series: '../outside' }, { previous: '-option' }, { revision: 'HEAD' }]) {
    put('docs/releases/' + tag + '.json', { report: { ...report, ...patch } })
    assert.throws(load, assert.AssertionError)
  }
  put('docs/releases/' + tag + '.json', {})
  load()
  put('crates/sloy/Cargo.toml', 'version = "1.0.0"')
  assert.throws(load, /crates\/sloy/)
})

test('a GitHub draft and public response must match all files including SHA256SUMS', t => {
  const { dir, meta } = fixture(t)
  const assets = readdirSync(dir)
    .reverse()
    .map(name => {
      const data = readFileSync(join(dir, name))
      return {
        name,
        state: 'uploaded',
        size: data.length,
        digest: 'sha256:' + createHash('sha256').update(data).digest('hex'),
      }
    })
  const response = {
    tag_name: tag,
    target_commitish: 'main',
    draft: true,
    prerelease: true,
    body: 'Notes\r\n',
    assets,
  }
  const check = (patch, draft = true) =>
    verifyUpload(dir, meta, { ...response, ...patch }, 'Notes\n', draft)
  check({})
  check({ draft: false }, false)
  for (const patch of [
    { draft: false },
    { tag_name: 'v0' },
    { prerelease: false },
    { body: 'Another release' },
    { assets: assets.slice(1) },
    { assets: [...assets, assets[0]] },
  ])
    assert.throws(() => check(patch), assert.AssertionError)
  const sums = assets.find(asset => asset.name === 'SHA256SUMS')
  for (const patch of [{ digest: null }, { state: 'pending' }, { size: 1 }]) {
    const edited = assets.map(asset => (asset === sums ? { ...asset, ...patch } : asset))
    assert.throws(() => check({ assets: edited }), /SHA256SUMS/)
  }
})

test('developer kit releases require the CLI, deployable site and full license', t => {
  const { root, put, dir, check } = fixture(t, null)
  check()
  put('docs/releases/' + tag + '.json', { developerKit: true })
  const meta = releaseMetadata(root, commit)
  const names = payloads(meta)
  assert(names.includes('LICENSE.txt'))
  assert(names.includes('create-sloy-' + version + '.tgz'))
  assert(names.includes('sloy-website.zip'))
  assert.throws(() => verify(dir, meta), /inventory/)
  assert(!names.includes('sloy-runtime-performance.zip'))
  put('docs/releases/' + tag + '.json', { developerKit: 'yes' })
  assert.throws(() => releaseMetadata(root, commit), assert.AssertionError)
})

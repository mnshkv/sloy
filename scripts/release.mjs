// Maintainer tool. Prepare a clean candidate locally. Publication is a separate step.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { starters } from './distribution.mjs'
import { npmCommand } from './npm.mjs'

const read = path => readFileSync(path, 'utf8')
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const reportZip = 'sloy-runtime-performance.zip'
const sums = 'SHA256SUMS'
const sha = /^[0-9a-f]{40}$/

export function releaseMetadata(root, commit) {
  assert.match(commit, sha)
  const { version } = JSON.parse(read(join(root, 'package.json')))
  assert.match(version, /^\d+\.\d+\.\d+(?:-[a-z]+\.\d+)?$/)
  const tag = 'v' + version
  assert.equal(JSON.parse(read(join(root, 'packages/sloy/package.json'))).version, version)
  for (const file of ['Cargo.toml', 'crates/sloy/Cargo.toml']) {
    assert.equal(read(join(root, file)).match(/^version\s*=\s*"([^"]+)"/m)?.[1], version, file)
  }
  const base = join(root, 'docs/releases', tag)
  assert(read(base + '.md').trim(), 'Missing release notes')
  const { report = null, developerKit = false, checks = 'all' } = JSON.parse(read(base + '.json'))
  assert.equal(typeof developerKit, 'boolean')
  assert(['all', 'functional'].includes(checks), 'Unknown release checks')
  if (report !== null) {
    assert.deepEqual(Object.keys(report).sort(), ['previous', 'revision', 'series'])
    for (const name of [report.series, report.previous]) assert.match(name, /^[a-z0-9][a-z0-9-]*$/)
    assert.match(report.revision, sha)
  }
  return {
    version,
    tag,
    commit,
    report,
    ...(developerKit ? { developerKit } : {}),
    ...(checks === 'functional' ? { checks } : {}),
  }
}

export function candidateChecks(meta, offline) {
  return [
    'scripts/ci.mjs',
    ...(meta.developerKit ? ['all'] : ['pr', 'sdk']),
    ...(meta.checks === 'functional' ? ['--functional'] : []),
    ...(offline ? ['--offline'] : []),
  ]
}

function bundles(version) {
  return [
    ...['sloy-source', 'sloy-sdk', 'sloy-catalog', ...starters.keys()].map(name => name + '.zip'),
    'sloy-ui-' + version + '.tgz',
    'sloy-sdk-' + version + '.tgz',
  ]
}
const siteZip = 'sloy-website.zip'
const initializer = version => 'create-sloy-' + version + '.tgz'
export function payloads({ version, report, developerKit }) {
  return [
    ...bundles(version),
    ...(report ? [reportZip] : []),
    ...(developerKit ? [initializer(version), siteZip, 'LICENSE.txt'] : []),
    'release.json',
  ]
}

// Never use paths from a downloaded checksum file as filesystem input.
export function checksums(dir, names) {
  return names
    .map(name => {
      const file = join(dir, name)
      assert(lstatSync(file).isFile(), 'Expected a regular file ' + name)
      const bytes = readFileSync(file)
      assert(bytes.length, 'Empty asset ' + name)
      return createHash('sha256').update(bytes).digest('hex') + '  ' + name + '\n'
    })
    .join('')
}
function verifyFiles(dir, names) {
  assert(lstatSync(dir).isDirectory())
  assert.deepEqual(readdirSync(dir).sort(), [...names, sums].sort(), 'Unexpected release inventory')
  assert(lstatSync(join(dir, sums)).isFile())
  assert.equal(read(join(dir, sums)), checksums(dir, names), 'Checksum manifest mismatch')
}
export function verify(dir, meta) {
  verifyFiles(dir, payloads(meta))
  assert.deepEqual(JSON.parse(read(join(dir, 'release.json'))), meta, 'Wrong release metadata')
}

// Compare a saved REST response with the candidate. No GitHub credentials are
// needed by the build or the verifier, even for a draft.
export function verifyUpload(dir, meta, release, notes, draft = false) {
  verify(dir, meta)
  assert.equal(release.tag_name, meta.tag)
  assert.equal(release.draft, draft)
  assert.equal(release.prerelease, meta.version.includes('-'))
  assert.equal(release.target_commitish, 'main')
  assert.equal(release.body.replaceAll('\r\n', '\n').trim(), notes.trim(), 'Wrong release notes')
  const names = release.assets.map(asset => asset.name)
  assert.deepEqual(names.sort(), readdirSync(dir).sort(), 'Wrong set of uploaded assets')
  for (const asset of release.assets) {
    const data = readFileSync(join(dir, asset.name))
    assert.equal(asset.state, 'uploaded', asset.name)
    assert.equal(asset.size, data.length, asset.name)
    assert.equal(asset.digest, 'sha256:' + createHash('sha256').update(data).digest('hex'), asset.name)
  }
}

function packReport(run, src, dest, temp, { series, previous, revision }) {
  const reports = join(src, 'benchmarks/web/reports')
  const folder = join(reports, series)
  for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
    assert(entry.isFile() || entry.isDirectory(), 'Unexpected report entry ' + entry.name)
  }
  run(
    src,
    process.execPath,
    'benchmarks/web/tools/check-series.mjs',
    folder,
    '--revision',
    revision,
    '--previous',
    join(reports, previous),
  )
  const portable = join(temp, 'report', series)
  cpSync(folder, portable, { recursive: true })
  const guide = join(portable, 'README.md')
  writeFileSync(guide, read(guide).replaceAll('(../../README.md)', '(RESULTS.md)'))
  const output = join(dest, reportZip)
  run(join(temp, 'report'), 'zip', '-Xqr', output, series)
  run(temp, 'unzip', '-tq', output)
}

function cleanHead() {
  assert.equal(git('rev-parse', '--show-prefix'), '', 'Run from the repository root')
  assert.equal(git('status', '--porcelain'), '', 'Release requires a clean working tree')
  return git('rev-parse', '--verify', 'HEAD')
}

function prepare(offline) {
  const commit = cleanHead()
  const meta = releaseMetadata('.', commit)
  const parent = resolve('artifacts/releases')
  const destination = join(parent, meta.tag)
  mkdirSync(parent, { recursive: true })
  assert(!existsSync(destination), 'Release directory already exists ' + destination)
  const temp = mkdtempSync(join(tmpdir(), 'sloy-candidate-'))
  const env = {
    SLOY_SITE_URL: 'https://mnshkv.github.io/sloy/',
    ...process.env,
    CI: '1',
    COPYFILE_DISABLE: '1',
  }
  if (existsSync('.tools/rustup/toolchains')) env.RUSTUP_HOME = resolve('.tools/rustup')
  if (offline) Object.assign(env, { CARGO_NET_OFFLINE: 'true', npm_config_offline: 'true' })
  const run = (cwd, bin, ...args) => execFileSync(bin, args, { cwd, env, stdio: 'inherit' })
  const src = join(temp, 'checkout')
  const npm = (...args) => run(src, ...npmCommand(), ...args)
  let stage
  try {
    stage = mkdtempSync(join(parent, '.candidate-'))
    mkdirSync(src)
    git('archive', '--format=tar', '--output=' + join(temp, 'source.tar'), commit)
    run(src, 'tar', '-xf', join(temp, 'source.tar'))
    assert.deepEqual(releaseMetadata(src, commit), meta)
    if (meta.report) packReport(run, src, stage, temp, meta.report)

    npm('ci', '--no-fund', '--no-audit', ...(offline ? ['--offline'] : []))
    if (meta.developerKit) npm('run', 'site:setup')
    npm('run', 'build:ui')
    run(
      src,
      'cargo',
      'clippy',
      '--workspace',
      '--locked',
      '--all-targets',
      '--all-features',
      '--',
      '-D',
      'warnings',
    )
    run(src, process.execPath, ...candidateChecks(meta, offline))
    if (meta.developerKit) {
      const dist = join(src, 'website/dist')
      const tar = initializer(meta.version)
      const archive = join(src, 'artifacts/create-sloy', tar)
      assert(readFileSync(join(dist, meta.tag, tar)).equals(readFileSync(archive)))
      copyFileSync(archive, join(stage, tar))
      copyFileSync(join(src, 'LICENSE'), join(stage, 'LICENSE.txt'))
      run(dist, 'zip', '-Xqr', join(stage, siteZip), '.')
      run(src, 'unzip', '-tq', join(stage, siteZip))
    }

    const out = join(src, 'artifacts/next')
    const archives = bundles(meta.version)
    verifyFiles(out, archives)
    for (const name of archives) copyFileSync(join(out, name), join(stage, name))
    writeFileSync(join(stage, 'release.json'), JSON.stringify(meta, null, 2) + '\n')
    writeFileSync(join(stage, sums), checksums(stage, payloads(meta)))
    verify(stage, meta)
    assert.equal(cleanHead(), commit, 'HEAD changed during preparation')
    assert(!existsSync(destination), 'Destination already exists')
    renameSync(stage, destination)
    console.log('Verified release candidate', meta.tag, commit, destination)
  } finally {
    rmSync(temp, { recursive: true, force: true })
    if (stage) rmSync(stage, { recursive: true, force: true })
  }
}

if (
  process.argv[1] &&
  existsSync(process.argv[1]) &&
  realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const { positionals: args, values } = parseArgs({
    allowPositionals: true,
    options: { offline: { type: 'boolean' }, github: { type: 'string' }, draft: { type: 'boolean' } },
  })
  if (args.length === 1 && args[0] === 'files' && !Object.keys(values).length) {
    const meta = releaseMetadata('.', cleanHead())
    console.log([...payloads(meta), sums].join('\n'))
  } else if (args.length === 1 && args[0] === 'prepare' && values.github === undefined && !values.draft)
    prepare(values.offline)
  else if (
    args.length === 2 &&
    args[0] === 'verify' &&
    !values.offline &&
    (!values.draft || values.github)
  ) {
    const meta = releaseMetadata('.', cleanHead())
    if (values.github !== undefined) {
      const notes = read('docs/releases/' + meta.tag + '.md')
      verifyUpload(resolve(args[1]), meta, JSON.parse(read(values.github)), notes, values.draft)
      console.log('Verified GitHub', values.draft ? 'draft' : 'release')
    } else verify(resolve(args[1]), meta)
    console.log('Verified', meta.tag, meta.commit, args[1])
  } else
    throw new Error(
      'Usage: node scripts/release.mjs files | prepare [--offline] | verify <directory> [--github <response.json> [--draft]]',
    )
}

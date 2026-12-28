// Compare generated production apps, not the benchmark host. Use the same
// project basename and measurement script for both SDK versions.
import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { PNG } from 'pngjs'
import { npmCommand } from '../../../scripts/npm.mjs'
import { withBuild } from '../../../scripts/test-server.mjs'
import { repo, web } from './config.mjs'
import { launch } from './launch.mjs'

const { values } = parseArgs({
  options: { baseline: { type: 'string' }, candidate: { type: 'string', default: repo } },
})
if (!values.baseline) throw Error('Pass --baseline=<directory of the earlier SDK>')
const ids = ['release', 'full', 'web', 'compact']
const layouts = [
  [390, 844, 390, 'light'],
  [382, 678, 466, 'dark'],
  [469, 669, 951, 'light'],
]
const workspace = mkdtempSync(join(tmpdir(), 'sloy-counter-'))
const project = id => join(workspace, id, 'Counter')
const file = (id, path) => readFileSync(join(project(id), path))
const env = { ...process.env, CARGO_TARGET_DIR: join(workspace, 'target') }
// Use the same toolchain as Atlas when building outside the checkout.
if (!env.RUSTUP_HOME && existsSync(join(repo, '.tools/rustup/toolchains')))
  env.RUSTUP_HOME = join(repo, '.tools/rustup')
const run = (cwd, cmd, ...args) => execFileSync(cmd, args, { cwd, env, stdio: 'inherit' })

function build(id) {
  const cwd = project(id)
  const sdk = resolve(id === 'release' ? values.baseline : values.candidate)
  const compact = id === 'compact' || id === 'web'
  const args = compact ? ['--compact'] : ['--template', 'minimal']
  mkdirSync(join(workspace, id))
  run(sdk, process.execPath, 'scripts/sloy.mjs', 'create', cwd, '--theme', 'material3', ...args)
  const settings = JSON.parse(file(id, 'package.json')).sloy
  assert.equal(settings.theme, 'material3')
  assert.equal(settings.template, 'minimal')
  assert.equal(Boolean(settings.compact), compact)
  // Older SDKs already used the full Rust module for --compact. Only
  // build a fourth project when the generator actually changes Cargo.
  if (id === 'web') {
    if (file(id, 'Cargo.toml').equals(file('full', 'Cargo.toml'))) return
    // Restore the full profile including the data stack in linear memory.
    for (const fileName of ['Cargo.toml', 'package.json'])
      writeFileSync(join(cwd, fileName), file('full', fileName))
  }
  if (id !== 'release')
    assert(file(id, 'src/lib.rs').equals(file('release', 'src/lib.rs')), 'Different model: ' + id)
  run(cwd, ...npmCommand(), 'ci', '--no-audit', '--no-fund')
  run(cwd, ...npmCommand(), 'run', 'build')
  const size = join(repo, 'templates/app/size.mjs')
  const result = JSON.parse(
    execFileSync(process.execPath, [size, '--json'], { cwd, env, encoding: 'utf8' }),
  )
  console.log(id, settings.version, result.total.gzip, 'bytes gzip')
  return result
}

async function check(browser, url, references, id) {
  for (const [width, height, screen, colorScheme] of layouts) {
    const page = await browser.newPage({
      viewport: { width, height },
      screen: { width: screen, height },
      colorScheme,
      reducedMotion: 'reduce',
      deviceScaleFactor: 1,
      isMobile: true,
      hasTouch: true,
    })
    try {
      const errors = []
      page.on('pageerror', e => errors.push(e.message))
      await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }))
      await page.goto(url)
      const button = page.getByRole('button', { name: 'Значение +1', exact: true })
      const progress = page.getByRole('progressbar')
      await button.waitFor()
      await page.waitForFunction(
        () => navigator.serviceWorker.controller && document.fonts.status === 'loaded',
      )
      for (const value of [0, 1]) {
        if (value) await button.tap()
        assert.equal(await progress.getAttribute('aria-valuenow'), String(value))
        await page.evaluate(
          () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))),
        )
        const frame = PNG.sync.read(await page.screenshot({ animations: 'disabled' }))
        const key = [width, height, colorScheme, value, frame.width, frame.height].join('/')
        const hash = createHash('sha256').update(frame.data).digest('hex')
        if (id === 'release') references.set(key, hash)
        else assert.equal(hash, references.get(key), id + ' changed pixels at ' + key)
      }
      await page.context().setOffline(true)
      await page.reload()
      await button.waitFor()
      assert.equal(await progress.getAttribute('aria-valuenow'), '1')
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  }
}

try {
  const sizes = Object.fromEntries(ids.map(id => [id, build(id)]))
  const webOnly = sizes.web ? 'web' : 'compact'
  assert(
    file('full', 'dist/app.wasm').equals(file(webOnly, 'dist/app.wasm')),
    'Changing only web imports must preserve Wasm',
  )
  for (const unit of ['raw', 'gzip']) {
    assert(sizes[webOnly].total[unit] < sizes.full.total[unit])
    if (sizes.web) {
      assert(sizes.compact.groups.wasm[unit] < sizes.web.groups.wasm[unit])
      assert(sizes.compact.total[unit] < sizes.web.total[unit])
    }
  }
  for (const engine of ['webkit', 'chromium']) {
    const browser = await launch(engine)
    try {
      const references = new Map()
      for (const id of ids.filter(id => sizes[id]))
        await withBuild(join(project(id), 'dist'), url => check(browser, url, references, id))
      console.log(engine, references.size, 'matching states, offline reload OK')
    } finally {
      await browser.close()
    }
  }
  mkdirSync(join(web, 'results'), { recursive: true })
  writeFileSync(join(web, 'results/counter-sizes.json'), JSON.stringify(sizes, null, 2) + '\n')
} finally {
  rmSync(workspace, { recursive: true, force: true })
}

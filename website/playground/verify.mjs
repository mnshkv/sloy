// Build the very same library a user downloads. Compare the actual Wasm
// frames and restored state, including labels, options and action bindings.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { connect } from '../../packages/sloy/lib/bridge.js'
import { createApp } from '../../scripts/new.mjs'
import { npmCommand } from '../../scripts/npm.mjs'
import { exportRust, presets, validate } from './source.mjs'

const here = fileURLToPath(new URL('.', import.meta.url))
const toolchain = resolve(here, '../../.tools/rustup')
const env = { ...process.env }
if (existsSync(join(toolchain, 'toolchains'))) env.RUSTUP_HOME = toolchain
const temp = mkdtempSync(join(tmpdir(), 'sloy-playground-'))
const cwd = join(temp, 'Preview')
env.CARGO_TARGET_DIR = join(temp, 'target')
const [program, ...prefix] = npmCommand()
const npm = (...args) => execFileSync(program, [...prefix, ...args], { cwd, env, stdio: 'inherit' })
const open = path => connect(new WebAssembly.Module(readFileSync(path)))

try {
  createApp(cwd, { compact: true })
  npm('ci', '--no-fund', '--no-audit')
  const engine = await open(join(here, 'dist/playground.wasm'))
  const examples = [
    ...presets,
    { id: 'literal', code: 'View::text("Строка \\"в кавычках\\" 𓆉\\n{done}")' },
    { id: 'empty', code: 'View::column([])' },
  ]
  for (const [index, { id, code }] of examples.entries()) {
    const theme = index % 2 ? 'material3' : 'hig'
    writeFileSync(join(cwd, 'src/lib.rs'), exportRust(code, { theme }))
    npm('run', index === 0 ? 'build' : 'wasm')
    const app = await open(join(cwd, 'public/app.wasm'))
    let reply = app({ action: 'Start' })
    assert.equal(reply.scene.theme.name, theme)
    assert.deepEqual(reply.scene.base.body, engine({ Run: validate(code) }))
    for (const event of [
      { toggle: [{ Check: 1 }, true] },
      { action: 'Increment' },
      { input: ['Set', '7'] },
      { action: 'Decrement' },
      { action: 'Reset' },
      { toggle: [{ Check: 2 }, true] },
    ]) {
      reply = app(event)
      assert.deepEqual(reply.scene.base.body, engine({ Event: event }))
    }
    const reopened = await open(join(cwd, 'public/app.wasm'))
    assert.deepEqual(reopened({ restore: reply.snapshot }), reply)
    console.log('Playground and exported app agree on initial view, events and restored state', id)
  }
} finally {
  rmSync(temp, { recursive: true, force: true })
}

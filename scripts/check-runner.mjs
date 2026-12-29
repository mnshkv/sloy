// Exercise the actual Rust → Wasm → browser path without a workspace build.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, webkit } from '@playwright/test'

const dir = mkdtempSync(join(tmpdir(), 'sloy-runner-'))
try {
  const file = join(dir, 'probe.wasm')
  execFileSync('rustc', ['--target', 'wasm32-unknown-unknown', '--crate-type', 'cdylib', '-o', file, '-'], {
    input: '#[no_mangle] pub extern "C" fn next(value: u32) -> u32 { value + 1 }',
    stdio: ['pipe', 'inherit', 'inherit'],
  })
  const wasm = readFileSync(file).toString('base64')
  for (const engine of [webkit, chromium]) {
    const browser = await engine.launch()
    try {
      const page = await browser.newPage()
      const result = await page.evaluate(async data => {
        const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0))
        const { instance } = await WebAssembly.instantiate(bytes)
        return instance.exports.next(41)
      }, wasm)
      assert.equal(result, 42)
      console.log(engine.name(), browser.version(), 'Rust/Wasm OK')
    } finally {
      await browser.close()
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true })
}

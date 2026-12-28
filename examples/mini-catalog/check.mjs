import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { buildAll, variants, variant, rustEnv } from './build.mjs'
import { verify, verifyEmbedded } from './verify.mjs'
const cwd = import.meta.dirname
const functional = process.argv.includes('--functional')
const run = (program, ...args) => execFileSync(program, args, { env: rustEnv, cwd, stdio: 'inherit' })
run('cargo', 'fmt', '--check')
for (const flags of [
  [],
  ['--features', 'photos'],
  ['--no-default-features'],
  ['--no-default-features', '--features', 'stack-photos'],
]) {
  run('cargo', 'clippy', '--locked', '--no-deps', '--all-targets', ...flags, '--', '-D', 'warnings')
  run('cargo', 'test', '--locked', ...flags, ...(functional ? ['--', '--skip', 'wire_budget'] : []))
}
await buildAll(variants)
for (const config of variants) {
  await verify(join(cwd, 'dist', variant(config)))
  await verifyEmbedded(join(cwd, 'dist', variant({ ...config, embedded: true })))
}
// The functional path never imports the timing or resource probes.
if (!functional) run(process.execPath, 'bench.mjs', '--checks', '--built')

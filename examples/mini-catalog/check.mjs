import { execFileSync } from 'node:child_process'
import { rustEnv } from './build.mjs'
const cwd = import.meta.dirname
const run = (program, ...args) => execFileSync(program, args, { env: rustEnv, cwd, stdio: 'inherit' })
run('cargo', 'fmt', '--check')
for (const flags of [
  [],
  ['--features', 'photos'],
  ['--no-default-features'],
  ['--no-default-features', '--features', 'stack-photos'],
]) {
  run('cargo', 'clippy', '--locked', '--no-deps', '--all-targets', ...flags, '--', '-D', 'warnings')
  run('cargo', 'test', '--locked', ...flags)
}
run(process.execPath, 'bench.mjs', '--checks')

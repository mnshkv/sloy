// Optional integration build, kept outside the framework's distribution.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, renameSync } from 'node:fs'
import { join, resolve } from 'node:path'

if (!existsSync('dist/release.json')) throw new Error('Run npm run notes:build first')
const output = resolve('artifacts/demo')
mkdirSync(output, { recursive: true })
const temp = mkdtempSync(join(output, '.zip-'))
try {
  const name = 'sloy-notes-pwa.zip'
  const path = join(temp, name)
  execFileSync('zip', ['-q', '-X', '-r', path, '.'], {
    cwd: 'dist',
    env: { ...process.env, COPYFILE_DISABLE: '1' },
  })
  execFileSync('unzip', ['-tq', path])
  renameSync(path, join(output, name))
  console.log(join(output, name))
} finally {
  rmSync(temp, { recursive: true, force: true })
}

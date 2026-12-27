import { existsSync } from 'node:fs'
import { basename, dirname, isAbsolute, join } from 'node:path'

// Use the same npm as the parent script. In a directly invoked Windows CLI,
// run npm's JavaScript entry through Node instead of executing a .cmd file.
// Keep project paths and user arguments as distinct arguments, without a shell.
export function npmCommand() {
  const cli = process.env.npm_execpath
  if (cli && isAbsolute(cli) && basename(cli) === 'npm-cli.js' && existsSync(cli))
    return [process.execPath, cli]
  if (process.platform === 'win32') {
    const dirs = [dirname(process.execPath), ...(process.env.PATH ?? '').split(';')]
    for (const dir of dirs) {
      if (!isAbsolute(dir)) continue
      const entry = join(dir, 'node_modules', 'npm', 'bin', 'npm-cli.js')
      if (existsSync(entry)) return [process.execPath, entry]
    }
  }
  return ['npm']
}

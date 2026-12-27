// Keep a production build independent of the repo, a shell and the Vite process.
// This script serves loopback only. It never publishes the site or edits Tailscale.
import { execFileSync, spawnSync } from 'node:child_process'
import {
  readFileSync,
  existsSync,
  writeFileSync,
  mkdirSync,
  copyFileSync,
  renameSync,
  readdirSync,
  realpathSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as pause } from 'node:timers/promises'
import { createServer } from 'node:net'

if (process.platform !== 'darwin') throw new Error('This local server installer requires macOS')
process.umask(0o077)
const repo = fileURLToPath(new URL('../', import.meta.url))
const source = join(repo, 'dist')
const label = 'local.sloy.notes'
const domain = 'gui/' + process.getuid()
const id = domain + '/' + label
const plist = join(homedir(), 'Library', 'LaunchAgents', label + '.plist')
const home = join(homedir(), 'Library', 'Application Support', 'SloyNotes')
const target = join(home, 'dist')
const script = join(home, 'scripts', 'serve.mjs')
const port = 14173
const url = 'http://127.0.0.1:' + port + '/'
const ctl = (...args) => execFileSync('/bin/launchctl', args, { stdio: 'inherit' })
const running = spawnSync('/bin/launchctl', ['print', id], { stdio: 'ignore' }).status === 0
const previous = existsSync(plist) ? readFileSync(plist, 'utf8') : ''
if ((running || previous) && !previous.includes(script))
  throw new Error('Этот идентификатор LaunchAgent уже занят')
if (!running)
  await new Promise((resolve, reject) => {
    const socket = createServer()
    socket.once('error', reject)
    socket.listen(port, '127.0.0.1', () => socket.close(resolve))
  })
const xml = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const config = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${label}</string>
<key>ProgramArguments</key><array><string>${xml(realpathSync(process.execPath))}</string><string>${xml(script)}</string></array>
<key>EnvironmentVariables</key><dict><key>PORT</key><string>${port}</string></dict>
<key>RunAtLoad</key><true/>
<key>KeepAlive</key><true/>
<key>ProcessType</key><string>Background</string>
<key>ThrottleInterval</key><integer>10</integer>
</dict></plist>
`
const files = readdirSync(source, { recursive: true, withFileTypes: true })
const required = [
  'index.html',
  'manifest.webmanifest',
  'sw.js',
  'release.json',
  'notes.wasm',
  'apple-touch-icon.png',
]
for (const file of required)
  if (!existsSync(join(source, file))) throw new Error('Сначала выполните npm run notes:build')
if (files.some(f => f.isSymbolicLink())) throw new Error('В сборке обнаружена символическая ссылка')
function put(from, to) {
  if (existsSync(to) && readFileSync(from).equals(readFileSync(to))) return false
  mkdirSync(dirname(to), { recursive: true })
  const temp = to + '.tmp-' + process.pid
  copyFileSync(from, temp)
  renameSync(temp, to)
  return true
}
// Publish entry points last. Keep fingerprinted chunks for apps still open on the phone.
for (const file of files.filter(f => f.isFile())) {
  const path = join(file.parentPath, file.name)
  if (['index.html', 'sw.js', 'release.json'].includes(file.name)) continue
  put(path, join(target, path.slice(source.length + 1)))
}
for (const f of ['index.html', 'sw.js', 'release.json']) put(join(source, f), join(target, f))
const changed = put(join(repo, 'scripts', 'serve.mjs'), script)
mkdirSync(dirname(plist), { recursive: true })
if (previous !== config) {
  writeFileSync(plist + '.tmp', config)
  execFileSync('/usr/bin/plutil', ['-lint', plist + '.tmp'])
  renameSync(plist + '.tmp', plist)
  if (running) ctl('bootout', id)
}
if (!running || previous !== config) ctl('bootstrap', domain, plist)
else if (changed) ctl('kickstart', '-k', id)
for (let attempt = 0; attempt < 40; attempt++) {
  const response = await fetch(url).catch(() => null)
  if (response?.ok && (await response.text()) === readFileSync(join(source, 'index.html'), 'utf8')) {
    console.log('Локальный сервер «Заметок» доступен по адресу ' + url)
    process.exit(0)
  }
  await pause(150)
}
throw new Error('Не удалось проверить сервер. Проверьте launchctl print ' + id)

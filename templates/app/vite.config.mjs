import { spawn } from 'node:child_process'
import manifest from './package.json' with { type: 'json' }
import { resolve, relative, sep } from 'node:path'

// One compiler at a time. Edits during a build are coalesced into the next
// build. Only the last successful revision may reload the current page.
export function rustReload({
  command = ['build.mjs', 'wasm'],
  watch = ['src', 'vendor/sloy', 'Cargo.toml', 'Cargo.lock', 'rust-toolchain.toml'],
} = {}) {
  return {
    name: 'sloy:rust',
    apply: 'serve',
    configureServer(server) {
      const paths = watch.map(path => resolve(path))
      let timer,
        child,
        closed = false,
        pending = false
      const run = () => {
        if (closed || child || !pending) return
        pending = false
        let diagnostic = ''
        const job = spawn(process.execPath, command, { stdio: ['ignore', 'inherit', 'pipe'] })
        child = job
        job.stderr.setEncoding('utf8')
        job.stderr.on('data', chunk => {
          process.stderr.write(chunk)
          diagnostic = (diagnostic + chunk).slice(-16384)
        })
        job.on('error', error => {
          diagnostic = error.message
        })
        job.on('close', code => {
          child = undefined
          if (closed) return
          if (pending) return run()
          if (code === 0) server.ws.send({ type: 'full-reload', path: '*' })
          else
            server.ws.send({
              type: 'error',
              err: { message: 'Rust · сборка не удалась', stack: diagnostic, plugin: 'sloy:rust' },
            })
        })
      }
      const change = (event, file) => {
        if (!['add', 'change', 'unlink'].includes(event) || !/(?:\.rs|\.toml|Cargo\.lock)$/.test(file))
          return
        if (
          !paths.some(path => {
            const rel = relative(path, file)
            return (
              !rel || (rel !== '..' && !rel.startsWith('..' + sep) && !rel.split(sep).includes('target'))
            )
          })
        )
          return
        pending = true
        clearTimeout(timer)
        timer = setTimeout(run, 100)
      }
      server.watcher.add(paths)
      server.watcher.on('all', change)
      server.httpServer?.once('close', () => {
        closed = true
        clearTimeout(timer)
        server.watcher.off('all', change)
        child?.kill()
      })
    },
  }
}

// Keep the mock out of the production module graph, even with --mode mock.
function mockHost() {
  let enabled = false
  return {
    name: 'sloy:mock-host',
    apply: 'serve',
    configResolved(config) {
      enabled = config.mode === 'mock'
    },
    transformIndexHtml: {
      order: 'pre',
      handler(_html, context) {
        const url = new URL(context.originalUrl || context.path, 'http://localhost')
        if (!enabled && url.searchParams.get('sloy-host') !== 'mock') return
        return [
          { tag: 'script', attrs: { type: 'module', src: '/mock-host.ts' }, injectTo: 'head-prepend' },
        ]
      },
    },
  }
}

export default {
  define: { 'import.meta.env.SLOY_SHADERS': manifest.sloy?.shaders === true },
  server: { host: '127.0.0.1', watch: { ignored: ['**/target/**', '**/public/*.wasm'] } },
  plugins: [rustReload(), ...(manifest.sloy?.target === 'embedded' ? [mockHost()] : [])],
}

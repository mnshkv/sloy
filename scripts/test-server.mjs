import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'

/** A fresh loopback origin and browser storage per build. Never use an existing app server for test data. */
export async function withBuild(directory, run) {
  const server = spawn(
    process.execPath,
    [fileURLToPath(new URL('./serve.mjs', import.meta.url)), directory],
    { env: { ...process.env, PORT: '0' }, stdio: ['ignore', 'pipe', 'inherit'] },
  )
  try {
    const [data] = await once(server.stdout, 'data', { signal: AbortSignal.timeout(10000) })
    const url = data.toString().match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0]
    if (!url) throw new Error('Не удалось запустить сервер для тестов')
    return await run(url)
  } finally {
    if (server.exitCode === null && server.signalCode === null) {
      const stopped = once(server, 'exit')
      server.kill()
      await stopped
    }
  }
}

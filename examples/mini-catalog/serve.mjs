import { parseArgs } from 'node:util'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { serve } from './api.mjs'
import { variant } from './build.mjs'
const { values } = parseArgs({
  options: {
    stack: { type: 'boolean' },
    port: { type: 'string', default: '41864' },
    photos: { type: 'boolean' },
    embedded: { type: 'boolean' },
  },
})
const directory = join(
  import.meta.dirname,
  'dist',
  variant({ ...values, profile: values.stack ? 'stack' : 'full' }),
)
if (!existsSync(join(directory, 'app.wasm')))
  throw new Error('Сначала выполните сборку для выбранного профиля каталога')
const server = await serve({ directory, port: Number(values.port) })
console.log('Sloy · Каталог  ' + server.url)
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => server.close())

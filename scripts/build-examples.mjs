import { build } from 'vite'
import { buildOffline } from '../packages/sloy/offline.mjs'
for (const app of ['counter', 'packing', 'catalog']) {
  const root = 'examples/' + app
  await build({ configFile: false, root, base: './', build: { target: 'es2022', emptyOutDir: true } })
  if (app === 'packing') buildOffline(root + '/dist')
}

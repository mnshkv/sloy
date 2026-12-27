import { defineConfig } from 'vite'
import { fileURLToPath } from 'node:url'
const root = fileURLToPath(new URL('.', import.meta.url))
export default defineConfig({
  root: 'apps/notes',
  base: './',
  server: { host: '127.0.0.1', port: 5173, fs: { allow: [root] } },
  build: { outDir: '../../dist', emptyOutDir: true, target: 'es2022', chunkSizeWarningLimit: 850 },
})

import { defineConfig } from '@playwright/test'
import core from './playwright.config'

const baseURL = 'http://127.0.0.1:14973/'
export default defineConfig({
  ...core,
  testMatch: '**/*.spec.ts',
  testDir: './apps/notes/tests',
  use: { ...core.use, baseURL },
  webServer: {
    command: 'node scripts/serve.mjs',
    env: { PORT: '14973' },
    url: baseURL,
    reuseExistingServer: false,
    timeout: 10000,
  },
})

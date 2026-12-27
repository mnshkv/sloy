import { defineConfig } from '@playwright/test'
const baseURL = 'http://127.0.0.1:14976/'
export default defineConfig({
  testDir: './tests',
  testMatch: [
    '**/framework.spec.ts',
    '**/runtime.spec.ts',
    '**/measured.spec.ts',
    '**/shaders.spec.ts',
    '**/photos.spec.ts',
    '**/application.spec.ts',
    '**/document.spec.ts',
    '**/notebook.spec.ts',
    '**/catalog.spec.ts',
  ],
  workers: 2,
  retries: 0,
  timeout: 30000,
  expect: { timeout: 5000 },
  reporter: [['list']],
  use: {
    baseURL,
    locale: 'ru-RU',
    timezoneId: 'Europe/Moscow',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    actionTimeout: 5000,
  },
  webServer: [
    {
      command: 'node scripts/serve.mjs examples/catalog/dist',
      env: { PORT: '14976' },
      url: baseURL,
      reuseExistingServer: false,
      timeout: 10000,
    },
    ...Object.entries({ counter: 14974, packing: 14975, notebook: 14977, tabs: 14978 }).map(
      ([app, port]) => ({
        command: 'node scripts/serve.mjs examples/' + app + '/dist',
        env: { PORT: String(port) },
        url: 'http://127.0.0.1:' + port + '/',
        reuseExistingServer: false,
        timeout: 10000,
      }),
    ),
  ],
  projects: [
    { name: 'WebKit', use: { browserName: 'webkit' } },
    { name: 'Chromium', use: { browserName: 'chromium' } },
  ],
})

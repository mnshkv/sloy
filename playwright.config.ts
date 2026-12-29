import { defineConfig } from '@playwright/test'
const ports = {
  counter: 14974,
  packing: 14975,
  catalog: 14976,
  notebook: 14977,
  tabs: 14978,
  conversation: 14979,
}
const baseURL = 'http://127.0.0.1:' + ports.catalog + '/'
// test:changed supplies an exact list. An empty list only needs page.route.
const servers = process.env.SLOY_TEST_SERVERS?.split(',')
export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  workers: process.env.SLOY_SERIAL_BROWSER_TESTS === '1' ? 1 : 2,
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
  webServer: Object.entries(ports)
    .filter(([name]) => !servers || servers.includes(name))
    .map(([app, port]) => ({
      command: 'node scripts/serve.mjs examples/' + app + '/dist',
      env: { PORT: String(port) },
      url: 'http://127.0.0.1:' + port + '/',
      reuseExistingServer: false,
      timeout: 10000,
    })),
  projects: [
    { name: 'WebKit', use: { browserName: 'webkit' } },
    { name: 'Chromium', use: { browserName: 'chromium' } },
  ],
})

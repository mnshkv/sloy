import assert from 'node:assert/strict'
import { readFileSync, mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { unzipSync, strFromU8 } from 'fflate'
import { webkit, chromium } from '@playwright/test'
import { withBuild } from '../../scripts/test-server.mjs'
import { version } from '../../scripts/new.mjs'
import { agentTask } from '../agent.mjs'
import { presets, exportRust } from '../playground/source.mjs'

const directory = mkdtempSync(join(tmpdir(), 'sloy-web-'))
const ref = 'v' + version + '/'
async function archive(page, selector, name) {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator(selector).click()])
  assert.equal(dl.suggestedFilename(), name + '.zip')
  const path = join(directory, dl.suggestedFilename())
  await dl.saveAs(path)
  const tree = unzipSync(readFileSync(path))
  const read = file => strFromU8(tree[name + '/' + file])
  assert.equal(read('public/sloy-license.txt'), readFileSync('LICENSE', 'utf8'))
  assert(read('AGENTS.md').includes('node agent.mjs context --json'))
  assert(read('agent.mjs').length > 0)
  return { manifest: JSON.parse(read('package.json')).sloy, source: read('src/lib.rs') }
}

async function exercise(browser, base, mobile) {
  const ctx = await browser.newContext({
    viewport: mobile ? { width: 382, height: 678 } : { width: 1360, height: 850 },
    screen: mobile ? { width: 466, height: 678 } : { width: 1360, height: 850 },
    isMobile: mobile,
    hasTouch: mobile,
    colorScheme: mobile ? 'dark' : 'light',
  })
  ctx.setDefaultTimeout(8500)
  const failures = []
  let requests = 0
  ctx.on('weberror', error => failures.push(String(error.error())))
  ctx.on('response', response => {
    if (response.status() >= 400) failures.push(response.url())
  })
  ctx.on('request', req => {
    requests++
    if (!req.url().startsWith(base) && /https?:/.test(req.url())) failures.push(req.url())
    if (req.url().includes('projects.bin')) assert(!req.headers().referer)
  })
  // Capture clipboard output even in WebKit with clipboard access disabled.
  await ctx.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async text => {
          window.copied = text
        },
      },
    })
  })
  const page = await ctx.newPage()
  const get = selector => page.locator(selector)
  const agent = page.getByRole('button', { name: 'Скопировать задание для агента', exact: true })
  async function checkTask(name, manifest, preset) {
    const before = requests
    await agent.click()
    const text = await page.evaluate(() => window.copied)
    assert.equal(text, agentTask({ name, ...manifest }, preset))
    assert.equal(requests, before, 'copying an agent task must not issue requests')
  }
  const preview = page.frameLocator('iframe.live')
  const noOverflow = async () => {
    await page.evaluate(async () => document.fonts.ready)
    const metrics = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
    assert(metrics[0] <= metrics[1] + 1, page.url() + ' overflow ' + metrics)
  }
  const url = s => new URL(ref + s, base).href
  try {
    await page.goto(base)
    await get('iframe.loaded').waitFor()
    await noOverflow()
    const box = preview.getByRole('checkbox').nth(1)
    await box.check()
    await preview.getByText('Выполнено 2 из 3').waitFor()
    await get('[data-theme-choice=material3]').click()
    await preview.locator('html[data-sl-theme=material3]').waitFor()
    assert(await box.isChecked())
    await get('[data-appearance]').click()
    await preview.locator('html[data-theme=' + (mobile ? 'light' : 'dark') + ']').waitFor()
    await get('.showcase-controls .link').click()
    await get('iframe.loaded').waitFor({ state: 'attached' })
    if (mobile) assert(!(await get('iframe.loaded').isVisible()))
    await get('#source').waitFor()
    assert.equal(await get('#source').inputValue(), presets[0].code)
    await noOverflow()
    await get('#source').fill('View::heading(')
    await get('#diagnostic.problem').waitFor()
    assert(await get('[data-zip]').isDisabled())
    assert(await agent.isDisabled())
    assert.equal(await preview.locator('.sl-heading').textContent(), presets[0].title)
    const custom = presets[0].code.replace('План на сегодня', 'План на завтра')
    await get('#source').fill(custom)
    await get('[data-apply]').click()
    await preview.getByText('План на завтра').waitFor()
    await get('#diagnostic:not(.problem)').waitFor({ state: 'attached' })
    assert.equal(await get('#diagnostic').textContent(), 'Пример запущен')
    await get('[data-share]').click()
    const share = await page.evaluate(() => window.copied)
    assert(share.startsWith(url('playground.html#')))
    assert.equal(new URL(share).search, '')
    await page.goto('about:blank')
    await page.goto(share)
    await preview.getByText('План на завтра').waitFor()
    assert.equal(await get('#source').inputValue(), custom)
    await get('[data-copy-rust]').click()
    const full = exportRust(custom, { theme: 'material3' })
    assert.equal(await page.evaluate(() => window.copied), full)
    const result = await archive(page, '[data-zip]', 'SloyPlayground')
    assert.equal(result.source, full)
    assert.deepEqual(result.manifest, { version, template: 'minimal', theme: 'material3', compact: true })
    await checkTask('SloyPlayground', result.manifest, 'checklist')
    await get('#preset').selectOption('counter')
    await preview.getByText('Подходы · 3').waitFor()
    await checkTask('SloyPlayground', result.manifest, 'counter')
    await preview.getByRole('button', { name: '+1', exact: true }).click()
    await preview.getByText('Подходы · 4').waitFor()
    for (const id of ['settings', 'focus']) {
      await get('#preset').selectOption(id)
      await preview.getByText(presets.find(p => p.id === id).title, { exact: true }).waitFor()
    }
    await get('#preset').selectOption('checklist')
    await preview.getByText('План на завтра').waitFor()
    await get('[data-reset]').click()
    await preview.getByText('План на сегодня').waitFor()
    await page.goto(url('start.html?template=stack'))
    await noOverflow()
    await get('#project-name').fill('a && unsafe')
    assert(await get('[data-zip]').isDisabled())
    assert(await agent.isDisabled())
    await get('#project-name').fill('Trip_2027')
    await get('input[value=material3]').check()
    await get('.command button').first().click()
    const cmd = await page.evaluate(() => window.copied)
    assert.match(
      cmd,
      /^npm create sloy Trip_2027 --registry=\S+ -- --yes --stack --compact --theme material3$/,
    )
    const stack = await archive(page, '[data-zip]', 'Trip_2027')
    assert.deepEqual(stack.manifest, { version, template: 'stack', theme: 'material3', compact: true })
    assert(stack.source.includes('Trip_2027'))
    await checkTask('Trip_2027', stack.manifest)
    for (const target of ['web', 'embedded']) {
      await get('input[name=target][value=' + target + ']').check()
      assert((await get('#install-cmd').textContent()).endsWith('--target ' + target))
      assert((await get('#launch-cmd').textContent()).endsWith(target === 'embedded' ? 'dev:mock' : 'dev'))
      const result = await archive(page, '[data-zip]', 'Trip_2027')
      assert.deepEqual(result.manifest, { ...stack.manifest, target })
      await checkTask('Trip_2027', result.manifest)
      await noOverflow()
    }
    await get('input[value=page]').check()
    assert((await get('#install-cmd').textContent()).includes('--yes --compact --theme material3'))
    await page.evaluate(missing => {
      Object.defineProperty(navigator, 'clipboard', {
        value: missing ? undefined : { writeText: () => Promise.reject(new Error('denied')) },
      })
    }, mobile)
    await agent.click()
    const manual = get('.copy-modal textarea')
    await manual.waitFor()
    assert.equal(
      await manual.inputValue(),
      agentTask({
        name: 'Trip_2027',
        template: 'minimal',
        compact: true,
        theme: 'material3',
        target: 'embedded',
      }),
    )
    assert(await manual.evaluate(el => el.selectionStart === 0 && el.selectionEnd === el.value.length))
    await noOverflow()
    await get('.copy-modal button').click()
    await manual.waitFor({ state: 'hidden' })
    await page.goto(url('docs/quickstart.html'))
    await noOverflow()
    await get('[data-copy-code]').first().click()
    assert.equal(await page.evaluate(() => window.copied), 'npm run doctor')
    await page.keyboard.press('Control+k')
    await get('.search-modal input').fill('несуществующий-раздел-zzz')
    await get('.search-status').getByText('Совпадений нет', { exact: false }).waitFor()
    await get('.search-modal input').fill('10 000 строк')
    await get('#hits a').first().waitFor()
    await get('.search-modal input').press('Enter')
    await page.waitForURL('**/docs/framework.html#*')
    assert(await page.evaluate(() => !!document.getElementById(decodeURIComponent(location.hash.slice(1)))))
    await noOverflow()
    if (mobile) {
      await get('.nav-toggle').click()
      await get('.nav.open').waitFor()
      await page.keyboard.press('Escape')
      assert.equal(await get('.nav-toggle').getAttribute('aria-expanded'), 'false')
    }
    for (const width of mobile ? [320, 382, 466, 700] : [841, 980, 1100, 1440]) {
      await page.setViewportSize({ width, height: 760 })
      for (const path of ['index.html', 'start.html', 'playground.html', 'docs/components.html']) {
        await page.goto(url(path))
        await noOverflow()
      }
    }
    assert.deepEqual(failures, [])
    console.log(
      browser.browserType().name(),
      mobile ? 'mobile' : 'desktop',
      'navigation, editing, export, search and layout passed',
    )
  } finally {
    await ctx.close()
  }
}
try {
  await withBuild(resolve('website/dist'), async base => {
    const info = await fetch(new URL('llms.txt', base))
    assert.equal(info.status, 200)
    const link = (await info.text()).match(/\[Sloy AI First\]\(([^)]+)\)/)?.[1]
    assert.equal(link, ref + 'docs/sdk.md#sloy-ai-first')
    const guide = await fetch(new URL(link, base))
    assert.equal(guide.status, 200)
    assert.match(guide.headers.get('content-type'), /^text\/markdown/)
    assert((await guide.text()).includes('node agent.mjs context --json'))
    for (const engine of [webkit, chromium]) {
      const browser = await engine.launch()
      try {
        for (const mobile of [false, true]) await exercise(browser, base, mobile)
      } finally {
        await browser.close()
      }
    }
  })
} finally {
  rmSync(directory, { recursive: true, force: true })
}

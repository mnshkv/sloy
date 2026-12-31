// Exercise the generated projects outside the monorepo. No ancestor workspace,
// global JS package, previously built wasm file or running server is required.
import { execFileSync } from 'node:child_process'
import { npmCommand } from './npm.mjs'
import { withBuild } from './test-server.mjs'
import { checkKeyboard } from './check-keyboard.mjs'
import { checkLocal } from './check-local.mjs'
import {
  readdirSync,
  existsSync,
  mkdtempSync,
  rmSync,
  readFileSync,
  writeFileSync,
  utimesSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { strict as assert } from 'node:assert'
import { webkit, chromium } from '@playwright/test'
import { createServer } from 'vite'
import { createApp, version } from './new.mjs'
import { checkDev } from './check-dev.mjs'
import { buildOffline } from '../packages/sloy/offline.mjs'

const palettes = {
  conversation: 'material3',
  tabs: 'material3',
  app: 'material3',
  minimal: 'material3',
  stack: 'hig',
  split: 'hig',
  notes: 'material3',
}
const title = 'Тест "UI" </title><b>& $&'
const temp = mkdtempSync(join(tmpdir(), 'sloy-sdk-'))
const env = { ...process.env, CARGO_TARGET_DIR: join(temp, 'target') }
const [npmFile, ...npmArgs] = npmCommand()
const runNpm = (cwd, ...args) =>
  execFileSync(npmFile, [...npmArgs, ...args], { cwd, env, stdio: 'inherit' })
if (existsSync('.tools/rustup/toolchains')) env.RUSTUP_HOME = resolve('.tools/rustup')

// Inspect the actual generated Wasm contract. A stable DOM alone would not
// detect a host that received the entire conversation on each draft edit.
async function checkConversationRange(directory) {
  const { sceneBridge } = await import(pathToFileURL(join(directory, 'vendor/ui/retained.js')).href)
  const module = await WebAssembly.compile(readFileSync(join(directory, 'dist/app.wasm')))
  const wire = await sceneBridge(module, true)
  function step(event) {
    const frame = wire.update(event, () => {})
    assert(frame.root)
    if (!event.launch) assert(Array.isArray(frame.regions))
    return frame.scene.content.detail.body.body.body
  }
  const initial = step({ launch: [[], { online: true, visible: true }] })
  assert.equal(initial.count, 10_000)
  assert.equal(initial.children.length, 32)
  const range = extra => step({ input: [initial.on, JSON.stringify({ start: 4994, end: 5006, ...extra })] })
  const focused = range({ focus: 20 })
  const keys = focused.children.map(row => row.key)
  assert.deepEqual(keys, [...Array.from({ length: 12 }, (_, i) => String(4995 + i)), '21'])
  const draft = step({ input: ['Draft', 'Ответ'] })
  assert.equal(draft, focused)
  const sync = step({ action: 'Sync' })
  assert.equal(sync.count, 10_051)
  assert.equal(sync.children.length, 13)
  const restored = range({ anchors: ['5000'], focusKey: '21' })
  assert.equal(restored.children.length, 13)
  assert.equal(restored.children.at(-1).key, '21')
  assert.equal(restored.start + restored.children.findIndex(row => row.key === '5000'), 5049)
  console.log('Generated Wasm returns the requested rows and focused key, and reuses history while typing.')
}

async function checkBrowser(engine, url, template, directory, compact) {
  const browser = await engine.launch()
  try {
    if (template === 'tabs') await checkKeyboard(browser, url, true)
    const context = await browser.newContext({
      viewport: { width: 382, height: 678 },
      screen: { width: 466, height: 678 },
      hasTouch: true,
      isMobile: true,
    })
    context.setDefaultTimeout(8000)
    const installer = await context.newPage()
    const errors = []
    context.on('weberror', error => errors.push(error.error().message))
    await installer.goto(url)
    await installer.locator('.install').waitFor()
    const preload = installer.locator('link[rel="preload"][as="fetch"][data-sloy-wasm]:not([crossorigin])')
    assert.equal(await preload.count(), 1)
    assert.equal(await preload.getAttribute('media'), '(display-mode: standalone)')
    assert.equal(await preload.evaluate(el => el.href), new URL('app.wasm', url).href)
    assert.equal(await installer.locator('html').getAttribute('data-sl-theme'), palettes[template])
    // CSS minifiers can shorten, split or normalize color expressions.
    // Read what the browser actually paints in the light palette.
    const preset = await installer.evaluate(() => {
      const probe = document.createElement('span')
      probe.style.cssText = 'color-scheme:light;color:var(--sl-accent)'
      document.body.append(probe)
      const color = getComputedStyle(probe).color
      probe.remove()
      return color
    })
    assert.equal(preset, palettes[template] === 'material3' ? 'rgb(103, 80, 164)' : 'rgb(0, 136, 255)')
    // A control's direction can differ from the document language.
    // Run against the emitted CSS, including both compact variants.
    const arrows = await installer.evaluate(() => {
      const link = document.createElement('button')
      link.className = 'sl-link'
      link.lang = 'en'
      document.body.append(link)
      const signs = ['ltr', 'rtl'].map(dir => {
        link.dir = dir
        return Math.sign(new DOMMatrix(getComputedStyle(link, '::after').transform).a)
      })
      link.remove()
      return signs
    })
    assert.deepEqual(arrows, [1, -1])
    assert.equal(await installer.title(), title)
    assert.equal(await installer.locator('.sl-page').count(), 0)
    // Switch immediately for full hosts. Leave the network before first
    // launch for both compact hosts to catch missing precached assets.
    if (compact) {
      await installer.waitForFunction(
        async () => (await navigator.serviceWorker.getRegistration())?.active?.state === 'activated',
      )
      assert.equal(await installer.evaluate(() => navigator.serviceWorker.controller), null)
      await context.setOffline(true)
    }
    const page = compact ? await context.newPage() : installer
    await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }))
    if (page === installer) await page.reload()
    else {
      await page.goto(url)
      await page.getByRole(template === 'minimal' ? 'progressbar' : 'textbox').waitFor()
      assert(await page.evaluate(() => !!navigator.serviceWorker.controller))
      await context.setOffline(false)
    }
    const open = async () => {
      if (template === 'notes') {
        await page.getByRole('button', { name: 'Выходные у моря' }).tap()
        await page.getByRole('checkbox', { name: 'Загрузить карту' }).waitFor()
      }
      if (template === 'split') {
        const search = page.getByRole('searchbox')
        await search.fill('второй')
        await page.getByRole('button', { name: 'Второй раздел' }).waitFor()
        assert.equal(await page.getByRole('button', { name: 'Первый раздел' }).count(), 0)
        await search.press('Enter')
      }
    }
    await open()
    let row
    const progress = page.getByRole('progressbar')
    const checkSaved = async () => {
      if (template === 'conversation') {
        // This starter intentionally keeps messages in memory only.
        await page.getByRole('textbox', { name: 'Сообщение' }).waitFor()
        assert.equal(await page.getByRole('textbox', { name: 'Сообщение' }).inputValue(), '')
        await page.locator('.sl-actions[data-key="10000"]').waitFor()
      } else if (template === 'tabs') {
        await page.getByRole('tab', { name: 'Мой план, 1' }).tap()
        await page.getByRole('tabpanel').getByText('Тихие интерфейсы', { exact: true }).waitFor()
      } else if (template === 'app') {
        await page.getByRole('heading', { name: title, exact: true }).waitFor()
        await page.getByRole('button', { name: 'Профиль «Я»', exact: true }).waitFor()
        assert.equal(await page.getByRole('heading', { name: 'Первый экран' }).count(), 0)
      } else if (template === 'minimal') {
        await progress.waitFor()
        assert.equal(await progress.getAttribute('aria-valuenow'), '1')
      } else if (template === 'notes') {
        await page.locator('.sl-document').getByText('Сверить маршрут').waitFor()
        assert(await row.isChecked())
      } else assert(await row.isChecked())
    }
    if (template === 'conversation') {
      await checkSaved()
      const send = page.getByRole('textbox', { name: 'Сообщение' })
      await send.fill('Привет из проекта')
      await send.press('Enter')
      await page.locator('.sl-actions[data-key="10001"]').getByText('Привет из проекта').waitFor()
      await page.getByRole('button', { name: 'Действия записи 10001', exact: true }).tap()
      await page.getByRole('button', { name: 'Нравится', exact: true }).tap()
      await page
        .locator('.sl-actions[data-key="10001"]')
        .getByRole('button', { name: 'Нравится' })
        .waitFor()
    } else if (template === 'tabs') {
      await page.getByRole('tabpanel').getByText('Тихие интерфейсы', { exact: true }).tap()
      await page.getByRole('button', { name: 'Добавить в план' }).tap()
      await page.getByRole('button', { name: 'Назад' }).tap()
    } else if (template === 'app') {
      await checkSaved()
      await page.getByRole('button', { name: 'Профиль «Я»', exact: true }).tap()
      await page.getByRole('heading', { name: 'Профиль «Я»', exact: true }).waitFor()
      await page.getByText('Элемент интерфейса').waitFor()
      await page.getByRole('separator').waitFor()
      assert(await page.getByRole('button', { name: 'Недоступно' }).isDisabled())
      await page.getByRole('button', { name: 'Закрыть профиль' }).tap()
      await page.getByRole('button', { name: 'Профиль «Я»', exact: true }).waitFor()
    } else if (template === 'minimal') {
      await page.getByRole('button', { name: 'Значение +1' }).click()
    } else if (template === 'notes') {
      row = page.getByRole('checkbox', { name: 'Загрузить карту' })
      await row.click()
      await page.locator('.sl-document [data-text]').last().click()
      await page.keyboard.press('End')
      await page.keyboard.press('Enter')
      await page.keyboard.insertText('Сверить маршрут')
    } else if (template === 'split') {
      row = page.getByRole('switch', { name: 'В избранном' })
      await row.check()
      await page.getByRole('button', { name: 'Назад' }).click()
      await page.getByRole('button', { name: 'Группы' }).click()
      await page.getByRole('button', { name: 'Избранное' }).click()
      await page.getByRole('button', { name: 'Второй раздел' }).click()
    } else {
      const input = page.getByRole('textbox')
      await input.fill('Проверка')
      await input.press('Enter')
      row = page.getByRole('checkbox', { name: 'Проверка' })
      await row.check()
      assert(await row.isChecked())
      const edit = page.getByRole('button', { name: 'Изменить список' })
      const field = page.getByRole('textbox', { name: 'Пункт 1' })
      const previous = await input.elementHandle()
      const history = await page.evaluate(() => window.history.length)
      await input.fill('Ввод в первом экране')
      await edit.click()
      await field.fill('Не сохранять')
      await page.setViewportSize({ width: 867, height: 669 })
      await page.waitForSelector('#app[data-layout=split][data-depth="2"]')
      assert.equal(await field.inputValue(), 'Не сохранять')
      await page.setViewportSize({ width: 382, height: 678 })
      await page.waitForSelector('#app[data-layout=stack]')
      // The responsive path retains its live root. Verify a real release
      // as well as a cancelled pan with a pending, uncommitted field.
      const pan = cancel =>
        page.locator('[data-route=edit]').evaluate((target, cancel) => {
          for (const [name, x] of [
            ['touchstart', 4],
            ['touchmove', 218],
            [cancel ? 'touchcancel' : 'touchend', null],
          ]) {
            const event = new Event(name, { bubbles: true, cancelable: true })
            Object.defineProperty(event, 'touches', {
              value: x === null ? [] : [{ target, clientX: x, clientY: 90 }],
            })
            target.dispatchEvent(event)
          }
        }, cancel)
      await pan(true)
      assert.equal(await field.inputValue(), 'Не сохранять')
      await pan(false)
      await page.locator('[data-route=edit]').waitFor({ state: 'detached' })
      assert(await previous.evaluate(node => node.isConnected))
      assert.equal(await input.inputValue(), 'Ввод в первом экране')
      assert(await row.isChecked())
      await edit.click()
      await page.getByRole('button', { name: 'Назад' }).click()
      await page.locator('[data-route=edit]').waitFor({ state: 'detached' })
      await edit.click()
      await field.fill('После изменения')
      await page.getByRole('button', { name: 'Готово' }).click()
      row = page.getByRole('checkbox', { name: 'После изменения' })
      assert(await row.isChecked())
      assert.equal(await page.evaluate(() => window.history.length), history)
    }
    await checkSaved()
    assert.equal(await page.locator('#app').getAttribute('data-axis'), 'vertical')
    try {
      await page.waitForFunction(() => !!navigator.serviceWorker.controller)
    } catch (error) {
      const diagnostics = await page.evaluate(async () => {
        const r = await navigator.serviceWorker.getRegistration()
        return {
          build: document.querySelector('meta[name="sloy-build"]')?.content,
          controlled: !!navigator.serviceWorker.controller,
          active: r?.active?.state,
          installing: r?.installing?.state,
          waiting: r?.waiting?.state,
          caches: await caches.keys(),
        }
      })
      console.error({ engine: engine.name(), diagnostics, errors })
      throw error
    }
    const version = () => page.locator('meta[name="sloy-build"]').getAttribute('content')
    const previous = await version()
    const accept = page.getByRole('button', { name: 'Обновить', exact: true })
    assert.equal(await accept.count(), 0)
    // Change only this temporary installed app. The old version must keep
    // running until a person explicitly accepts the replacement worker.
    writeFileSync(join(directory, 'revision.txt'), engine.name())
    const { hash } = buildOffline(directory)
    assert.notEqual(previous, hash)
    await page.evaluate(async () => {
      await (await navigator.serviceWorker.ready).update()
    })
    await accept.waitFor()
    assert.equal(await version(), previous)
    await checkSaved()
    if (page !== installer) {
      // The guide has no controller. Accept there after evicting only the
      // old cache, and keep the open editor on its current build.
      await installer.bringToFront()
      const update = installer.getByRole('button', { name: 'Обновить', exact: true })
      await update.waitFor()
      assert(
        await installer.evaluate(async original => {
          const key = (await caches.keys()).find(name => name.endsWith('-' + original))
          return key && caches.delete(key)
        }, previous),
      )
      await Promise.all([installer.waitForEvent('load'), update.click()])
      assert.equal(await installer.locator('meta[name="sloy-build"]').getAttribute('content'), hash)
      await page.bringToFront()
      assert.equal(await version(), previous)
      await checkSaved()
    }
    await Promise.all([page.waitForEvent('load'), accept.click()])
    assert.equal(await version(), hash)
    await open()
    await checkSaved()
    await page.context().setOffline(true)
    await page.reload()
    assert.equal(await version(), hash)
    assert.equal(await page.evaluate(async () => (await fetch('./revision.txt')).text()), engine.name())
    await open()
    await checkSaved()
    if (template === 'tabs' || (template === 'minimal' && compact)) {
      // Evict only the Wasm entry. A retry when online must restore the
      // app, its existing data, and its next offline launch.
      assert(
        await page.evaluate(async hash => (await caches.open('sloy-/-' + hash)).delete('./app.wasm'), hash),
      )
      await page.reload()
      await page.getByRole('alert').filter({ hasText: 'Не удалось открыть приложение' }).waitFor()
      assert.doesNotMatch(await page.locator('#app').innerText(), /\.wasm|127\.0\.0\.1/)
      let expectedVersion = hash
      if (template === 'tabs') {
        // A newer, valid module went live during the outage. The old
        // shell correctly rejects its bytes. Retry must escape that shell.
        const wasm = join(directory, 'app.wasm')
        writeFileSync(wasm, Buffer.concat([readFileSync(wasm), Buffer.from([0, 2, 0, 1])]))
        expectedVersion = buildOffline(directory).hash
        assert.notEqual(expectedVersion, hash)
      }
      await page.context().setOffline(false)
      await Promise.all([
        page.waitForEvent('load'),
        page.getByRole('button', { name: 'Повторить', exact: true }).tap(),
      ])
      assert.equal(await version(), expectedVersion)
      await checkSaved()
      await page.context().setOffline(true)
      await page.reload()
      assert.equal(await version(), expectedVersion)
      await checkSaved()
    }
    if (template === 'stack' && compact) {
      await row.uncheck()
      await page.reload()
      assert.equal(await row.isChecked(), false)
    }
    assert.deepEqual(errors, [])
    console.log(
      engine.name(),
      template,
      compact ? 'compact' : 'full',
      template === 'conversation'
        ? 'composed a message, reacted, updated and reopened offline'
        : 'installed, typed, saved, updated and reopened offline',
    )
  } finally {
    await browser.close()
  }
}

// Build the two complete code blocks from the getting-started guide, not
// hard-coded copies. A change to either side of the API should fail here.
async function checkGuide(cwd) {
  const guide = readFileSync('docs/FRAMEWORK.md', 'utf8')
  const block = language => {
    const snippet = guide.split('```' + language + '\n')[1]?.split('\n```')[0]
    assert(snippet, 'Missing example in guide: ' + language)
    return snippet + '\n'
  }
  writeFileSync(join(cwd, 'src/lib.rs'), block('rust'))
  writeFileSync(join(cwd, 'main.ts'), block('ts'))
  runNpm(cwd, 'run', 'build')
  const browser = await webkit.launch()
  async function submit(url, installed) {
    const page = await browser.newPage()
    page.setDefaultTimeout(10000)
    if (installed)
      await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }))
    await page.goto(url)
    const input = page.getByRole('textbox', { name: 'Имя' })
    assert(await page.getByRole('button', { name: 'Поздороваться' }).isDisabled())
    await input.fill('Анна')
    await input.press('Enter')
    await page.getByText('Привет, Анна!', { exact: true }).waitFor()
    await page.close()
  }
  try {
    const dev = await createServer({ root: cwd, server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' })
    try {
      await dev.listen()
      await submit(dev.resolvedUrls.local[0], false)
    } finally {
      await dev.close()
    }
    await withBuild(join(cwd, 'dist'), async url => {
      const tab = await browser.newPage()
      await tab.goto(url)
      await tab.locator('.sl-install').waitFor({ timeout: 6000 })
      assert.equal(await tab.getByRole('textbox').count(), 0)
      await tab.close()
      await submit(url, true)
    })
    console.log('webkit guide example passed in dev, installer tab and standalone')
  } finally {
    await browser.close()
  }
}

async function checkListGuide(cwd) {
  const guide = readFileSync('docs/FRAMEWORK.md', 'utf8')
  const code = guide.split('### Приложение на 10 000 строк\n')[1]?.split('```rust\n')[1]?.split('\n```')[0]
  assert(code, 'Missing windowed selection example')
  const file = join(cwd, 'src/lib.rs')
  const model = readFileSync(file)
  try {
    writeFileSync(file, code + '\n')
    runNpm(cwd, 'run', 'build')
  } finally {
    writeFileSync(file, model)
  }
  await withBuild(join(cwd, 'dist'), async url => {
    for (const engine of [webkit, chromium]) {
      const browser = await engine.launch()
      try {
        const page = await browser.newPage({
          viewport: { width: 382, height: 678 },
          isMobile: true,
          hasTouch: true,
        })
        page.setDefaultTimeout(8000)
        const errors = []
        page.on('pageerror', error => errors.push(error.message))
        await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }))
        await page.goto(url)
        const search = page.getByRole('searchbox', { name: 'Поиск по номеру' })
        const ticket = number => page.getByRole('checkbox', { name: 'Билет № ' + number })
        const summary = page.getByText('Мой билет № 00257', { exact: true })
        await ticket('00001').waitFor()
        assert((await page.getByRole('checkbox').count()) < 100)
        await page.locator('.sl-page-scroll').evaluate(el => el.scrollTo(0, el.scrollHeight))
        await ticket('10000').waitFor()
        await page.locator('.sl-page-scroll').evaluate(el => el.scrollTo(0, 0))
        await ticket('00001').waitFor()
        await search.fill('0025')
        await ticket('00250').check()
        await ticket('00257').check()
        await summary.waitFor()
        assert(!(await ticket('00250').isChecked()))
        await search.fill('0026')
        await ticket('00260').waitFor()
        assert.equal(await page.getByRole('checkbox', { checked: true }).count(), 0)
        await summary.waitFor()
        await search.fill('0025')
        assert(await ticket('00257').isChecked())
        await search.fill('99999')
        await page.getByText('Найдено 0', { exact: true }).waitFor()
        assert.equal(await page.getByRole('checkbox').count(), 0)
        await page.waitForFunction(() => !!navigator.serviceWorker.controller)
        await page.context().setOffline(true)
        await page.reload()
        await summary.waitFor()
        assert.equal(await search.inputValue(), '')
        await search.fill('00257')
        assert(await ticket('00257').isChecked())
        await ticket('00257').uncheck()
        await page.reload()
        await page.getByText('Выберите один билет', { exact: true }).waitFor()
        assert.deepEqual(errors, [])
        console.log(engine.name(), 'compact list guide filtered 10,000 rows and restored selection offline')
      } finally {
        await browser.close()
      }
    }
  })
}

// Run the public single-file application unchanged with the generated host.
async function checkApplicationGuide(cwd) {
  const guide = readFileSync('docs/APPLICATIONS.md', 'utf8')
  const code = guide.split('```rust\n')[1]?.split('\n```')[0]
  assert(code, 'Missing application example')
  writeFileSync(join(cwd, 'src/lib.rs'), code + '\n')
  for (const command of ['test', 'build']) runNpm(cwd, 'run', command)
  await withBuild(join(cwd, 'dist'), async url => {
    const browser = await webkit.launch()
    try {
      const page = await browser.newPage()
      page.setDefaultTimeout(6000)
      await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }))
      await page.goto(url)
      const toggle = page.getByRole('switch', { name: 'Напоминания' })
      await page.getByText('Выключены', { exact: true }).waitFor()
      await toggle.check()
      await page.getByText('Включены', { exact: true }).waitFor()
      await page.reload()
      await page.getByText('Включены', { exact: true }).waitFor()
      assert(await toggle.isChecked())
      console.log('webkit single-file application built, tested and restored from IndexedDB')
    } finally {
      await browser.close()
    }
  })
}

// Exercise the same controls from the generated guide with real Wasm events.
// The application project already provides the host and the database.
async function checkFormGuide(cwd) {
  const guide = readFileSync(join(cwd, 'docs/forms.md'), 'utf8')
  const example = guide.split('```rust\n')[1]?.split('\n```')[0]
  assert(example?.includes('fn edit_profile()'))
  writeFileSync(join(cwd, 'src/lib.rs'), example + '\n\nsloy::app!(Profile);\n')
  for (const command of ['test', 'build']) runNpm(cwd, 'run', command)
  await withBuild(join(cwd, 'dist'), async url => {
    for (const engine of [webkit, chromium]) {
      const browser = await engine.launch()
      try {
        const page = await browser.newPage({ viewport: { width: 320, height: 640 }, hasTouch: true })
        page.setDefaultTimeout(8000)
        const errors = []
        page.on('pageerror', e => errors.push(e.message))
        await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }))
        await page.goto(url)
        const name = page.getByRole('textbox', { name: 'Имя' })
        const save = page.getByRole('button', { name: 'Сохранить' })
        const team = page.getByRole('radio', { name: 'Команда' })
        const alerts = page.getByRole('switch', { name: 'Уведомления' })
        const fields = page.locator('.sl-adaptive')
        // The visual viewport publishes its dimensions on an animation
        // frame. Wait for the page width, then independently check the axis.
        async function resize(width, height) {
          await page.setViewportSize({ width, height })
          await page.waitForFunction(w => document.querySelector('.sl-page')?.clientWidth === w, width)
        }
        const horizontal = () =>
          fields.evaluate(el => {
            const [first, second] = Array.from(el.children, child => child.getBoundingClientRect())
            return second.left >= first.right
          })
        await name.fill('   ')
        assert.equal(await horizontal(), false)
        assert.equal(await name.getAttribute('maxlength'), '48')
        await save.tap()
        await page.getByText('Введите имя', { exact: true }).waitFor()
        assert(await save.isDisabled())
        const input = page.getByTestId('profile.name').locator('input')
        assert(await input.evaluate(el => el === document.activeElement))
        await name.fill('  Вера ')
        const fieldHeight = await input.evaluate(el => el.clientHeight)
        await input.evaluate(el => el.setSelectionRange(2, 6))
        await resize(900, 650)
        assert(await horizontal())
        assert.equal(await input.evaluate(el => el.clientHeight), fieldHeight)
        assert(
          await input.evaluate(
            el => el === document.activeElement && el.selectionStart === 2 && el.selectionEnd === 6,
          ),
        )
        await resize(320, 640)
        assert.equal(await horizontal(), false)
        assert(await save.isEnabled())
        assert(await page.getByRole('radio', { name: 'Все' }).isDisabled())
        await team.tap()
        assert(await team.isChecked())
        await alerts.tap()
        assert(await alerts.isChecked())
        await name.press('Enter')
        await page.getByText('Профиль сохранён').waitFor()
        await page.reload()
        await name.waitFor()
        assert.equal(await name.inputValue(), 'Вера')
        assert(await team.isChecked())
        assert(await alerts.isChecked())
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        assert.deepEqual(errors, [])
        console.log(
          engine.name(),
          'generated form validated, retained focus on resize and restored settings',
        )
      } finally {
        await browser.close()
      }
    }
  })
}

// Run the exact guide from the generated project through Rust and the browser host.
async function checkInteractionGuide(cwd, file, model, exercise, checkWire) {
  const guide = readFileSync(join(cwd, 'docs', file), 'utf8')
  const example = guide.split('```rust\n')[1]?.split('\n```')[0]
  assert(example?.includes('impl Application for ' + model), file)
  writeFileSync(join(cwd, 'src/lib.rs'), example + '\n\nsloy::app!(' + model + ');\n')
  for (const command of ['test', 'build']) runNpm(cwd, 'run', command)
  await checkWire?.(cwd)
  await withBuild(join(cwd, 'dist'), async url => {
    for (const engine of [webkit, chromium]) await exercise(engine, url, cwd)
  })
}

async function checkReactiveColumn(directory) {
  const { openBridge } = await import(pathToFileURL(join(directory, 'vendor/ui/bridge.js')).href)
  const wire = await openBridge(await WebAssembly.compile(readFileSync(join(directory, 'dist/app.wasm'))))
  const views = Object.create(null)
  const acknowledge = part => (views[part.name] = part.version)
  let root = ''
  function step(event) {
    const frame = wire.send(event, { views, rowChanges: true, scene: !!root, root })
    assert(frame.root)
    if (root) {
      assert(!frame.scene)
      assert.equal(frame.regions.length, frame.root === root ? 0 : 1)
      if (frame.root === root) return
    }
    root = frame.root
    const part = frame.scene ? frame.scene.body.body : frame.regions[0]
    assert.equal(part.kind, 'retained')
    acknowledge(part)
    return part
  }
  const column = step({ launch: [[], { online: true, visible: true }] }).body
  assert.deepEqual(
    column.children.map(row => row.key),
    ['count', 'mail', 'calendar', 'tasks'],
  )
  for (const row of column.children) acknowledge(row.body)
  function toggle(index) {
    return step({ toggle: [{ Set: index }, true] })
  }
  function changed(part) {
    assert.equal(part.body.kind, 'rowChanges')
    return part.body.changes.map(([index, row]) => {
      assert(row.body.body)
      acknowledge(row.body)
      return [index, row.key]
    })
  }
  const mail = toggle(0)
  assert.deepEqual(changed(mail), [
    [0, 'count'],
    [1, 'mail'],
  ])
  // update() invalidates the collection again, but no projection differs.
  assert.equal(toggle(0), undefined)
  assert.deepEqual(changed(toggle(2)), [
    [0, 'count'],
    [3, 'tasks'],
  ])
}

async function exerciseReactivity(engine, url) {
  const browser = await engine.launch()
  try {
    const page = await browser.newPage({
      viewport: { width: 382, height: 678 },
      hasTouch: true,
      isMobile: true,
      reducedMotion: 'reduce',
    })
    page.setDefaultTimeout(7000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }))
    await page.goto(url)
    const item = name => page.getByRole('switch', { name, exact: true })
    const count = n => page.getByText('Включено — ' + n, { exact: true }).waitFor()
    await count(0)
    const calendar = await item('Календарь').elementHandle()
    await item('Почта').tap()
    await count(1)
    await item('Задачи').tap()
    await count(2)
    await item('Почта').tap()
    await count(1)
    assert(await item('Календарь').evaluate((node, original) => node === original, calendar))
    assert(!(await item('Почта').isChecked()))
    assert(!(await item('Календарь').isChecked()))
    assert(await item('Задачи').isChecked())
    assert.deepEqual(errors, [])
    console.log(engine.name(), '· a generated selector updates its switch and derived count')
  } finally {
    await browser.close()
  }
}

async function exerciseActions(engine, url) {
  const browser = await engine.launch()
  try {
    const page = await browser.newPage({
      viewport: { width: 466, height: 678 },
      screen: { width: 466, height: 678 },
      reducedMotion: 'reduce',
      hasTouch: true,
      isMobile: true,
    })
    page.setDefaultTimeout(7000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }))
    await page.goto(url)
    const row = page.getByRole('group', { name: 'Действия маршрута' }).first()
    const more = row.getByRole('button', { name: 'Действия маршрута' })
    const pin = page.getByRole('toolbar').getByRole('button', { name: 'В избранном' })
    const regular = row.getByText('Обычный', { exact: true })
    const marked = row.getByText('Избранное', { exact: true })
    await regular.waitFor()
    await more.press('Shift+F10')
    await page.getByRole('menuitemcheckbox', { name: 'В избранном' }).tap()
    await marked.waitFor()
    assert.equal(await pin.getAttribute('aria-pressed'), 'true')
    const key = await page.evaluate(() =>
      /Mac|iPhone|iPad|iPod/.test(navigator.platform) ? 'Meta' : 'Control',
    )
    await more.press(key + '+Shift+k')
    await regular.waitFor()
    assert.equal(await pin.getAttribute('aria-pressed'), 'false')
    await pin.tap()
    await marked.waitFor()
    await row.getByText('До моря', { exact: true }).evaluate(target => {
      for (const [name, x] of [
        ['touchstart', 240],
        ['touchmove', 110],
        ['touchend', null],
      ]) {
        const touch = new Event(name, { bubbles: true, cancelable: true })
        Object.defineProperty(touch, 'touches', {
          value: x === null ? [] : [{ target, clientX: x, clientY: 110 }],
        })
        target.dispatchEvent(touch)
      }
    })
    assert.equal(await page.getByRole('alertdialog').count(), 0)
    await row.getByRole('button', { name: 'Удалить маршрут' }).tap()
    const dialog = page.getByRole('alertdialog', { name: 'Удалить маршрут?' })
    await dialog.getByRole('button', { name: 'Отмена' }).tap()
    await marked.waitFor()
    await more.tap()
    await page.getByRole('menuitem', { name: 'Удалить маршрут' }).tap()
    await dialog.getByRole('button', { name: 'Удалить', exact: true }).tap()
    await page.getByText('Список пуст', { exact: true }).waitFor()
    assert.equal(await row.count(), 0)
    assert.equal(await pin.count(), 0)
    await page.getByRole('status').filter({ hasText: 'Маршрут удалён' }).waitFor()
    const undo = page.getByRole('button', { name: 'Вернуть' })
    assert.equal(await undo.getAttribute('data-sl-action'), 'undo')
    await undo.tap()
    await marked.waitFor()
    assert.equal(await undo.count(), 0)
    assert.deepEqual(errors, [])
    console.log(
      engine.name(),
      'generated action menu, shortcut, toolbar, swipe, confirmation and undo verified',
    )
  } finally {
    await browser.close()
  }
}

// Use the actual Wasm HTTP effect. Keep the first response pending while
// checking the busy UI, then fail a refresh and retry without losing rows.
async function exerciseRefresh(engine, url) {
  const browser = await engine.launch()
  const { promise, resolve } = Promise.withResolvers()
  try {
    const page = await browser.newPage({
      viewport: { width: 382, height: 678 },
      hasTouch: true,
      isMobile: true,
      serviceWorkers: 'block',
      reducedMotion: 'reduce',
    })
    page.setDefaultTimeout(7000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }))
    let requests = 0
    await page.route('**/routes.json', async route => {
      const number = ++requests
      if (number === 1) await promise
      if (number === 2) return route.fulfill({ status: 503, body: '' })
      return route.fulfill({ json: [number === 1 ? 'До моря' : 'В горы'] })
    })
    await page.goto(url)
    const empty = page.getByText('Нет маршрутов', { exact: true })
    const refresh = page.getByRole('button', { name: 'Обновить', exact: true })
    const progress = page.getByRole('progressbar', { name: 'Обновить' })
    const previous = page.getByText('До моря', { exact: true })
    await empty.waitFor()
    await empty.evaluate(target => {
      for (const [name, y] of [
        ['touchstart', 140],
        ['touchmove', 243],
        ['touchend', null],
      ]) {
        const event = new Event(name, { bubbles: true, cancelable: true })
        Object.defineProperty(event, 'touches', {
          value: y === null ? [] : [{ target, clientX: 110, clientY: y }],
        })
        target.dispatchEvent(event)
      }
    })
    await progress.waitFor()
    assert.equal(await refresh.getAttribute('aria-disabled'), 'true')
    await refresh.evaluate(button => button.click())
    resolve()
    await previous.waitFor()
    assert.equal(requests, 1)
    assert.equal(await progress.count(), 0)
    await refresh.press('Enter')
    await page.getByText('Не удалось обновить список', { exact: true }).waitFor()
    assert.equal(await previous.isVisible(), true)
    await page.getByRole('button', { name: 'Повторить', exact: true }).tap()
    await page.getByText('В горы', { exact: true }).waitFor()
    assert.equal(await previous.count(), 0)
    assert.equal(await refresh.isEnabled(), true)
    assert.equal(requests, 3)
    assert.deepEqual(errors, [])
    console.log(engine.name(), 'generated pull-to-refresh, busy state, HTTP failure and retry verified')
  } finally {
    resolve()
    await browser.close()
  }
}

async function exerciseSelection(engine, url) {
  const browser = await engine.launch()
  try {
    const page = await browser.newPage({
      viewport: { width: 382, height: 678 },
      hasTouch: true,
      isMobile: true,
      reducedMotion: 'reduce',
    })
    page.setDefaultTimeout(7000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }))
    await page.goto(url)
    const item = name => page.getByRole('checkbox', { name, exact: true })
    const all = item('Выбрать видимые')
    const filter = page.getByRole('switch', { name: 'Только избранное' })
    const read = page.getByRole('button', { name: 'Прочитать выбранные' })
    const count = n => page.getByText('Всего выбрано — ' + n, { exact: true }).waitFor()
    await count(0)
    assert(await read.isDisabled())
    await item('Карта').tap()
    await count(1)
    assert(await all.evaluate(el => el.indeterminate))
    await filter.tap()
    await item('Карта').waitFor({ state: 'detached' })
    assert(!(await all.isChecked()))
    assert(!(await all.evaluate(el => el.indeterminate)))
    await all.press('Space')
    await count(3)
    await item('Бронь').tap()
    await count(2)
    assert(await all.evaluate(el => el.indeterminate))
    await all.tap()
    await count(3)
    await all.tap()
    await count(1)
    await item('Билеты').tap()
    await count(2)
    await read.tap()
    await count(0)
    assert(await read.isDisabled())
    await filter.tap()
    await item('Карта').waitFor()
    for (const name of ['Карта', 'Билеты', 'Бронь']) {
      assert(!(await item(name).isChecked()))
      const status = await item(name).evaluate(
        el => document.getElementById(el.getAttribute('aria-describedby')).textContent,
      )
      assert.equal(status, name === 'Бронь' ? 'Новое' : 'Прочитано')
    }
    assert.deepEqual(errors, [])
    console.log(engine.name(), 'generated keyed selection, filter, mixed state and batch action verified')
  } finally {
    await browser.close()
  }
}

// The test page shares the app's origin, with its own connection through
// the installed record API. No fixtures or test code enter the app bundle.
async function exerciseMigration(engine, url, cwd) {
  const key = readFileSync(join(cwd, 'main.ts'), 'utf8').match(/key:\s*['"]([^'"]+)['"]/)?.[1]
  assert(key)
  const browser = await engine.launch()
  try {
    const context = await browser.newContext({ serviceWorkers: 'block' })
    context.setDefaultTimeout(7000)
    const fixture = await context.newPage()
    await fixture.route(url + 'fixture', route =>
      route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }),
    )
    for (const file of ['record-db.js', 'dom.js', 'storage-failure.js'])
      await fixture.route(url + file, route => route.fulfill({ path: join(cwd, 'vendor/ui', file) }))
    await fixture.goto(url + 'fixture')
    await fixture.evaluate(async key => {
      const { openRecordStore } = await import('./record-db.js')
      window.records = async row => {
        const store = await openRecordStore(key)
        try {
          if (row) store.enqueue([{ put: ['', 'card', row] }])
          return store.initial
        } finally {
          await store.close()
        }
      }
    }, key)
    const read = () => fixture.evaluate(() => window.records())
    const write = row => fixture.evaluate(row => window.records(row), row)
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }))
    const title = 'Билеты'
    await write({ title })
    const previous = await read()
    await page.goto(url)
    const pin = page.getByRole('switch', { name: 'Закрепить' })
    await page.getByText(title, { exact: true }).waitFor()
    assert.equal(await pin.isChecked(), false)
    await fixture.waitForFunction(async () => (await window.records()).rows[0][1].schema === 1)
    const migrated = await read()
    assert.deepEqual(migrated.rows, [['card', { title, schema: 1, pinned: false }]])
    assert.equal(migrated.revision, previous.revision + 1)
    await pin.click()
    await fixture.waitForFunction(async () => (await window.records()).rows[0][1].pinned)
    await page.reload()
    await page.getByText(title, { exact: true }).waitFor()
    assert(await pin.isChecked())
    await page.goto('about:blank')
    assert.equal((await read()).revision, migrated.revision + 1)
    await write({ title, schema: 2, pinned: true, extra: 'must survive' })
    const future = await read()
    await page.goto(url)
    await page.getByRole('alert').filter({ hasText: 'Не удалось открыть приложение' }).waitFor()
    assert.equal(await pin.count(), 0)
    await page.getByRole('button', { name: 'Повторить' }).click()
    await page.getByRole('alert').filter({ hasText: 'Не удалось открыть приложение' }).waitFor()
    assert.deepEqual(await read(), future)
    assert.deepEqual(errors, [])
    console.log(engine.name(), 'migrated a legacy record once, preserved pin and protected future data')
  } finally {
    await browser.close()
  }
}

// Create the published example using only project settings and Rust. Check
// that the optional module is in the offline build but outside the entrypoint.
async function checkPlatformGuide(cwd) {
  const guide = readFileSync('docs/PLATFORM.md', 'utf8')
  const code = guide.split('```rust\n')[1]?.split('\n```')[0]
  assert(code, 'Missing platform example')
  writeFileSync(join(cwd, 'src/lib.rs'), code + '\n')
  const run = (...args) => runNpm(cwd, ...args)
  run('ci', '--no-audit', '--no-fund', '--prefer-offline')
  run('run', 'build')
  const dist = join(cwd, 'dist')
  const shaderFiles = () =>
    readdirSync(join(dist, 'assets')).filter(
      f => f.endsWith('.js') && readFileSync(join(dist, 'assets', f), 'utf8').includes('gl_Position'),
    )
  const shader = shaderFiles()
  assert.equal(shader.length, 1)
  assert(readFileSync(join(dist, 'assets', shader[0]), 'utf8').includes('refract('))
  assert(!readFileSync(join(dist, 'index.html'), 'utf8').includes(shader[0]))
  assert(readFileSync(join(dist, 'sw.js'), 'utf8').includes(shader[0]))
  await withBuild(dist, async url => {
    for (const engine of [webkit, chromium]) {
      const browser = await engine.launch()
      try {
        const page = await browser.newPage({
          viewport: { width: 390, height: 844 },
          reducedMotion: 'no-preference',
        })
        page.setDefaultTimeout(8000)
        const errors = []
        page.on('pageerror', e => errors.push(e.message))
        await page.addInitScript(() => {
          Object.defineProperty(navigator, 'standalone', { value: true })
          Object.defineProperty(navigator, 'share', { value: undefined })
        })
        await page.goto(url)
        const mesh = page.locator('sloy-mesh')
        const glass = page.locator('sloy-glass[data-sampled] canvas')
        const cover = page.getByRole('button', { name: 'Обложка', exact: true })
        await mesh.waitFor()
        await cover.waitFor()
        await page.waitForFunction(() => !!customElements.get('sloy-glass'))
        await page.waitForFunction(() => !!customElements.get('sloy-mesh'))
        const webgl = await page.evaluate(() => {
          const gl = document.createElement('canvas').getContext('webgl2')
          gl?.getExtension('WEBGL_lose_context')?.loseContext()
          return !!gl
        })
        const pause = page.getByRole('switch', { name: 'Остановить анимацию' })
        if (webgl) {
          await mesh.locator('canvas').waitFor()
          await glass.waitFor()
          await pause.waitFor()
          await page.emulateMedia({ reducedMotion: 'reduce' })
          await mesh.locator('canvas').waitFor({ state: 'detached' })
          await glass.waitFor({ state: 'detached' })
          await cover.waitFor()
          await pause.waitFor({ state: 'detached' })
          await page.emulateMedia({ reducedMotion: 'no-preference' })
          await mesh.locator('canvas').waitFor()
          await pause.check()
          await mesh.locator('canvas').waitFor({ state: 'detached' })
          await glass.waitFor()
          await page.emulateMedia({ reducedMotion: 'reduce' })
          await pause.waitFor({ state: 'detached' })
          await page.emulateMedia({ reducedMotion: 'no-preference' })
          await pause.waitFor()
        }
        await page.getByRole('button', { name: 'Включить HIG' }).click()
        if (webgl) assert(await pause.isChecked())
        await page.getByRole('button', { name: 'Включить Material 3' }).click()
        await mesh.locator('canvas').waitFor({ state: 'detached' })
        // Exercise the real Wasm command and the OS file input with a
        // local test image, without touching the user's camera or photos.
        await cover.click()
        const [chooser] = await Promise.all([
          page.waitForEvent('filechooser'),
          page.getByRole('menuitem', { name: 'Выбрать фото' }).click(),
        ])
        await chooser.setFiles(join(cwd, 'public/icon-192.png'))
        const photo = page.getByRole('img', { name: 'Обложка экскурсии' })
        await photo.waitFor()
        await page.waitForFunction(() => !!document.querySelector('[data-loaded] img[src^="blob:"]'))
        if (webgl) await glass.waitFor()
        assert.equal(await mesh.count(), 0)
        await cover.click()
        await page.getByRole('menuitem', { name: 'Вернуть градиент' }).click()
        await mesh.waitFor()
        assert.equal(await photo.count(), 0)
        await page.setViewportSize({ width: 320, height: 570 })
        const share = page.getByRole('button', { name: 'Поделиться текстом' })
        const copy = page.getByRole('button', { name: 'Скопировать' })
        await share.click()
        await copy.waitFor()
        // A button below the fold would pass a plain visibility check.
        // Do this before Playwright can auto-scroll the copy action into view.
        const rect = await copy.boundingBox()
        assert(rect && rect.y >= 0 && rect.y + rect.height <= 570)
        assert(
          await copy.evaluate(el => {
            const { x, y, width, height } = el.getBoundingClientRect()
            return el.contains(document.elementFromPoint(x + width / 2, y + height / 2))
          }),
        )
        await page.getByRole('button', { name: 'Скрыть текст' }).click()
        await share.waitFor()
        await page.setViewportSize({ width: 390, height: 844 })
        await page.evaluate(async () => {
          await navigator.serviceWorker.ready
        })
        await page.waitForFunction(() => !!navigator.serviceWorker.controller)
        await page.context().setOffline(true)
        await page.reload()
        await mesh.waitFor()
        await page.waitForFunction(() => !!customElements.get('sloy-mesh'))
        if (webgl) {
          await mesh.locator('canvas').waitFor()
          await glass.waitFor()
        }
        assert.deepEqual(errors, [])
      } finally {
        await browser.close()
      }
    }
  })
  run('pkg', 'delete', 'sloy.shaders')
  run('run', 'build')
  assert.deepEqual(shaderFiles(), [])
  await withBuild(dist, async url => {
    const browser = await webkit.launch()
    try {
      const page = await browser.newPage()
      await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }))
      await page.goto(url)
      const mesh = page.locator('sloy-mesh')
      await mesh.waitFor({ timeout: 6000 })
      await page.locator('sloy-glass').waitFor()
      assert((await mesh.evaluate(el => getComputedStyle(el).backgroundImage)).includes('radial-gradient'))
      assert.equal(await page.locator('canvas').count(), 0)
      await page.getByRole('button', { name: 'Включить HIG' }).click()
      assert.equal(await page.getByRole('switch', { name: 'Остановить анимацию' }).count(), 0)
    } finally {
      await browser.close()
    }
  })
  console.log(
    'Optional shader guide compiled, ran offline in both engines and still worked after opting out',
  )
}

// The records sample uses the generated host. The local sample opts in to
// document editing explicitly after upgrading a compact project.
async function checkDocumentGuide(cwd, local = false) {
  const docs = readFileSync('docs/DOCUMENTS.md', 'utf8')
  const guide = local ? docs.split('## Небольшой документ с LocalState')[1] : docs
  const code = guide.split('```rust\n')[1]?.split('\n```')[0]
  assert(code, 'Missing document editor example')
  if (local) {
    const entry = guide.split('```ts\n')[1]?.split('\n```')[0]
    assert(entry, 'Missing local editor host')
    const manifest = join(cwd, 'Cargo.toml')
    const cargo = readFileSync(manifest, 'utf8')
    assert(cargo.includes(', default-features = false'))
    writeFileSync(manifest, cargo.replace(', default-features = false', ''))
    runNpm(cwd, 'pkg', 'delete', 'sloy.compact')
    writeFileSync(join(cwd, 'main.ts'), entry + '\n')
  }
  writeFileSync(join(cwd, 'src/lib.rs'), code + '\n')
  runNpm(cwd, 'run', 'build')
  await withBuild(join(cwd, 'dist'), async url => {
    const browser = await webkit.launch()
    try {
      const page = await browser.newPage({
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      })
      page.setDefaultTimeout(6000)
      const errors = []
      page.on('pageerror', error => errors.push(error.message))
      await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }))
      await page.goto(url)
      await page.getByRole('textbox', { name: 'Черновик' }).locator('[data-text]').first().tap()
      await page.keyboard.insertText('Сверить даты')
      if (local) {
        await page.waitForFunction(() =>
          localStorage.getItem('draft.document.v1')?.includes('Сверить даты'),
        )
        await page.reload()
        await page.getByText('Сверить даты', { exact: true }).waitFor()
        assert.deepEqual(errors, [])
        console.log('webkit local document guide edited and restored after compact upgrade')
        return
      }
      await page.getByRole('button', { name: 'Чек-лист', exact: true }).tap()
      const check = page.getByRole('checkbox', { name: 'Сверить даты' })
      await check.tap()
      assert(await check.isChecked())
      await page.reload()
      assert(await check.isChecked())
      assert.deepEqual(errors, [])
      console.log('webkit document guide built, checked and restored with generated host')
    } finally {
      await browser.close()
    }
  })
}

// Use the same Rust, TypeScript and CSS that the reader copies. Exercise
// scoped variables in a production build, including the browser's meta color.
async function checkThemeGuide(cwd) {
  const guide = readFileSync('docs/THEMING.md', 'utf8')
  const block = (language, marker) => {
    const matches = guide
      .split('```' + language + '\n')
      .slice(1)
      .map(t => t.split('\n```')[0])
      .filter(code => code.includes(marker))
    assert.equal(matches.length, 1, `Expected one ${language} example with ${marker} in docs/THEMING.md`)
    return matches[0]
  }
  const design = block('rust', 'pub fn screen<')
  const imports = block('ts', 'bindAppearance()')
  const save = block('css', '[data-sl-style="save"]')
  const ocean = block('css', '[data-sl-theme="ocean"]')
  writeFileSync(join(cwd, 'src/design.rs'), design + '\n')
  const model = join(cwd, 'src/lib.rs')
  const code = readFileSync(model, 'utf8')
    .replace(
      /        let counter = self\.region[\s\S]*?\.into\(\)\n/,
      '        design::screen(Action::Reset)\n',
    )
    .replace(
      'LocalState, Page, Scene, State, UiApp, UiEvent, View',
      'LocalState, Scene, State, UiApp, UiEvent',
    )
  assert(code.includes('design::screen'))
  writeFileSync(model, 'mod design;\n' + code)
  writeFileSync(join(cwd, 'theme.css'), save + '\n' + ocean + '\n')
  writeFileSync(
    join(cwd, 'main.ts'),
    imports +
      "\nimport { mountLocal } from '@sloy/ui'\nawait mountLocal(document.querySelector('main')!, './app.wasm', 'Start', {key:'guide.theme'})\n",
  )
  runNpm(cwd, 'run', 'build')
  await withBuild(join(cwd, 'dist'), async url => {
    const browser = await webkit.launch()
    try {
      const page = await browser.newPage({ colorScheme: 'light' })
      page.setDefaultTimeout(6000)
      await page.goto(url)
      const button = page.getByRole('button', { name: 'Сохранить' })
      await button.click()
      assert.equal(await button.getAttribute('data-sl-style'), 'save')
      assert.equal(await button.evaluate(el => getComputedStyle(el).borderRadius), '10px')
      assert.equal(await button.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(20, 53, 129)')
      const local = page.locator('.sl-form-list')
      assert.equal(await local.getAttribute('data-sl-theme'), 'hig')
      assert.equal(
        await local.evaluate(el => getComputedStyle(el).getPropertyValue('--sl-radius').trim()),
        '16px',
      )
      assert.equal(await local.evaluate(el => getComputedStyle(el).borderRadius), '26px')
      const swatch = page.locator('meta[name=theme-color]')
      assert.equal(await swatch.getAttribute('content'), 'rgb(254, 247, 255)')
      await page.emulateMedia({ colorScheme: 'dark' })
      await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark')
      assert.equal(await swatch.getAttribute('content'), 'rgb(20, 18, 24)')
      assert.equal(await button.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(176, 200, 255)')
      await local.evaluate(el => el.setAttribute('data-sl-theme', 'ocean'))
      assert.equal(await local.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(25, 39, 57)')
      console.log('WebKit: appearance guide compiled, nested palettes and named button verified')
    } finally {
      await browser.close()
    }
  })
}

// A01. Keep the directory name constant so storage and Cargo identities must
// match across modes, and reject bad arguments before touching the filesystem.
function checkTargets(run) {
  const path = join(temp, 'Target')
  const read = file => readFileSync(join(path, file), 'utf8')
  const check = (target, template, compact = false, theme = 'hig') => {
    const pwa = target === 'pwa'
    const meta = JSON.parse(read('package.json'))
    assert.deepEqual(meta.sloy, {
      version,
      template,
      theme,
      ...(compact && { compact: true }),
      ...(!pwa && { target }),
    })
    const entry = read('main.ts')
    const html = read('index.html')
    const key = entry.match(/key: '([^']+)'/)?.[1]
    assert(key)
    assert.equal((html.match(/data-sloy-wasm/g) || []).length, 1)
    assert.equal(html.includes('media="(display-mode: standalone)"'), pwa)
    assert.equal(html.includes('manifest.webmanifest'), pwa)
    assert.equal(html.includes('apple-mobile-web-app-capable'), pwa)
    assert(html.includes('charset="utf-8"') && html.includes('viewport-fit=cover'))
    assert(html.includes('data-sl-theme="' + theme + '"'))
    for (const file of [
      'manifest.webmanifest',
      'icon.svg',
      'icon-192.png',
      'icon-512.png',
      'apple-touch-icon.png',
    ])
      assert.equal(existsSync(join(path, 'public', file)), pwa)
    assert.equal(entry.includes('launchApp('), pwa)
    assert.equal(entry.includes('startWeb<string>('), target === 'web')
    assert.equal(entry.includes('startEmbedded<string>('), target === 'embedded')
    assert.equal(entry.includes('webViewTransport()'), target === 'embedded')
    assert.equal(existsSync(join(path, 'mock-host.ts')), target === 'embedded')
    assert.equal(!!meta.scripts['dev:mock'], target === 'embedded')
    if (!pwa) {
      assert(entry.includes("from '@sloy/ui/host'") && entry.includes('await session.ready'))
      assert(!/navigator\.standalone|development:|launchApp/.test(entry))
      assert(html.includes('<link rel="preload" as="fetch" href="./app.wasm" data-sloy-wasm>'))
    }
    const model = [key, read('Cargo.toml'), read('src/lib.rs')]
    rmSync(path, { recursive: true })
    return { model, entry, html, meta }
  }
  const direct = ['web', 'embedded']
  for (const [verb, template] of [
    ['new', 'app'],
    ['create', 'stack'],
  ]) {
    for (const args of [
      ['--target'],
      ['--target', ''],
      ['--target', 'other'],
      ['--target', '--compact'],
      ['--target', 'pwa', '--target', 'web'],
      ['--target', 'web', '--target', 'web'],
    ]) {
      assert.throws(() => run(temp, verb, path, ...args), /--target/)
      assert(!existsSync(path))
    }
    run(temp, verb, path)
    const old = check('pwa', template)
    run(temp, verb, path, '--target', 'pwa')
    assert.deepEqual(check('pwa', template), old)
    for (const target of direct) {
      run(temp, verb, path, '--target', target)
      assert.deepEqual(check(target, template).model, old.model)
    }
  }
  for (const target of ['', null, false, 'unknown']) {
    assert.throws(() => createApp(path, { target }), /target/)
    assert(!existsSync(path))
  }
  const options = { template: 'stack', compact: true, theme: 'material3' }
  createApp(path, options)
  const old = check('pwa', 'stack', true, 'material3')
  createApp(path, { ...options, target: 'pwa' })
  assert.deepEqual(check('pwa', 'stack', true, 'material3'), old)
  for (const target of direct) {
    createApp(path, { ...options, target })
    const stack = check(target, 'stack', true, 'material3')
    assert.deepEqual(stack.model, old.model)
    assert(stack.entry.includes("from '@sloy/ui/stack'"))
    for (const [template, mount] of [
      ['conversation', 'mountApplication'],
      ['tabs', 'mountApplication'],
      ['notes', 'mountRecords'],
      ['minimal', 'mountLocal'],
    ]) {
      createApp(path, { target, template, compact: template === 'minimal' })
      const result = check(target, template, template === 'minimal')
      assert(result.entry.includes('(' + mount + ','))
      if (template === 'minimal') assert(result.entry.includes("from '@sloy/ui/page'"))
    }
    assert.throws(
      () => run(temp, 'create', path, '--target', target, '--compact', '--shaders'),
      /--compact/,
    )
    assert(!existsSync(path))
  }
  console.log('A01 · CLI targets and stable project identities passed')
}

// Exercise the actual Vite plugin with the generated transport. Production
// must not start a synthetic account, even when a dev URL is bookmarked.
async function checkEmbeddedPreview() {
  const cwd = createApp(join(temp, 'Preview'), { template: 'stack', compact: true, target: 'embedded' })
  writeFileSync(join(cwd, 'public/custom.txt'), 'Пользовательский файл')
  runNpm(cwd, 'ci', '--no-audit', '--no-fund', '--prefer-offline')
  runNpm(cwd, 'run', 'build')
  const dist = join(cwd, 'dist')
  assert.equal(readFileSync(join(dist, 'custom.txt'), 'utf8'), 'Пользовательский файл')
  for (const file of [
    'manifest.webmanifest',
    'icon.svg',
    'icon-192.png',
    'icon-512.png',
    'apple-touch-icon.png',
    'sw.js',
    'release.json',
    'mock-host.ts',
  ])
    assert(!existsSync(join(dist, file)), file)
  for (const file of readdirSync(join(dist, 'assets')).filter(file => file.endsWith('.js')))
    assert.doesNotMatch(
      readFileSync(join(dist, 'assets', file), 'utf8'),
      /sloy-host|mock-host|Имитатор WebView/,
    )
  const browser = await webkit.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 382, height: 678 } })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.setDefaultTimeout(9000)
    const panel = page.locator('details').filter({ hasText: 'Имитатор WebView' })
    async function withoutHost(url) {
      await page.goto(url)
      await page.getByRole('button', { name: 'Повторить', exact: true }).waitFor()
      assert.equal(await panel.count(), 0)
      assert(!(await page.evaluate(() => 'sloyHost' in window)))
    }
    await withBuild(dist, url => withoutHost(url + '?sloy-host=mock'))
    for (const mode of ['development', 'mock']) {
      const server = await createServer({
        root: cwd,
        mode,
        server: { host: '127.0.0.1', port: 0 },
        logLevel: 'error',
      })
      try {
        await server.listen()
        const url = server.resolvedUrls.local[0]
        if (mode === 'development') await withoutHost(url)
        await page.goto(mode === 'mock' ? url : url + '?sloy-host=mock')
        await page.getByRole('textbox').waitFor()
        await panel.locator('summary').click()
        const action = name => panel.getByRole('button', { name, exact: true }).click()
        await action('Тёмная')
        await page.locator('html[data-theme=dark]').waitFor({ state: 'attached' })
        const input = page.getByRole('textbox')
        await input.fill('Один')
        await input.press('Enter')
        await page.getByRole('button', { name: 'Изменить список' }).click()
        await page.getByRole('textbox', { name: 'Пункт 1' }).waitFor()
        await action('Назад')
        await panel.getByText('handled', { exact: true }).waitFor()
        await page.getByRole('button', { name: 'Изменить список' }).waitFor()
        await action('Сохранить')
        await panel.getByText('ok', { exact: true }).waitFor()
      } finally {
        await server.close()
      }
    }
    assert.deepEqual(errors, [])
    console.log('WebKit · embedded mock requires explicit dev opt-in and supports WebView commands')
  } finally {
    await browser.close()
  }
}

async function smoke() {
  const crates = new Set()
  const storageKeys = new Set()
  const cli = resolve('scripts/sloy.mjs')
  const run = (cwd, ...args) =>
    execFileSync(process.execPath, [cli, ...args], {
      cwd,
      env,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  checkTargets(run)
  if (process.argv.includes('--targets-only')) return
  await checkEmbeddedPreview()
  if (process.argv.includes('--mock-only')) return
  const diagnostics = JSON.parse(run(temp, 'doctor', '--json'))
  assert.equal(diagnostics.version, version)
  assert(diagnostics.ok)
  const attempt = join(temp, 'invalid')
  assert.throws(() => run(temp, 'create', attempt, '--template', 'unknown'), /Выберите шаблон/)
  assert.throws(() => run(temp, 'create', attempt, '--name', 'line\nbreak'), /однострочное/)
  assert.throws(() => run(temp, 'create', attempt, '--theme', '<invalid>'), /Выберите тему/)
  for (const flag of ['--app', '--tabs', '--notes', '--split', '--shaders'])
    assert.throws(() => run(temp, 'create', attempt, '--compact', flag), /--compact/)
  assert.throws(() => run(temp, 'create', attempt, '--stack', '--compact', '--shaders'), /--compact/)
  assert(!existsSync(attempt))
  const invitation = join(temp, 'Invitation')
  run(temp, 'new', invitation, '--theme', 'material3', '--shaders')
  await checkPlatformGuide(invitation)
  const variants = Object.keys(palettes).map(template => ({ template, compact: template === 'minimal' }))
  variants.push({ template: 'stack', compact: true })
  let fullStackBytes, fullStackWasm
  for (const { template, compact } of variants) {
    const cwd = join(temp, 'Пример ' + template + (compact ? ' compact' : ''))
    const theme = palettes[template]
    if (template === 'app') {
      run(temp, 'new', cwd, '--name', title, '--theme', theme)
      run(cwd, 'add', 'screen', 'user_profile', '--title', 'Профиль «Я»')
      execFileSync(process.execPath, ['add.mjs', 'component', 'profile_card'], { cwd, env })
      execFileSync(process.execPath, ['add.mjs', 'modifier', 'subtitle'], { cwd, env })
      const screen = join(cwd, 'src/screens/user_profile.rs')
      const source = readFileSync(screen, 'utf8')
      assert.throws(() => run(cwd, 'add', 'screen', 'user_profile'), /уже существует/)
      for (const name of ['mod', 'self', 'a/b', '../outside', 'not-rust', 'gen', '9bad']) {
        assert.throws(() => run(cwd, 'add', 'component', name), /snake_case/)
      }
      assert.throws(() => run(cwd, 'add', 'screen', 'test', '--title', 'a\nb'), /однострочный/)
      assert.equal(readFileSync(screen, 'utf8'), source)
      writeFileSync(
        screen,
        source.replace(
          'View::column([])',
          `View::card([
            crate::components::profile_card::view("Элемент интерфейса")
                .modifier(crate::components::subtitle::Subtitle)
                .line_limit(2),
            View::divider(),
            View::flow([
                View::component("locked", || View::button("Недоступно", Action::Back).disabled(true))
                    .disabled(false),
            ]).gap(8),
            View::component("base", || View::text("Профиль").padding(16))
                .overlay(Anchor::Center,
                    View::component("close", || View::icon_button("Закрыть профиль", Icon::Back, Action::Back)))
                .height(72)
                .fill_width(),
          ]).shadow(Shadow::Small)`,
        ),
      )
      assert(!readFileSync(join(cwd, 'main.ts'), 'utf8').includes('mountRecords'))
    } else if (compact) {
      const args = template === 'stack' ? ['--stack'] : []
      run(temp, 'create', cwd, '--compact', ...args, '--name', title, '--theme', theme)
      const host = template === 'stack' ? '@sloy/ui/stack' : '@sloy/ui/page'
      const entry = readFileSync(join(cwd, 'main.ts'), 'utf8')
      assert(entry.includes("from '" + host + "'"))
      assert(entry.includes("import '" + host + ".css'"))
      assert(entry.includes("import '" + host + "-themes.css'"))
    } else run(temp, 'create', cwd, '--template', template, '--name', title, '--theme', theme)
    if (!compact) {
      const css = ['minimal', 'stack', 'split'].includes(template) ? 'scenes.css' : 'base.css'
      assert(readFileSync(join(cwd, 'main.ts'), 'utf8').includes("import '@sloy/ui/" + css + "'"))
    }
    const manifest = JSON.parse(readFileSync(join(cwd, 'public/manifest.webmanifest'), 'utf8'))
    assert.equal(manifest.name, title)
    assert(readFileSync(join(cwd, 'index.html'), 'utf8').includes('&lt;/title&gt;&lt;b&gt;&amp; $&'))
    assert(existsSync(join(cwd, '.gitignore')))
    assert.deepEqual(JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8')).sloy, {
      template,
      version,
      theme,
      ...(compact && { compact: true }),
    })
    assert.throws(() => run(temp, 'create', cwd), /уже существует/)
    assert.throws(() => createApp(cwd), /уже существует/)
    // A zip extractor can give both sources the same timestamp. All
    // templates must still build independently in a shared Cargo target.
    utimesSync(join(cwd, 'src/lib.rs'), 1609459200, 1609459200)
    const crate = readFileSync(join(cwd, 'Cargo.toml'), 'utf8').match(/^name = "([^"]+)"/m)?.[1]
    const key = readFileSync(join(cwd, 'main.ts'), 'utf8').match(/key: '([^']+)'/)?.[1]
    assert(crate && !crates.has(crate), 'Duplicate crate name')
    assert(key && !storageKeys.has(key), 'Duplicate storage key')
    crates.add(crate)
    storageKeys.add(key)
    runNpm(cwd, 'ci', '--no-audit', '--no-fund', '--prefer-offline')
    for (const command of ['test', 'build'])
      execFileSync(process.execPath, [cli, command], { cwd, env, stdio: 'inherit' })
    if (template === 'conversation') await checkConversationRange(cwd)
    const replay = JSON.parse(
      execFileSync(process.execPath, ['agent.mjs', 'replay', 'docs/replay.json', '--json'], {
        cwd,
        env,
        encoding: 'utf8',
      }),
    )
    assert.equal(replay.replay.checked, replay.replay.steps)
    if (['minimal', 'stack', 'split'].includes(template)) await checkLocal(cwd, template)
    assert.equal(readFileSync(join(cwd, 'dist/app.wasm')).subarray(1, 4).toString(), 'asm')
    if (template === 'stack' && !process.argv.includes('--functional')) {
      const { groups } = JSON.parse(run(cwd, 'size', '--json'))
      const bytes = groups.js.gzip + groups.css.gzip
      if (compact) {
        assert(bytes < fullStackBytes, 'Compact stack must reduce JS + CSS')
        assert(groups.wasm.gzip < fullStackWasm, 'Compact stack must reduce Wasm')
        console.log('Stack JS + CSS gzip, full and compact:', fullStackBytes, bytes)
        console.log('Stack Wasm gzip, full and compact:', fullStackWasm, groups.wasm.gzip)
      } else {
        fullStackBytes = bytes
        fullStackWasm = groups.wasm.gzip
      }
    }
    const assets = join(cwd, 'dist/assets')
    const scripts = readdirSync(assets).filter(file => file.endsWith('.js'))
    assert(scripts.length > 0)
    for (const file of scripts)
      assert.doesNotMatch(
        readFileSync(join(assets, file), 'utf8'),
        /gl_Position|KHR_parallel_shader_compile/,
      )
    await withBuild(join(cwd, 'dist'), async url => {
      for (const engine of [webkit, chromium])
        await checkBrowser(engine, url, template, join(cwd, 'dist'), compact)
    })
    if (template === 'minimal') {
      await checkDev(cwd, env)
      await checkListGuide(cwd)
      await checkThemeGuide(cwd)
      await checkDocumentGuide(cwd, true)
    }
    if (template === 'app') {
      await checkApplicationGuide(cwd)
      await checkFormGuide(cwd)
      await checkInteractionGuide(cwd, 'actions.md', 'Trips', exerciseActions)
      await checkInteractionGuide(cwd, 'refresh.md', 'Feed', exerciseRefresh)
      await checkInteractionGuide(cwd, 'selection.md', 'Inbox', exerciseSelection)
      await checkInteractionGuide(
        cwd,
        'reactivity.md',
        'Preferences',
        exerciseReactivity,
        checkReactiveColumn,
      )
      await checkInteractionGuide(cwd, 'migration.md', 'Cards', exerciseMigration)
    }
    if (template === 'stack' && !compact) await checkGuide(cwd)
    if (template === 'notes') await checkDocumentGuide(cwd)
  }
}

try {
  await smoke()
} finally {
  rmSync(temp, { recursive: true, force: true })
}

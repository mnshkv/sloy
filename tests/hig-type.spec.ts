import { readFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import type { Scene } from '@sloy/ui'
import { expect, openRuntime, phone, styleQueriesSupported, test } from './ui-fixtures'

type UI = typeof import('@sloy/ui')
test.use({ ...phone, reducedMotion: 'reduce' })
test.beforeEach(openRuntime)
test.beforeEach(async ({ page }) => {
  await page.addStyleTag({ url: './themes.css' })
})

const locale = (page: Page, lang: string | null, dir: 'ltr' | 'rtl') =>
  page.evaluate(
    ({ lang, dir }) => {
      const root = document.documentElement
      if (lang === null) root.removeAttribute('lang')
      else root.lang = lang
      root.dir = dir
    },
    { lang, dir },
  )

const boot = (page: Page) =>
  page.evaluate(async entry => {
    const ui: UI = await import(entry)
    ui.createThemeScope(document.documentElement).update({ name: 'hig', kitColors: true })
    ui.bindAppearance('light')
  }, './index.js')

test('HIG type tracking follows known languages, direction and unknown RTL fallback', async ({ page }) => {
  await boot(page)
  await page.evaluate(async entry => {
    const ui: UI = await import(entry)
    const main = document.querySelector('main')!
    main.style.cssText = 'width:fit-content;margin:24px'
    const view = ui.createView<string>(main, () => {})
    view.update({
      kind: 'column',
      children: [
        {
          kind: 'styled',
          style: { buttonStyle: 'plain', controlSize: 'large' },
          body: { kind: 'button', on: 'play', text: 'Play' },
        },
        {
          kind: 'styled',
          style: { buttonStyle: 'plain', controlSize: 'medium' },
          body: { kind: 'button', on: 'next', text: 'Далее' },
        },
        {
          kind: 'glass',
          material: {},
          body: {
            kind: 'styled',
            style: { controlSize: 'small' },
            body: { kind: 'button', on: 'small', text: 'Label' },
          },
        },
        {
          kind: 'glass',
          material: {},
          body: {
            kind: 'styled',
            style: { controlSize: 'large' },
            body: { kind: 'button', on: 'large', text: 'Label' },
          },
        },
      ],
    })
    await new Promise(requestAnimationFrame)
  }, './index.js')
  const supported = await page.evaluate(styleQueriesSupported)
  const read = () =>
    page.evaluate(() =>
      Array.from(document.querySelectorAll('main .sl-button'), el => ({
        width: el.getBoundingClientRect().width,
        letterSpacing: getComputedStyle(el).letterSpacing,
      })),
    )
  // Content Area titles keep the system font's own optical tracking; only
  // the untracked Liquid Glass labels receive a compensation.
  const tracked = expected(supported, ['normal', 'normal', '0.23px', '0.43px'])
  const natural = Array(4).fill('normal')

  for (const lang of ['en', 'ru', 'fr', 'de']) {
    await locale(page, lang, 'ltr')
    const ltr = await read()
    await locale(page, lang, 'rtl')
    const rtl = await read()
    expect(ltr.map(x => x.letterSpacing)).toEqual(tracked)
    expect(rtl.map(x => x.letterSpacing)).toEqual(tracked)
    expect(rtl.map(x => x.width)).toEqual(ltr.map(x => x.width))
  }

  for (const lang of [null, '', 'und']) {
    await locale(page, lang, 'ltr')
    expect((await read()).map(x => x.letterSpacing)).toEqual(tracked)
    await locale(page, lang, 'rtl')
    expect((await read()).map(x => x.letterSpacing)).toEqual(natural)
  }

  for (const dir of ['ltr', 'rtl'] as const) {
    await locale(page, 'ar', dir)
    expect((await read()).map(x => x.letterSpacing)).toEqual(natural)
  }

  // A lang changed on a descendant takes effect without re-rendering. The
  // glass labels still show the gate: the Arabic root drops their
  // compensation, a German descendant restores it.
  await locale(page, 'ru', 'ltr')
  const ruLtr = await read()
  await locale(page, 'ar', 'rtl')
  const descendant = await page.evaluate(async () => {
    const buttons = Array.from(document.querySelectorAll('main .sl-button'))
    const second = buttons[3]
    second.setAttribute('lang', 'de')
    await new Promise(requestAnimationFrame)
    return {
      sibling: getComputedStyle(buttons[2]).letterSpacing,
      changed: getComputedStyle(second).letterSpacing,
      width: second.getBoundingClientRect().width,
    }
  })
  expect(descendant.sibling).toBe('normal')
  expect(descendant.changed).toBe(tracked[3])
  expect(descendant.width).toBe(ruLtr[3].width)

  // Author font and letter-spacing override the preset tracking.
  await locale(page, 'en', 'rtl')
  await page.evaluate(() => document.documentElement.style.setProperty('--sl-font', 'monospace'))
  expect((await read()).map(x => x.letterSpacing)).toEqual(natural)
  await page.evaluate(() => document.documentElement.style.removeProperty('--sl-font'))
  await page.addStyleTag({ content: 'main button { letter-spacing: 2px }' })
  expect((await read()).map(x => x.letterSpacing)).toEqual(Array(4).fill('2px'))
})

test('HIG Content Area titles keep the natural advance of the kit tracking', async ({ page }) => {
  await boot(page)
  await locale(page, 'en', 'ltr')
  const measure = () =>
    page.evaluate(async () => {
      const main = document.querySelector('main')!
      const round = (n: number) => Math.round(n * 1000) / 1000
      return Array.from(main.querySelectorAll<HTMLElement>('.sl-button')).map(button => {
        const css = getComputedStyle(button)
        const label = button.classList.contains('sl-action-button') ? button.lastElementChild! : button
        const range = document.createRange()
        range.selectNodeContents(label)
        // The same glyphs laid out by the engine alone: same font, size, weight
        // and kerning, without any author letter or word spacing.
        const reference = document.createElement('span')
        reference.textContent = label.textContent
        reference.style.cssText = `position:absolute;visibility:hidden;white-space:pre;font-family:${css.fontFamily};font-size:${css.fontSize};font-weight:${css.fontWeight};font-style:${css.fontStyle};font-kerning:${css.fontKerning};font-optical-sizing:${css.fontOpticalSizing};letter-spacing:normal;word-spacing:normal`
        main.append(reference)
        const natural = reference.getBoundingClientRect().width
        reference.remove()
        const mark = button.classList.contains('sl-action-button')
          ? button.firstElementChild!.getBoundingClientRect()
          : null
        const text = range.getBoundingClientRect()
        return {
          text: label.textContent,
          letterSpacing: css.letterSpacing,
          natural: round(natural),
          label: round(text.width),
          width: round(button.getBoundingClientRect().width),
          padding: round(parseFloat(css.paddingInlineStart) + parseFloat(css.paddingInlineEnd)),
          leading: mark ? round(text.left - mark.left) : 0,
        }
      })
    })
  const titles = ['Play', 'Prominent Button', 'A considerably longer title']
  const controlSizes = ['large', 'medium', 'small'] as const
  await page.evaluate(
    async ({ entry, titles }) => {
      const ui: UI = await import(entry)
      const main = document.querySelector('main')!
      main.style.cssText = 'width:fit-content;margin:24px'
      const view = ui.createView<string>(main, () => {})
      view.update({
        kind: 'column',
        children: (['large', 'medium', 'small'] as const).flatMap(controlSize => [
          ...titles.map((text, i) => ({
            kind: 'styled' as const,
            style: { buttonStyle: i === 1 ? ('prominent' as const) : ('plain' as const), controlSize },
            body: { kind: 'button' as const, on: controlSize + i, text },
          })),
          {
            kind: 'styled',
            style: { buttonStyle: 'plain' as const, controlSize },
            body: {
              kind: 'actionButton',
              item: { id: controlSize + '-mark', on: controlSize + '-mark', label: titles[2], symbol: '+' },
            },
          },
        ]),
      })
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
    },
    { entry: './index.js', titles },
  )
  const sizes = { large: [20, 15, 4], medium: [14, 14, 4], small: [10, 14, 3] } as const
  const ltr = await measure()
  expect(ltr.map(x => x.text)).toEqual(controlSizes.flatMap(() => [...titles, titles[2]]))
  for (const [i, item] of ltr.entries()) {
    const controlSize = controlSizes[Math.floor(i / 4)]
    const [padding, mark, gap] = sizes[controlSize]
    // No author tracking: the label is exactly the engine's own text run.
    expect(item.letterSpacing).toBe('normal')
    expect(Math.abs(item.label - item.natural)).toBeLessThan(0.02)
    expect(item.padding).toBe(2 * padding)
    // A longer title widens the button by its own glyphs only, never by a
    // per-glyph offset, and an icon keeps its slot and gap before the title.
    expect(
      Math.abs(item.width - (item.natural + 2 * padding + (i % 4 === 3 ? mark + gap : 0))),
    ).toBeLessThan(0.05)
    expect(Math.abs(item.leading - (i % 4 === 3 ? mark + gap : 0))).toBeLessThan(0.02)
  }
  // The natural advance does not depend on the direction.
  await locale(page, 'en', 'rtl')
  const rtl = await measure()
  expect(rtl.map(x => [x.width, x.label])).toEqual(ltr.map(x => [x.width, x.label]))
})

test('HIG text styles follow the kit tracking without counting SF optical tracking twice', async ({
  page,
}) => {
  await boot(page)
  await locale(page, 'fr', 'ltr')
  const supported = await page.evaluate(styleQueriesSupported)
  const reading = await page.evaluate(async entry => {
    const ui: UI = await import(entry)
    const host = ui.createScene<string>(document.querySelector('main')!, () => {})
    const setLocale = (lang: string | null, dir: 'ltr' | 'rtl') => {
      const root = document.documentElement
      if (lang === null) root.removeAttribute('lang')
      else root.lang = lang
      root.dir = dir
    }
    const spacing = (selector: string) => {
      const el = document.querySelector(selector)
      if (!el) throw new Error('Missing ' + selector)
      return getComputedStyle(el).letterSpacing
    }
    const wait = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
    const draw = async (base: any) => {
      host.update({ kind: 'themed', theme: { name: 'hig', kitColors: true }, base })
      await wait()
    }
    const text = (body: any, extra: any = {}) => ({ kind: 'page', title: '', body, ...extra })
    const out: Record<string, string> = {}
    const read = (name: string, selector: string) => {
      out[name] = spacing(selector)
    }
    const search = () =>
      draw(
        text({ kind: 'column', children: [{ kind: 'searchField', label: 'Search', value: '', on: 's' }] }),
      )
    const nested = () =>
      draw(
        text({
          kind: 'section',
          title: 'Header',
          headerStyle: 'nested',
          headerAction: ['Action', 'edit'],
          children: [],
        }),
      )
    const alert = () =>
      draw({
        kind: 'alert',
        base: text({ kind: 'column', children: [] }),
        alert: {
          id: 'd',
          title: 'Title',
          message: 'Message',
          dismiss: 'cancel',
          dismissLabel: 'Cancel',
          action: { label: 'Default', on: 'default' },
        },
      })

    await draw(
      text({ kind: 'text', text: '' }, { title: 'Title', subtitle: 'Subtitle', titleDisplayMode: 'large' }),
    )
    read('largeTitle', '.sl-page-name')
    read('largeSubtitle', '.sl-page-subtitle')
    await draw(text({ kind: 'text', text: '' }, { title: 'Title', titleDisplayMode: 'inline' }))
    read('inlineTitle', '.sl-inline-title')
    await draw(text({ kind: 'text', text: '' }, { title: 'Title', titleDisplayMode: 'inlineLarge' }))
    read('inlineLarge', '.sl-inline-title')
    await draw(
      text(
        { kind: 'text', text: '' },
        { title: 'Title', subtitle: 'Subtitle', titleDisplayMode: 'inlineLeading' },
      ),
    )
    read('inlineLeading', '.sl-inline-title')
    read('inlineSubtitle', '.sl-page-subtitle')
    await search()
    read('search', '.sl-search-field input')
    for (const [name, headerStyle] of [
      ['prominent', undefined],
      ['extraProminent', 'extraProminent'],
      ['nested', 'nested'],
    ] as const) {
      await draw(
        text({
          kind: 'section',
          title: 'Header',
          headerStyle,
          headerAction: ['Action', 'edit'],
          children: [],
        }),
      )
      read(name + 'Header', '.sl-section-header h2')
      read(name + 'Action', '.sl-section-header button')
    }
    await draw(
      text({
        kind: 'section',
        title: 'Section',
        footer: 'Footer text',
        children: [
          { kind: 'formField', label: 'Name', value: 'Value', on: 'edit' },
          { kind: 'button', on: 'row', text: 'Row' },
        ],
      }),
    )
    read('formSection', '.sl-form-section > h2')
    read('footer', '.sl-section-footer')
    read('field', '.sl-form-field input')
    read('rowButton', '.sl-form-section .sl-button')
    await alert()
    read('alertTitle', '.sl-confirm h2')
    read('alertMessage', '.sl-confirm p')
    read('alertButton', '.sl-confirm-actions button')

    // Connected scripts and unknown RTL retain the normal system run.
    setLocale('ar', 'rtl')
    await search()
    out.searchRtl = spacing('.sl-search-field input')
    await nested()
    out.nestedHeaderRtl = spacing('.sl-section-header h2')
    await alert()
    read('alertTitleRtl', '.sl-confirm h2')
    // Author typography resets the compensation as well.
    document.documentElement.style.setProperty('--sl-font', 'monospace')
    await search()
    out.searchCustomFont = spacing('.sl-search-field input')
    document.documentElement.style.removeProperty('--sl-font')
    return out
  }, './index.js')
  const track = (value: string) => (supported ? value : 'normal')
  const expectedValues: Record<string, string> = {
    largeTitle: track('0.04px'),
    largeSubtitle: 'normal',
    inlineTitle: track('0.03px'),
    inlineLarge: track('0.04px'),
    inlineLeading: 'normal',
    inlineSubtitle: 'normal',
    search: track('0.35px'),
    prominentHeader: 'normal',
    prominentAction: track('0.22px'),
    extraProminentHeader: track('-0.16px'),
    extraProminentAction: track('0.22px'),
    nestedHeader: track('0.46px'),
    nestedAction: track('0.22px'),
    formSection: track('0.03px'),
    footer: 'normal',
    field: track('0.03px'),
    rowButton: 'normal',
    alertTitle: track('0.03px'),
    alertMessage: 'normal',
    alertButton: track('0.03px'),
  }
  for (const [name, value] of Object.entries(expectedValues)) expect(reading[name], name).toBe(value)
  expect(reading.searchRtl).toBe('normal')
  expect(reading.nestedHeaderRtl).toBe('normal')
  expect(reading.alertTitleRtl).toBe('normal')
  expect(reading.searchCustomFont).toBe('normal')
})

test('HIG Popup Button mirrors its chevron and padding in RTL', async ({ page }) => {
  await boot(page)
  // Create the picker in the same task that switches the document to RTL,
  // reproducing the initial RTL style update, then switch direction back
  // and forth after mount below.
  await page.evaluate(async entry => {
    const root = document.documentElement
    root.lang = 'fr'
    root.dir = 'rtl'
    const ui: UI = await import(entry)
    const main = document.querySelector('main')!
    main.style.width = 'fit-content'
    ui.createView<string>(main, () => {}).update({
      kind: 'styled',
      style: { labelsHidden: true },
      body: { kind: 'picker', label: 'Choice', value: 'one', options: [['one', 'Label']], on: 'select' },
    })
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
  }, './index.js')
  const supported = await page.evaluate(styleQueriesSupported)
  const read = () =>
    page.evaluate(() => {
      const picker = document.querySelector('.sl-picker')!
      const select = picker.querySelector('select')!
      const css = getComputedStyle(select)
      const chevron = getComputedStyle(picker, '::after')
      const box = picker.getBoundingClientRect()
      return {
        width: box.width,
        height: box.height,
        selectWidth: select.getBoundingClientRect().width,
        selectHeight: select.getBoundingClientRect().height,
        letterSpacing: css.letterSpacing,
        direction: css.direction,
        textAlign: css.textAlign,
        paddingLeft: css.paddingLeft,
        paddingRight: css.paddingRight,
        chevronLeft: parseFloat(chevron.left),
        chevronRight: parseFloat(chevron.right),
        visible: select.selectedOptions[0].textContent,
      }
    })

  const shot = async () => {
    await page.mouse.move(380, 830)
    return page.locator('.sl-picker').screenshot({ animations: 'disabled', scale: 'css' })
  }
  const initial = await read()
  const initialPng = await shot()
  await locale(page, 'en', 'ltr')
  const ltr = await read()
  await locale(page, 'fr', 'rtl')
  const rtl = await read()
  const repeatedPng = await shot()
  const tracking = expected(supported, '0.45px')
  // The first RTL render and the repeated RTL render after LTR must be
  // pixel-identical, including while WebKit reports the pre-layout
  // computed letter-spacing as normal. Both CSS-scale PNGs come from the
  // same session with no reference files.
  expect(initialPng.equals(repeatedPng)).toBe(true)
  expect(initial.direction).toBe('rtl')
  expect(initial.paddingLeft).toBe('17px')
  expect(initial.paddingRight).toBe('0px')
  expect(initial.chevronLeft).toBe(3)
  expect(initial.chevronRight).toBeGreaterThan(50)
  expect(initial.width).toBe(rtl.width)
  expect(initial.selectWidth).toBeLessThanOrEqual(initial.width + 0.01)
  expect(initial.selectHeight).toBeGreaterThanOrEqual(44)
  expect(initial.height).toBeGreaterThanOrEqual(44)
  expect(ltr.letterSpacing).toBe(tracking)
  expect(rtl.letterSpacing).toBe(tracking)
  expect(rtl.width).toBe(ltr.width)
  expect(ltr.direction).toBe('ltr')
  expect(rtl.direction).toBe('rtl')
  expect(rtl.textAlign).toBe('end')
  expect(ltr.paddingRight).toBe('17px')
  expect(rtl.paddingLeft).toBe('17px')
  expect(rtl.paddingRight).toBe('0px')
  expect(ltr.chevronLeft).toBeGreaterThan(50)
  expect(ltr.chevronRight).toBe(3)
  expect(rtl.chevronLeft).toBe(3)
  expect(rtl.chevronRight).toBeGreaterThan(50)
  expect(rtl.visible).toBe('Label')
  expect(rtl.selectWidth).toBeLessThanOrEqual(rtl.width + 0.01)
  expect(rtl.selectHeight).toBeGreaterThanOrEqual(44)
  expect(rtl.height).toBeGreaterThanOrEqual(44)
  expect(parseFloat(rtl.paddingLeft)).toBeGreaterThanOrEqual(rtl.chevronLeft + 8)

  await locale(page, null, 'rtl')
  const unknown = await read()
  expect(unknown.letterSpacing).toBe('normal')
  expect(unknown.paddingLeft).toBe('17px')
  expect(unknown.chevronLeft).toBe(3)
  if (supported) expect(unknown.width).toBeLessThan(rtl.width)
})

test('HIG accessory title and bottom toolbar follow the same language gate', async ({ page }) => {
  await boot(page)
  await page.evaluate(async entry => {
    const ui: UI = await import(entry)
    const root = document.documentElement
    root.style.setProperty('--sl-safe', '62px')
    const host = ui.createScene<string>(document.querySelector('main')!, () => {})
    const command = (id: string, symbol: string) => ({ id, on: id, symbol, label: id })
    const button = (name: string) => ({ kind: 'button' as const, on: name, text: name })
    const model: Scene<string> = {
      kind: 'page',
      title: '',
      background: 'panel',
      body: {
        kind: 'column',
        children: [1, 2, 3].map(i => ({
          kind: 'field',
          label: 'Subject' + i,
          value: '',
          on: 'text',
        })),
      },
      keyboardBar: {
        kind: 'accessoryBar',
        style: 'form',
        title: 'apple.com',
        previous: 'Previous',
        next: 'Next',
        items: [command('Done', '⬚')],
      },
      bottomBar: {
        kind: 'bottomToolbar',
        label: 'Bottom',
        leading: [button('Button')],
        center: [],
        trailing: [
          {
            kind: 'styled',
            style: { buttonStyle: 'prominent' },
            body: button('Prominent Button'),
          },
        ],
      },
    }
    host.update({ kind: 'themed', theme: { name: 'hig', kitColors: true }, base: model })
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
    document.querySelectorAll('input')[1].focus()
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
  }, './index.js')
  const supported = await page.evaluate(styleQueriesSupported)
  const read = () =>
    page.evaluate(() => {
      const title = document.querySelector<HTMLElement>('.sl-accessory-title')!
      return {
        title: [title.getBoundingClientRect().width, getComputedStyle(title).letterSpacing],
        buttons: Array.from(
          document.querySelectorAll<HTMLElement>('.sl-bottom-toolbar .sl-row > button'),
          el => [el.getBoundingClientRect().width, getComputedStyle(el).letterSpacing] as const,
        ),
      }
    })
  await locale(page, 'fr', 'ltr')
  const ltr = await read()
  await locale(page, 'fr', 'rtl')
  const rtl = await read()
  const titleTracking = expected(supported, '0.23px')
  const buttonTracking = expected(supported, '0.43px')
  expect(ltr.title[1]).toBe(titleTracking)
  expect(rtl.title[1]).toBe(titleTracking)
  expect(rtl.title[0]).toBe(ltr.title[0])
  expect(ltr.buttons.map(x => x[1])).toEqual([buttonTracking, buttonTracking])
  expect(rtl.buttons.map(x => x[1])).toEqual([buttonTracking, buttonTracking])
  expect(rtl.buttons.map(x => x[0])).toEqual(ltr.buttons.map(x => x[0]))

  for (const lang of [null, 'und', 'ar']) {
    await locale(page, lang, 'rtl')
    const fallback = await read()
    expect(fallback.title[1]).toBe('normal')
    expect(fallback.buttons.map(x => x[1])).toEqual(['normal', 'normal'])
  }
})

test('HIG buttons keep natural width, wrapping, focus and hit target with localized text in narrow RTL', async ({
  page,
}) => {
  const result = await page.evaluate(async entry => {
    const root = document.documentElement
    root.lang = 'ru'
    root.dir = 'rtl'
    const ui: UI = await import(entry)
    ui.createThemeScope(root).update({ name: 'hig', kitColors: true })
    ui.bindAppearance('light')
    const main = document.querySelector('main')!
    main.style.width = '280px'
    const view = ui.createView<string>(main, () => {})
    const label = 'Продолжить настройку синхронизации данных и резервных копий'
    view.update({
      kind: 'column',
      children: [
        {
          kind: 'styled',
          style: { buttonStyle: 'plain', controlSize: 'large' },
          body: { kind: 'button', on: 'long', text: label },
        },
        {
          kind: 'glass',
          material: {},
          body: {
            kind: 'styled',
            style: { controlSize: 'small' },
            body: { kind: 'button', on: 'glass-long', text: label },
          },
        },
        {
          kind: 'styled',
          style: { buttonStyle: 'plain', controlSize: 'large' },
          body: { kind: 'button', on: 'short', text: 'Далее' },
        },
      ],
    })
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
    const inspect = (selector: string) => {
      const el = document.querySelector<HTMLElement>(selector)!
      const range = document.createRange()
      range.selectNodeContents(el)
      const lines = new Set(Array.from(range.getClientRects(), r => Math.round(r.top))).size
      const box = el.getBoundingClientRect()
      return {
        width: box.width,
        height: box.height,
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
        lines,
        label: range.getBoundingClientRect().width,
        letterSpacing: getComputedStyle(el).letterSpacing,
        overflowWrap: getComputedStyle(el).overflowWrap,
      }
    }
    const content = inspect('main .sl-column > .sl-button')
    const glass = inspect('main .sl-glass .sl-button')
    const short = document.querySelectorAll<HTMLElement>('main .sl-button')[2]
    const shortInfo = inspect('main .sl-column > .sl-button:nth-of-type(2)')
    short.focus()
    const focused = document.activeElement === short
    root.style.setProperty('--sl-font-size', '32px')
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
    const large = inspect('main .sl-column > .sl-button')
    const largeGlass = inspect('main .sl-glass .sl-button')
    return {
      content,
      glass,
      short: shortInfo,
      focused,
      large,
      largeGlass,
    }
  }, './index.js')
  const supported = await page.evaluate(styleQueriesSupported)
  for (const part of [result.content, result.glass]) {
    expect(part.width).toBeLessThanOrEqual(280)
    expect(part.scrollWidth).toBeLessThanOrEqual(Math.ceil(part.clientWidth))
    expect(part.lines).toBeGreaterThan(1)
    expect(part.height).toBeGreaterThanOrEqual(44)
    expect(part.overflowWrap).toBe('anywhere')
  }
  expect(result.content.letterSpacing).toBe('normal')
  expect(result.glass.letterSpacing).toBe(expected(supported, '0.23px'))
  expect(result.short.letterSpacing).toBe('normal')
  expect(Math.abs(result.short.width - (result.short.label + 40))).toBeLessThan(1)
  expect(result.focused).toBe(true)
  expect(result.large.letterSpacing).toBe('normal')
  expect(result.large.width).toBeLessThanOrEqual(280)
  expect(result.large.scrollWidth).toBeLessThanOrEqual(Math.ceil(result.large.clientWidth))
  expect(result.large.height).toBeGreaterThanOrEqual(result.content.height)
  expect(result.largeGlass.letterSpacing).toBe(expected(supported, '0.46px'))
  expect(result.largeGlass.width).toBeLessThanOrEqual(280)
  expect(result.largeGlass.scrollWidth).toBeLessThanOrEqual(Math.ceil(result.largeGlass.clientWidth))
})

// Safari 27.2 parses if() in @supports but does not apply the function, so
// the HIG cascade uses container style queries and scaled lengths that it
// applies. Keep the shipped presets independent of the unavailable syntax.
test('HIG typography and tab ink do not depend on the if() function', () => {
  for (const file of ['themes.css', 'page-themes.css', 'stack-themes.css', 'sheet-themes.css']) {
    const css = readFileSync('packages/sloy/src/' + file, 'utf8')
    expect(css, file).not.toMatch(/\bif\(\s*style\(/)
  }
})

function expected(supported: boolean, value: string | string[]) {
  return supported ? value : Array.isArray(value) ? value.map(() => 'normal') : 'normal'
}

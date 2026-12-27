import './install.css'
import { button, h } from '@sloy/ui'
import { copy, icon, type Glyph } from './ui'

type Platform = 'iPhone' | 'Mac' | 'Chrome'
type Step = [Glyph, string, string?]
export type PromptEvent = Event & {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

export function installPage(root: HTMLElement, pending?: PromptEvent) {
  const appleTouch =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  const isSafari =
    /Safari/i.test(navigator.userAgent) && !/CriOS|Edg|Chrome|Android|OPR|FxiOS/i.test(navigator.userAgent)
  const isMac = /Mac/.test(navigator.platform)
  let platform: Platform = appleTouch ? 'iPhone' : isMac && isSafari ? 'Mac' : 'Chrome'
  const dark = matchMedia('(prefers-color-scheme: dark)')
  const appearance = () => {
    document.documentElement.dataset.theme = dark.matches ? 'dark' : 'light'
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', dark.matches ? '#171719' : '#f6f6f8')
  }
  appearance()
  dark.addEventListener('change', appearance)
  const labels: Record<Platform, string> = { iPhone: 'iPhone и iPad', Mac: 'Mac', Chrome: 'Chrome и Edge' }
  const guides: Record<Platform, Step[]> = {
    iPhone: [
      [
        'Share',
        'Откройте страницу в Safari',
        'В меню выберите «Поделиться». Если пункты скрыты, нажмите «Показать больше».',
      ],
      [
        'PlusCircle',
        'Выберите «На экран „Домой“»',
        'Включите «Открыть как веб-приложение» и нажмите «Добавить».',
      ],
      ['NotebookText', 'Нажмите на значок «Заметки»', 'Он появится на экране «Домой».'],
    ],
    Mac: [
      ['Share', 'Откройте эту страницу в Safari', 'Нажмите «Поделиться» на панели инструментов.'],
      ['PlusCircle', 'Выберите «Добавить в Dock»', 'Подтвердите название кнопкой «Добавить».'],
      ['NotebookText', 'Откройте «Заметки» из Dock'],
    ],
    Chrome: [
      [
        'Ellipsis',
        'Откройте меню браузера',
        'На компьютере также можно нажать значок установки в адресной строке.',
      ],
      [
        'Download',
        'Выберите «Установить приложение»',
        'В Chrome этот пункт может быть в разделе «Трансляция, сохранение и отправка».',
      ],
      ['NotebookText', 'Откройте «Заметки» по значку приложения'],
    ],
  }
  const title = h('h1', 'install-title', 'Заметки')
  const subtitle = h('p', 'install-lead')
  const tabs = h('div', { class: 'platform-picker', role: 'group', 'aria-label': 'Устройство' })
  const steps = h('ol', 'install-steps')
  const footer = h('div', 'install-actions')
  const message = h('p', { class: 'install-status', role: 'status' })
  const content = h('div', 'install-body', tabs, steps, footer, message)
  root.replaceChildren(
    h(
      'main',
      'install',
      h(
        'div',
        'install-wrap',
        h(
          'header',
          'install-brand',
          h('img', { src: './icon.svg', alt: '', width: 94, height: 94 }),
          title,
          subtitle,
        ),
        content,
      ),
    ),
  )
  let installed = false
  const show = () => {
    subtitle.textContent = installed
      ? 'Готово. Теперь откройте приложение по его значку.'
      : 'Заметки открываются только как установленное приложение.'
    tabs.replaceChildren(
      ...(Object.keys(labels) as Platform[]).map(k => {
        const tab = button(
          labels[k],
          labels[k],
          () => {
            platform = k
            show()
          },
          'platform',
        )
        tab.setAttribute('aria-pressed', String(k === platform))
        return tab
      }),
    )
    steps.replaceChildren(
      ...guides[platform].map(([symbol, line, detail]) =>
        h(
          'li',
          '',
          h('span', 'install-symbol', icon(symbol, 23)),
          h('div', '', h('strong', '', line), detail && h('p', '', detail)),
        ),
      ),
    )
    const install = button(
      'Установить «Заметки»',
      'Установить «Заметки»',
      async () => {
        if (!pending) return
        const request = pending
        pending = undefined
        await request.prompt()
        installed = (await request.userChoice).outcome === 'accepted'
        show()
      },
      'install-button',
    )
    const address = button(
      'Скопировать адрес',
      h('span', '', icon('Copy', 16), 'Скопировать адрес'),
      () => copy(new URL('./', location.href).href),
      'copy-address',
    )
    footer.replaceChildren(...(pending && platform === 'Chrome' ? [install] : []), address)
    message.textContent = window.isSecureContext
      ? ''
      : platform === 'iPhone'
        ? 'Без HTTPS для запуска нужен доступ к серверу. Офлайн-режим, запись с микрофона и защита паролем недоступны.'
        : 'Для полной установки в этом браузере нужен HTTPS.'
    steps.hidden = tabs.hidden = footer.hidden = installed
  }
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault()
    pending = e as PromptEvent
    show()
  })
  window.addEventListener('appinstalled', () => {
    pending = undefined
    installed = true
    show()
  })
  show()
}

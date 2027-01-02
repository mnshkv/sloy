// Optional component styles. The core page stylesheet stays small; feature
// chunks request their own rules. Bundlers turn each URL into a deferred
// asset and the unbundled library serves the same CSS files directly.
const sheets = {
  toolbar: new URL('./toolbar.css', import.meta.url).href,
  navigation: new URL('./navigation.css', import.meta.url).href,
  stackLayout: new URL('./stack-layout.css', import.meta.url).href,
  popup: new URL('./popup.css', import.meta.url).href,
  dialogs: new URL('./dialogs.css', import.meta.url).href,
  popover: new URL('./popover.css', import.meta.url).href,
  scrollEdges: new URL('./scroll-edges.css', import.meta.url).href,
  pageToolbar: new URL('./page-toolbar.css', import.meta.url).href,
  sceneTools: new URL('./scene-tools.css', import.meta.url).href,
  pictures: new URL('./pictures.css', import.meta.url).href,
  actions: new URL('./actions.css', import.meta.url).href,
  accessory: new URL('./accessory.css', import.meta.url).href,
  calendar: new URL('./calendar.css', import.meta.url).href,
  colorPanel: new URL('./color-panel.css', import.meta.url).href,
  glass: new URL('./glass.css', import.meta.url).href,
  controls: new URL('./controls.css', import.meta.url).href,
  tabs: new URL('./tabs.css', import.meta.url).href,
  sceneBasic: new URL('./scene-basic.css', import.meta.url).href,
  layoutBasic: new URL('./layout-basic.css', import.meta.url).href,
} as const

export type StyleName = keyof typeof sheets

export const BASIC_FEATURE_STYLES: readonly StyleName[] = ['sceneBasic', 'layoutBasic']

export const FULL_FEATURE_STYLES: readonly StyleName[] = [
  'sceneBasic',
  'layoutBasic',
  'toolbar',
  'navigation',
  'stackLayout',
  'popup',
  'dialogs',
  'popover',
  'scrollEdges',
  'pageToolbar',
  'sceneTools',
  'pictures',
  'actions',
  'accessory',
  'calendar',
  'colorPanel',
  'glass',
  'controls',
  'tabs',
]

export const STACK_FEATURE_STYLES: readonly StyleName[] = [
  'sceneBasic',
  'layoutBasic',
  'toolbar',
  'stackLayout',
  'popup',
  'pageToolbar',
]

const requests = new Map<StyleName, Promise<void>>()

function allStylesPresent() {
  return getComputedStyle(document.documentElement).getPropertyValue('--sl-css-full').trim() !== ''
}

export function loadStyles(names: readonly StyleName[]): Promise<void> {
  if (typeof document === 'undefined' || allStylesPresent()) return Promise.resolve()
  const pending: Promise<void>[] = []
  for (const name of names) {
    let request = requests.get(name)
    if (!request) {
      request = new Promise<void>(resolve => {
        const link = document.createElement('link')
        link.rel = 'stylesheet'
        link.href = sheets[name]
        link.dataset.slStyle = name
        link.addEventListener('load', () => resolve(), { once: true })
        link.addEventListener('error', () => resolve(), { once: true })
        document.head.append(link)
      })
      requests.set(name, request)
    }
    pending.push(request)
  }
  return Promise.all(pending).then(() => undefined)
}

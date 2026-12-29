const paths = {
  home: 'M2 10.5 12 2l10 8.5M4 9v11a1 1 0 0 0 1 1h4v-7h6v7h4a1 1 0 0 0 1-1V9',
  person: 'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2Z',
  camera:
    'M4.5 6.5H8l1.8-2.8h4.4L16 6.5h3.5A2.5 2.5 0 0 1 22 9v9a2.5 2.5 0 0 1-2.5 2.5h-15A2.5 2.5 0 0 1 2 18V9a2.5 2.5 0 0 1 2.5-2.5ZM16.2 13a4.2 4.2 0 1 1-8.4 0 4.2 4.2 0 0 1 8.4 0ZM18.8 9.5h.1',
  photo:
    'M5.5 3.5h13q3 0 3 3v11q0 3-3 3h-13q-3 0-3-3v-11q0-3 3-3ZM3 17l5-5 4 4 4.5-5 5 5M10 8.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z',
  palette:
    'M12 2a10 10 0 0 0 0 20c1.8 0 2.6-1.5 1.7-3-1.3-2.2-.4-4 2.3-4h1.4c3.1 0 4.6-1.9 4.6-4.4C22 6 17.5 2 12 2ZM6.5 12.8h.12M8.4 8.3h.12M13 6.6h.12M17.2 9h.12',
  settings:
    'M10 2h4l.6 2.7 2.2.9 2.4-1.5 2.7 2.7-1.5 2.4.9 2.2L23 12l-1.7 1.4-.9 2.2 1 1.8-2.8 2.8-1.8-1-2.2.9L14 22h-4l-.6-2.4-2.2-.9-2.4 1.2-2.7-2.7 1.5-2.4-.9-2.2L1 12l1.7-1.4.9-2.2-1-1.8 2.8-2.8 1.8 1 2.2-.9ZM15.2 12a3.2 3.2 0 1 1-6.4 0 3.2 3.2 0 1 1 6.4 0Z',
  calendar:
    'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM7 3v4M17 3v4M3 10h18M8 14h.01M12 14h.01M16 14h.01M8 17.5h.01M12 17.5h.01',
  bookmark: 'M5 5q0-2 2-2h10q2 0 2 2v16l-7-4.5L5 21Z',
  star: 'm12 2 3 6.4 7 1-5 5 1.2 7L12 18l-6.2 3.4 1.2-7-5-5 7-1Z',
  heart: 'M12 21C7 17 2 13 2 8a5.5 5.5 0 0 1 10-3 5.5 5.5 0 0 1 10 3c0 5-5 9-10 13Z',
  refresh: 'M20 4v6h-6M20 10a8.5 8.5 0 1 0 0 5',
  plus: 'M12 4v16M4 12h16',
  filter: 'M3 6h18M6 12h12M9 18h6',
  clock: 'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0ZM12 6v6l4 2',
  back: 'M15.5 4.8 8 12l7.5 7.2',
  sidebar:
    'M4 3.5h16a1.5 1.5 0 0 1 1.5 1.5v14a1.5 1.5 0 0 1-1.5 1.5H4a1.5 1.5 0 0 1-1.5-1.5V5A1.5 1.5 0 0 1 4 3.5ZM9 4v16M5.5 8h.8M5.5 12h.8M5.5 16h.8',
  folder: 'M2 6a2 2 0 0 1 2-2h5l2 2h9a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2ZM2 9h20',
  folderPlus: 'M13 20H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h5l2 2h9a2 2 0 0 1 2 2v4M2 9h20M18.5 14v8M14.5 18h8',
  compose:
    'M12.4 4.8H6.2a3.2 3.2 0 0 0-3.2 3.2v9.8A3.2 3.2 0 0 0 6.2 21h9.6a3.2 3.2 0 0 0 3.2-3.2V11M9 15l.8-3.5 9-9a1.7 1.7 0 0 1 2.4 2.4l-9 9L9 15Z',
  share: 'M8 8H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10a2 2 0 0 0-2-2h-2M12 14V2m-4 4 4-4 4 4',
  checklist:
    'M9 6.5a3.2 3.2 0 1 1-6.4 0 3.2 3.2 0 0 1 6.4 0Zm0 11a3.2 3.2 0 1 1-6.4 0 3.2 3.2 0 0 1 6.4 0ZM13 6.5h8M13 17.5h8M4.4 6.3l1 1.2 2-2.6',
  attach:
    'm19.5 11-8.4 8.3a5.2 5.2 0 0 1-7.4-7.4L13 2.7a3.7 3.7 0 0 1 5.3 5.2l-9.2 9.2a2 2 0 1 1-2.9-2.8l8.2-8.1',
  draw: 'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0ZM7.5 20l2-8.6L12 6l2.5 5.4 2 8.6M9.5 11.4h5',
  document:
    'M6 2.5h9L20 8v12a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 20V4a1.5 1.5 0 0 1 2-1.5ZM14 3v6h6M8 13h8M8 17h6',
  pin: 'm13 3 8 8M14.5 4.5 8 9 5 8.5 4 10l10 10 1.5-1L15 16l4.5-6.5M8.5 15.5 3 21',
  unpin: 'm3 3 18 18M13 3l8 8m-6.5-6.5L11 7M5 8.5 4 10l10 10 1.5-1M18.5 10l-2 3M8.5 15.5 3 21',
  trash: 'M3 6h18M9 6V3h6v3M5.5 6l1 14q0 1 1.5 1h8q1.5 0 1.5-1l1-14M10 10v7M14 10v7',
  sort: 'M3 6h14M3 12h9M3 18h6M18 10v10m-3-3 3 3 3-3',
  format:
    'M2 18.5 7.3 5l5.2 13.5M4 14h6.5M15 11q.7-1.3 3.1-1.3 3.2 0 3.2 3v5.8m0-5q-6.6-.3-6.6 2.8c0 3.3 5.6 2.8 6.6-.6',
  table: 'M4 4h16q2 0 2 2v12q0 2-2 2H4q-2 0-2-2V6q0-2 2-2ZM2 10h20M9 4v16',
  undo: 'M9 5 3 11l6 6M4 11h11a5 5 0 0 1 0 10h-3',
  redo: 'm15 5 6 6-6 6M20 11H9a5 5 0 0 0 0 10h3',
  search: 'M17.5 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0Zm-2 5.5L22 22',
  done: 'm4 12 5 5L20 6',
  tag: 'M9 3 6 21M18 3l-3 18M4 9h17M3 15h17',
  copy: 'M8 7h11q2 0 2 2v10q0 2-2 2H9q-2 0-2-2V9q0-2 1-2ZM3 15V5q0-2 2-2h10',
  restore: 'M3 4v6h6M3 10a9 9 0 1 1 1 7M12 7v5l3 2',
  move: 'M13 20H4q-2 0-2-2V6q0-2 2-2h5l2 2h9q2 0 2 2v4M2 9h20M12 16h10m-4-4 4 4-4 4',
  list: 'M3 5h1M3 12h1M3 19h1M8 5h13M8 12h13M8 19h13',
  send: 'M21 3 3 10.5l7.5 3L13.5 21 21 3ZM10.5 13.5 21 3',
  close: 'M5 5l14 14M5 19 19 5',
}
export type Icon = keyof typeof paths
export type IconAssets = Readonly<Record<string, string>>
export type SymbolContent = string | { icon: Icon; asset?: never } | { asset: string; icon?: never }

// Resolve by registration only. Model text must never be interpreted as a URL
// or markup. A Vite import may inline a small SVG or emit a hashed local file.
function localIcon(name: string, assets?: IconAssets) {
  const source = assets && Object.hasOwn(assets, name) ? assets[name] : undefined
  if (!name.trim() || !source?.trim()) throw new TypeError('Unregistered icon: ' + name)
  const url = new URL(source, document.baseURI)
  const inline = /^data:image\/(?:svg\+xml|png|webp|gif|avif)[;,]/i.test(url.href)
  const local =
    url.origin === location.origin &&
    (url.protocol === 'https:' || url.protocol === 'http:' || url.protocol === 'blob:')
  if (
    url.username ||
    url.password ||
    !(inline || local || (url.protocol === 'file:' && location.protocol === 'file:'))
  )
    throw new TypeError('Expected a local icon: ' + name)
  return url.href
}

export function setSymbol(el: Element, content: SymbolContent, icons?: IconAssets) {
  if (typeof content === 'string') {
    if (el.hasAttribute('data-sl-icon')) {
      el.removeAttribute('data-sl-icon')
      el.textContent = content
    } else if (el.textContent !== content) el.textContent = content
    return
  }
  if (content.asset !== undefined) {
    const name = content.asset
    const key = 'asset:' + name
    if (el.getAttribute('data-sl-icon') === key) return
    const url = localIcon(name, icons)
    const mark = document.createElement('span')
    mark.className = 'sl-icon sl-local-icon'
    mark.setAttribute('aria-hidden', 'true')
    mark.style.maskImage = 'url(' + JSON.stringify(url) + ')'
    el.setAttribute('data-sl-icon', key)
    el.replaceChildren(mark)
    return
  }
  const { icon } = content
  if (el.getAttribute('data-sl-icon') === icon) return
  if (!Object.hasOwn(paths, icon)) throw new Error('Unknown icon: ' + icon)
  el.setAttribute('data-sl-icon', icon)
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('class', 'sl-icon')
  svg.setAttribute('fill', 'none')
  svg.setAttribute('stroke', 'currentColor')
  svg.setAttribute('stroke-linecap', 'round')
  svg.setAttribute('stroke-linejoin', 'round')
  svg.setAttribute('stroke-width', icon === 'back' ? '2.4' : '1.8')
  const path = document.createElementNS(ns, 'path')
  path.setAttribute('d', paths[icon])
  svg.append(path)
  el.replaceChildren(svg)
}

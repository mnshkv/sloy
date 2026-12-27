import { h } from './dom.js'

export type ImageAssets = Readonly<Record<string, string>>
export type Picture =
  | { kind: 'image'; source: string; alt: string; height: number; fit: 'contain' | 'cover' }
  | { kind: 'avatar'; name: string; size: number; source?: string }

const previous = new WeakMap<HTMLElement, Picture>()
let graphemes: Intl.Segmenter | undefined

function initials(name: string) {
  const words = name.trim().split(/\s+/)
  const first = (word: string) => {
    if (typeof Intl.Segmenter !== 'function') return Array.from(word)[0] ?? ''
    graphemes ??= new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    return graphemes.segment(word).containing(0)?.segment ?? ''
  }
  return (first(words[0]) + (words.length > 1 ? first(words.at(-1)!) : '')).toUpperCase()
}

function resolveSource(source?: string) {
  if (!source?.trim()) return
  try {
    const url = new URL(source, document.baseURI)
    if (url.username || url.password) return
    if (url.protocol === 'https:' || url.protocol === 'http:' || url.protocol === 'blob:') return url.href
    if (url.protocol === 'data:' && /^data:image\/(?:png|jpeg|gif|webp|avif|svg\+xml)[;,]/i.test(url.href))
      return url.href
    if (url.protocol === 'file:' && location.protocol === 'file:') return url.href
  } catch {
    // An invalid URL has the same visual fallback as a failed request.
  }
}

export function patchPicture(el: HTMLElement, view: Picture, assets?: ImageAssets) {
  const old = previous.get(el)
  const caption = el.firstElementChild!
  const avatar = view.kind === 'avatar'
  const label = avatar ? view.name : view.alt
  if (!old || label !== (old.kind === 'avatar' ? old.name : old.alt)) {
    if (label) {
      el.setAttribute('role', 'img')
      el.setAttribute('aria-label', label)
      el.removeAttribute('aria-hidden')
    } else {
      el.removeAttribute('role')
      el.removeAttribute('aria-label')
      el.setAttribute('aria-hidden', 'true')
    }
    caption.textContent = avatar ? initials(label) : label
  }
  if (avatar) {
    if (old?.kind !== 'avatar' || old.size !== view.size)
      el.style.setProperty('--sl-avatar-size', Math.max(16, Math.min(512, view.size)) + 'px')
  } else {
    if (old?.kind !== 'image' || old.height !== view.height)
      el.style.height = Math.max(1, Math.min(4096, view.height)) + 'px'
    if (old?.kind !== 'image' || old.fit !== view.fit) el.dataset.fit = view.fit
  }
  previous.set(el, view)
  if (old?.source === view.source) return
  const photo = el.querySelector('img')
  if (photo) {
    photo.onload = photo.onerror = null
    photo.removeAttribute('src')
    photo.remove()
  }
  el.removeAttribute('data-loaded')
  const key = view.source
  const url = resolveSource(assets && key && Object.hasOwn(assets, key) ? assets[key] : key)
  if (!url) return
  // A new element on source changes prevents a late response from a recycled
  // list cell replacing the photo of its next occupant. Other updates reuse it.
  const image = h('img', {
    alt: '',
    decoding: 'async',
    loading: 'lazy',
    draggable: 'false',
    referrerpolicy: 'no-referrer',
  })
  image.onload = () => {
    if (image.parentElement === el && image.naturalWidth) el.setAttribute('data-loaded', '')
  }
  image.onerror = () => image.remove()
  image.src = url
  el.append(image)
}

import { h } from './dom.js'

export type ScrollEdgeEffect = { style: 'soft' | 'hard'; height: number }

/** Only the enabled page pays for observers. Size changes update the end
 * position. Scrolling reads only scrollTop and writes on boundary crossings. */
export function scrollEdges(scroll: HTMLElement, content: HTMLElement, heading: HTMLElement) {
  const make = (edge: string) => {
    const layer = h('div', { class: 'sl-scroll-edge', 'aria-hidden': 'true', 'data-edge': edge })
    layer.hidden = true
    scroll.after(layer)
    return layer
  }
  const top = make('top')
  const bottom = make('bottom')
  let before = 0,
    after = 0,
    extent = 0,
    pinnedAt = 0
  let search: HTMLElement | undefined
  let measuring = 0
  const visibility = () => {
    const y = scroll.scrollTop
    const atStart = !before || y <= pinnedAt + 0.5 || extent <= 0
    const atEnd = !after || y >= extent - 0.5 || extent <= 0
    if (top.hidden !== atStart) top.hidden = atStart
    if (bottom.hidden !== atEnd) bottom.hidden = atEnd
  }
  const spacing = (el: HTMLElement, name: string, value: number) => {
    const next = value ? value + 'px' : ''
    if (el.style.getPropertyValue(name) !== next) el.style.setProperty(name, next)
  }
  const measure = () => {
    if (measuring) cancelAnimationFrame(measuring)
    measuring = 0
    // A wide toolbar can host the same input above the scrolling body.
    const detached =
      search?.hasAttribute('data-sl-toolbar-search') && getComputedStyle(search).position === 'absolute'
    const sticky = detached ? 0 : search?.offsetHeight || 0
    pinnedAt = sticky && heading.parentElement === scroll ? heading.offsetHeight : 0
    const room = scroll.clientHeight
    extent = scroll.scrollHeight - room
    // Always leave the middle third unobscured when the keyboard is up.
    const cap = Math.max(0, Math.floor((room - sticky) / 3))
    spacing(top, 'margin-block-start', sticky)
    spacing(top, 'height', Math.min(cap, before))
    spacing(bottom, 'height', Math.min(cap, after))
    spacing(scroll, 'scroll-padding-top', before ? Math.max(24, sticky + Math.min(cap, before)) : 0)
    spacing(scroll, 'scroll-padding-bottom', after ? Math.max(24, Math.min(cap, after)) : 0)
    visibility()
  }
  const observer = new ResizeObserver(measure)
  for (const target of [scroll, content, heading]) observer.observe(target)
  scroll.addEventListener('scroll', visibility, { passive: true })
  function patch(el: HTMLElement, value?: ScrollEdgeEffect) {
    if (!value) return 0
    const { style } = value
    if (style !== 'soft' && style !== 'hard') return 0
    if (el.dataset.effect !== style) el.dataset.effect = style
    return Number.isFinite(value.height) ? Math.max(0, value.height) : 0
  }
  return {
    update(first?: ScrollEdgeEffect, last?: ScrollEdgeEffect, field?: HTMLElement) {
      if (field !== search) {
        if (search) observer.unobserve(search)
        search = field
        if (field) observer.observe(field)
      }
      const start = patch(top, first),
        end = patch(bottom, last)
      if (start !== before || end !== after) {
        before = start
        after = end
        if (!measuring) measuring = requestAnimationFrame(measure)
      }
    },
    dispose() {
      scroll.removeEventListener('scroll', visibility)
      observer.disconnect()
      cancelAnimationFrame(measuring)
      top.remove()
      bottom.remove()
      scroll.style.removeProperty('scroll-padding-top')
      scroll.style.removeProperty('scroll-padding-bottom')
    },
  }
}

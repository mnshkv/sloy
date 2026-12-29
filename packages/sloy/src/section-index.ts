import { h } from './dom.js'

export type SectionIndex = {
  label: string
  entries: readonly (readonly [marker: string, row: number])[]
}

/** The letters are visual markers for a single accessible, adjustable
 * control. Scrolling and selection stay local even for a very long list. */
export function bindSectionIndex(el: HTMLElement, virtual: (cells: HTMLElement, index: number) => void) {
  const scroll = h('div', { class: 'sl-index-scroll', role: 'region', tabindex: 0 })
  const track = h('div', { class: 'sl-index-track', 'aria-hidden': 'true' })
  const input = h('input', { type: 'range', min: 0, step: 1, 'aria-orientation': 'vertical' })
  const bar = h('div', 'sl-index-bar', track, input)
  bar.hidden = true
  el.append(scroll, bar)
  let entries: SectionIndex['entries'] = []
  let active = 0
  let held: number | undefined
  let first = 0,
    step = 0
  // Thinning the ink never discards a destination. The accessible slider
  // and the sections under the finger still span the whole alphabet.
  function density(height: number) {
    const count = track.childElementCount
    const every = Math.max(1, Math.ceil((count * 12) / Math.max(1, height)))
    for (let i = 0; i < count; i++) {
      const keep = i % every === 0 && i <= count - 1 - every
      const mark = track.children[i] as HTMLElement
      mark.toggleAttribute('data-skip', !keep && i !== count - 1 && i !== 0)
    }
  }
  const observer = new ResizeObserver(([entry]) => density(entry.contentRect.height))
  observer.observe(track)
  const select = (i: number, jump = true) => {
    if (!entries.length) return
    active = Math.min(entries.length - 1, Math.max(0, i))
    const [name, row] = entries[active]
    if (input.valueAsNumber !== active) input.valueAsNumber = active
    if (input.getAttribute('aria-valuetext') !== name) input.setAttribute('aria-valuetext', name)
    if (!jump || input.disabled || !el.isConnected) return
    const list = scroll.firstElementChild as HTMLElement | null
    if (!list) return
    const cells = list.classList.contains('sl-form-section')
      ? list.querySelector<HTMLElement>(':scope > .sl-form-body')!
      : list
    if (cells.classList.contains('sl-window')) virtual(cells, row)
    else {
      const target = cells.children[row]
      if (target)
        scroll.scrollTop +=
          target.getBoundingClientRect().top - scroll.getBoundingClientRect().top - scroll.clientTop
    }
  }
  input.oninput = () => select(input.valueAsNumber)
  input.onkeydown = event => {
    if (event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return
    let next: number
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowRight':
        next = active + 1
        break
      case 'ArrowUp':
      case 'ArrowLeft':
        next = active - 1
        break
      case 'PageDown':
        next = active + 5
        break
      case 'PageUp':
        next = active - 5
        break
      case 'Home':
        next = 0
        break
      case 'End':
        next = entries.length - 1
        break
      case 'Enter':
      case ' ':
        next = active
        break
      default:
        next = entries.findIndex(([marker]) => marker.toLocaleLowerCase() === event.key.toLocaleLowerCase())
        if (next < 0) return
    }
    event.preventDefault()
    event.stopPropagation()
    select(next)
  }
  function at(y: number) {
    return step ? Math.max(0, Math.min(entries.length - 1, Math.round((y - first) / step))) : 0
  }
  // A native range divides its entire height uniformly. Our markers occupy
  // a centered strip. Keep assistive range actions but handle physical input
  // on the parent so WebKit does not apply a second, unrelated touch value.
  bar.onpointerdown = event => {
    if (input.disabled || !entries.length || !event.isPrimary || event.button !== 0 || held !== undefined)
      return
    event.preventDefault()
    const start = track.firstElementChild!.getBoundingClientRect()
    const end = track.lastElementChild!.getBoundingClientRect()
    first = start.y + start.height / 2
    step = entries.length > 1 ? (end.y + end.height / 2 - first) / (entries.length - 1) : 0
    held = event.pointerId
    bar.setPointerCapture(held)
    input.focus({ preventScroll: true })
    select(at(event.clientY))
  }
  bar.onpointermove = event => {
    if (event.pointerId !== held || input.disabled) return
    const i = at(event.clientY)
    if (i !== active) select(i)
  }
  bar.onlostpointercapture =
    bar.onpointercancel =
    bar.onpointerup =
      event => {
        if (event.pointerId === held) held = undefined
      }
  return {
    scroll,
    dispose: () => observer.disconnect(),
    update({ label, entries: next }: SectionIndex, disabled: boolean) {
      for (const [marker, row] of next)
        if (!marker.trim() || !Number.isSafeInteger(row) || row < 0)
          throw new RangeError('Expected a section marker and a nonnegative row index')
      if (scroll.getAttribute('aria-label') !== label) {
        scroll.setAttribute('aria-label', label)
        input.setAttribute('aria-label', label)
      }
      const prev = entries[active]?.[0]
      const changed =
        next.length !== track.childElementCount ||
        next.some(([name], i) => name !== track.children[i].textContent)
      entries = next
      if (changed) {
        const marks = next.map(([name]) => h('span', '', h('span', '', name)))
        track.replaceChildren(...marks)
        input.max = String(Math.max(0, next.length - 1))
        bar.hidden = !next.length
        active = Math.max(
          0,
          next.findIndex(([name]) => name === prev),
        )
        held = undefined
        if (next.length && track.isConnected) density(track.clientHeight)
      }
      if (disabled) held = undefined
      if (input.disabled !== disabled) input.disabled = disabled
      select(active, false)
    },
  }
}

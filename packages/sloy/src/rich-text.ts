import { h } from './dom.js'
import type { Mark } from './editor-model.js'
import type { View } from './view.js'

export type TextRun<M> = { text: string; marks?: readonly Mark[]; on?: M; url?: string; label?: string }
export type RichText<M> = { kind: 'richText'; runs: readonly TextRun<M>[]; trailing?: View<M> }

export function richElement() {
  return h('div', 'sl-rich', h('div', 'sl-rich-flow', h('span', 'sl-rich-copy')))
}

// Reserve exactly one unbreakable inline box, as wide and tall as the end
// view. The browser does all line breaking (including bidi and web fonts).
// Only the intrinsic size of the end view is observed, never text ranges.
let sizes: ResizeObserver | undefined
function observeEnd(end: HTMLElement) {
  sizes ??= new ResizeObserver(entries => {
    for (const { target, borderBoxSize } of entries) {
      const el = target as HTMLElement
      if (!el.isConnected) {
        sizes!.unobserve(el)
        continue
      }
      const size = borderBoxSize?.[0]
      const width = size?.inlineSize ?? el.offsetWidth
      const height = size?.blockSize ?? el.offsetHeight
      if (!width || !height) continue
      const reserve = el.previousElementSibling as HTMLElement
      const w = width + 'px',
        h = height + 'px'
      if (reserve.style.width !== w) reserve.style.width = w
      if (reserve.style.height !== h) reserve.style.height = h
      if (!el.hasAttribute('data-measured')) el.setAttribute('data-measured', '')
    }
  })
  sizes.observe(end, { box: 'border-box' })
}

const allowed = new Set(['bold', 'italic', 'underline', 'strike', 'highlight'])
export function bindRichText<M>(el: HTMLElement, send: (action: M) => void) {
  const flow = el.firstElementChild as HTMLElement
  const copy = flow.firstElementChild!
  let end: HTMLElement | undefined
  let current: readonly TextRun<M>[] = []
  let disabled = false
  function element(index: number, kind: 'link' | 'button' | 'text') {
    const span = kind === 'link' ? h('a', { target: '_blank', rel: 'noopener noreferrer' }) : h('span')
    span.className = 'sl-rich-run'
    if (kind !== 'text') {
      span.setAttribute('role', kind)
      span.onclick = event => {
        if (disabled) {
          event.preventDefault()
          return
        }
        if (kind === 'button') {
          const action = current[index]?.on
          if (action != null && span.parentElement === copy) send(action)
        }
      }
      if (kind === 'button')
        span.onkeydown = event => {
          if (event.isComposing || event.defaultPrevented || (event.key !== 'Enter' && event.key !== ' '))
            return
          event.preventDefault()
          if (!event.repeat && !disabled) span.click()
        }
    }
    return span
  }
  return (view: RichText<M>, blocked = false) => {
    current = view.runs
    disabled = blocked
    for (let i = 0; i < current.length; i++) {
      const { text, marks, on, url, label } = current[i]
      const kind = on != null ? 'button' : url && /^(https?:\/\/|mailto:|tel:)/.test(url) ? 'link' : 'text'
      const old = copy.children[i] as HTMLElement | undefined
      let node: HTMLElement
      if (!old || (old.getAttribute('role') ?? 'text') !== kind) {
        node = element(i, kind)
        if (old) old.replaceWith(node)
        else copy.appendChild(node)
      } else node = old
      if (node.textContent !== text) node.textContent = text
      const styles = marks?.filter(mark => allowed.has(mark)).join(' ') ?? ''
      if (styles !== (node.dataset.marks ?? '')) {
        if (styles) node.dataset.marks = styles
        else delete node.dataset.marks
      }
      if (kind !== 'text') {
        if ((node.getAttribute('aria-label') ?? '') !== (label ?? '')) {
          if (label) node.setAttribute('aria-label', label)
          else node.removeAttribute('aria-label')
        }
        if (blocked) {
          if (node.getAttribute('aria-disabled') !== 'true') node.setAttribute('aria-disabled', 'true')
          node.removeAttribute('href')
        } else {
          node.removeAttribute('aria-disabled')
          if (kind === 'link' && node.getAttribute('href') !== url) node.setAttribute('href', url!)
        }
        if (kind === 'button' && node.tabIndex !== (blocked ? -1 : 0)) node.tabIndex = blocked ? -1 : 0
      }
    }
    while (copy.childElementCount > current.length) copy.lastElementChild!.remove()
    if (view.trailing && !end) {
      end = h('div', 'sl-rich-end')
      flow.append(h('span', { class: 'sl-rich-reserve', 'aria-hidden': 'true' }), end)
      observeEnd(end)
    } else if (!view.trailing && end) {
      sizes?.unobserve(end)
      end.previousElementSibling!.remove()
      end.remove()
      end = undefined
    }
    return end
  }
}

import { h } from './dom.js'
import { linkURL, type DocumentBlock, type EditRange, type Point } from './editor-model.js'

/** One text node for a plain paragraph. Rich text is rendered only for the
 * intervals intersected by marks. Never interpolate document HTML. */
export function renderText(el: HTMLElement, b: DocumentBlock) {
  if (!b.text) {
    el.replaceChildren(h('br'))
    return
  }
  if (!b.spans?.length) {
    el.textContent = b.text
    return
  }
  const boundaries = new Set([0, b.text.length])
  for (const span of b.spans) {
    boundaries.add(span.start)
    boundaries.add(span.end)
  }
  const sorted = [...boundaries].sort((a, b) => a - b)
  const fragment = document.createDocumentFragment()
  for (let i = 1; i < sorted.length; i++) {
    const start = sorted[i - 1],
      end = sorted[i]
    if (start === end) continue
    const styles = b.spans.filter(s => s.start <= start && s.end >= end)
    const text = b.text.slice(start, end)
    if (!styles.length) {
      fragment.append(text)
      continue
    }
    const run = h('span', { 'data-marks': styles.map(s => s.mark).join(' ') }, text)
    const link = styles.find(s => s.mark === 'link')
    const href = link && linkURL(link.url ?? '')
    fragment.append(
      href ? h('a', { href, target: '_blank', rel: 'noopener noreferrer', draggable: 'false' }, run) : run,
    )
  }
  el.replaceChildren(fragment)
}

const editable = (row: Element) => row.querySelector<HTMLElement>('[data-text]')
const elementOf = (node: Node) => (node instanceof Element ? node : node.parentElement)

export function readSelection(root: HTMLElement, positions: Map<string, number>): EditRange | undefined {
  const selection = window.getSelection()
  if (!selection?.rangeCount || !root.contains(selection.anchorNode) || !root.contains(selection.focusNode))
    return
  const range = selection.getRangeAt(0)
  function point(node: Node, offset: number, last: boolean): Point | undefined {
    if (node === root) {
      const index = Math.max(0, Math.min(root.children.length - 1, offset - (last ? 1 : 0)))
      const content = editable(root.children[index])
      return {
        index,
        offset: last || offset >= root.children.length ? (content?.textContent?.length ?? 0) : 0,
      }
    }
    const row = elementOf(node)?.closest<HTMLElement>('[data-block]')
    const id = row?.dataset.block
    if (!row || !id) return
    const index = positions.get(id)
    if (index === undefined) return
    const content = editable(row)
    if (!content || !content.contains(node))
      return { index, offset: last ? (content?.textContent?.length ?? 0) : 0 }
    if (node === content.firstChild && node.nodeType === Node.TEXT_NODE) return { index, offset }
    const prefix = document.createRange()
    prefix.selectNodeContents(content)
    prefix.setEnd(node, offset)
    return { index, offset: prefix.toString().length }
  }
  const start = point(range.startContainer, range.startOffset, false)
  const end = range.collapsed ? start : point(range.endContainer, range.endOffset, true)
  if (start && end) return { start, end }
}

function domPoint(root: HTMLElement, point: Point): [Node, number] {
  const index = Math.max(0, Math.min(point.index, root.children.length - 1))
  const row = root.children[index]
  const text = editable(row)
  if (!text) return [root, index]
  const walker = document.createTreeWalker(text, NodeFilter.SHOW_TEXT)
  let offset = Math.max(0, point.offset)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const n = node.nodeValue!.length
    if (offset <= n) return [node, offset]
    offset -= n
  }
  return [text, text.textContent ? text.childNodes.length : 0]
}

export function setSelection(root: HTMLElement, range: EditRange, focus = true) {
  if (!root.isConnected || !root.childElementCount) return
  if (focus && document.activeElement !== root) root.focus({ preventScroll: true })
  const selection = window.getSelection()
  if (!selection) return
  const next = document.createRange()
  next.setStart(...domPoint(root, range.start))
  next.setEnd(...domPoint(root, range.end))
  selection.removeAllRanges()
  selection.addRange(next)
}

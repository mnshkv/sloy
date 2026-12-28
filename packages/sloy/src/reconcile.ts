/** Keep already ordered children in place. Reordering does not recreate nodes or
 * their event handlers. Useful for scroll containers with live controls. */
export function reconcileChildren(parent: HTMLElement, wanted: readonly Node[]) {
  // Most updates are identical, an append, or a single replacement. Trim
  // the stable edges without allocating a Set or copying a live NodeList.
  let first = 0,
    end = wanted.length
  let cursor = parent.firstChild
  while (cursor && cursor === wanted[first]) {
    cursor = cursor.nextSibling
    first++
  }
  if (!cursor && first === end) return
  let after: ChildNode | null = null
  let tail = parent.lastChild
  while (first < end && tail && tail === wanted[end - 1]) {
    after = tail
    tail = tail.previousSibling
    end--
  }
  if (cursor !== after) {
    if (first === end && !first && !after) {
      parent.replaceChildren()
      return
    }
    if (cursor && cursor.nextSibling === after && end <= first + 1) {
      if (end === first) parent.removeChild(cursor)
      else parent.replaceChild(wanted[first], cursor)
      return
    }
    // Remove only nodes that left this parent. A filter must not detach
    // retained inputs, even when the browser doesn't support moveBefore.
    const keep = new Set<Node>()
    for (let i = first; i < end; i++) keep.add(wanted[i])
    let node = cursor
    while (node && node !== after) {
      const next = node.nextSibling
      if (!keep.has(node)) {
        if (cursor === node) cursor = next
        parent.removeChild(node)
      }
      node = next
    }
  }
  const movable = parent as HTMLElement & { moveBefore?: (node: Node, ref: Node | null) => void }
  for (let i = first; i < end; i++) {
    const node = wanted[i]
    if (node === cursor) {
      cursor = cursor.nextSibling
    } else if (node.parentNode === parent && typeof movable.moveBefore === 'function') {
      movable.moveBefore(node, cursor)
    } else if (node.parentNode === parent && node instanceof Element && node.matches(':focus-within')) {
      // insertBefore would blur the active control. Move the preceding
      // siblings behind it, keeping cursor at the first unplaced node.
      const anchor = node.nextSibling
      let sibling = cursor
      while (sibling && sibling !== node) {
        const next = sibling.nextSibling
        parent.insertBefore(sibling, anchor)
        sibling = next
      }
    } else if (!node.parentNode && i + 1 < end && !wanted[i + 1].parentNode && parent.isConnected) {
      const fragment = document.createDocumentFragment()
      fragment.appendChild(node)
      while (i + 1 < end && !wanted[i + 1].parentNode) fragment.appendChild(wanted[++i])
      parent.insertBefore(fragment, cursor)
    } else parent.insertBefore(node, cursor)
  }
}

export type Stamp = readonly unknown[]
export function matches(previous: Stamp | undefined, next: Stamp | undefined) {
  if (!previous || !next || previous.length !== next.length) return false
  for (let i = 0; i < next.length; i++) if (!Object.is(previous[i], next[i])) return false
  return true
}

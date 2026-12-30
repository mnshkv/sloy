export type Child = Node | string | false | null | undefined
export type Attrs = Record<string, string | number | boolean | undefined | null | ((event: any) => unknown)>
/** Strings in children are always text, including user supplied titles and names. */
export function h<T extends keyof HTMLElementTagNameMap>(
  tag: T,
  attrs: Attrs | string = '',
  ...children: Child[]
): HTMLElementTagNameMap[T] {
  const node = document.createElement(tag)
  if (typeof attrs === 'string') node.className = attrs
  else
    for (const [key, attr] of Object.entries(attrs)) {
      // ARIA states are tokens. For example, aria-pressed=false still identifies a toggle.
      const v = typeof attr === 'boolean' && /^aria-/i.test(key) ? String(attr) : attr
      if (v === false || v == null) continue
      if (key.startsWith('on') && typeof v === 'function') node.addEventListener(key.slice(2), v)
      else node.setAttribute(key, v === true ? '' : String(v))
    }
  for (const c of children) if (c !== false && c != null) node.append(c)
  return node
}

export function button(title: string, child: Child, onClick: (event: MouseEvent) => unknown, cls = '') {
  return h('button', { type: 'button', class: cls, 'aria-label': title, title, onclick: onClick }, child)
}

export function focusField(el: HTMLInputElement) {
  el.focus({ preventScroll: true })
  el.select()
}

export function keyId() {
  return (
    crypto.randomUUID?.() ??
    Array.from(crypto.getRandomValues(new Uint8Array(16)), v => v.toString(16).padStart(2, '0')).join('')
  )
}

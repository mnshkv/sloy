import { h, keyId } from './dom.js'
import { setSymbol, type SymbolContent } from './symbol.js'

export type RowLabel = {
  title: string
  subtitle?: string
  value?: string
  symbol?: SymbolContent
}
export type CheckState = 'checked' | 'unchecked' | 'mixed'

export type ListRow<M> = RowLabel &
  (
    | { kind: 'infoRow' }
    | { kind: 'actionRow'; navigation?: boolean; on: M }
    | { kind: 'switchRow'; checked: boolean; on: M }
    | { kind: 'checkRow'; state: CheckState; on: M }
  )

// A row has one activation target, even when the supporting text wraps.
// Separate ID references keep the accessible name stable as details change.
export function listRowElement(kind: ListRow<never>['kind']) {
  const id = 'sl-row-' + keyId()
  const symbol = h('span', { class: 'sl-row-symbol', 'aria-hidden': 'true', hidden: true })
  const content = h(
    'span',
    'sl-row-content',
    h(
      'span',
      'sl-row-copy',
      h('span', { id, class: 'sl-row-title' }),
      h('span', { id: id + '-detail', class: 'sl-row-detail', hidden: true }),
    ),
    h('span', { id: id + '-value', class: 'sl-row-value', hidden: true }),
  )
  if (kind === 'switchRow' || kind === 'checkRow')
    return h(
      'label',
      kind === 'switchRow' ? 'sl-list-row sl-switch' : 'sl-list-row sl-toggle sl-check-row',
      symbol,
      content,
      h('input', {
        type: 'checkbox',
        role: kind === 'switchRow' ? 'switch' : undefined,
        'aria-labelledby': id,
      }),
    )
  if (kind === 'actionRow')
    return h('button', { type: 'button', class: 'sl-list-row', 'aria-labelledby': id }, symbol, content)
  return h('div', { class: 'sl-list-row', role: 'group', 'aria-labelledby': id }, symbol, content)
}

function optional(el: HTMLElement, value?: string) {
  if (el.textContent !== (value ?? '')) el.textContent = value ?? ''
  if (el.hidden !== !value) el.hidden = !value
}

export function patchListRow<M>(el: HTMLElement, view: ListRow<M>) {
  const symbol = el.firstElementChild as HTMLElement
  const content = el.children[1]
  const title = content.firstElementChild!.firstElementChild!
  const detail = title.nextElementSibling as HTMLElement
  const value = content.lastElementChild as HTMLElement
  const control = view.kind === 'switchRow' || view.kind === 'checkRow' ? el.lastElementChild! : el
  if (title.textContent !== view.title) title.textContent = view.title
  optional(detail, view.subtitle)
  optional(value, view.value)
  setSymbol(symbol, view.symbol ?? '')
  if (symbol.hidden !== !view.symbol) symbol.hidden = !view.symbol
  const description = view.subtitle
    ? view.value
      ? detail.id + ' ' + value.id
      : detail.id
    : view.value
      ? value.id
      : null
  if (control.getAttribute('aria-describedby') !== description) {
    if (description) control.setAttribute('aria-describedby', description)
    else control.removeAttribute('aria-describedby')
  }
  if (view.kind === 'switchRow' || view.kind === 'checkRow') {
    const input = control as HTMLInputElement
    const checked = view.kind === 'switchRow' ? view.checked : view.state === 'checked'
    // Native activation clears indeterminate before the change handler.
    // Patch both properties, even when the model rejected the event.
    const mixed = view.kind === 'checkRow' && view.state === 'mixed'
    if (input.checked !== checked) input.checked = checked
    if (input.indeterminate !== mixed) input.indeterminate = mixed
  } else if (view.kind === 'actionRow') {
    el.toggleAttribute('data-sl-navigation', !!view.navigation)
  }
}

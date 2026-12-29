import { h, keyId } from './dom.js'
import { setSymbol, type IconAssets, type SymbolContent } from './symbol.js'
import type { UiEvent, View } from './view.js'

export type SectionHeaderStyle = 'nested' | 'prominent' | 'extraProminent'

/** Only extended groups need this binding. The body is never reparented:
 * its virtual window, input selection and native scroll owner must survive. */
export function bindSection<M>(el: HTMLElement, sink: (event: UiEvent<M>) => void) {
  const heading = el.firstElementChild!
  const body = el.lastElementChild as HTMLElement
  let action: readonly [string, M] | undefined
  const button = h('button', {
    type: 'button',
    onclick: () => {
      if (action && !button.disabled && button.isConnected) sink({ action: action[1] })
    },
  })
  const supertitle = h('p', 'sl-section-supertitle')
  const subtitle = h('p', 'sl-section-subtitle')
  const titles = h('div', 'sl-section-titles', supertitle, subtitle)
  const header = h('header', 'sl-section-header', titles)
  const footer = h('p', 'sl-section-footer')
  return (
    view: {
      title: string
      supertitle?: string
      subtitle?: string
      headerStyle?: SectionHeaderStyle
      headerAction?: readonly [string, M]
      footer?: string
    },
    disabled: boolean,
  ) => {
    if (heading.textContent !== view.title) heading.textContent = view.title
    action = view.headerAction
    if (action) {
      if (button.textContent !== action[0]) button.textContent = action[0]
      if (button.disabled !== disabled) button.disabled = disabled
      if (!button.parentNode) header.append(button)
    } else if (button.parentNode) button.remove()
    if (action || view.headerStyle || view.supertitle || view.subtitle) {
      const style = view.headerStyle ?? 'prominent'
      if (header.dataset.headerStyle !== style) header.dataset.headerStyle = style
      optional(supertitle, view.supertitle)
      optional(subtitle, view.subtitle)
      if (!header.parentNode) {
        titles.insertBefore(heading, subtitle)
        el.prepend(header)
      }
    } else if (header.parentNode) {
      el.prepend(heading)
      header.remove()
    }
    if (view.footer) {
      if (footer.textContent !== view.footer) footer.textContent = view.footer
      if (!footer.parentNode) el.append(footer)
    } else if (footer.parentNode) footer.remove()
    return body
  }
}

export type ControlLabel<M> = {
  label: string
  body: View<M>
  leading?: View<M>
  trailing?: View<M>
  selected?: boolean
}
export type ContentButton<M> = { kind: 'contentButton'; row?: boolean; on: M } & ControlLabel<M>
export const slots = ['leading', 'body', 'trailing'] as const

export function contentButtonElement() {
  // The visible label belongs to one real button. No transparent hit layer,
  // duplicate image names or independently tabbable adornments.
  const label = h(
    'span',
    { class: 'sl-content-label', inert: true, 'aria-hidden': 'true' },
    ...slots.map(slot => h('span', { 'data-slot': slot, hidden: true })),
  )
  return h('button', { type: 'button', class: 'sl-content-button' }, label)
}

export function patchContentButton<M>(el: HTMLElement, view: ContentButton<M>) {
  if (!view.label.trim()) throw new TypeError('A content button needs an accessible name')
  if (el.getAttribute('aria-label') !== view.label) el.setAttribute('aria-label', view.label)
  el.classList.toggle('sl-content-row', !!view.row)
  el.classList.toggle('sl-button', !view.row)
  const state = view.row ? 'aria-current' : 'aria-pressed'
  const selected =
    view.selected === undefined ? null : view.row && view.selected ? 'page' : String(view.selected)
  el.removeAttribute(view.row ? 'aria-pressed' : 'aria-current')
  if (el.getAttribute(state) !== selected) {
    if (selected === null) el.removeAttribute(state)
    else el.setAttribute(state, selected)
  }
}

export type RowLabel = {
  title: string
  subtitle?: string
  value?: string
  symbol?: SymbolContent
  /** Decorative, after the value and before the interactive control. */
  accessory?: SymbolContent
}
export type CheckState = 'checked' | 'unchecked' | 'mixed'

export type SidebarRow<M> = RowLabel & {
  kind: 'sidebarRow'
  on: M
  selected?: boolean
  indentLevel?: number
  disclosure?: readonly [label: string, expanded: boolean, on: M]
}

// Keep the navigation and expansion targets separate. A nested button would
// also select the destination when expanding a branch with a screen reader.
export function bindSidebarRow<M>(el: HTMLElement, sink: (event: UiEvent<M>) => void) {
  const main = listRowElement('actionRow') as HTMLButtonElement
  const disclosure = h('button', { type: 'button', class: 'sl-sidebar-toggle', hidden: true })
  el.append(main, disclosure)
  let current: SidebarRow<M>
  main.onclick = () => {
    if (main.isConnected && !main.disabled) sink({ action: current.on })
  }
  disclosure.onclick = () => {
    const state = current.disclosure
    if (state && disclosure.isConnected && !disclosure.disabled) sink({ toggle: [state[2], !state[1]] })
  }
  return (row: SidebarRow<M>, disabled: boolean, icons?: IconAssets) => {
    current = row
    patchListRow(main, row, icons)
    const indent = row.indentLevel === 1 ? '1' : (row.indentLevel ?? 0) >= 2 ? '2' : '0'
    if (el.dataset.indent !== indent) el.dataset.indent = indent
    if (row.selected) {
      if (!main.hasAttribute('aria-current')) main.setAttribute('aria-current', 'page')
    } else main.removeAttribute('aria-current')
    if (main.disabled !== disabled) main.disabled = disclosure.disabled = disabled
    const state = row.disclosure
    if (!state && disclosure === document.activeElement && !disabled) main.focus({ preventScroll: true })
    if (disclosure.hidden === !!state) disclosure.hidden = !state
    if (state) {
      if (disclosure.getAttribute('aria-label') !== state[0])
        disclosure.setAttribute('aria-label', state[0])
      if (disclosure.getAttribute('aria-expanded') !== String(state[1]))
        disclosure.setAttribute('aria-expanded', String(state[1]))
    }
  }
}

export function patchDisclosureLabel(button: HTMLButtonElement, label: string, detail?: string) {
  const el = button.parentElement!
  el.toggleAttribute('data-sidebar', detail !== undefined)
  if (detail === undefined) {
    if (button.firstElementChild || button.textContent !== label) button.textContent = label
    button.removeAttribute('aria-label')
    button.removeAttribute('aria-description')
    return
  }
  if (!button.firstElementChild) button.replaceChildren(h('span'), h('span'))
  if (button.firstElementChild!.textContent !== label) button.firstElementChild!.textContent = label
  optional(button.lastElementChild as HTMLElement, detail)
  if (button.getAttribute('aria-label') !== label) button.setAttribute('aria-label', label)
  if (!detail) button.removeAttribute('aria-description')
  else if (button.getAttribute('aria-description') !== detail)
    button.setAttribute('aria-description', detail)
}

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

export function patchListRow<M>(el: HTMLElement, view: ListRow<M> | SidebarRow<M>, icons?: IconAssets) {
  const symbol = el.firstElementChild as HTMLElement
  const content = el.children[1]
  const title = content.firstElementChild!.firstElementChild!
  const detail = title.nextElementSibling as HTMLElement
  const value = content.lastElementChild as HTMLElement
  const control = view.kind === 'switchRow' || view.kind === 'checkRow' ? el.lastElementChild! : el
  if (title.textContent !== view.title) title.textContent = view.title
  optional(detail, view.subtitle)
  optional(value, view.value)
  setSymbol(symbol, view.symbol ?? '', icons)
  if (symbol.hidden !== !view.symbol) symbol.hidden = !view.symbol
  const next = content.nextElementSibling
  const accessory = next !== control ? next : null
  if (view.accessory) {
    const mark = accessory ?? h('span', { class: 'sl-row-accessory', 'aria-hidden': 'true' })
    setSymbol(mark, view.accessory, icons)
    if (!accessory) content.after(mark)
  } else accessory?.remove()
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

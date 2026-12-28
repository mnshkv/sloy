import { button, h } from './dom.js'
import type { UiEvent } from './view.js'

/** A controlled search binding for a custom bar or an ordinary Sloy page.
 * Keep provisional IME text local. Enter used to accept a keyboard candidate
 * must not submit the whole query, and Escape never pops the underlying page. */
export function bindSearch(
  input: HTMLInputElement,
  actions: { change: (value: string) => void; submit?: (value: string) => void },
) {
  const controller = new AbortController()
  const { signal } = controller
  input.type = 'search'
  input.enterKeyHint = 'search'
  input.spellcheck = false
  input.autocomplete = 'off'
  input.setAttribute('autocorrect', 'off')
  let composing = false
  let last = input.value
  const send = () => {
    if (signal.aborted || input.disabled || composing || last === input.value) return
    last = input.value
    actions.change(last)
  }
  const clear = () => {
    if (signal.aborted || input.disabled) return
    composing = false
    input.value = ''
    send()
    input.focus({ preventScroll: true })
  }
  input.addEventListener(
    'input',
    event => {
      if (!(event as InputEvent).isComposing) send()
    },
    { signal },
  )
  input.addEventListener(
    'compositionstart',
    () => {
      composing = true
    },
    { signal },
  )
  input.addEventListener(
    'compositionend',
    () => {
      composing = false
      queueMicrotask(send)
    },
    { signal },
  )
  input.addEventListener(
    'keydown',
    event => {
      if (input.disabled || (event.key !== 'Enter' && event.key !== 'Escape')) return
      event.stopPropagation()
      if (event.isComposing || composing || event.keyCode === 229) return
      event.preventDefault()
      if (event.key === 'Escape') {
        if (input.value) clear()
        else input.blur()
        return
      }
      send()
      input.blur()
      actions.submit?.(last)
    },
    { signal },
  )
  return {
    clear,
    update(value: string) {
      if (input.disabled) composing = false
      if (signal.aborted || composing) return
      last = value
      if (input.value !== value) input.value = value
    },
    dispose() {
      controller.abort()
    },
  }
}

export type Search<M> = { label: string; value: string; on: M; submit?: M | null }

/** The sticky page bar and inline fields share a controlled keyboard binding.
 * A deferred compositionend can outlive the view that owned the query. */
export function pageSearch<M>(
  sink: (event: UiEvent<M>) => void,
  clearLabel: string,
  placement: 'page' | 'inline' = 'page',
) {
  const input = h('input')
  let model: Search<M> | undefined
  const binding = bindSearch(input, {
    change: value => {
      if (input.isConnected && model) sink({ input: [model.on, value] })
    },
    submit: () => {
      if (input.isConnected && !input.disabled && model?.submit != null) sink({ action: model.submit })
    },
  })
  const clear = button(clearLabel, h('span', { 'aria-hidden': 'true' }, '×'), binding.clear)
  clear.addEventListener('mousedown', event => event.preventDefault())
  const el = h(
    'div',
    { class: placement === 'page' ? 'sl-search' : 'sl-inline-search', role: 'search' },
    h(
      'div',
      'sl-search-field',
      h('span', { class: 'sl-search-icon', 'aria-hidden': 'true' }),
      input,
      clear,
    ),
  )
  el.hidden = true
  return {
    el,
    update(next?: Search<M>, disabled = false) {
      model = next
      if (el.hidden !== !next) el.hidden = !next
      if (input.disabled !== disabled) input.disabled = clear.disabled = disabled
      if (!next) return
      if (input.placeholder !== next.label) {
        input.placeholder = next.label
        input.setAttribute('aria-label', next.label)
        el.setAttribute('aria-label', next.label)
      }
      binding.update(next.value)
      if (clear.hidden !== !next.value) clear.hidden = !next.value
    },
    dispose() {
      binding.dispose()
      el.remove()
    },
  }
}

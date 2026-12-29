import { button, h } from './dom.js'
import { setSymbol, type IconAssets, type SymbolContent } from './symbol.js'
import type { UiEvent } from './view.js'

/** A controlled search binding for a custom bar or an ordinary Sloy page.
 * Keep provisional IME text local. Enter used to accept a keyboard candidate
 * must not submit the whole query, and Escape never pops the underlying page. */
export function bindSearch(
  input: HTMLInputElement,
  actions: {
    change: (value: string) => void
    submit?: (value: string) => void
    /** In-content Find retains the insertion point while stepping through matches. */
    navigate?: (previous: boolean) => void
    dismiss?: () => void
  },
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
        else if (actions.dismiss) actions.dismiss()
        else input.blur()
        return
      }
      send()
      if (actions.navigate) {
        actions.navigate(event.shiftKey)
        return
      }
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

export type Search<M> = {
  label: string
  value: string
  on: M
  submit?: M | null
  accessory?: readonly [label: string, symbol: SymbolContent, on: M]
}

/** The sticky page bar and inline fields share a controlled keyboard binding.
 * A deferred compositionend can outlive the view that owned the query. */
export function pageSearch<M>(
  sink: (event: UiEvent<M>) => void,
  clearLabel: string,
  placement: 'page' | 'inline' = 'page',
  icons?: IconAssets,
  commands?: { address?: boolean; navigate?: (previous: boolean) => void; dismiss: () => void },
) {
  const input = h('input')
  let model: Search<M> | undefined
  let accessory: HTMLButtonElement | undefined
  const binding = bindSearch(input, {
    ...commands,
    change: value => {
      updateActions()
      if (input.isConnected && model) sink({ input: [model.on, value] })
    },
    submit: () => {
      if (input.isConnected && !input.disabled && model?.submit != null) sink({ action: model.submit })
    },
  })
  if (commands?.address) {
    input.type = 'text'
    input.inputMode = 'url'
    input.enterKeyHint = 'go'
    input.setAttribute('autocapitalize', 'none')
    input.setAttribute('autocomplete', 'url')
  }
  const clear = button(
    clearLabel,
    h('span', { 'aria-hidden': 'true' }, '×'),
    binding.clear,
    'sl-search-clear',
  )
  clear.addEventListener('mousedown', event => event.preventDefault())
  const el = h(
    'div',
    {
      class: placement === 'page' ? 'sl-search' : 'sl-inline-search',
      role: commands?.address ? 'group' : 'search',
    },
    h(
      'div',
      'sl-search-field',
      h('span', { class: 'sl-search-icon', 'aria-hidden': 'true' }),
      input,
      clear,
    ),
  )
  el.hidden = true
  function updateActions() {
    if (clear.hidden !== !input.value) clear.hidden = !input.value
    if (accessory && accessory.hidden !== !!input.value) accessory.hidden = !!input.value
  }
  // Reflect provisional IME edits without forwarding them to the model.
  input.addEventListener('input', updateActions)
  return {
    el,
    update(next?: Search<M>, disabled = false) {
      model = next
      if (el.hidden !== !next) el.hidden = !next
      if (input.disabled !== disabled) input.disabled = clear.disabled = disabled
      const item = next?.accessory
      if (!item) {
        accessory?.remove()
        accessory = undefined
      } else {
        const [label, symbol] = item
        if (!label.trim()) throw new TypeError('A search accessory needs an accessible name')
        if (!accessory) {
          accessory = button(
            label,
            h('span', { 'aria-hidden': 'true' }),
            e => {
              if (
                !accessory?.isConnected ||
                e.currentTarget !== accessory ||
                input.disabled ||
                input.value ||
                !model?.accessory
              )
                return
              sink({ action: model.accessory[2] })
            },
            'sl-search-accessory',
          )
          accessory.addEventListener('mousedown', event => event.preventDefault())
          clear.after(accessory)
        }
        if (accessory.disabled !== disabled) accessory.disabled = disabled
        if (accessory.title !== label) {
          accessory.title = label
          accessory.setAttribute('aria-label', label)
        }
        setSymbol(accessory.firstElementChild!, symbol, icons)
      }
      if (!next) return
      if (input.placeholder !== next.label) {
        input.placeholder = next.label
        input.setAttribute('aria-label', next.label)
        el.setAttribute('aria-label', next.label)
      }
      binding.update(next.value)
      updateActions()
    },
    dispose() {
      model = undefined
      input.removeEventListener('input', updateActions)
      binding.dispose()
      el.remove()
    },
  }
}

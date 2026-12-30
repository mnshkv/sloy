import { button, h } from './dom.js'
import { beginComposition, endComposition, cancelComposition, composing } from './text-composition.js'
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
  // Some WebKit ports accept the attribute but don't reflect the JS property.
  input.setAttribute('enterkeyhint', 'search')
  input.spellcheck = false
  input.autocomplete = 'off'
  input.setAttribute('autocorrect', 'off')
  let last = input.value
  const send = () => {
    if (signal.aborted || input.disabled || composing(input) || last === input.value) return
    last = input.value
    actions.change(last)
  }
  const clear = () => {
    if (signal.aborted || input.disabled) return
    cancelComposition(input)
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
  input.addEventListener('compositionstart', beginComposition, { signal })
  input.addEventListener('compositionend', event => endComposition(event, send), { signal })
  input.addEventListener(
    'keydown',
    event => {
      if (input.disabled || (event.key !== 'Enter' && event.key !== 'Escape')) return
      event.stopPropagation()
      if (event.isComposing || composing(input) || event.keyCode === 229) return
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
      if (signal.aborted) return
      if (input.disabled || input.readOnly) cancelComposition(input)
      if (composing(input)) return
      last = value
      if (input.value !== value) input.value = value
    },
    dispose() {
      if (!signal.aborted) cancelComposition(input)
      controller.abort()
    },
  }
}

export type Search<M> = {
  label: string
  value: string
  on: M
  /** Request the compact search slot of a wide HIG page toolbar. */
  toolbarOnWide?: boolean
  submit?: M | null
  /** An always available command in place of the leading search glyph. */
  leadingAction?: readonly [label: string, symbol: SymbolContent, on: M]
  /** The trailing command yields its space to Clear while the query is nonempty. */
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
  let submitting: string | undefined
  let leading: HTMLButtonElement | undefined
  let accessory: HTMLButtonElement | undefined
  const binding = bindSearch(input, {
    ...commands,
    change: value => {
      updateActions()
      if (!input.isConnected || !model) return
      submitting = value
      try {
        sink({ input: [model.on, value] })
      } finally {
        submitting = undefined
      }
    },
    submit: () => {
      if (input.isConnected && !input.disabled && model?.submit != null) sink({ action: model.submit })
    },
  })
  if (commands?.address) {
    input.type = 'text'
    input.inputMode = 'url'
    input.setAttribute('enterkeyhint', 'go')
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
  const glyph = h('span', { class: 'sl-search-icon', 'aria-hidden': 'true' })
  const el = h(
    'div',
    {
      class: placement === 'page' ? 'sl-search' : 'sl-inline-search',
      role: commands?.address ? 'group' : 'search',
    },
    h('div', 'sl-search-field', glyph, input, clear),
  )
  function patchAction(key: 'leadingAction' | 'accessory', current?: HTMLButtonElement) {
    const item = model?.[key]
    if (!item) {
      current?.remove()
      return
    }
    const [label, symbol] = item
    const first = key === 'leadingAction'
    if (!label.trim()) throw new TypeError('A search accessory needs an accessible name')
    if (!current) {
      current = button(
        label,
        h('span', { 'aria-hidden': 'true' }),
        e => {
          const action = model?.[key]
          const live = first ? leading : accessory
          if (!action || !live?.isConnected || e.currentTarget !== live || input.disabled) return
          if (first || !input.value) sink({ action: action[2] })
        },
        first ? 'sl-search-leading' : 'sl-search-accessory',
      )
      current.addEventListener('mousedown', event => event.preventDefault())
      if (first) input.before(current)
      else clear.after(current)
    }
    if (current.disabled !== input.disabled) current.disabled = input.disabled
    if (current.title !== label) {
      current.title = label
      current.setAttribute('aria-label', label)
    }
    setSymbol(current.firstElementChild!, symbol, icons)
    return current
  }
  function updateActions() {
    if (clear.hidden !== !input.value) clear.hidden = !input.value
    if (accessory && accessory.hidden !== !!input.value) accessory.hidden = !!input.value
  }
  // Reflect provisional IME edits without forwarding them to the model.
  input.addEventListener('input', updateActions)
  return {
    el,
    // A query can reset a keyed results list synchronously. A later page
    // with the same text must still get a fresh input and composition.
    echoes(next: Search<M>) {
      return submitting !== undefined && submitting === next.value && model?.label === next.label
    },
    update(next: Search<M>, disabled = false) {
      model = next
      if (placement === 'page') el.toggleAttribute('data-sl-toolbar-search', !!next.toolbarOnWide)
      if (input.disabled !== disabled) input.disabled = clear.disabled = disabled
      if (next.leadingAction || leading) {
        leading = patchAction('leadingAction', leading)
        if (glyph.hidden !== !!leading) glyph.hidden = !!leading
      }
      if (next.accessory || accessory) accessory = patchAction('accessory', accessory)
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

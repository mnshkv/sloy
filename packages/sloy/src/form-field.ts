import { h, keyId } from './dom.js'

// Keep the model string unchanged. Keyboard hints do not authorize native
// validation to swallow a sheet's submit event, trim email, or parse numbers.
const purposes = {
  text: ['text', 'off'],
  name: ['text', 'name'],
  email: ['email', 'email'],
  phone: ['tel', 'tel'],
  url: ['url', 'url'],
  number: ['numeric', 'off'],
  decimal: ['decimal', 'off'],
  username: ['text', 'username'],
  password: ['text', 'current-password'],
  newPassword: ['text', 'new-password'],
  oneTimeCode: ['numeric', 'one-time-code'],
} as const
export type FieldPurpose = keyof typeof purposes
export type FieldStyle = 'outlined' | 'filled'
export type SubmitLabel = 'enter' | 'done' | 'go' | 'next' | 'previous' | 'search' | 'send'
export type TextCapitalization = 'none' | 'sentences' | 'words' | 'characters'
export type FormField<M> = {
  kind: 'formField'
  label: string
  value: string
  on: M
  submit?: M | null
  submitLabel?: SubmitLabel
  capitalization?: TextCapitalization
  autocorrect?: boolean
  /** Native editing limit in UTF-16 code units. The model string stays intact. */
  maxLength?: number
  readOnly?: boolean
  purpose?: FieldPurpose
  fieldStyle?: FieldStyle
  placeholder?: string
  /** Accessible name of the optional clear action shown while editing. */
  clearButton?: string
  hint?: string
  error?: string
  required?: boolean
  disabled?: boolean
}

export function formFieldElement() {
  const id = 'sl-field-' + keyId()
  const input = h('input', { id, class: 'sl-field', type: 'text' })
  // Text inputs match :focus-visible on direct taps too. Only suppress the
  // extra HIG ring for the duration of an actual touch or pen focus.
  const clearTouch = () => input.removeAttribute('data-sl-touch-focus')
  input.addEventListener('pointerdown', event =>
    input.toggleAttribute(
      'data-sl-touch-focus',
      event.pointerType === 'touch' || event.pointerType === 'pen',
    ),
  )
  input.addEventListener('pointercancel', clearTouch)
  input.addEventListener('blur', clearTouch)
  return h(
    'div',
    'sl-form-field',
    h('label', { for: id }, h('span'), h('span', { 'aria-hidden': 'true', hidden: true }, ' *')),
    input,
    h('span', {
      id: id + '-detail',
      class: 'sl-field-detail',
      'aria-live': 'polite',
      'aria-atomic': 'true',
    }),
  )
}

function attr(el: Element, key: string, value: string | null) {
  if (el.getAttribute(key) === value) return
  if (value == null) el.removeAttribute(key)
  else el.setAttribute(key, value)
}

// The detail stays adjacent to the native field for validation and live
// regions. The optional accessory shares its grid cell, never replaces it.
function clearAction(input: HTMLInputElement) {
  return input.nextElementSibling!.nextElementSibling as HTMLButtonElement | null
}

export function syncClear(input: HTMLInputElement) {
  // The floating label follows live edits, including a value accepted or
  // rejected by the next model. Do not synthesize a placeholder.
  input.toggleAttribute('data-sl-has-value', !!input.value)
  const action = clearAction(input)
  if (!action) return
  const hide = !input.value || input.disabled || input.readOnly
  if (action.hidden !== hide) action.hidden = hide
}

export function clearOnEscape(input: HTMLInputElement, key: KeyboardEvent) {
  const action = clearAction(input)
  if (action && !action.hidden && !key.isComposing && key.keyCode !== 229) {
    key.preventDefault()
    key.stopPropagation()
    action.click()
  }
}

export function patchFormField<M>(
  input: HTMLInputElement,
  view: FormField<M>,
  disabled: boolean | undefined,
  composing: WeakSet<HTMLInputElement | HTMLTextAreaElement>,
) {
  const label = input.previousElementSibling!
  const text = label.firstElementChild!
  const star = label.lastElementChild as HTMLElement
  const detail = input.nextElementSibling!
  const purpose = view.purpose ?? 'text'
  const [mode, autocomplete] = Object.hasOwn(purposes, purpose) ? purposes[purpose] : purposes.text
  const type = purpose === 'password' || purpose === 'newPassword' ? 'password' : 'text'
  const natural = purpose === 'name' || purpose === 'text'
  const message = view.error || view.hint || ''
  attr(input.parentElement!, 'data-sl-field-style', view.fieldStyle ?? null)
  if (text.textContent !== view.label) text.textContent = view.label
  if (star.hidden !== !view.required) star.hidden = !view.required
  const blocked = disabled || !!view.disabled
  if (input.disabled !== blocked) input.disabled = blocked
  if (input.readOnly !== !!view.readOnly) input.readOnly = !!view.readOnly
  if (input.type !== type) {
    // A reused input must never reveal an uncommitted password, even
    // when the model changes its purpose during an IME composition.
    input.value = ''
    input.type = type
  }
  attr(input, 'inputmode', mode)
  attr(input, 'autocomplete', autocomplete)
  const capitalization = view.capitalization ?? (purpose === 'name' ? 'words' : null)
  attr(input, 'autocapitalize', natural ? capitalization : 'none')
  const autocorrect = view.autocorrect == null ? null : view.autocorrect ? 'on' : 'off'
  attr(input, 'autocorrect', natural ? autocorrect : 'off')
  attr(input, 'spellcheck', natural ? null : 'false')
  attr(input, 'enterkeyhint', view.submitLabel ?? (view.submit == null ? null : 'done'))
  const max = view.maxLength
  attr(
    input,
    'maxlength',
    max != null && Number.isInteger(max) && max >= 0 && max <= 65535 ? String(max) : null,
  )
  attr(input, 'placeholder', view.placeholder || null)
  attr(input, 'aria-required', view.required ? 'true' : null)
  attr(input, 'aria-invalid', view.error ? 'true' : null)
  attr(input, 'aria-describedby', message ? detail.id : null)
  if (detail.textContent !== message) detail.textContent = message
  const name = view.clearButton?.trim()
  let action = clearAction(input)
  if (!name) {
    action?.remove()
    return
  }
  if (!action) {
    action = h(
      'button',
      {
        type: 'button',
        class: 'sl-field-clear',
        onmousedown: (event: MouseEvent) => event.preventDefault(),
        onclick: () => {
          if (
            !input.isConnected ||
            input.disabled ||
            input.readOnly ||
            composing.has(input) ||
            !input.value ||
            action !== clearAction(input)
          )
            return
          input.focus({ preventScroll: true })
          input.value = ''
          input.dispatchEvent(new Event('input', { bubbles: true }))
        },
      },
      h('span', { 'aria-hidden': 'true' }, '×'),
    )
    detail.after(action)
  }
  attr(action, 'aria-label', name)
}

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
  placeholder?: string
  hint?: string
  error?: string
  required?: boolean
  disabled?: boolean
}

export function formFieldElement() {
  const id = 'sl-field-' + keyId()
  return h(
    'div',
    'sl-form-field',
    h('label', { for: id }, h('span'), h('span', { 'aria-hidden': 'true', hidden: true }, ' *')),
    h('input', { id, class: 'sl-field', type: 'text' }),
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

export function patchFormField<M>(input: HTMLInputElement, view: FormField<M>, disabled = false) {
  const label = input.previousElementSibling!
  const text = label.firstElementChild!
  const star = label.lastElementChild as HTMLElement
  const detail = input.nextElementSibling!
  const purpose = view.purpose ?? 'text'
  const [mode, autocomplete] = Object.hasOwn(purposes, purpose) ? purposes[purpose] : purposes.text
  const type = purpose === 'password' || purpose === 'newPassword' ? 'password' : 'text'
  const natural = purpose === 'name' || purpose === 'text'
  const message = view.error || view.hint || ''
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
}

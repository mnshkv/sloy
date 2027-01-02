import { setSymbol, type IconAssets } from './symbol.js'
import { h, keyId } from './dom.js'
import { reconcileChildren } from './reconcile.js'
import {
  attr,
  text,
  variable,
  type Control,
  type FilterChip,
  type Transition,
} from './controls.js'

export type DateElement = HTMLElement & { syncDate?: () => void }
function dateParent(el: Element): Element | null {
  return el.parentNode instanceof ShadowRoot ? el.parentNode.host : el.parentElement
}
export function dateLanguage(el: Element) {
  for (let node: Element | null = el; node; node = dateParent(node)) {
    const lang = node.getAttribute('lang')
    if (lang) return lang
  }
  return el.ownerDocument.documentElement.lang || navigator.language
}
export function dateElement(tag: 'sloy-date-field' | 'sloy-calendar') {
  if (!customElements.get(tag)) {
    const attributeFilter = tag === 'sloy-calendar' ? ['lang', 'dir'] : ['lang', 'data-sl-theme']
    customElements.define(
      tag,
      class extends HTMLElement {
        syncDate?: () => void
        private changes = new MutationObserver(() => this.syncDate?.())
        connectedCallback() {
          const start = this.firstElementChild instanceof HTMLInputElement ? this.firstElementChild : this
          for (let el: Element | null = start; el; el = dateParent(el))
            this.changes.observe(el, { attributeFilter })
          this.syncDate?.()
        }
        disconnectedCallback() {
          this.changes.disconnect()
        }
      },
    )
  }
  return document.createElement(tag) as DateElement
}

function datePickerElement() {
  const field = dateElement('sloy-date-field')
  const input = h('input')
  const preview = h('span', { 'aria-hidden': 'true', dir: 'auto' })
  let format: Intl.DateTimeFormat | undefined
  let key = ''
  field.syncDate = () => {
    if (!field.isConnected) return
    const time = input.type === 'time'
    const value = input.valueAsNumber
    if (
      (!time && input.type !== 'date') ||
      !Number.isFinite(value) ||
      input.value.includes('.') ||
      field.closest('[data-sl-theme]')?.getAttribute('data-sl-theme') !== 'hig'
    )
      return text(preview, '')
    const lang = dateLanguage(input)
    const seconds = time && input.value.length > 5
    const next = [lang, input.type, seconds].join('/')
    if (!format || key !== next) {
      // valueAsNumber is UTC midnight for a date, or milliseconds
      // since midnight for a time. Do not apply the host's offset.
      try {
        format = new Intl.DateTimeFormat(lang, {
          calendar: 'gregory',
          timeZone: 'UTC',
          ...(time ? { timeStyle: seconds ? 'medium' : 'short' } : { dateStyle: 'medium' }),
        })
      } catch {
        // A malformed lang must not take the native editor down.
        return text(preview, '')
      }
      key = next
    }
    text(preview, format.format(value))
  }
  // Keep a pointer hit on the collapsed face stable through native focus,
  // picker activation and dismissal. Leave an inline editor alone.
  const clearPicker = () => input.removeAttribute('data-sl-picker-focus')
  input.addEventListener('pointerdown', event => {
    if (event.button !== 0 || input.disabled || !input.validity.valid) return
    if (preview.textContent && !field.matches(':focus-within'))
      input.setAttribute('data-sl-picker-focus', event.pointerType)
  })
  input.addEventListener('click', () => {
    if (!input.hasAttribute('data-sl-picker-focus')) return
    // A system date sheet need not set :open on the input. Keep a tap on
    // its localized face stable until keyboard editing, cancellation or blur.
    if (input.type === 'date' && input.getAttribute('data-sl-picker-focus') === 'touch') return
    // Some native time controls edit inline. Check after the browser's
    // default click action so their selected segment is visible immediately.
    requestAnimationFrame(() => {
      if (!input.matches(':is(:open)')) clearPicker()
    })
  })
  input.addEventListener('pointercancel', clearPicker)
  input.addEventListener('keydown', clearPicker)
  input.addEventListener('blur', clearPicker)
  // A native edit may not result in another frame.
  input.addEventListener('input', field.syncDate)
  field.append(input, preview)
  return h('label', 'sl-date-picker', h('span'), field)
}

export function controlElement(kind: Control<never>['kind']): HTMLElement {
  switch (kind) {
    case 'icon':
      return h('span', { class: 'sl-glyph', 'aria-hidden': 'true' })
    case 'iconButton':
      return h(
        'button',
        { class: 'sl-button sl-icon-button', type: 'button' },
        h('span', { class: 'sl-glyph', 'aria-hidden': 'true' }),
      )
    case 'radioGroup':
      return h(
        'div',
        { class: 'sl-radios', role: 'radiogroup' },
        h('span', { class: 'sl-radio-title', 'aria-hidden': 'true' }),
        h('div', 'sl-radio-options'),
      )
    case 'filterChips':
      return h('div', { class: 'sl-chips', role: 'group' })
    case 'notice':
    case 'emptyState':
      return h(
        'div',
        kind === 'notice' ? 'sl-notice' : 'sl-empty-state',
        h('span', { class: 'sl-status-symbol', 'aria-hidden': true }),
        kind === 'notice' ? h('span', { role: 'status', 'aria-atomic': 'true' }) : h('h2'),
        kind === 'emptyState' && h('p'),
        h('button', {
          type: 'button',
          class: 'sl-button',
          'data-sl-button-style': kind === 'notice' ? 'plain' : 'tinted',
        }),
      )
    case 'label':
      return h('span', 'sl-label', h('span', { 'aria-hidden': true }), h('span'))
    case 'badge':
      return h('span', 'sl-badge')
    case 'pageControl':
      return h(
        'div',
        'sl-page-control',
        h('span', { 'aria-hidden': true }),
        h('input', { type: 'range', min: 0, step: 1 }),
      )
    case 'activityIndicator':
      return h(
        'div',
        { class: 'sl-activity', role: 'progressbar' },
        h(
          'span',
          { class: 'sl-spinner', 'aria-hidden': true },
          ...Array.from({ length: 8 }, (_, index) => {
            const spoke = h('span')
            spoke.style.setProperty('--sl-spoke', String(index))
            return spoke
          }),
        ),
        h('span'),
      )
    case 'datePicker':
      return datePickerElement()
    case 'copyableText':
      return h('div', 'sl-copyable-text', h('p', { dir: 'auto' }))
    case 'code':
      return h('pre', 'sl-code', h('code'))
    case 'segmented':
      return h('div', { class: 'sl-segmented', role: 'radiogroup' })
    case 'destination':
      return h(
        'button',
        { class: 'sl-destination', type: 'button' },
        h('span', { class: 'sl-symbol', 'aria-hidden': 'true' }),
        h('span', 'sl-destination-text', h('span'), h('span')),
      )
  }
}

type Option = { value: string; title: string; el: HTMLButtonElement }
const segments = new WeakMap<HTMLElement, Option[]>()
function radioChoices(
  el: HTMLElement,
  model: Extract<Control<unknown>, { kind: 'radioGroup' }>,
  blocked: boolean,
) {
  const seen = new Set<string>()
  for (const { value } of model.options) {
    if (seen.has(value)) throw new Error('Duplicate radio value: ' + value)
    seen.add(value)
  }
  const previous = new Map(segments.get(el)?.map(item => [item.value, item.el]))
  const active =
    el.getRootNode() instanceof ShadowRoot
      ? (el.getRootNode() as ShadowRoot).activeElement
      : el.ownerDocument.activeElement
  const wasFocused = el.contains(active)
  const options = model.options.map(({ value, label, detail = '', disabled = false }) => {
    const button =
      previous.get(value) ??
      h(
        'button',
        { type: 'button', role: 'radio', value },
        h('span'),
        h('span', { id: 'sl-choice-' + keyId() }),
      )
    const description = button.lastElementChild!
    text(button.firstElementChild!, label)
    text(description, detail)
    attr(button, 'aria-label', label)
    if (detail) attr(button, 'aria-describedby', description.id)
    else if (button.hasAttribute('aria-describedby')) button.removeAttribute('aria-describedby')
    attr(button, 'aria-checked', String(value === model.value))
    if (button.disabled !== (blocked || disabled)) button.disabled = blocked || disabled
    return { value, title: label, el: button }
  })
  // Keep the selected value visible even if it has become unavailable.
  // In that case the first available option owns the group's tab stop.
  const enabled = options.filter(item => !item.el.disabled)
  const tab = enabled.find(item => item.value === model.value) ?? enabled[0]
  for (const item of options) {
    const index = item === tab ? 0 : -1
    if (item.el.tabIndex !== index) item.el.tabIndex = index
  }
  attr(el, 'aria-label', model.label)
  text(el.firstElementChild!, model.label)
  reconcileChildren(
    el.lastElementChild as HTMLElement,
    options.map(item => item.el),
  )
  segments.set(el, options)
  if (wasFocused && !enabled.some(item => item.el === active)) tab?.el.focus()
}

function choices(
  el: HTMLElement,
  model: Extract<Control<unknown>, { kind: 'segmented' }>,
  disabled: boolean,
) {
  const old = segments.get(el)
  const changed =
    !old ||
    old.length !== model.options.length ||
    model.options.some(([key, title], i) => old[i].value !== key || old[i].title !== title)
  let options = old
  let refocus = false
  if (changed) {
    const available = new Map(old?.map(option => [option.value, option.el]))
    const ids = new Set<string>()
    options = model.options.map(([value, title]) => {
      if (ids.has(value)) throw new Error('Duplicate segment value: ' + value)
      ids.add(value)
      const item = available.get(value) ?? h('button', { type: 'button', role: 'radio', value })
      text(item, title)
      return { value, title, el: item }
    })
    refocus = el.contains(document.activeElement)
    reconcileChildren(
      el,
      options.map(option => option.el),
    )
    segments.set(el, options)
    variable(el, '--sl-segments', String(Math.max(1, options.length)))
  }
  const current = options!.findIndex(option => option.value === model.value)
  attr(el, 'aria-label', model.label)
  el.toggleAttribute('data-empty', current < 0)
  variable(el, '--sl-choice', String(Math.max(current, 0)))
  for (const [i, option] of options!.entries()) {
    if (option.el.disabled !== disabled) option.el.disabled = disabled
    attr(option.el, 'aria-checked', String(i === current))
    const tab = i === Math.max(current, 0) ? 0 : -1
    if (option.el.tabIndex !== tab) option.el.tabIndex = tab
  }
  if (refocus && !el.contains(document.activeElement))
    options![Math.max(current, 0)]?.el.focus({ preventScroll: true })
}

// A chip has its own action and focus stop. Reorder by stable id, never by
// the translated label. Capture the current payload even for identical text.
export function bindChips<M>(el: HTMLElement, toggle: (on: M, checked: boolean) => void) {
  const buttons = new Map<string, HTMLButtonElement>()
  let models = new Map<string, FilterChip<M>>()
  el.onclick = event => {
    const target = event.target instanceof Element ? event.target.closest('button') : null
    const chip = target && models.get(target.value)
    if (chip && !target.disabled && !chip.disabled) toggle(chip.on, !chip.selected)
  }
  return (items: readonly FilterChip<M>[], disabled = false) => {
    const next = new Map(items.map(item => [item.id, item]))
    if (next.size !== items.length || next.has('')) throw new Error('Expected unique filter ids')
    const focused = document.activeElement
    const wanted = items.map(item => {
      let button = buttons.get(item.id)
      if (!button) {
        button = h('button', { type: 'button', value: item.id }, h('span'))
        buttons.set(item.id, button)
      }
      attr(button, 'aria-pressed', String(item.selected))
      const blocked = disabled || !!item.disabled
      if (button.disabled !== blocked) button.disabled = blocked
      text(button.firstElementChild!, item.label)
      return button
    })
    for (const key of buttons.keys()) if (!next.has(key)) buttons.delete(key)
    models = next
    reconcileChildren(el, wanted)
    if (
      focused instanceof HTMLButtonElement &&
      document.activeElement !== focused &&
      el.contains(focused) &&
      !focused.disabled
    )
      focused.focus({ preventScroll: true })
  }
}

export function bindSegments(el: HTMLElement, choose: (value: string) => void) {
  el.onclick = e => {
    const button = e.target instanceof Element && e.target.closest('button')
    if (
      button &&
      el.contains(button) &&
      !button.disabled &&
      button.getAttribute('aria-checked') === 'false'
    )
      choose(button.value)
  }
  el.onkeydown = e => {
    if (e.altKey || e.ctrlKey || e.metaKey) return
    const options = segments.get(el)?.filter(item => !item.el.disabled)
    if (!options?.length) return
    const index = options.findIndex(item => item.el === e.target)
    if (index < 0) return
    let i = index
    switch (e.key) {
      case 'ArrowLeft':
      case 'ArrowRight':
        i += (e.key === 'ArrowRight') === (getComputedStyle(el).direction !== 'rtl') ? 1 : -1
        break
      case 'ArrowDown':
        i++
        break
      case 'ArrowUp':
        i--
        break
      case 'Home':
        i = 0
        break
      case 'End':
        i = options.length - 1
        break
      default:
        return
    }
    e.preventDefault()
    const next = options[(i + options.length) % options.length]
    if (next.el.getAttribute('aria-checked') !== 'true') choose(next.value)
    // Follow the committed choice, including a rejected change or navigation.
    // Let the browser reveal it in each scroll region for keyboard users.
    if (el.isConnected && !el.closest('[inert]')) el.querySelector<HTMLElement>('[tabindex="0"]')?.focus()
  }
}

type Copyable = Extract<Control<never>, { kind: 'code' | 'copyableText' }>
const copying = new WeakMap<HTMLElement, { text: string; labels: readonly string[] }>()
function patchCopyable(el: HTMLElement, view: Copyable) {
  const source = el.firstElementChild as HTMLElement
  text(source, view.text)
  const before = copying.get(el)
  if (!view.copy) {
    if (before) {
      source.removeAttribute('tabindex')
      el.lastElementChild?.remove()
      copying.delete(el)
    }
    return
  }
  if (before?.text === view.text && view.copy.every((value, i) => value === before.labels[i])) return
  const entry = { text: view.text, labels: [...view.copy] }
  copying.set(el, entry)
  const button = before
    ? (el.lastElementChild as HTMLButtonElement)
    : h('button', { type: 'button', class: 'sl-copy', 'aria-live': 'polite' })
  if (!before) {
    if (view.kind === 'code') source.tabIndex = 0
    el.append(button)
  }
  const [label, success, selected] = entry.labels
  text(button, label)
  const current = () => button.isConnected && copying.get(el) === entry
  button.onclick = async () => {
    try {
      await navigator.clipboard.writeText(entry.text)
      if (current()) text(button, success)
    } catch {
      if (!current()) return
      // Clipboard writes can be unavailable on a non-secure origin. Leave
      // the exact source highlighted for the platform's own Copy command.
      const selection = el.ownerDocument.getSelection()
      if (!selection) return
      // In a shadow tree WebKit drops addRange() and exposes a collapsed
      // document range even when the complete text is actually highlighted.
      selection.selectAllChildren(source)
      if (selection.toString()) text(button, selected)
    }
    if (current())
      setTimeout(() => {
        if (current()) text(button, label)
      }, 1700)
  }
}

// The range covers every logical stop. Clip its track to a moving window
// of at most nine dots. One native slider keeps keyboard, AT and RTL
// behavior, even for thousands of pages. No invisible button per page.
export function syncPages(input: HTMLInputElement) {
  const el = input.parentElement!
  const dots = el.firstElementChild!
  const pages = Number(input.max) + 1
  const value = input.valueAsNumber
  const start = Math.max(0, Math.min(pages - 9, value - 4))
  variable(input, '--sl-page-start', String(start))
  attr(input, 'aria-valuetext', value + 1 + ' / ' + pages)
  const active = dots.children[value - start]
  const previous = dots.querySelector('[data-current]')
  if (previous !== active) {
    previous?.removeAttribute('data-current')
    active?.setAttribute('data-current', '')
  }
}

export function patchControl<M>(el: HTMLElement, view: Control<M>, disabled = false, icons?: IconAssets) {
  const first = el.firstElementChild!,
    last = el.lastElementChild!
  switch (view.kind) {
    case 'pageControl': {
      const input = last as HTMLInputElement
      const count = Math.min(65535, Math.max(0, Math.trunc(view.pages))) || 0
      const visible = Math.min(9, count)
      const value = Math.max(0, Math.min(Math.trunc(view.value), count - 1)) || 0
      if (el.hidden !== !count) el.hidden = !count
      if (input.disabled !== (disabled || count < 2)) input.disabled = disabled || count < 2
      attr(input, 'aria-label', view.label)
      attr(input, 'max', String(Math.max(0, count - 1)))
      if (input.valueAsNumber !== value) input.valueAsNumber = value
      attr(el, 'data-pages', String(visible))
      variable(input, '--sl-page-extra', String(count - visible))
      while (first.childElementCount > visible) first.lastElementChild!.remove()
      while (first.childElementCount < visible) first.append(h('span'))
      if (count) syncPages(input)
      break
    }
    case 'icon':
      setSymbol(el, view.symbol, icons)
      break
    case 'iconButton':
      attr(el, 'aria-label', view.label)
      attr(el, 'title', view.label)
      if (view.pressed !== undefined) attr(el, 'aria-pressed', String(view.pressed))
      else if (el.hasAttribute('aria-pressed')) el.removeAttribute('aria-pressed')
      setSymbol(first, view.symbol, icons)
      break
    case 'radioGroup':
      radioChoices(el, view, disabled)
      break
    case 'filterChips':
      attr(el, 'aria-label', view.label)
      break
    case 'emptyState':
    case 'notice':
      setSymbol(first, view.symbol, icons)
      text(el.children[1], view.kind === 'notice' ? view.text : view.title)
      if (view.kind === 'notice' && view.action && !el.children[1].id) {
        el.children[1].id = 'sl-notice-' + keyId()
        last.setAttribute('aria-describedby', el.children[1].id)
      }
      if (view.kind === 'emptyState') text(el.children[2], view.detail)
      text(last, view.action?.[0] ?? '')
      last.toggleAttribute('hidden', !view.action)
      last.toggleAttribute('disabled', disabled)
      break
    case 'label':
      setSymbol(first, view.symbol, icons)
      text(last, view.text)
      break
    case 'badge':
      text(el, view.text)
      break
    case 'activityIndicator':
      attr(el, 'aria-label', view.label)
      text(last, view.label)
      break
    case 'datePicker': {
      const field = last as DateElement
      const input = field.firstElementChild as HTMLInputElement
      text(first, view.label)
      attr(input, 'aria-label', view.label)
      if (input.type !== view.mode) input.type = view.mode
      if (input.min !== (view.min ?? '')) input.min = view.min ?? ''
      if (input.max !== (view.max ?? '')) input.max = view.max ?? ''
      if (input.value !== view.value) input.value = view.value
      field.syncDate?.()
      break
    }
    case 'copyableText':
    case 'code':
      patchCopyable(el, view)
      if (view.copy) el.lastElementChild!.toggleAttribute('disabled', disabled)
      break
    case 'destination':
      if (view.selected) attr(el, 'aria-current', 'page')
      else if (el.hasAttribute('aria-current')) el.removeAttribute('aria-current')
      attr(el, 'aria-label', view.title)
      setSymbol(first, view.symbol, icons)
      text(last.firstElementChild!, view.title)
      text(last.lastElementChild!, view.detail)
      if (view.detail) attr(el, 'aria-description', view.detail)
      else if (el.hasAttribute('aria-description')) el.removeAttribute('aria-description')
      break
    case 'segmented':
      choices(el, view, disabled)
      break
  }
}

const playing = new Map<HTMLElement, Animation>()
export function cancelReveals(root?: HTMLElement) {
  if (!playing.size) return
  for (const [el, animation] of playing) {
    if (!el.isConnected || root?.contains(el)) {
      animation.cancel()
      playing.delete(el)
    }
  }
}
/** Never animate layout properties or the page/toolbar itself. An interrupted
 * transition starts at its current presentation instead of jumping back. */
export function reveal(el: HTMLElement, effect: Transition) {
  const previous = playing.get(el)
  const reduce = matchMedia('(prefers-reduced-motion: reduce)')
  if (reduce.matches || !el.isConnected || !el.animate || el.closest('[inert]')) {
    previous?.cancel()
    return
  }
  let transform = effect === 'slide' ? 'translateY(10px)' : effect === 'scale' ? 'scale(.965)' : 'none'
  let opacity = '0'
  if (previous?.playState === 'running') {
    const current = getComputedStyle(el)
    transform = current.transform
    opacity = current.opacity
  }
  previous?.cancel()
  const animation = el.animate(
    [
      { opacity, transform },
      { opacity: '1', transform: 'none' },
    ],
    {
      duration: effect === 'fade' ? 160 : 240,
      easing: 'cubic-bezier(.2,.78,.25,1)',
    },
  )
  playing.set(el, animation)
  const cancel = () => animation.cancel()
  const clear = () => {
    reduce.removeEventListener('change', cancel)
    if (playing.get(el) === animation) playing.delete(el)
  }
  reduce.addEventListener('change', cancel)
  void animation.finished.then(clear, clear)
}

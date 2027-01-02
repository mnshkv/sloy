import { setSymbol, type IconAssets, type SymbolContent } from './symbol.js'
import { h } from './dom.js'

export type Transition = 'fade' | 'slide' | 'scale'
export type FilterChip<M> = { id: string; label: string; selected: boolean; on: M; disabled?: boolean }
export type RadioOption = { value: string; label: string; detail?: string; disabled?: boolean }
type StatusAction<M> = readonly [label: string, on: M]
export type ValueControl<M> =
  | { kind: 'labeled'; label: string; value: string }
  | { kind: 'progress'; label: string; value: number; total: number }
  | ({
      label: string
      value: number
      min: number
      max: number
      step?: number
      on: M
    } & (
      | { kind: 'stepper' }
      | { kind: 'slider'; symbols?: readonly [SymbolContent, SymbolContent]; ticks?: boolean }
    ))
export type Control<M> =
  | { kind: 'icon'; symbol: SymbolContent }
  | { kind: 'iconButton'; label: string; symbol: SymbolContent; pressed?: boolean; on: M }
  | { kind: 'radioGroup'; label: string; value: string; options: readonly RadioOption[]; on: M }
  | { kind: 'filterChips'; label: string; items: readonly FilterChip<M>[] }
  | { kind: 'notice'; text: string; symbol: SymbolContent; action?: StatusAction<M> }
  | { kind: 'emptyState'; title: string; detail: string; symbol: SymbolContent; action?: StatusAction<M> }
  | { kind: 'label'; text: string; symbol: SymbolContent }
  | { kind: 'badge'; text: string }
  | { kind: 'activityIndicator'; label: string }
  | { kind: 'pageControl'; label: string; value: number; pages: number; on: M }
  | {
      kind: 'datePicker'
      label: string
      value: string
      mode: 'date' | 'time' | 'datetime-local'
      min?: string
      max?: string
      on: M
    }
  | {
      kind: 'segmented'
      label: string
      value: string
      options: readonly (readonly [string, string])[]
      on: M
    }
  | { kind: 'copyableText'; text: string; copy: readonly [string, string, string] }
  | { kind: 'code'; text: string; copy?: readonly [string, string, string] }
  | { kind: 'destination'; selected?: boolean; title: string; detail: string; symbol: SymbolContent; on: M }

export function text(el: Element, value: string) {
  if (el.textContent !== value) el.textContent = value
}
export function attr(el: Element, name: string, value: string) {
  if (el.getAttribute(name) !== value) el.setAttribute(name, value)
}
export function variable(el: HTMLElement, name: string, value: string) {
  if (el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value)
}

// WebKit can drop :active on a stationary range before the finger lifts.
// Track the press only. The native control still owns capture and input.
function pressSlider(event: PointerEvent) {
  const input = event.currentTarget as HTMLInputElement
  const theme = () => input.closest<HTMLElement>('[data-sl-theme]')?.dataset.slTheme
  const initial = theme()
  if (initial !== 'material3' && initial !== 'hig') return
  const available = () =>
    input.isConnected &&
    input.matches(':enabled') &&
    !input.closest('[hidden], [inert]') &&
    theme() === initial
  if (!event.isPrimary || event.button !== 0 || input.hasAttribute('data-sl-pressed') || !available())
    return
  input.setAttribute('data-sl-pressed', '')
  const controller = new AbortController()
  const { signal } = controller
  const release = () => {
    controller.abort()
    watch.disconnect()
    input.removeAttribute('data-sl-pressed')
  }
  const end = (e: PointerEvent) => {
    if (e.pointerId === event.pointerId) release()
  }
  const watch = new MutationObserver(records => {
    if (!available() || records.some(r => r.target === input && r.attributeName === 'disabled')) release()
  })
  // A virtual row can unmount without a final pointer or focus event.
  for (let node: Node | null = input; node; node = node instanceof ShadowRoot ? node.host : node.parentNode)
    watch.observe(node, {
      childList: true,
      attributeFilter: ['disabled', 'hidden', 'inert', 'data-sl-theme'],
    })
  window.addEventListener('pointerup', end, { capture: true, signal })
  window.addEventListener('pointercancel', end, { capture: true, signal })
  input.addEventListener('lostpointercapture', end, { signal })
  // A mouse press in mobile WebKit blurs an already focused range as
  // part of activation. A subsequent blur or a focus transfer ends it.
  let activating = input.matches(':focus') && event.pointerType === 'mouse'
  if (activating) requestAnimationFrame(() => (activating = false))
  input.addEventListener(
    'blur',
    e => {
      if (!activating || e.relatedTarget || input.hasPointerCapture(event.pointerId)) release()
      activating = false
    },
    { signal },
  )
  window.addEventListener('blur', release, { signal })
  window.addEventListener('pagehide', release, { signal })
}

/** Also runs for native edits whose Rust handler can skip the whole frame. */
export function syncSlider(input: HTMLInputElement) {
  const min = Number(input.min),
    span = Number(input.max) - min
  const slider = input.parentElement!
  const output = slider.children[1]
  // Share the native position between the track and its optional pressed
  // label. The original aria-hidden value is still the only text node.
  variable(slider, '--sl-slider-value', String(span > 0 ? (input.valueAsNumber - min) / span : 0))
  if (output.textContent !== input.value) {
    output.textContent = input.value
    output.setAttribute('data-sl-value', input.value)
  }
}

function sliderDecoration(
  input: HTMLInputElement,
  steps: number,
  symbols?: readonly [SymbolContent, SymbolContent],
  icons?: IconAssets,
) {
  // Keep the input in place during a drag. The two optional endpoints
  // come before it in the DOM and the logical max follows it on screen.
  const parts = input.parentElement!.children
  if (symbols) {
    if (parts.length === 3)
      for (let i = 0; i < 2; i++)
        input.before(h('span', { class: 'sl-slider-symbol', 'aria-hidden': true }))
    setSymbol(parts[2], symbols[0], icons)
    setSymbol(parts[3], symbols[1], icons)
  } else if (parts.length > 3) {
    parts[3].remove()
    parts[2].remove()
  }
  // The five-stop kit track insets the 4px dots by 16px. Distribute
  // their centres over the reachable range, without a node per stop.
  if (steps > 0 && steps <= 20 && Number.isInteger(steps)) {
    if (input.dataset.slSteps === String(steps)) return
    input.dataset.slSteps = String(steps)
    input.style.setProperty(
      '--sl-slider-ticks',
      Array.from(
        { length: steps + 1 },
        (_, i) =>
          `radial-gradient(circle at calc(18px + (100% - 36px) * ${i / steps}) calc(50% + 9px), var(--sl-tick-ink) 1.5px, transparent 2.25px)`,
      ).join(','),
    )
  } else if (input.hasAttribute('data-sl-steps')) {
    delete input.dataset.slSteps
    input.style.removeProperty('--sl-slider-ticks')
  }
}

export function valueElement(kind: ValueControl<never>['kind']): HTMLElement {
  switch (kind) {
    case 'labeled':
      return h('div', 'sl-labeled', h('span'), h('span'))
    case 'progress':
      return h(
        'div',
        { class: 'sl-progress', role: 'progressbar', 'aria-valuemin': 0 },
        h('div', 'sl-labeled', h('span'), h('span')),
        h('div', 'sl-track', h('div', 'sl-fill')),
      )
    case 'stepper':
      return h(
        'div',
        { class: 'sl-stepper', role: 'group' },
        h('span'),
        h('output'),
        h(
          'div',
          'sl-stepper-controls',
          h('button', { type: 'button' }, '−'),
          h('button', { type: 'button' }, '+'),
        ),
      )
    case 'slider':
      return h(
        'label',
        'sl-slider',
        h('span'),
        h('span', { 'aria-hidden': 'true' }),
        h('input', { type: 'range', onpointerdown: pressSlider }),
      )
  }
}

export function patchValue<M>(
  el: HTMLElement,
  view: ValueControl<M>,
  disabled = false,
  icons?: IconAssets,
) {
  const first = el.firstElementChild!,
    last = el.lastElementChild!
  switch (view.kind) {
    case 'labeled':
      text(first, view.label)
      text(last, view.value)
      break
    case 'progress': {
      const total = Math.max(0, view.total)
      const value = Math.min(total, Math.max(0, view.value))
      attr(el, 'aria-label', view.label)
      text(first.firstElementChild!, view.label)
      text(first.lastElementChild!, total ? Math.round((value / total) * 100) + '%' : '')
      if (total) {
        attr(el, 'aria-valuenow', String(value))
        attr(el, 'aria-valuemax', String(total))
        variable(el, '--sl-fraction', String(value / total))
      } else if (el.hasAttribute('aria-valuenow')) {
        el.removeAttribute('aria-valuenow')
        el.removeAttribute('aria-valuemax')
        el.style.removeProperty('--sl-fraction')
      }
      break
    }
    case 'slider':
    case 'stepper': {
      const min = Math.ceil(view.min)
      const amount = view.step ?? 1
      const step = Number.isInteger(amount) && amount > 0 && amount <= 0xffffffff ? amount : 1
      // Keep the range track and the +/- buttons on the same lattice, even
      // when the upper bound is not itself reachable from the lower bound.
      const max = min + Math.max(0, Math.floor((view.max - min) / step)) * step
      const n = Math.min(max, min + Math.max(0, Math.round((view.value - min) / step)) * step)
      text(first, view.label)
      if (view.kind === 'slider') {
        const input = last as HTMLInputElement
        attr(input, 'aria-label', view.label)
        attr(input, 'min', String(min))
        attr(input, 'max', String(max))
        attr(input, 'step', String(step))
        if (input.disabled !== (disabled || min === max)) input.disabled = disabled || min === max
        if (input.value !== String(n)) input.value = String(n)
        sliderDecoration(input, view.ticks ? (max - min) / step : 0, view.symbols, icons)
        syncSlider(input)
      } else {
        attr(el, 'aria-label', view.label)
        text(first.nextElementSibling!, String(n))
        const minus = last.firstElementChild as HTMLButtonElement,
          plus = last.lastElementChild as HTMLButtonElement
        attr(minus, 'aria-label', view.label + ' −' + step)
        attr(plus, 'aria-label', view.label + ' +' + step)
        const atStart = disabled || n <= min,
          atEnd = disabled || n >= max
        if (minus.disabled !== atStart) minus.disabled = atStart
        if (plus.disabled !== atEnd) plus.disabled = atEnd
        attr(minus, 'value', String(Math.max(min, n - step)))
        attr(plus, 'value', String(Math.min(max, n + step)))
      }
      break
    }
  }
}

// A date control can be patched before it joins the document, or moved
// under a different language without a frame from Rust. Observe its own
// ancestor chain only while connected, including a containing shadow host.

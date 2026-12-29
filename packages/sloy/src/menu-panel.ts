import { h } from './dom.js'
import { visibleTrigger } from './back.js'
import { activeScope } from './shortcuts.js'
import type { UiEvent, View } from './view.js'

export type MenuPanel<M> = {
  alignment?: 'leading' | 'trailing'
  preview?: View<M>
  accessory?: View<M>
}

export type PanelMount<M> = (
  target: HTMLElement,
  send: (event: UiEvent<M>) => void,
) => { update(view: View<M>): void; dispose(): void }

// Snapshot the logical position, not a fixed-height pixel coordinate. Virtual
// rows can be recycled or reordered while the native dialog owns focus.
function returnTarget(row: HTMLElement, trigger: HTMLElement) {
  const previous = document.activeElement
  const original = previous instanceof HTMLElement && row.contains(previous) ? previous : trigger
  const slot = row.closest<HTMLElement>('.sl-window-row') ?? row
  const container = slot.parentElement
  const ordinal = Number(slot.getAttribute('aria-posinset')) || 0
  const index = container ? Array.prototype.indexOf.call(container.children, slot) : -1
  const next = ordinal
    ? container?.querySelector(':scope > [aria-posinset="' + (ordinal + 1) + '"]')
    : slot.nextElementSibling
  // Prefer the original next record when an insertion and a deletion
  // arrive in the same update. A recycled wrapper is not that record.
  const neighbor = next?.matches('.sl-actions') ? next : next?.querySelector('.sl-actions')
  const enabled = (el: HTMLElement) =>
    activeScope(el) && !el.matches(':disabled') && !!el.getClientRects().length
  return () => {
    const focus = document.activeElement
    // An action can intentionally open a sheet or focus a different field.
    if (focus && focus !== previous && focus !== document.body && !row.contains(focus)) return
    if (row.isConnected && !activeScope(row)) return
    if (enabled(original)) return original.focus({ preventScroll: true })
    if (enabled(trigger)) return trigger.focus({ preventScroll: true })
    if (!container?.isConnected || !activeScope(container)) return
    const candidates = Array.from(container.children)
    const successor = neighbor?.isConnected ? candidates.findIndex(el => el.contains(neighbor)) : -1
    const goal = successor >= 0 ? Number(candidates[successor].getAttribute('aria-posinset')) : ordinal
    const order = (el: Element, i: number) =>
      goal ? Number(el.getAttribute('aria-posinset')) - goal : i - (successor >= 0 ? successor : index)
    const nearest = candidates
      .map((el, i) => ({ el, delta: order(el, i) }))
      .sort((a, b) => Math.abs(a.delta) - Math.abs(b.delta) || b.delta - a.delta)
    const controls = 'button:enabled, a[href], [tabindex]:not([tabindex="-1"])'
    for (const { el } of nearest) {
      const same = original === trigger ? el.querySelector<HTMLElement>('.sl-action-more') : undefined
      const target =
        same && enabled(same)
          ? same
          : el instanceof HTMLElement && el.matches(controls) && enabled(el)
            ? el
            : Array.from(el.querySelectorAll<HTMLElement>(controls)).find(enabled)
      if (target) {
        target.focus({ preventScroll: true })
        return
      }
    }
  }
}

/** Only the currently presented panel owns two optional child hosts. The
 * preview never sends model events, including from a synthetic activation. */
export function mountMenuPanel<M>(
  row: HTMLElement,
  trigger: HTMLButtonElement,
  initial: MenuPanel<M>,
  mount: PanelMount<M>,
  send: (event: UiEvent<M>) => void,
  dismiss: () => void,
) {
  const el = h('div', 'sl-menu-panel')
  const preview = h('div', { class: 'sl-menu-preview', 'aria-hidden': 'true' })
  preview.inert = true
  const accessory = h('div', 'sl-menu-accessory')
  el.append(preview, accessory)
  const restore = returnTarget(row, trigger)
  let before: ReturnType<PanelMount<M>> | undefined
  let strip: ReturnType<PanelMount<M>> | undefined
  let disposed = false
  const invoke = (event: UiEvent<M>) => {
    if (disposed || trigger.disabled || !visibleTrigger(row) || !activeScope(accessory)) return
    if ('action' in event) dismiss()
    send(event)
  }
  const update = (panel: MenuPanel<M>) => {
    if (disposed) return
    const alignment = panel.preview ? panel.alignment : undefined
    if (alignment !== el.dataset.alignment) {
      if (alignment) el.dataset.alignment = alignment
      else delete el.dataset.alignment
    }
    preview.hidden = !panel.preview
    if (panel.preview) (before ??= mount(preview, () => {})).update(panel.preview)
    else {
      before?.dispose()
      before = undefined
    }
    // Respect the root's existing width/frame modifier, without measuring
    // unconstrained content in the modal or copying a fixed screen width.
    const width = alignment && (preview.firstElementChild as HTMLElement | null)?.style.width
    const fixed = width?.endsWith('px') ? width : undefined
    if (el.dataset.previewWidth !== fixed) {
      if (fixed) el.dataset.previewWidth = fixed
      else delete el.dataset.previewWidth
    }
    accessory.hidden = !panel.accessory
    if (panel.accessory) (strip ??= mount(accessory, invoke)).update(panel.accessory)
    else {
      strip?.dispose()
      strip = undefined
    }
  }
  const dispose = () => {
    if (disposed) return
    disposed = true
    before?.dispose()
    strip?.dispose()
    row.removeAttribute('data-menu-open')
    queueMicrotask(restore)
  }
  try {
    update(initial)
    row.setAttribute('data-menu-open', '')
  } catch (error) {
    dispose()
    throw error
  }
  return { el, update, dispose }
}

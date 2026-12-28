import { h } from './dom.js'
import { surface } from './surfaces.js'
import type { UiEvent } from './view.js'

export type Alert<M> = {
  id: string
  title: string
  message: string
  dismiss: M
  dismissLabel?: string
  action?: { label: string; on: M; destructive?: boolean }
}
let serial = 0

/** Keep the alert live through ordinary model updates. A different ID
 * creates a new prompt. Programmatic replacement is not a user action. */
export function alertHost<M>(
  initial: Alert<M>,
  sink: (e: UiEvent<M>) => void,
  root: HTMLElement,
  signal?: AbortSignal,
) {
  let model = initial
  let disposing = true
  const dialog = surface(initial.title, 'sl-confirm sl-alert', () => {
    if (!disposing && !signal?.aborted) sink({ action: model.dismiss })
  })
  const { el } = dialog
  const heading = h('h2')
  const message = h('p', { id: 'sl-alert-description-' + ++serial })
  el.setAttribute('role', 'alertdialog')
  el.setAttribute('aria-describedby', message.id)
  const cancel = h('button', { type: 'button', onclick: () => sink({ action: model.dismiss }) })
  const confirm = h('button', {
    type: 'button',
    onclick: () => {
      if (model.action) sink({ action: model.action.on })
    },
  })
  el.append(heading, message, h('div', 'sl-confirm-actions', cancel, confirm))
  const update = (next: Alert<M>) => {
    model = next
    if (heading.textContent !== next.title) {
      heading.textContent = next.title
      el.setAttribute('aria-label', next.title)
    }
    if (message.textContent !== next.message) message.textContent = next.message
    message.hidden = !next.message
    const label = next.dismissLabel ?? (next.action ? 'Отмена' : 'OK')
    if (cancel.textContent !== label) cancel.textContent = label
    if (confirm.textContent !== (next.action?.label ?? '')) confirm.textContent = next.action?.label ?? ''
    cancel.classList.toggle('sl-cancel', !!next.action)
    confirm.classList.toggle('sl-danger', !!next.action?.destructive)
    confirm.hidden = !next.action
    if (el.open && !el.contains(document.activeElement)) cancel.focus()
  }
  update(initial)
  dialog.show(root)
  disposing = false
  cancel.focus({ preventScroll: true })
  return {
    id: initial.id,
    el,
    update,
    dispose() {
      disposing = true
      dialog.close()
    },
  }
}

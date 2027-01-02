import { h } from './dom.js'
import { surface } from './surfaces.js'
import type { UiEvent } from './view.js'
import { createView } from './view-full.js'
import type { FormField } from './form-field.js'
import { bindPopover } from './popover.js'
import type { WindowSide } from './viewport.js'

export type AlertAction<M> = {
  label: string
  on: M
  destructive?: boolean
  disabled?: boolean
}

export type Alert<M> = {
  id: string
  title: string
  message: string
  dismiss: M
  dismissLabel?: string
  presentationSide?: WindowSide
  actionAnchor?: string
  action?: AlertAction<M>
  actions?: AlertAction<M>[]
  fields?: Omit<FormField<M>, 'kind'>[]
}
let serial = 0

function actionButton<M>(read: () => AlertAction<M> | undefined, sink: (e: UiEvent<M>) => void) {
  const el = h('button', {
    type: 'button',
    onclick: () => {
      const action = read()
      if (el.isConnected && action && !action.disabled) sink({ action: action.on })
    },
  })
  return {
    el,
    update() {
      const action = read()
      if (el.textContent !== (action?.label ?? '')) el.textContent = action?.label ?? ''
      if (el.disabled !== !!action?.disabled) el.disabled = !!action?.disabled
      el.classList.toggle('sl-danger', !!action?.destructive)
      if (el.hidden !== !action) el.hidden = !action
    },
  }
}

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
  let anchor: ReturnType<typeof bindPopover> | undefined
  const dialog = surface(initial.title, 'sl-confirm sl-alert', () => {
    anchor?.dispose()
    anchor = undefined
    if (!disposing && !signal?.aborted) sink({ action: model.dismiss })
  })
  const { el } = dialog
  const heading = h('h2')
  const message = h('p', { id: 'sl-alert-description-' + ++serial })
  el.setAttribute('role', 'alertdialog')
  el.setAttribute('aria-describedby', message.id)
  const cancel = h('button', { type: 'button', onclick: () => sink({ action: model.dismiss }) })
  const confirm = actionButton(() => model.action, sink)
  const actions = h('div', 'sl-confirm-actions', cancel, confirm.el)
  const extra: ReturnType<typeof actionButton<M>>[] = []
  let fields: ReturnType<typeof createView<M>> | undefined
  let group: HTMLElement | undefined
  el.append(heading, message, actions)
  const update = (next: Alert<M>) => {
    model = next
    const side = next.presentationSide ?? root.dataset.presentationSide
    if (el.dataset.presentationSide !== side) {
      if (side) el.dataset.presentationSide = side
      else delete el.dataset.presentationSide
    }
    if (heading.textContent !== next.title) {
      heading.textContent = next.title
      el.setAttribute('aria-label', next.title)
    }
    if (message.textContent !== next.message) message.textContent = next.message
    message.hidden = !next.message
    if (next.fields?.length) {
      if (!group) {
        group = h('div', 'sl-alert-fields')
        actions.before(group)
        fields = createView<M>(group, event => {
          if (el.open && !disposing && !signal?.aborted) sink(event)
        })
      }
      fields!.update({
        kind: 'column',
        children: next.fields.map(field => ({
          ...field,
          kind: 'formField',
          placeholder: field.placeholder || field.label,
        })),
      })
    } else if (group) {
      fields?.dispose()
      fields = undefined
      group.remove()
      group = undefined
    }
    const count = next.actions?.length ?? 0
    if (next.actionAnchor && count && !next.action && !group) {
      anchor ??= bindPopover(el, root, undefined, 'actions')
      anchor.update({ anchor: next.actionAnchor })
    } else if (anchor) {
      anchor.dispose()
      anchor = undefined
    }
    const choices = !!next.action || count > 0
    const label = next.dismissLabel ?? (choices ? 'Отмена' : 'OK')
    if (cancel.textContent !== label) cancel.textContent = label
    cancel.classList.toggle('sl-cancel', choices)
    confirm.update()
    // Preserve the tab order of the two-button prompt. A stack starts
    // with the primary action (if any) and always ends with dismissal.
    if (count && !extra.length) actions.append(cancel)
    while (extra.length > count) extra.pop()!.el.remove()
    if (!count && actions.firstElementChild !== cancel) actions.prepend(cancel)
    actions.toggleAttribute('data-stacked', count > 0)
    for (let i = 0; i < count; i++) {
      if (!extra[i] || extra[i].el.textContent !== next.actions![i].label) {
        const action = actionButton(() => model.actions?.[i], sink)
        action.el.classList.add('sl-alternative')
        if (extra[i]) extra[i].el.replaceWith(action.el)
        else cancel.before(action.el)
        extra[i] = action
      }
      extra[i].update()
    }
    if (
      el.open &&
      (!el.contains(document.activeElement) || document.activeElement?.matches(':disabled,[hidden]'))
    )
      cancel.focus({ preventScroll: true })
  }
  update(initial)
  const focus = group?.querySelector<HTMLInputElement>('input:enabled:not([readonly])') ?? cancel
  focus.autofocus = true
  dialog.show(root)
  anchor?.place()
  disposing = false
  focus.focus({ preventScroll: true })
  return {
    id: initial.id,
    el,
    update,
    dispose() {
      disposing = true
      fields?.dispose()
      dialog.close()
    },
  }
}

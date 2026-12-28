import { button, h, type Child } from './dom.js'
import { sheetGesture } from './sheet-gesture.js'
export type DismissReason = 'button' | 'escape' | 'backdrop' | 'swipe'
export type DismissGuard = (reason: DismissReason, signal: AbortSignal) => boolean | Promise<boolean>
export type Surface = {
  el: HTMLDialogElement
  /** The application has completed the work and can close unconditionally. */
  close: () => void
  /** The user asked to close. Respect the guard, just like Escape. */
  dismiss: () => void
}
// WebKit can give the first command a keyboard ring after a touch opened
// a dialog. Focus the dialog itself on touch, unless a field requests focus.
function focusContainer(el: HTMLDialogElement) {
  if (
    matchMedia('(pointer: coarse)').matches &&
    !document.activeElement?.matches(':focus-visible') &&
    !el.querySelector('[autofocus]')
  )
    el.autofocus = true
}
// A menu only needs the native dialog lifecycle. Sheets can add a drag
// gesture and an asynchronous dismissal policy without pulling either
// dependency into applications that only open toolbar overflow menus.
type DialogBehavior = {
  mayDismiss: (reason: DismissReason) => boolean
  dispose: () => void
}
function dialog(
  title: string,
  cls: string,
  onClose?: () => void,
  setup?: (el: HTMLDialogElement, close: () => void, swipe: () => boolean) => DialogBehavior,
): Surface {
  const el = h('dialog', { class: 'sl-surface ' + cls, 'aria-label': title })
  document.body.append(el)
  let closed = false
  const close = () => {
    if (closed) return
    closed = true
    behavior?.dispose()
    if (el.open) el.close()
    el.remove()
    onClose?.()
  }
  const mayDismiss = (reason: DismissReason): boolean =>
    !closed &&
    el.open &&
    !el.querySelector(':scope > form[aria-busy="true"]') &&
    (behavior?.mayDismiss(reason) ?? true)
  const behavior = setup?.(el, close, () => mayDismiss('swipe'))
  el.addEventListener('cancel', event => {
    event.preventDefault()
    if (mayDismiss('escape')) close()
  })
  el.addEventListener('close', close)
  el.addEventListener('click', e => {
    if (e.target !== el) return
    const r = el.getBoundingClientRect()
    if (
      (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) &&
      mayDismiss('backdrop')
    )
      close()
  })
  return {
    el,
    close,
    dismiss: () => {
      if (mayDismiss('button')) close()
    },
  }
}

export function surface(
  title: string,
  cls = '',
  onClose?: () => void,
  beforeDismiss?: DismissGuard,
): Surface {
  return dialog(title, cls, onClose, (el, close, swipe) => {
    const owner = new AbortController()
    let asking = false
    const failed = (error: unknown) => {
      if (!owner.signal.aborted) toast(error instanceof Error ? error.message : 'Не удалось закрыть окно')
    }
    const mayDismiss = (reason: DismissReason) => {
      if (asking) return false
      let answer: boolean | Promise<boolean>
      try {
        answer = beforeDismiss?.(reason, owner.signal) ?? true
      } catch (error) {
        failed(error)
        return false
      }
      if (typeof answer === 'boolean') return answer
      // Return the sheet to rest while a separate confirmation is on top.
      // A single accepted attempt invokes the owner's cancellation exactly once.
      asking = true
      void answer
        .then(allowed => {
          if (allowed) close()
        }, failed)
        .finally(() => {
          asking = false
        })
      return false
    }
    const detach = el.classList.contains('sl-sheet') ? sheetGesture(el, swipe, close) : undefined
    return {
      mayDismiss,
      dispose() {
        owner.abort()
        detach?.()
      },
    }
  })
}

export type SheetOptions = {
  label?: string
  cancel?: string
  /** A single confirmation that dismisses a sheet whose changes are already applied. */
  done?: string
  danger?: boolean
  cls?: string
  onClose?: () => void
  beforeDismiss?: DismissGuard
}
/** Shared form structure for imperative dialogs and state-driven Rust sheets.
 * The owner attaches the submit handler before showing the dialog. */
export function sheetForm(title: string, content: Child[], options: SheetOptions = {}) {
  const dialog = surface(title, 'sl-sheet ' + (options.cls || ''), options.onClose, options.beforeDismiss)
  const error = h('div', { class: 'sl-error', role: 'alert' })
  const submit = options.label || 'Готово'
  const ok = h(
    'button',
    {
      type: 'submit',
      class: 'sl-accept' + (options.danger ? ' sl-danger' : ''),
      'aria-label': submit,
      title: submit,
    },
    submit,
  )
  // Keep destructive labels explicit. Standard cancel/confirm can move to the
  // trailing edge of a compact vertical layout without duplicating controls.
  if (options.label && !options.danger) dialog.el.classList.add('sl-sheet-adaptive')
  const done = !options.label && options.done
  const dismissLabel = done || options.cancel || 'Отмена'
  const cancel = button(dismissLabel, dismissLabel, dialog.dismiss, done ? 'sl-done' : 'sl-cancel')
  if (!options.label) dialog.el.classList.add('sl-sheet-single')
  const heading = h('h2', '', title)
  const form = h(
    'form',
    { method: 'dialog' },
    h(
      'header',
      'sl-sheet-head',
      h('i', { class: 'sl-grabber', 'aria-hidden': 'true' }),
      done ? h('span') : cancel,
      heading,
      options.label ? ok : done ? cancel : h('span'),
    ),
    h('div', 'sl-sheet-body', ...content, error),
  )
  dialog.el.append(form)
  return { ...dialog, form, heading, ok, cancel, error }
}

export function sheet(
  title: string,
  content: Child[],
  options: SheetOptions & { submit?: () => unknown } = {},
) {
  const dialog = sheetForm(title, content, {
    ...options,
    label: options.submit ? options.label || 'Готово' : undefined,
  })
  const { form, ok, error } = dialog
  form.onsubmit = async e => {
    e.preventDefault()
    if (ok.disabled || !options.submit) return
    ok.disabled = true
    dialog.cancel.disabled = true
    error.textContent = ''
    form.setAttribute('aria-busy', 'true')
    try {
      if ((await options.submit()) !== false) dialog.close()
    } catch (err) {
      error.textContent = err instanceof Error ? err.message : String(err)
    } finally {
      form.removeAttribute('aria-busy')
      ok.disabled = false
      dialog.cancel.disabled = false
    }
  }
  focusContainer(dialog.el)
  dialog.el.showModal()
  return dialog
}

export function confirmAction(
  title: string,
  message: string,
  action: string,
  danger = true,
  { cancelLabel = 'Отмена', signal }: { cancelLabel?: string; signal?: AbortSignal } = {},
) {
  return new Promise<boolean>(resolve => {
    if (signal?.aborted) return resolve(false)
    const box = surface(title, 'sl-confirm', () => {
      signal?.removeEventListener('abort', box.close)
      resolve(false)
    })
    signal?.addEventListener('abort', box.close, { once: true })
    const cancel = button(cancelLabel, cancelLabel, box.close, 'sl-cancel')
    box.el.append(
      h('h2', '', title),
      h('p', '', message),
      h(
        'div',
        'sl-confirm-actions',
        cancel,
        button(
          action,
          action,
          () => {
            resolve(true)
            box.close()
          },
          danger ? 'sl-danger' : '',
        ),
      ),
    )
    box.el.showModal()
    cancel.focus()
  })
}

/** A draft prompt follows the lifetime of the form that opened it. */
export function confirmDiscard(message: string, signal?: AbortSignal) {
  return confirmAction('Закрыть без сохранения?', message, 'Не сохранять', true, {
    cancelLabel: 'Продолжить',
    signal,
  })
}

export type MenuItem = {
  text: string
  icon?: Child
  action: () => unknown
  selected?: boolean
  danger?: boolean
  hint?: string
  disabled?: boolean
}
export type Anchor = HTMLElement | { x: number; y: number }
export function popup(anchor: Anchor, body: HTMLElement, title: string, cls = '', onClose?: () => void) {
  return openPopup(anchor, body, title, cls, onClose, surface)
}

function openPopup(
  anchor: Anchor,
  body: HTMLElement,
  title: string,
  cls: string,
  onClose: (() => void) | undefined,
  open: (title: string, cls: string, onClose: () => void) => Surface,
) {
  const rect = () =>
    anchor instanceof HTMLElement
      ? anchor.getBoundingClientRect()
      : { left: anchor.x, top: anchor.y, right: anchor.x, bottom: anchor.y }
  // A modal may blur a text field and remove the toolbar button that opened
  // it. Capture the anchor before changing focus.
  const initial = rect()
  const controller = new AbortController()
  const observer = new ResizeObserver(() => place())
  const edges = new MutationObserver(() => place())
  const frame = open(title, 'sl-popup ' + cls, () => {
    observer.disconnect()
    edges.disconnect()
    controller.abort()
    onClose?.()
  })
  frame.el.append(body)
  const place = () => {
    if (!frame.el.open) return
    const pos =
      anchor instanceof HTMLElement && (!anchor.isConnected || !anchor.offsetWidth) ? initial : rect()
    const { offsetWidth: w, offsetHeight: d } = frame.el
    const vv = window.visualViewport
    const vh = vv && vv.height > 0 ? vv.height : innerHeight,
      vw = Math.min(
        document.documentElement.clientWidth || innerWidth,
        vv && vv.width > 0 ? vv.width : innerWidth,
      ),
      top = vv && vv.height > 0 ? Math.max(0, vv.offsetTop) : 0,
      left = vv && vv.width > 0 ? Math.max(0, vv.offsetLeft) : 0
    const rail = anchor instanceof HTMLElement && anchor.closest('.sl-toolbar[aria-orientation=vertical]')
    const roomLeft = rail && pos.left - w - 12 > left
    const roomRight = rail && pos.right + w + 12 < left + vw
    const x = roomLeft
      ? pos.left - w - 10
      : roomRight
        ? pos.right + 10
        : pos.left + w > left + vw - 10
          ? pos.right - w
          : pos.left
    const y =
      roomLeft || roomRight
        ? (pos.top + pos.bottom - d) / 2
        : pos.bottom + 8 + d > top + vh - 12 && pos.top > d + top + 12
          ? pos.top - d - 8
          : pos.bottom + 8
    frame.el.style.left = Math.max(left + 10, Math.min(x, left + vw - w - 10)) + 'px'
    frame.el.style.top = Math.max(top + 8, Math.min(y, top + vh - d - 10)) + 'px'
  }
  focusContainer(frame.el)
  frame.el.showModal()
  place()
  observer.observe(frame.el)
  edges.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-sl-window-side', 'data-sl-side-bar'],
  })
  const { signal } = controller
  window.addEventListener('resize', place, { signal })
  window.visualViewport?.addEventListener('resize', place, { signal })
  window.visualViewport?.addEventListener('scroll', place, { signal })
  return frame
}

export function menu(
  anchor: Anchor,
  items: (MenuItem | false | null | undefined | 'line')[],
  title = 'Действия',
  onClose?: () => void,
) {
  const body = h('div', { class: 'sl-menu', role: 'menu', 'aria-label': title })
  const choices: HTMLButtonElement[] = []
  for (const item of items) {
    if (!item) continue
    if (item === 'line') {
      body.append(h('hr'))
      continue
    }
    const entry = h(
      'button',
      {
        type: 'button',
        role: item.selected === undefined ? 'menuitem' : 'menuitemcheckbox',
        'aria-label': item.text,
        'aria-keyshortcuts': item.hint?.replace('⌘', 'Meta+'),
        'aria-checked': item.selected === undefined ? null : String(item.selected),
        class: item.danger ? 'sl-danger' : '',
        disabled: item.disabled,
        onclick: () => {
          frame.close()
          item.action()
        },
      },
      item.icon,
      h('span', 'sl-menu-text', item.text),
      item.hint && h('small', '', item.hint),
      item.selected && h('span', 'sl-mark', '✓'),
    )
    if (!item.disabled) choices.push(entry)
    body.append(entry)
  }
  const frame = openPopup(anchor, body, title, '', onClose, dialog)
  frame.el.onkeydown = e => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
    e.preventDefault()
    let n = choices.indexOf(document.activeElement as HTMLButtonElement)
    n =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? choices.length - 1
          : n < 0
            ? e.key === 'ArrowDown'
              ? 0
              : choices.length - 1
            : (n + (e.key === 'ArrowDown' ? 1 : -1) + choices.length) % choices.length
    choices[n]?.focus()
  }
  return frame
}

let clearToast: undefined | (() => void)
export function toast(message: string, action?: { label: string; run: () => unknown }, ms = 3400) {
  clearToast?.()
  const el = h('div', { class: 'sl-toast', role: 'status' }, h('span', '', message))
  const clear = () => {
    el.remove()
    clearTimeout(timer)
  }
  if (action)
    el.append(
      button(action.label, action.label, () => {
        clear()
        action.run()
      }),
    )
  const timer = setTimeout(clear, ms)
  clearToast = clear
  ;(document.querySelector('dialog[open]:last-of-type') || document.body).append(el)
}

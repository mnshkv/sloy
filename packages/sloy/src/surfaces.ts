import { button, h, keyId, type Child } from './dom.js'
import { sheetGesture } from './sheet-gesture.js'
import { backOwner, visibleTrigger, type BackResult } from './back.js'
import { menuContent, type MenuItem } from './menu-content.js'
import { overlayViewport } from './visible-viewport.js'
export type { MenuItem } from './menu-content.js'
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
    !document.activeElement?.matches(':focus-visible:not(dialog[autofocus])') &&
    !el.querySelector('[autofocus]')
  )
    el.autofocus = true
}
// A menu only needs the native dialog lifecycle. Sheets can add a drag
// gesture and an asynchronous dismissal policy without pulling either
// dependency into applications that only open toolbar overflow menus.
type DialogBehavior = {
  mayDismiss: (reason: DismissReason) => boolean | 'pending'
  dispose: () => void
}
type Dialog = Surface & { show: (anchor?: HTMLElement) => void }
const guardParents = /* @__PURE__ */ new WeakMap<AbortSignal, HTMLDialogElement>()
function dialog(
  title: string,
  cls: string,
  onClose?: () => void,
  setup?: (el: HTMLDialogElement, close: () => void, swipe: () => boolean) => DialogBehavior,
): Dialog {
  const el = h('dialog', { class: 'sl-surface ' + cls, 'aria-label': title })
  document.body.append(el)
  let closed = false
  let owner: ReturnType<typeof backOwner>
  let release: (() => void) | undefined
  const close = () => {
    if (closed) return
    closed = true
    behavior?.dispose()
    release?.()
    release = owner = undefined
    if (el.open) el.close()
    el.remove()
    onClose?.()
  }
  const active = () => !closed && el.open && (!owner || (owner.enabled && owner.top?.el === el))
  // Native inert suppresses user input. Also stop synthetic activation and
  // form submission while suspended or beneath another modal.
  const guard = (event: Event) => {
    if (active()) return
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  el.addEventListener('click', guard, true)
  el.addEventListener('submit', guard, true)
  const mayDismiss = (reason: DismissReason): boolean | 'pending' =>
    active() &&
    el.firstElementChild?.getAttribute('aria-busy') !== 'true' &&
    (behavior?.mayDismiss(reason) ?? true)
  const request = (reason: DismissReason): BackResult => {
    const answer = mayDismiss(reason)
    if (!answer) return 'blocked'
    if (answer === true) close()
    return 'handled'
  }
  const handleBack = () => request('escape')
  const behavior = setup?.(
    el,
    () => {
      if (active()) close()
    },
    () => mayDismiss('swipe') === true,
  )
  el.addEventListener('cancel', event => {
    event.preventDefault()
    if (active()) (owner?.handleBack ?? handleBack)()
  })
  el.addEventListener('close', close)
  el.addEventListener('click', e => {
    if (e.target !== el) return
    const r = el.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      request('backdrop')
  })
  return {
    el,
    close,
    show(anchor) {
      if (closed || el.open) return
      if (anchor) {
        owner = backOwner(anchor)
        release = owner?.present({ el, handleBack, close }, anchor)
      }
      try {
        el.showModal()
      } catch (error) {
        close()
        throw error
      }
    },
    dismiss: () => {
      request('button')
    },
  }
}

export function surface(
  title: string,
  cls = '',
  onClose?: () => void,
  beforeDismiss?: DismissGuard,
  resizeSheet?: (expanded: boolean) => boolean,
): Dialog {
  return dialog(title, cls, onClose, (el, close, swipe) => {
    const owner = new AbortController()
    if (beforeDismiss) guardParents.set(owner.signal, el)
    let asking = false
    const failed = (error: unknown) => {
      toast(
        error instanceof Error ? error.message : 'Не удалось закрыть окно',
        undefined,
        undefined,
        owner.signal,
      )
    }
    const mayDismiss = (reason: DismissReason): boolean | 'pending' => {
      if (asking) return false
      asking = true
      let answer: boolean | Promise<boolean>
      try {
        answer = beforeDismiss?.(reason, owner.signal) ?? true
      } catch (error) {
        asking = false
        failed(error)
        return false
      }
      if (typeof answer === 'boolean') {
        asking = false
        return answer
      }
      // Return the sheet to rest while a separate confirmation is on top.
      // A single accepted attempt invokes the owner's cancellation exactly once.
      void answer
        .then(allowed => {
          if (allowed && !owner.signal.aborted) close()
        }, failed)
        .finally(() => {
          asking = false
        })
      return 'pending'
    }
    const detach = el.classList.contains('sl-sheet')
      ? sheetGesture(el, swipe, close, resizeSheet)
      : undefined
    return {
      mayDismiss,
      dispose() {
        guardParents.delete(owner.signal)
        owner.abort()
        detach?.()
      },
    }
  })
}

export type SheetOptions = {
  /** An element in the scene or dialog which presents this sheet. */
  owner?: HTMLElement
  label?: string
  cancel?: string
  /** A single confirmation that dismisses a sheet whose changes are already applied. */
  done?: string
  danger?: boolean
  cls?: string
  onClose?: () => void
  beforeDismiss?: DismissGuard
  resizeSheet?: (expanded: boolean) => boolean
}
/** Shared form structure for imperative dialogs and state-driven Rust sheets.
 * The owner attaches the submit handler before showing the dialog. */
export function sheetForm(title: string, content: Child[], options: SheetOptions = {}) {
  const dialog = surface(
    title,
    'sl-sheet ' + (options.cls || ''),
    options.onClose,
    options.beforeDismiss,
    options.resizeSheet,
  )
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
  return {
    ...dialog,
    form,
    heading,
    ok,
    cancel,
    error,
    show(anchor?: HTMLElement) {
      focusContainer(dialog.el)
      dialog.show(anchor)
      // Some engines still pick the first button on showModal(). Keep the
      // focus ring on actual keyboard targets, not an automatic touch target.
      if (dialog.el.autofocus && dialog.el.open && document.activeElement !== dialog.el)
        dialog.el.focus({ preventScroll: true })
    },
  }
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
  dialog.show(options.owner)
  return dialog
}

export function confirmAction(
  title: string,
  message: string,
  action: string,
  danger = true,
  {
    cancelLabel = 'Отмена',
    signal,
    owner,
  }: { cancelLabel?: string; signal?: AbortSignal; owner?: HTMLElement } = {},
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
    box.show(owner ?? (signal && guardParents.get(signal)))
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

export type Anchor = HTMLElement | { x: number; y: number; owner?: HTMLElement }
export function popup(anchor: Anchor, body: HTMLElement, title: string, cls = '', onClose?: () => void) {
  return openPopup(anchor, body, title, cls, onClose, surface)
}

/** A control popup is temporary. A standalone view can disappear without
 * a scene update, so release its dialog if an ancestor hides or unmounts it. */
export function controlPopup(
  trigger: HTMLButtonElement,
  body: HTMLElement,
  title: string,
  cls: string,
  event: MouseEvent,
  onClose: () => void,
  focus?: () => void,
) {
  const keyboard = event.detail === 0 || !matchMedia('(pointer: coarse)').matches
  if (keyboard) trigger.focus({ preventScroll: true })
  const observer = new MutationObserver(() => {
    if (!visibleTrigger(trigger)) frame.close()
  })
  const frame = openPopup(
    trigger,
    body,
    title,
    cls,
    () => {
      observer.disconnect()
      trigger.setAttribute('aria-expanded', 'false')
      onClose()
    },
    surface,
    undefined,
    true,
  )
  if (frame.el.open) {
    trigger.setAttribute('aria-expanded', 'true')
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['hidden', 'inert'],
    })
    if (keyboard) focus?.()
  }
  return frame
}

function openPopup(
  anchor: Anchor,
  body: HTMLElement,
  title: string,
  cls: string,
  onClose: (() => void) | undefined,
  open: (title: string, cls: string, onClose: () => void) => Dialog,
  anchored?: HTMLElement,
  control = false,
  placeMenu?: ReturnType<typeof menuContent>['place'],
) {
  const rect = () =>
    anchor instanceof HTMLElement
      ? anchor.getBoundingClientRect()
      : { left: anchor.x, top: anchor.y, right: anchor.x, bottom: anchor.y }
  // A modal may blur a text field and remove the toolbar button that opened
  // it. Capture the anchor before changing focus.
  const initial = rect()
  const controller = new AbortController()
  const edges = new MutationObserver(() => place())
  let request = 0
  const moved = () => {
    if (!request)
      request = requestAnimationFrame(() => {
        request = 0
        place()
      })
  }
  // Placing a picker can resize the very dialog we're observing. Finish
  // delivering size changes before writing its new available height.
  const observer = new ResizeObserver(moved)
  const changes = anchored || control ? new MutationObserver(moved) : undefined
  const frame = open(title, 'sl-popup ' + cls, () => {
    observer.disconnect()
    edges.disconnect()
    changes?.disconnect()
    cancelAnimationFrame(request)
    controller.abort()
    onClose?.()
  })
  frame.el.append(body)
  const place = () => {
    if (!frame.el.open) return
    const pos =
      anchor instanceof HTMLElement && (!anchor.isConnected || !anchor.offsetWidth) ? initial : rect()
    const { height: vh, top, left: origin, width } = overlayViewport()
    // The system strip follows the physical window, even when the menu
    // has a point anchor or the writing direction changes. Intersect the
    // CSS margins with the visual viewport instead of counting them twice.
    const css = getComputedStyle(frame.el)
    const start = parseFloat(css.marginLeft) || 0
    const end = parseFloat(css.marginRight) || 0
    const limit = document.documentElement.clientWidth || innerWidth
    const left = Math.max(start, origin)
    const right = Math.min(limit - end, origin + width)
    const center = control && css.getPropertyValue('--sl-popup-align').trim() === 'center'
    const gap = parseFloat(css.getPropertyValue('--sl-popup-gap')) || 8
    const minY = top + (center ? Math.max(8, parseFloat(css.getPropertyValue('--sl-safe')) || 0) : 8)
    const maxY =
      top + vh - (center ? Math.max(10, parseFloat(css.getPropertyValue('--sl-bottom')) || 0) : 10)
    const below = maxY - pos.bottom - gap
    const above = pos.top - minY - gap
    if (center) {
      // Leave the well tappable beside a short, scrollable picker.
      frame.el.style.setProperty('--sl-popup-room', Math.max(0, above, below) + 'px')
      frame.el.style.setProperty('--sl-popup-span', Math.max(0, right - left - 20) + 'px')
    }
    if (anchored) {
      const preview = Math.max(250, parseFloat(anchored.dataset.previewWidth ?? '') || 351)
      frame.el.style.setProperty('--sl-preview-width', preview + 'px')
      frame.el.style.setProperty('--sl-popup-room', Math.max(0, vh - 20) + 'px')
      frame.el.style.setProperty('--sl-popup-span', Math.max(0, right - left - 20) + 'px')
      // A detached iPad preview, a 16pt gap and the action list must fit
      // inside the active window, including the margin for the Duo rail.
      frame.el.toggleAttribute('data-sl-wide-menu', right - left >= Math.max(696, preview + 266 + 20))
    }
    const { offsetWidth: w, offsetHeight: d } = frame.el
    const rail = anchor instanceof HTMLElement && anchor.closest('.sl-toolbar[aria-orientation=vertical]')
    const roomLeft = rail && pos.left - w - 12 > left
    const roomRight = rail && pos.right + w + 12 < right
    const x = roomLeft
      ? pos.left - w - 10
      : roomRight
        ? pos.right + 10
        : center
          ? (pos.left + pos.right - w) / 2
          : pos.left + w > right - 10
            ? pos.right - w
            : pos.left
    const flip = d > below && above > below
    if (anchored || control) frame.el.dataset.placement = flip ? 'above' : 'below'
    // Keep the bottom bar clear where space allows. Drop the extra
    // clearance before covering the well or flipping the popover.
    const clearance =
      center && flip && anchor instanceof HTMLElement && anchor.closest('.sl-page-bottom')
        ? Math.max(0, Math.min(above - d, parseFloat(css.getPropertyValue('--sl-popup-clearance')) || 0))
        : 0
    const y =
      roomLeft || roomRight
        ? (pos.top + pos.bottom - d) / 2
        : flip
          ? pos.top - d - gap - clearance
          : pos.bottom + gap
    const frameLeft = Math.max(left + 10, Math.min(x, right - w - 10))
    if (control) {
      frame.el.style.setProperty('--sl-anchor-x', (pos.left + pos.right) / 2 - frameLeft + 'px')
    }
    frame.el.style.left = frameLeft - start + 'px'
    const frameTop = Math.max(minY, Math.min(y, maxY - d))
    frame.el.style.top = frameTop + 'px'
    placeMenu?.({ x: frameLeft, y: frameTop, left, right, top, bottom: top + vh })
  }
  focusContainer(frame.el)
  frame.show(anchor instanceof HTMLElement ? anchor : anchor.owner)
  place()
  observer.observe(frame.el)
  edges.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-sl-window-side', 'data-sl-side-bar', 'style'],
  })
  const { signal } = controller
  if (placeMenu) frame.el.addEventListener('scroll', () => placeMenu(), { signal, passive: true })
  if (anchored) changes?.observe(anchored, { attributes: true, attributeFilter: ['data-preview-width'] })
  if (changes && anchor instanceof HTMLElement) {
    observer.observe(anchor)
    // A bottom bar moves when the host commits the new viewport height
    // on the next frame, even when the control and the dialog stay the same size.
    const page = control && anchor.closest('.sl-page')
    if (page) observer.observe(page)
    const source =
      anchor.closest('.sl-page-scroll, .sl-page-body, .sl-sheet-body') ?? anchor.parentElement ?? anchor
    changes.observe(source.contains(frame.el) ? anchor : source, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['style', 'hidden', 'aria-posinset'],
    })
    document.addEventListener('scroll', moved, { signal, capture: true, passive: true })
  }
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
  panel?: HTMLElement,
) {
  const body = h('div', { class: 'sl-menu', role: 'menu', 'aria-label': title })
  const owner = anchor instanceof HTMLElement ? anchor : anchor.owner
  const small = owner?.closest<HTMLElement>('[data-sl-control-size]')?.dataset.slControlSize === 'small'
  const edit = owner?.classList.contains('sl-edit-more')
  if (edit) body.toggleAttribute('data-sl-edit', true)
  if (small || edit) body.dataset.slControlSize = 'small'
  const content = menuContent(body, items, () => frame.close())
  if (panel && !body.childElementCount) body.hidden = true
  const frame = openPopup(
    anchor,
    panel ? h('div', 'sl-menu-stack', panel, body) : body,
    title,
    panel ? 'sl-anchored-menu' : '',
    onClose,
    (name, cls, done) =>
      dialog(name, cls, done, () => ({
        mayDismiss: reason => (reason === 'escape' && content.back() ? 'pending' : true),
        dispose: () => {},
      })),
    panel,
    false,
    panel ? undefined : content.place,
  )
  frame.el.onkeydown = e => {
    if (e.defaultPrevented || (panel && e.target instanceof Element && panel.contains(e.target))) return
    content.keydown(e)
  }
  return frame
}

let clearToast: undefined | (() => void)
function toastHost() {
  const dialog = document.querySelector('dialog[open]:last-of-type')
  if (dialog) return dialog
  // Inherit the live dock inset from the mounted scene. When multiple
  // independent apps share a document, only the focused tabs own the toast.
  const tabs = '.sl-tabs[data-dock]:not([hidden], [inert], [hidden] *, [inert] *)'
  const focused = document.activeElement?.closest(tabs)
  if (focused) return focused
  const roots = document.querySelectorAll(tabs)
  return roots.length === 1 ? roots[0] : document.body
}
export function toast(
  message: string,
  action?: { label: string; run: () => unknown },
  ms = 3400,
  signal?: AbortSignal,
) {
  if (signal?.aborted) return
  clearToast?.()
  const text = h('span', '', message)
  const el = h('div', { class: 'sl-toast', role: 'status', 'aria-atomic': 'true' })
  const host = toastHost()
  let origin: HTMLElement | undefined
  let overflow: ResizeObserver | undefined
  let timer: ReturnType<typeof setTimeout>
  const clear = () => {
    if (clearToast !== clear) return
    clearToast = undefined
    overflow?.disconnect()
    const restore = el.contains(document.activeElement) && origin
    el.remove()
    clearTimeout(timer)
    signal?.removeEventListener('abort', clear)
    // The action may have opened a dialog or moved to another page.
    if (restore)
      queueMicrotask(() => {
        if (
          document.activeElement === document.body &&
          visibleTrigger(restore) &&
          !restore.closest('[inert],[aria-hidden=true],[aria-disabled=true]')
        )
          restore.focus({ preventScroll: true })
      })
  }
  // Never time out while a keyboard user reads the scrollable message or
  // reaches the action. Give them a fresh interval when they move on.
  let pointing = false
  const resume = () => {
    if (clearToast !== clear || pointing || el.contains(document.activeElement)) return
    clearTimeout(timer)
    timer = setTimeout(clear, ms)
  }
  el.addEventListener('focusin', event => {
    clearTimeout(timer)
    const from = event.relatedTarget
    if (!(from instanceof Node && el.contains(from)))
      origin = from instanceof HTMLElement ? from : undefined
  })
  el.addEventListener('focusout', () => queueMicrotask(resume))
  el.onpointerenter = () => {
    pointing = true
    clearTimeout(timer)
  }
  el.onpointerleave = el.onpointercancel = () => {
    pointing = false
    resume()
  }
  clearToast = clear
  signal?.addEventListener('abort', clear, { once: true })
  host.append(el)
  el.append(text)
  if (action) {
    const command = button(action.label, action.label, () => {
      if (clearToast !== clear) return
      clear()
      action.run()
    })
    text.id = 'sl-toast-' + keyId()
    command.setAttribute('aria-describedby', text.id)
    el.append(command)
  }
  if (host.classList.contains('sl-tabs')) {
    overflow = new ResizeObserver(() => {
      if (!el.isConnected) return clear()
      if (text.scrollHeight > text.clientHeight && getComputedStyle(text).overflowY === 'auto')
        text.tabIndex = 0
      else text.removeAttribute('tabindex')
    })
    overflow.observe(text)
  }
  resume()
}

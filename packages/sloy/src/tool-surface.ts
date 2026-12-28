import { h } from './dom.js'
import { surface, type DismissGuard } from './surfaces.js'
import { Toolbar, type ToolbarItem } from './toolbar.js'

/** A focused task, such as marking up a photo. The content remains mounted
 * through axis changes. The owning scene supplies viewport measurements. */
export function toolSurface(
  title: string,
  options: {
    owner?: HTMLElement
    cls?: string
    onClose?: () => void
    beforeDismiss?: DismissGuard
    overflowLabel?: string
  } = {},
) {
  const root = document.documentElement
  const axis = () => (root.dataset.slAxis === 'vertical' ? 'vertical' : 'horizontal')
  const bar = new Toolbar({ label: title, axis: axis(), overflowLabel: options.overflowLabel ?? 'Ещё' })
  const observer = new MutationObserver(() => bar.setAxis(axis()))
  let busy = false
  let timeout: ReturnType<typeof setTimeout> | undefined
  const dialog = surface(
    title,
    'sl-tool-surface ' + (options.cls || ''),
    () => {
      clearTimeout(timeout)
      observer.disconnect()
      bar.dispose()
      options.onClose?.()
    },
    (reason, signal) => !busy && (options.beforeDismiss?.(reason, signal) ?? true),
  )
  const body = h('div', 'sl-tool-body')
  const layout = h('div', 'sl-tool-layout', bar.el, body)
  dialog.el.append(layout)
  // Block both interaction and cancellation until the operation settles.
  // Existing disabled states (undo stack, first/last page) are untouched.
  const perform = async (operation: () => Promise<unknown>, label?: string) => {
    if (busy || !dialog.el.open) return
    const focused = document.activeElement
    const status = label ? h('div', { class: 'sl-task-progress', role: 'status' }, label) : undefined
    timeout = status && setTimeout(() => dialog.el.append(status), 300)
    busy = layout.inert = true
    dialog.el.setAttribute('aria-busy', 'true')
    try {
      await operation()
    } finally {
      clearTimeout(timeout)
      status?.remove()
      busy = layout.inert = false
      dialog.el.removeAttribute('aria-busy')
      if (dialog.el.open && focused instanceof HTMLElement && layout.contains(focused))
        focused.focus({ preventScroll: true })
    }
  }
  const show = (items: ToolbarItem[], ...children: Node[]) => {
    body.append(...children)
    bar.setAxis(axis())
    bar.set(items)
    observer.observe(root, { attributes: true, attributeFilter: ['data-sl-axis'] })
    dialog.show(options.owner)
  }
  return { ...dialog, body, bar, show, perform }
}

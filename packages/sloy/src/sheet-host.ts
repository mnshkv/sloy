import { button, h } from './dom.js'
import { keyboardBar } from './keyboard-bar.js'
import { bindPopover, type Popover } from './popover.js'
import { setSymbol, type SymbolContent } from './symbol.js'
import { confirmDiscard, sheetForm } from './surfaces.js'
import type { UiEvent, View } from './view.js'
import { createView } from './view-full.js'
import type { SceneOptions, TitleDisplayMode } from './scene.js'
import type { WindowSide } from './viewport.js'

export type SheetDetent = 'small' | 'medium' | 'large' | 'fullScreen'
export interface Sheet<M> {
  id: string
  title: string
  subtitle?: string
  titleDisplayMode?: TitleDisplayMode
  presentationSide?: WindowSide
  popover?: Popover
  symbols?: readonly [cancel: SymbolContent, confirm: SymbolContent]
  /** Optional commands outside the cancel and submit paths. */
  navigation?: readonly [label: string, symbol: SymbolContent, on: M]
  accessory?: readonly [label: string, symbol: SymbolContent, on: M]
  confirmationProminent?: boolean
  /** HIG backdrop tint only. An undimmed sheet still blocks the page below. */
  backgroundDimmed?: boolean
  body: View<M>
  keyboardBar?: View<M>
  cancel: M
  confirm: M
  cancelLabel?: string
  confirmLabel?: string
  disabled?: boolean
  destructive?: boolean
  autofocus?: boolean
  discardMessage?: string
  interactiveDismissDisabled?: boolean
  /** Resting height on compact displays. Default is content-sized. */
  detent?: SheetDetent
  /** An optional child presented without remounting the parent form. */
  sheet?: Sheet<M>
}

export function sheetHost<M>(
  initial: Sheet<M>,
  sink: (event: UiEvent<M>) => void,
  options: SceneOptions,
  root: HTMLElement,
  parent: HTMLElement,
) {
  const content = h('div', 'sl-sheet-content')
  const tree = createView(content, sink, options)
  let keyboard: ReturnType<typeof keyboardBar<M>> | undefined
  let popover: ReturnType<typeof bindPopover> | undefined
  let model = initial,
    disposing = true
  let toggle: HTMLButtonElement | undefined
  function resizeSheet(expanded: boolean) {
    if (!toggle || toggle.getAttribute('aria-expanded') === String(expanded)) return false
    // A collapsed form must not leave a keyboard or a hidden tab stop behind.
    if (!expanded && content.contains(document.activeElement)) toggle.focus({ preventScroll: true })
    toggle.setAttribute('aria-expanded', String(expanded))
    dialog.el.dataset.detent = expanded ? 'medium' : 'small'
    body.hidden = !expanded
    return true
  }
  const dialog = sheetForm(initial.title, [content], {
    label: initial.confirmLabel || 'Готово',
    cancel: initial.cancelLabel,
    danger: initial.destructive,
    resizeSheet,
    beforeDismiss: (reason, signal) => {
      if (model.interactiveDismissDisabled && reason !== 'button') return false
      return model.discardMessage ? confirmDiscard(model.discardMessage, signal) : true
    },
    onClose: () => {
      popover?.dispose()
      popover = undefined
      if (!disposing && !options.signal?.aborted) sink({ action: model.cancel })
    },
  })
  dialog.form.onsubmit = e => {
    e.preventDefault()
    if (!model.disabled && !disposing) sink({ action: model.confirm })
  }
  const body = content.parentElement!
  const title = h('span', 'sl-sheet-title', initial.title)
  dialog.heading.replaceChildren(title)
  let subtitle: HTMLElement | undefined
  function command(slot: 'accessory' | 'navigation', before: HTMLButtonElement) {
    let item: HTMLButtonElement | undefined
    return () => {
      const action = model[slot]
      if (!action) {
        item?.remove()
        item = undefined
        return
      }
      const [label, symbol] = action
      if (!item) {
        item = button(
          label,
          '',
          () => {
            const current = model[slot]
            if (current && !disposing && !options.signal?.aborted && item?.isConnected)
              sink({ action: current[2] })
          },
          'sl-sheet-' + slot,
        )
        before.before(item)
      }
      if (item.title !== label) {
        item.title = label
        item.setAttribute('aria-label', label)
      }
      setSymbol(item, symbol, options.icons)
    }
  }
  const accessory = command('accessory', dialog.ok)
  const navigation = command('navigation', dialog.cancel)
  const update = (next: Sheet<M>) => {
    model = next
    if (title.textContent !== next.title) {
      title.textContent = next.title
      dialog.el.setAttribute('aria-label', next.title)
    }
    if (next.subtitle) {
      if (!subtitle) {
        subtitle = h('span', 'sl-sheet-subtitle')
        ;(toggle ?? dialog.heading).append(subtitle)
      }
      if (subtitle.textContent !== next.subtitle) subtitle.textContent = next.subtitle
    } else if (subtitle) {
      subtitle.remove()
      subtitle = undefined
    }
    if (dialog.el.dataset.slTitle !== next.titleDisplayMode) {
      if (next.titleDisplayMode) dialog.el.dataset.slTitle = next.titleDisplayMode
      else delete dialog.el.dataset.slTitle
    }
    if (dialog.el.dataset.presentationSide !== next.presentationSide) {
      if (next.presentationSide) dialog.el.dataset.presentationSide = next.presentationSide
      else delete dialog.el.dataset.presentationSide
    }
    // Destructive commands always keep their visible, localized labels.
    const icons =
      !next.destructive &&
      !!(
        next.symbols ||
        ((next.detent || next.popover) && document.documentElement.dataset.slTheme === 'hig')
      )
    dialog.el.classList.toggle('sl-sheet-icons', icons)
    for (const [b, label, symbol] of [
      [dialog.cancel, next.cancelLabel || 'Отмена', next.symbols?.[0] ?? { icon: 'close' }],
      [dialog.ok, next.confirmLabel || 'Готово', next.symbols?.[1] ?? { icon: 'done' }],
    ] as const) {
      if (b.title !== label) {
        b.title = label
        b.setAttribute('aria-label', label)
      }
      setSymbol(b, icons ? symbol : label, options.icons)
    }
    accessory()
    navigation()
    dialog.ok.toggleAttribute('data-neutral', next.confirmationProminent === false)
    dialog.el.toggleAttribute('data-undimmed', next.backgroundDimmed === false)
    dialog.el.toggleAttribute('data-dismiss-disabled', !!next.interactiveDismissDisabled)
    if (next.popover) {
      popover ??= bindPopover(dialog.el, parent, present)
      popover.update(next.popover)
    } else if (popover) {
      popover.dispose()
      popover = undefined
    }
    present(!!dialog.el.dataset.slPopover)
    if (dialog.ok.disabled !== !!next.disabled) dialog.ok.disabled = !!next.disabled
    dialog.ok.classList.toggle('sl-danger', !!next.destructive)
    dialog.el.classList.toggle(
      'sl-sheet-adaptive',
      !next.destructive && !icons && !next.accessory && !next.navigation,
    )
    tree.update(next.body)
    if (next.keyboardBar) {
      if (!keyboard) {
        keyboard = keyboardBar<M>(dialog.el, panel => createView(panel, sink, options))
        dialog.form.append(keyboard.panel)
      }
      keyboard.update(next.keyboardBar)
    } else if (keyboard) {
      keyboard.dispose()
      keyboard = undefined
    }
  }
  function present(attached: boolean) {
    const detent = attached ? 'popover' : model.detent
    if (detent === 'small') {
      if (!toggle) {
        toggle = h('button', { class: 'sl-sheet-toggle', type: 'button' })
        toggle.onclick = () => resizeSheet(toggle?.getAttribute('aria-expanded') !== 'true')
        toggle.append(...dialog.heading.childNodes)
        dialog.heading.append(toggle)
        dialog.el.setAttribute('data-collapsible', '')
        resizeSheet(!!model.autofocus || content.contains(document.activeElement))
      }
    } else {
      if (toggle) {
        body.hidden = false
        if (document.activeElement === toggle) dialog.el.focus({ preventScroll: true })
        toggle.onclick = null
        toggle.replaceWith(...toggle.childNodes)
        toggle = undefined
        dialog.el.removeAttribute('data-collapsible')
      }
      if (detent !== dialog.el.dataset.detent) {
        if (detent === 'medium' || detent === 'large' || detent === 'fullScreen' || detent === 'popover')
          dialog.el.dataset.detent = detent
        else delete dialog.el.dataset.detent
      }
    }
  }
  const dispose = () => {
    disposing = true
    popover?.dispose()
    popover = undefined
    keyboard?.dispose()
    dialog.close()
    tree.dispose()
  }
  try {
    update(initial)
    if (initial.autofocus)
      content.querySelector<HTMLElement>('input[type=text],textarea')?.setAttribute('autofocus', '')
    dialog.show(root)
    popover?.place()
    disposing = false
  } catch (error) {
    dispose()
    throw error
  }
  return { id: initial.id, el: dialog.el, update, dispose }
}

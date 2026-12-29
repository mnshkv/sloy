import { h } from './dom.js'
import type { UiEvent } from './view.js'

export type GrowingEditor<M> = {
  kind: 'growingEditor'
  label: string
  value: string
  on: M
  minHeight?: number
  maxHeight?: number
  placeholder?: string
  submit?: M
  onReplace?: M
  onPasteFiles?: M
}
export type TextReplacement = { start: number; end: number; removed: string; inserted: string }
export type PastedFile = { name: string; mime: string; size: number; url: string }

export function growingElement() {
  return h(
    'div',
    'sl-growing',
    h('div', { class: 'sl-growing-size', 'aria-hidden': 'true' }),
    h('textarea', { rows: 1, class: 'sl-growing-input' }),
  )
}

// The mirror participates in normal layout, including changes of column,
// font and zoom. Never collapse the focused textarea to measure scrollHeight.
export function bindGrowingEditor<M>(
  el: HTMLElement,
  sink: (event: UiEvent<M>) => void,
  invalidate: (el: HTMLElement) => void,
) {
  const input = el.lastElementChild as HTMLTextAreaElement
  const mirror = el.firstElementChild as HTMLElement
  let view: GrowingEditor<M>
  let accepted = ''
  let composing = false
  let confirming = false
  let caretFrame = 0
  let enter: 'send' | 'newline' | 'ime' | undefined
  let selected: { start: number; end: number; value: string } | undefined
  let files: PastedFile[] = []
  let lifetime: MutationObserver | undefined
  const blocked = () => input.disabled || input.readOnly || !el.isConnected || !!el.closest('[inert]')
  const syncSize = () => {
    const value = input.value
    if (mirror.textContent !== value) mirror.textContent = value
  }
  const capture = () => {
    const start = input.selectionStart,
      end = input.selectionEnd
    selected = view.onReplace != null && start !== end ? { start, end, value: input.value } : undefined
  }
  const commit = () => {
    syncSize()
    if (composing || blocked()) return
    const old = selected
    selected = undefined
    const value = input.value
    if (value === accepted) return
    accepted = value
    // WebKit may finish revealing the caret using the previous height. Only
    // correct a trailing caret after an edit. Never pan the page or move a
    // selection, and leave manual scrolling of a tall draft alone.
    if (input.selectionStart === value.length && !caretFrame) {
      caretFrame = requestAnimationFrame(() => {
        caretFrame = 0
        if (!composing && input.matches(':focus') && input.selectionStart === input.value.length)
          input.scrollTop = input.scrollHeight
      })
    }
    const { on, onReplace } = view
    invalidate(el)
    sink({ input: [on, value] })
    if (old && onReplace != null && el.isConnected && accepted === value) {
      const { start, end, value: previous } = old
      const suffix = previous.slice(end)
      if (
        value.length >= start + suffix.length &&
        value.startsWith(previous.slice(0, start)) &&
        value.endsWith(suffix)
      ) {
        const replacement: TextReplacement = {
          start,
          end,
          removed: previous.slice(start, end),
          inserted: value.slice(start, value.length - suffix.length),
        }
        sink({ input: [onReplace, JSON.stringify(replacement)] })
      }
    }
  }
  input.addEventListener('compositionstart', () => {
    capture()
    composing = true
    enter = undefined
  })
  input.addEventListener('compositionend', () => {
    composing = false
    confirming = true
    // Some keyboards send their only input before compositionend. A final
    // input after compositionend acknowledges the same value just once.
    queueMicrotask(() => {
      confirming = false
      if (el.isConnected) commit()
    })
  })
  input.addEventListener('input', event => {
    if (composing || (event as InputEvent).isComposing) syncSize()
    else commit()
  })
  input.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || blocked() || event.defaultPrevented || view.submit == null) return
    if (composing || confirming || event.isComposing || event.keyCode === 229) {
      enter = 'ime'
      return
    }
    if (event.shiftKey) {
      enter = 'newline'
      return
    }
    event.preventDefault()
    enter = 'send'
    if (!event.repeat) sink({ action: view.submit })
  })
  input.addEventListener('keyup', event => {
    if (event.key === 'Enter') enter = undefined
  })
  input.addEventListener('blur', () => {
    enter = undefined
  })
  input.addEventListener('beforeinput', event => {
    if (blocked() || event.defaultPrevented || event.isComposing || composing || confirming) return
    const newline = event.inputType === 'insertLineBreak' || event.inputType === 'insertParagraph'
    if (newline && view.submit != null && enter !== 'newline' && event.cancelable) {
      // A software keyboard can send beforeinput without a physical key.
      event.preventDefault()
      if (!enter) sink({ action: view.submit })
      return
    }
    capture()
  })
  function release() {
    lifetime?.disconnect()
    lifetime = undefined
    for (const file of files) URL.revokeObjectURL(file.url)
    files = []
  }
  input.addEventListener('paste', event => {
    if (
      view.onPasteFiles == null ||
      blocked() ||
      event.defaultPrevented ||
      !event.clipboardData?.files.length
    )
      return
    const batch: PastedFile[] = []
    try {
      for (const file of event.clipboardData.files)
        batch.push({ name: file.name, mime: file.type, size: file.size, url: URL.createObjectURL(file) })
    } catch {
      for (const file of batch) URL.revokeObjectURL(file.url)
      return
    }
    event.preventDefault()
    release()
    files = batch
    // Observe direct ancestors only, so scrolling another virtual list
    // doesn't generate work. A recycled row can disappear without a frame.
    lifetime = new MutationObserver(() => {
      if (!el.isConnected) release()
    })
    for (let node: Node | null = el.parentNode; node; node = node.parentNode)
      lifetime.observe(node, { childList: true })
    sink({ input: [view.onPasteFiles, JSON.stringify(batch)] })
  })
  return (next: GrowingEditor<M>, disabled = false) => {
    view = next
    if (files.length && next.onPasteFiles == null) release()
    if (input.disabled !== disabled) input.disabled = disabled
    if (disabled) {
      composing = false
      selected = undefined
    }
    if (input.getAttribute('aria-label') !== next.label) input.setAttribute('aria-label', next.label)
    if (input.placeholder !== (next.placeholder ?? '')) input.placeholder = next.placeholder ?? ''
    const hint = next.submit != null ? 'send' : 'enter'
    if (input.getAttribute('enterkeyhint') !== hint) input.setAttribute('enterkeyhint', hint)
    const min = Math.max(1, next.minHeight ?? 24)
    const max = Math.max(min, next.maxHeight ?? 128)
    if (mirror.style.getPropertyValue('--sl-min') !== min + 'px')
      mirror.style.setProperty('--sl-min', min + 'px')
    if (mirror.style.getPropertyValue('--sl-max') !== max + 'px')
      mirror.style.setProperty('--sl-max', max + 'px')
    if (!composing && (!confirming || accepted === input.value)) {
      accepted = next.value
      if (input.value !== accepted) input.value = accepted
    }
    syncSize()
  }
}

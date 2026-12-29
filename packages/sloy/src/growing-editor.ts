import { modelJson } from './model-json.js'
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

// A repaired surrogate occupies the same UTF-16 slot as the original unit.
// Check only mismatched echoes. The Unicode flag preserves complete pairs.
function repairedEcho(raw: string, echo: string) {
  return raw.length === echo.length && raw.replace(/[\ud800-\udfff]/gu, '\ufffd') === echo
}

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
  let enterTimer: number | undefined
  // A keyboard Enter and its beforeinput are one edit. Soft keyboards can
  // omit keyup, so never carry the decision into the next input task.
  const pairEnter = (kind?: typeof enter) => {
    window.clearTimeout(enterTimer)
    enter = kind
    if (kind && !composing)
      enterTimer = window.setTimeout(() => {
        enter = undefined
        enterTimer = undefined
      }, 0)
  }
  let selected: { start: number; end: number; value: string } | undefined
  let files: PastedFile[] = []
  let lifetime: MutationObserver | undefined
  const blocked = () => input.disabled || input.readOnly || !el.isConnected || !!el.closest('[inert]')
  // Track the previous visible end while focused. By the time a resize
  // observer runs, scrollHeight already describes the rewrapped draft.
  let sizing: ResizeObserver | undefined
  let width = 0
  let height = 0
  let atEnd = false
  const sameBox = () => width === input.clientWidth && height === input.clientHeight
  const measureEnd = () => {
    width = input.clientWidth
    height = input.clientHeight
    atEnd = input.scrollHeight - height - input.scrollTop <= 2
  }
  const revealEnd = () => {
    if (
      !composing &&
      !confirming &&
      !blocked() &&
      input.matches(':focus') &&
      input.selectionStart === input.value.length
    )
      input.scrollTop = input.scrollHeight
    measureEnd()
  }
  const stopSizing = () => {
    sizing?.disconnect()
    sizing = undefined
    cancelAnimationFrame(caretFrame)
    caretFrame = 0
  }
  input.addEventListener('focus', () => {
    measureEnd()
    sizing ??= new ResizeObserver(() => {
      if (!input.isConnected || !input.matches(':focus')) return stopSizing()
      if (!input.clientWidth || !input.clientHeight) return
      if (sameBox()) return
      if (atEnd) revealEnd()
      else measureEnd()
    })
    sizing.observe(input)
  })
  input.addEventListener('scroll', () => {
    // WebKit can scroll the old line into view before reporting its new
    // dimensions. Only a scroll in the known box changes the user's intent.
    if (sizing && sameBox()) measureEnd()
  })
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
    // WebKit may finish revealing the caret using the previous height.
    if (input.selectionStart === value.length && !caretFrame) {
      caretFrame = requestAnimationFrame(() => {
        caretFrame = 0
        revealEnd()
      })
    }
    const { on, onReplace } = view
    invalidate(el)
    sink({ input: [on, value] })
    if (
      old &&
      onReplace != null &&
      el.isConnected &&
      (accepted === value || repairedEcho(value, accepted))
    ) {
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
        sink({ input: [onReplace, modelJson(replacement)] })
      }
    }
  }
  input.addEventListener('compositionstart', () => {
    capture()
    composing = true
    pairEnter()
  })
  input.addEventListener('compositionend', () => {
    composing = false
    confirming = true
    if (enter === 'ime') pairEnter('ime')
    // Some keyboards send their only input before compositionend. A final
    // input after compositionend acknowledges the same value just once.
    queueMicrotask(() => {
      confirming = false
      if (el.isConnected) commit()
    })
  })
  input.addEventListener('input', event => {
    if (composing || (event as InputEvent).isComposing) syncSize()
    else {
      if (enter && !confirming && input.value !== accepted) pairEnter()
      commit()
    }
  })
  input.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || blocked() || event.defaultPrevented || view.submit == null) return
    if (composing || confirming || event.isComposing || event.keyCode === 229) {
      pairEnter('ime')
      return
    }
    if (event.shiftKey) {
      pairEnter('newline')
      return
    }
    event.preventDefault()
    pairEnter('send')
    if (!event.repeat) sink({ action: view.submit })
  })
  input.addEventListener('keyup', event => {
    if (event.key === 'Enter') pairEnter()
  })
  input.addEventListener('blur', () => {
    stopSizing()
    pairEnter()
  })
  input.addEventListener('beforeinput', event => {
    if (blocked() || event.defaultPrevented || event.isComposing || composing) return
    const newline = event.inputType === 'insertLineBreak' || event.inputType === 'insertParagraph'
    if (newline && view.submit != null && enter !== 'newline' && event.cancelable) {
      // A software keyboard can send beforeinput without a physical key.
      event.preventDefault()
      if (!enter && !confirming) sink({ action: view.submit })
      return
    }
    if (!confirming) capture()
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
    sink({ input: [view.onPasteFiles, modelJson(batch)] })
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
      if (input.value !== accepted) {
        if (input.matches(':focus') && repairedEcho(input.value, accepted)) {
          const { selectionStart, selectionEnd, selectionDirection } = input
          input.value = accepted
          input.setSelectionRange(selectionStart, selectionEnd, selectionDirection)
        } else input.value = accepted
      }
    }
    syncSize()
  }
}

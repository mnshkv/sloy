export type TextControl = HTMLInputElement | HTMLTextAreaElement

// A keyboard can send its last input before or after compositionend.
// Keep the native value protected from model echoes through that microtask.
// A new session or an explicit cancellation invalidates the queued commit.
const sessions = new WeakMap<TextControl, Event>()

export const composing = (input: TextControl) => sessions.has(input)
export const cancelComposition = (input: TextControl) => sessions.delete(input)

export function beginComposition(event: Event) {
  const input = event.currentTarget as TextControl
  if (!input.disabled && !input.readOnly) sessions.set(input, event)
}

export function endComposition(event: Event, commit = notifyInput) {
  const input = event.currentTarget as TextControl
  if (!sessions.has(input)) return
  sessions.set(input, event)
  queueMicrotask(() => {
    if (sessions.get(input) !== event) return
    sessions.delete(input)
    if (!input.disabled && !input.readOnly) commit(input)
  })
}

function notifyInput(input: TextControl) {
  if (input.isConnected) input.dispatchEvent(new Event('input'))
}

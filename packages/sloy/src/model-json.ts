// JS selections index UTF-16 units. An edit may leave half a pair, which
// JSON.stringify escapes and a strict Rust String cannot represent. Consume
// escaped backslashes first so the literal text "\\ud800" stays literal.
// A paired escape from JSON.rawJSON is one scalar and must also survive.
export function modelJson(value: unknown): string {
  const json = JSON.stringify(value)
  if (json === undefined) throw new TypeError('Events must be JSON serializable')
  if (!json.includes('\\u')) return json
  return json.replace(/\\\\|\\ud[89ab][\da-f]{2}\\ud[c-f][\da-f]{2}|\\ud[89a-f][\da-f]{2}/gi, escape =>
    escape.length === 6 ? '\ufffd' : escape,
  )
}

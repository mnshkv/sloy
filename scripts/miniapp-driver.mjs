// A browser-side emulator for v1. Pass installBridge to Playwright addInitScript.
// Keep the wire boundary identical to the Android port (JSON strings only).
import assert from 'node:assert/strict'

export function installBridge({ scope, allow, appId = 'agenda' }) {
  let sid = '',
    id = 0
  const wire = []
  const post = (type, params) =>
    window.sloyHost.onmessage(
      new MessageEvent('message', { data: JSON.stringify({ v: 1, sid, type, ...params }) }),
    )
  const init = () => post('init', { appId, scope, appearance: 'system' })
  window.sloyHost = {
    postMessage(json) {
      const m = JSON.parse(json)
      wire.push(m)
      if (m.type === 'hello') {
        sid = m.sid
        id = 0
        if (allow) init()
      }
    },
  }
  window.testBridge = {
    wire,
    init,
    command(type, params) {
      post(type, { ...params, id: ++id })
      return { sid, id }
    },
  }
}

export async function command(page, type, params = {}, expected = 'ok') {
  const ticket = await page.evaluate(
    ([type, params]) => window.testBridge.command(type, params),
    [type, params],
  )
  const response = await page.waitForFunction(
    ({ sid, id }) => window.testBridge.wire.find(m => m.sid === sid && m.id === id),
    ticket,
  )
  const reply = await response.jsonValue()
  await response.dispose()
  assert.equal(reply.value ?? reply.code, expected, JSON.stringify({ type, reply }))
}

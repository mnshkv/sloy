import '@sloy/ui/page.css'
import '@sloy/ui/page-themes.css'
import { connect } from '@sloy/ui'
import { createView } from '@sloy/ui/page'
import { validate } from './source.mjs'

export { presets, validate, exportRust } from './source.mjs'

export async function createPlayground(target, { wasm = './playground.wasm' } = {}) {
  const send = await connect(wasm)
  const host = createView(target, event => {
    if (!disposed) host.update(send({ Event: event }))
  })
  let disposed = false
  return {
    run(code) {
      if (disposed) throw new Error('Окно примера закрыто')
      // Invalid edits leave the last working view and state intact.
      host.update(send({ Run: validate(code) }))
    },
    dispose() {
      if (!disposed) {
        disposed = true
        host.dispose()
      }
    },
  }
}

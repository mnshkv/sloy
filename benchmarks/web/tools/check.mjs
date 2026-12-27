import { launch, checkHardware } from './launch.mjs'
import { join } from 'node:path'
import { apps, web } from './config.mjs'
import { prepare, serve } from './serve.mjs'
import { verify } from './verify.mjs'

const selected = process.argv.slice(2).filter(v => v !== '--gpu')
const engines = process.argv.includes('--gpu') ? ['chromium-gpu'] : ['webkit', 'chromium']
if (selected.some(id => !apps.includes(id))) throw Error('Unknown application')
const failed = []
for (const id of selected.length ? selected : apps) {
  const server = await serve(prepare(id), true)
  try {
    for (const engine of engines) {
      const browser = await launch(engine)
      const name = engine + '/' + id
      try {
        const runs = await verify(browser, server, id, join(web, 'results/screens', name))
        if (engine === 'chromium-gpu') await checkHardware(browser)
        console.log('OK', name, runs.map(r => r.mode).join(', '), runs[0].renderer)
      } catch (e) {
        failed.push(name)
        console.error('FAIL', name, e)
      } finally {
        await browser.close()
      }
    }
  } finally {
    await server.close()
  }
}
if (failed.length) throw Error('UI checks failed: ' + failed.join(', '))

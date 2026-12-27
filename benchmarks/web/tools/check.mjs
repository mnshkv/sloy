import { launch, checkHardware } from './launch.mjs'
import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { apps, measurable, web } from './config.mjs'
import { prepare, serve } from './serve.mjs'
import { verify } from './verify.mjs'

const selected = process.argv.slice(2).filter(v => v !== '--gpu')
const engines = process.argv.includes('--gpu') ? ['chromium-gpu'] : ['webkit', 'chromium']
if (selected.some(id => !measurable.includes(id))) throw Error('Unknown application')
const failed = []
const references = new Map()
const compare = ['sloy', 'react'].filter(name => selected.filter(id => id.startsWith(name)).length > 1)
for (const id of selected.length ? selected : apps) {
  const server = await serve(prepare(id), true)
  try {
    for (const engine of engines) {
      const browser = await launch(engine)
      const name = engine + '/' + id
      try {
        const hashes = new Map()
        const family = compare.find(prefix => id.startsWith(prefix))
        const capture = family
          ? (key, pixels) => hashes.set(key, createHash('sha256').update(pixels).digest('hex'))
          : undefined
        const runs = await verify(browser, server, id, join(web, 'results/screens', name), capture)
        if (capture) {
          const key = engine + '/' + family
          const reference = references.get(key)
          if (reference) {
            assert.deepEqual(hashes, reference)
            console.log('Identical pixels across ' + family + ' builds:', name, hashes.size, 'states')
          } else references.set(key, hashes)
        }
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
